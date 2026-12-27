using System.Numerics;
using System.Runtime.InteropServices;
using System.Text;

namespace Backdrop;

interface IRenderer : IDisposable
{
    string Name { get; }
    OverlayWindow Window { get; }
    int Width { get; }
    int Height { get; }

    // A new captured frame: `texture` lives on the shared device, content is w x h.
    void SetCapture(IntPtr texture, int w, int h);
    // CPU access to the current capture, for background-color detection.
    void ReadCapture(GpuDevice.RowsReader reader);
    PreviewMask Probe(BackgroundKeys keys);
    void SetPreview(PreviewMask mask);
    void SetKeys(BackgroundKeys keys, int tolerance);
    // How strongly the wallpaper calms toward Codex's background behind content (0..1).
    void SetCalm(double strength);
    void SetWash(double amount);
    void SetWallpaper(uint[] pixels, int sw, int sh, Surfaces skin);
    void SetMedia(ThemeMedia media, PreparedWallpaper scene, MediaPlacement placement);
    // Draws with the given overlay opacity (0..1) and shows the result at screen (x, y).
    void Render(float opacity, int x, int y);
    void Move(int x, int y);
}

// Composites on the GPU into a DirectComposition swap chain shown by the overlay window.
// Only artwork is submitted to the swap chain. No captured glyphs, conversation
// text or chrome are ever copied to the overlay, even during resizes or scrolls.
sealed unsafe class GpuRenderer : IRenderer
{
    // Measure local detail, including the rail and composer. The field only
    // modulates the artwork. It never blurs or recolors captured glyphs.
    static readonly string ShaderSource = $$"""
        cbuffer Params : register(b0)
        {
            float4 key0;
            float4 key1;
            float4 key2;
            float keyCount;
            float tolerance;
            float opacity;
            float calm;
            float2 size;
            float debugView;
            float wash;    // blend of the wallpaper toward Codex's background
            float4 keyed;  // x0, y0, x1, y1 of the area where the wallpaper replaces the background
            float4 radii;  // its corner radii: top left, top right, bottom right, bottom left
            float4 pane;   // x0, y0, x1, y1 of a docked pane passed through unchanged
            float4 shell, activeFill, blockFill, messageFill;
            float4 jewel, plate, letter;
            float4 preview, sheet;
            float4 mediaMap, editor;
        };

        Texture2D<float4> captured : register(t0);
        Texture2D<float4> wallpaper : register(t1);
        Texture2D<float2> field : register(t2);
        Texture2D<float4> customArt : register(t3);
        SamplerState linearClamp : register(s0);

        float4 VS(uint id : SV_VertexID) : SV_Position
        {
            float2 t = float2((id << 1) & 2, id & 2);
            return float4(t * float2(2, -2) + float2(-1, 1), 0, 1);
        }

        // Smallest opacity of an ink that turns background k into p.
        float InkAlpha(float3 p, float3 k)
        {
            float3 d = p - k;
            float3 lighter = d / max(1 - k, 1e-5);
            float3 darker = -d / max(k, 1e-5);
            float3 a = d > 0 ? lighter : darker;
            a = abs(d) <= tolerance ? 0 : a;
            return saturate(max(a.r, max(a.g, a.b)));
        }

        // Ink opacity against the nearest background key; k receives that key.
        float KeyAlpha(float3 p, out float3 k)
        {
            k = key0.rgb;
            float a = InkAlpha(p, k);
            if (keyCount > 1.5) { float a1 = InkAlpha(p, key1.rgb); if (a1 < a) { a = a1; k = key1.rgb; } }
            if (keyCount > 2.5) { float a2 = InkAlpha(p, key2.rgb); if (a2 < a) { a = a2; k = key2.rgb; } }
            return a;
        }

        static const int2 cellSize = int2({{InkField.CellWidth}}, {{InkField.CellHeight}});
        float2 FieldSize() { return ceil(size / cellSize); }

        float4 PSProbe(float4 pos : SV_Position) : SV_Target
        {
            uint2 grid = uint2({{PreviewMask.Columns}}, {{PreviewMask.Rows}});
            uint2 xy = (2 * uint2(pos.xy) + 1) * uint2(size) / (2 * grid);
            return captured.Load(int3(xy, 0));
        }

        // Inside the arc that rounds the corner at c with radius r; d points into the area.
        bool InCorner(float2 p, float2 c, float r, float2 d)
        {
            float2 o = c + d * r;
            if (r <= 0 || (p.x - o.x) * d.x >= 0 || (p.y - o.y) * d.y >= 0) return true;
            return dot(p - o, p - o) <= r * r;
        }

        // Outside the keyed area (the sidebar and the window frame, unless they blend) and inside
        // a docked pane of foreign content, pixels are shown exactly as captured.
        bool Solid(float2 xy)
        {
            if (xy.x < keyed.x || xy.y < keyed.y || xy.x >= keyed.z || xy.y >= keyed.w) return true;
            if (xy.x >= pane.x && xy.x < pane.z && xy.y >= pane.y && xy.y < pane.w) return true;
            return !(InCorner(xy, keyed.xy, radii.x, float2(1, 1)) && InCorner(xy, keyed.zy, radii.y, float2(-1, 1)) &&
                     InCorner(xy, keyed.zw, radii.z, float2(-1, -1)) && InCorner(xy, keyed.xw, radii.w, float2(1, -1)));
        }

        // Flat fills and shadows should not compete with text. Local luma
        // range works on light and dark surfaces without a background key.
        float2 PSDensity(float4 pos : SV_Position) : SV_Target
        {
            int2 q = int2(pos.xy) * cellSize;
            float lo = 1, hi = 0;
            [unroll] for (int j = 0; j < cellSize.y; j++)
                [unroll] for (int i = 0; i < cellSize.x; i++)
                {
                    int2 t = min(q + int2(i, j), int2(size) - 1);
                    float4 p = captured.Load(int3(t, 0));
                    float light = dot(p.rgb, float3(54, 183, 19) / 256);
                    lo = p.a >= 0.999 ? min(lo, light) : lo;
                    hi = p.a >= 0.999 ? max(hi, light) : hi;
                }
            float range = (hi - lo) * 255;
            // Lettering inside flat message and code materials already has
            // its own contrast. Do not let it brighten the scene around them.
            if (all(q >= keyed.xy))
            {
                float baseTone = key0.r < 0.5 ? lo : hi;
                float3 luma = float3(54, 183, 19) / 256;
                if ((blockFill.a > 0 && abs(baseTone - dot(blockFill.rgb, luma)) < .5 / 255) ||
                    (messageFill.a > 0 && abs(baseTone - dot(messageFill.rgb, luma)) < .5 / 255)) return 0;
            }
            return saturate((range - float2(29, 146)) / float2(48, 50));
        }

        // Preserve isolated strokes and small meters as well as paragraphs.
        // An average alone loses sparse strokes to adjacent blank cells.
        static const float across[] = { {{string.Join(", ", InkField.Across)}} };
        static const float down[] = { {{string.Join(", ", InkField.Down)}} };
        float2 Blur(int2 q, int2 direction)
        {
            int2 first = 0, last = int2(FieldSize()) - 1;
            // Stop both passes at the native composer boundary.
            int2 lo = int2(editor.xy / cellSize), hi = int2(ceil(editor.zw / cellSize));
            if (q.y >= lo.y && q.y < hi.y)
            {
                first.x = q.x < lo.x ? 0 : q.x < hi.x ? lo.x : hi.x;
                last.x = q.x < lo.x ? lo.x - 1 : q.x < hi.x ? hi.x - 1 : last.x;
            }
            if (q.x >= lo.x && q.x < hi.x)
            {
                first.y = q.y < lo.y ? 0 : q.y < hi.y ? lo.y : hi.y;
                last.y = q.y < lo.y ? lo.y - 1 : q.y < hi.y ? hi.y - 1 : last.y;
            }
            float2 peak = 0;
            [unroll] for (int i = -{{InkField.Across.Length - 1}}; i <= {{InkField.Across.Length - 1}}; i++)
            {
                float a = direction.x != 0 ? across[abs(i)] : down[abs(i)];
                float2 w = float2(a, max(0, a * 2 - 255));
                float2 ink = field.Load(int3(clamp(q + direction * i, first, last), 0));
                peak = max(peak, ink * w);
            }
            return peak / 255;
        }

        float2 PSBlurX(float4 pos : SV_Position) : SV_Target { return Blur(int2(pos.xy), int2(1, 0)); }
        float2 PSBlurY(float4 pos : SV_Position) : SV_Target { return Blur(int2(pos.xy), int2(0, 1)); }

        bool MatchFill(float3 rgb, float4 fill)
        {
            return fill.a > 0 && all(abs(rgb - fill.rgb) < 0.5/255);
        }

        float4 Tint(float3 color, float weight)
        {
            return float4(color, 1) * (weight * opacity);
        }

        float4 Painting(float2 xy)
        {
            if (mediaMap.z == 0 || Solid(xy) || (all(xy >= editor.xy) && all(xy < editor.zw)))
                return wallpaper.SampleLevel(linearClamp, xy / size, 0);
            float2 uv = (xy - mediaMap.xy) * mediaMap.zw;
            if (any(uv < 0) || any(uv > 1)) return 0;
            return customArt.SampleLevel(linearClamp, uv, 0);
        }

        // Pass 3. Composite over the wallpaper, kept closer to Codex's background where the
        // smooth density field says there is content.
        float4 PS(float4 pos : SV_Position) : SV_Target
        {
            int2 q = int2(pos.xy);
            float4 p = captured.Load(int3(q, 0));
            float2 ink = calm > 0 ? field.SampleLevel(linearClamp, pos.xy / (cellSize * FieldSize()), 0) : 0;
            // Strong ink has more headroom than secondary text. Limit
            // the discount to nearby strokes so it cannot reach other lines.
            float density = min(1, (ink.x - .353 * ink.y) * 1.05);
            if (debugView > 0.5) return float4(saturate(density * 2).xxx, 1);
            if (p.a < 0.999) return 0;
            if (preview.a != 0)
            {
                if (preview.a < 0 || (all(pos.xy >= sheet.xy) && all(pos.xy < sheet.zw))) return 0;
                if (Solid(pos.xy))
                {
                    float right = pane.x > keyed.x ? min(pane.x, keyed.z) : keyed.z;
                    if (shell.a == 0 || pos.x >= right || pos.y >= keyed.w ||
                        (pos.x >= keyed.x && pos.y >= keyed.y) ||
                        any(abs(p.rgb - shell.rgb * preview.a) > 2.5/255)) return 0;
                }
                else if (any(abs(p.rgb - preview.rgb) > 0.5/255)) return 0;
                float4 dimmed = Painting(pos.xy);
                dimmed.rgb *= preview.a;
                return dimmed * ((1-wash) * opacity);
            }
            // Keep a continuous scene at the smallest visible alpha step.
            float paper = max(1 - calm * density, 1.0 / (255 * max(.05, 1 - wash)));
            if (Solid(pos.xy))
            {
                float right = pane.x > keyed.x ? min(pane.x, keyed.z) : keyed.z;
                if (shell.a == 0 || pos.x >= right || pos.y >= keyed.w ||
                    (pos.x >= keyed.x && pos.y >= keyed.y)) return 0;
                if (MatchFill(p.rgb, activeFill)) return Tint(jewel.rgb, min(0.438, 1-wash));
                if (any(abs(p.rgb - shell.rgb) > 7.5/255)) return 0;
                return wallpaper.SampleLevel(linearClamp, pos.xy / size, 0) * (paper * (1-wash) * opacity);
            }
            if (MatchFill(p.rgb, blockFill)) return Tint(plate.rgb, min(plate.a, 1.25*(1-wash)));
            if (MatchFill(p.rgb, messageFill)) return Tint(letter.rgb, min(0.633, 1.5*(1-wash)));
            float3 k = key0.rgb;
            float a = KeyAlpha(p.rgb, k);
            // Mask text, controls and non-background surfaces. Both RGB and
            // alpha get the same weight because the sprite is premultiplied.
            float3 keyDistance = abs(p.rgb - k);
            float d = max(keyDistance.r, max(keyDistance.g, keyDistance.b));
            float mask = 1 - smoothstep(tolerance, tolerance + 0.024, d);
            if (mask <= 0) return 0;
            float4 art = Painting(pos.xy);
            return art * ((1 - a) * paper * (1 - wash) * opacity * mask);
        }
        """;

    [StructLayout(LayoutKind.Sequential)]
    struct Params
    {
        public Vector4 Key0, Key1, Key2;
        public float KeyCount, Tolerance, Opacity, Calm;
        public float Width, Height, DebugView, Wash;
        public Vector4 Keyed, Radii, Pane;
        public Vector4 Shell, ActiveFill, BlockFill, MessageFill;
        public Vector4 Jewel, Plate, Letter;
        public Vector4 Preview, Sheet;
        public Vector4 MediaMap, Editor;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SwapChainDesc1 { public uint Width, Height, Format, Stereo, SampleCount, SampleQuality, BufferUsage, BufferCount, Scaling, SwapEffect, AlphaMode, Flags; }

    [StructLayout(LayoutKind.Sequential)]
    struct Viewport { public float X, Y, W, H, MinDepth, MaxDepth; }

    [StructLayout(LayoutKind.Sequential)]
    struct SamplerDesc
    {
        public uint Filter, AddressU, AddressV, AddressW;
        public float MipLodBias;
        public uint MaxAnisotropy, ComparisonFunc;
        public float Border0, Border1, Border2, Border3, MinLod, MaxLod;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct BufferDesc { public uint ByteWidth, Usage, BindFlags, CpuAccessFlags, MiscFlags, StructureByteStride; }

    // A texture that one pass renders into and a later one reads.
    struct Stage
    {
        public IntPtr Texture, View, Target;
        public void Release() { Com.Release(ref Target); Com.Release(ref View); Com.Release(ref Texture); }
    }

    static readonly Guid IidDxgiFactory2 = new("50c83a1c-e072-4c48-87b0-3630fa36a6d0");
    static readonly Guid IidDCompositionDevice = new("C37EA93A-E7AA-450D-B16F-9746CB0407F3");
    const uint FormatRG8 = 49; // DXGI_FORMAT_R8G8_UNORM

    readonly GpuDevice _gpu;
    IntPtr _factory, _dcomp, _target, _visual, _swapChain, _targetView;
    IntPtr _vs, _psDensity, _psBlurX, _psBlurY, _ps, _sampler, _constants;
    IntPtr _capture, _captureView, _wallpaper, _wallpaperView;
    Stage _fieldA, _fieldB;
    IntPtr _mediaView; // Borrowed, always unbound before releasing the source.
    Stage _probe;
    IntPtr _psProbe, _probeRead;
    bool _fieldDirty = true;
    internal long CalmBuildCount { get; private set; }
    int _capW, _capH, _wallW, _wallH, _chainW, _chainH;
    int _winX = int.MinValue, _winY, _winW, _winH;
    Params _params;

    public string Name => "GPU";
    public OverlayWindow Window { get; }
    public int Width => _capW;
    public int Height => _capH;

    public GpuRenderer(GpuDevice gpu, bool offscreen = false, string caption = "Backdrop")
    {
        _gpu = gpu;
        if (!offscreen) Window = new OverlayWindow(composition: true, caption);
        try
        {
            if (!offscreen)
            {
                IntPtr dxgiDevice = Com.Query(gpu.Device, GpuDevice.IidDxgiDevice);
                try
                {
                    IntPtr adapter;
                    Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, IntPtr*, int>)Com.Vt(dxgiDevice, 7))(dxgiDevice, &adapter), "GetAdapter");
                    try
                    {
                        Guid iid = IidDxgiFactory2;
                        IntPtr factory;
                        Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, Guid*, IntPtr*, int>)Com.Vt(adapter, 6))(adapter, &iid, &factory), "GetParent");
                        _factory = factory;
                    }
                    finally { Marshal.Release(adapter); }

                    Guid dcompIid = IidDCompositionDevice;
                    Com.Check(Native.DCompositionCreateDevice(dxgiDevice, &dcompIid, out _dcomp), "DCompositionCreateDevice");
                }
                finally { Marshal.Release(dxgiDevice); }

                IntPtr target, visual;
                Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int, IntPtr*, int>)Com.Vt(_dcomp, 6))(_dcomp, Window.Handle, 1, &target), "CreateTargetForHwnd");
                _target = target;
                Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, IntPtr*, int>)Com.Vt(_dcomp, 7))(_dcomp, &visual), "CreateVisual");
                _visual = visual;
                Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int>)Com.Vt(_target, 3))(_target, _visual), "SetRoot");
            }

            _vs = CompileShader("VS", "vs_5_0", 12);
            _psDensity = CompileShader("PSDensity", "ps_5_0", 15);
            _psBlurX = CompileShader("PSBlurX", "ps_5_0", 15);
            _psBlurY = CompileShader("PSBlurY", "ps_5_0", 15);
            _ps = CompileShader("PS", "ps_5_0", 15);
            _psProbe = CompileShader("PSProbe", "ps_5_0", 15);

            var sampler = new SamplerDesc { Filter = 0x15 /* linear */, AddressU = 3, AddressV = 3, AddressW = 3 /* clamp */, MaxAnisotropy = 1, ComparisonFunc = 1, MaxLod = float.MaxValue };
            IntPtr s;
            Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, SamplerDesc*, IntPtr*, int>)Com.Vt(gpu.Device, 23))(gpu.Device, &sampler, &s), "CreateSamplerState");
            _sampler = s;

            var buffer = new BufferDesc { ByteWidth = (uint)sizeof(Params), BindFlags = 0x4 /* constant buffer */ };
            IntPtr b;
            Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, BufferDesc*, IntPtr, IntPtr*, int>)Com.Vt(gpu.Device, 3))(gpu.Device, &buffer, IntPtr.Zero, &b), "CreateBuffer");
            _constants = b;
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    IntPtr CompileShader(string entry, string profile, int createMethod)
    {
        byte[] source = Encoding.ASCII.GetBytes(ShaderSource);
        IntPtr code, errors;
        int hr;
        fixed (byte* p = source)
            hr = Native.D3DCompile(p, (nuint)source.Length, "backdrop.hlsl", IntPtr.Zero, IntPtr.Zero, entry, profile,
                1u << 15 /* optimization level 3 */, 0, out code, out errors);
        string message = errors != IntPtr.Zero ? Marshal.PtrToStringAnsi((IntPtr)BlobPointer(errors)) : null;
        Com.Release(ref errors);
        if (hr < 0) throw new COMException("shader compile failed: " + message, hr);
        try
        {
            IntPtr shader;
            Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, void*, nuint, IntPtr, IntPtr*, int>)Com.Vt(_gpu.Device, createMethod))(
                _gpu.Device, BlobPointer(code), BlobSize(code), IntPtr.Zero, &shader), "CreateShader");
            return shader;
        }
        finally { Marshal.Release(code); }
    }

    static void* BlobPointer(IntPtr blob) => ((delegate* unmanaged[Stdcall]<IntPtr, void*>)Com.Vt(blob, 3))(blob);
    static nuint BlobSize(IntPtr blob) => ((delegate* unmanaged[Stdcall]<IntPtr, nuint>)Com.Vt(blob, 4))(blob);

    public void SetCapture(IntPtr texture, int w, int h)
    {
        if (_capture == IntPtr.Zero || _capW != w || _capH != h)
        {
            Com.Release(ref _captureView);
            Com.Release(ref _capture);
            _fieldA.Release();
            _fieldB.Release();
            _capture = _gpu.CreateTexture(w, h, GpuDevice.UsageDefault, GpuDevice.BindShaderResource);
            _captureView = _gpu.CreateView(_capture);
            _fieldA = CreateStage(InkField.Columns(w), InkField.Rows(h), FormatRG8);
            _fieldB = CreateStage(InkField.Columns(w), InkField.Rows(h), FormatRG8);
            _capW = w; _capH = h;
        }
        _gpu.CopyRegion(_capture, texture, w, h);
        _fieldDirty = true;
    }

    Stage CreateStage(int w, int h, uint format)
    {
        var stage = new Stage { Texture = _gpu.CreateTexture(w, h, GpuDevice.UsageDefault, GpuDevice.BindShaderResource | GpuDevice.BindRenderTarget, format) };
        stage.View = _gpu.CreateView(stage.Texture);
        stage.Target = _gpu.CreateTargetView(stage.Texture);
        return stage;
    }

    public void ReadCapture(GpuDevice.RowsReader reader)
    {
        if (_capture != IntPtr.Zero) _gpu.Read(_capture, _capW, _capH, reader);
    }

    public PreviewMask Probe(BackgroundKeys keys)
    {
        const int w = PreviewMask.Columns, h = PreviewMask.Rows;
        if (_probe.Texture == IntPtr.Zero)
        {
            _probe = CreateStage(w, h, GpuDevice.FormatBgra);
            _probeRead = _gpu.CreateTexture(w, h, GpuDevice.UsageStaging, 0);
        }
        Bind(_capW, _capH);
        Pass(_probe.Target, _psProbe, w, h, _captureView, IntPtr.Zero, IntPtr.Zero);
        Unbind();
        var mask = default(PreviewMask);
        _gpu.ReadInto(_probe.Texture, _probeRead, w, h, (bytes, stride, _, _) =>
            mask = PreviewMask.Inspect(bytes, stride, _capW, _capH, keys, sampled: true));
        return mask;
    }

    public void SetPreview(PreviewMask mask)
    {
        int c = mask.Paper;
        _params.Preview = new Vector4((c >> 16 & 255) / 255f, (c >> 8 & 255) / 255f, (c & 255) / 255f,
            mask.Opaque ? -1 : mask.Light / 256f);
        var r = mask.Sheet;
        _params.Sheet = new Vector4(r.X0, r.Y0, r.X1, r.Y1);
    }

    public void SetKeys(BackgroundKeys keys, int tolerance)
    {
        int[] k = keys.Keys;
        Vector4 Color(int i)
        {
            int c = k[Math.Min(i, k.Length - 1)];
            return new Vector4(((c >> 16) & 255) / 255f, ((c >> 8) & 255) / 255f, (c & 255) / 255f, 1);
        }
        _params.Key0 = Color(0);
        _params.Key1 = Color(1);
        _params.Key2 = Color(2);
        _params.KeyCount = k.Length;
        _params.Tolerance = (tolerance + 0.5f) / 255f;
        _params.Keyed = new Vector4(keys.Keyed.X0, keys.Keyed.Y0, keys.Keyed.X1, keys.Keyed.Y1);
        _params.Radii = new Vector4(keys.Radii.TopLeft, keys.Radii.TopRight, keys.Radii.BottomRight, keys.Radii.BottomLeft);
        _params.Pane = new Vector4(keys.Pane.X0, keys.Pane.Y0, keys.Pane.X1, keys.Pane.Y1);
        _fieldDirty = true;
    }

    public void SetCalm(double strength) => _params.Calm = (float)Math.Clamp(strength, 0, 1);

    public void SetWash(double amount) => _params.Wash = (float)Math.Clamp(amount, 0, 1);

    public void SetWallpaper(uint[] pixels, int sw, int sh, Surfaces skin = default)
    {
        static Vector4 Rgb(int c) => c < 0 ? Vector4.Zero :
            new Vector4((c >> 16) / 255f, (c >> 8 & 255) / 255f, (c & 255) / 255f, 1);
        _params.Shell = skin.Enabled ? Rgb(skin.Shell) : default;
        _params.ActiveFill = skin.Enabled ? Rgb(skin.Selected) : default;
        var block = skin.Enabled ? Rgb(skin.Block) : default;
        var message = skin.Enabled ? Rgb(skin.Message) : default;
        var box = skin.Composer;
        var editor = new Vector4(box.X0, box.Y0, box.X1, box.Y1);
        _fieldDirty |= _params.BlockFill != block || _params.MessageFill != message || _params.Editor != editor;
        _params.Editor = editor;
        _params.BlockFill = block;
        _params.MessageFill = message;
        var colors = skin.Colors;
        _params.Jewel = Rgb(colors.Jewel);
        _params.Plate = Rgb(colors.Plate);
        _params.Plate.W = skin.CodeTint;
        _params.Letter = Rgb(colors.Letter);
        if (_wallpaper == IntPtr.Zero || _wallW != sw || _wallH != sh)
        {
            Com.Release(ref _wallpaperView);
            Com.Release(ref _wallpaper);
            _wallpaper = _gpu.CreateTexture(sw, sh, GpuDevice.UsageDefault, GpuDevice.BindShaderResource);
            _wallpaperView = _gpu.CreateView(_wallpaper);
            _wallW = sw; _wallH = sh;
        }
        fixed (uint* p = pixels) _gpu.Upload(_wallpaper, p, sw * 4);
    }

    public void SetMedia(ThemeMedia media, PreparedWallpaper scene, MediaPlacement placement)
    {
        _mediaView = media?.View ?? IntPtr.Zero;
        var image = placement.Image;
        _params.MediaMap = media == null ? default :
            new Vector4(image.X, image.Y, 1 / image.Width, 1 / image.Height);
    }

    void EnsureSwapChain(int w, int h)
    {
        if (_swapChain != IntPtr.Zero && _chainW == w && _chainH == h) return;
        Com.Release(ref _targetView);
        if (_swapChain == IntPtr.Zero)
        {
            var desc = new SwapChainDesc1
            {
                Width = (uint)w,
                Height = (uint)h,
                Format = GpuDevice.FormatBgra,
                SampleCount = 1,
                BufferUsage = 0x20 /* render target output */,
                BufferCount = 2,
                Scaling = 0 /* stretch */,
                SwapEffect = 3 /* flip sequential */,
                AlphaMode = 1 /* premultiplied */,
            };
            IntPtr chain;
            Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, SwapChainDesc1*, IntPtr, IntPtr*, int>)Com.Vt(_factory, 24))(
                _factory, _gpu.Device, &desc, IntPtr.Zero, &chain), "CreateSwapChainForComposition");
            _swapChain = chain;
            Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, int>)Com.Vt(_visual, 15))(_visual, _swapChain), "SetContent");
            Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, int>)Com.Vt(_dcomp, 3))(_dcomp), "Commit");
        }
        else
        {
            Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, uint, uint, uint, int>)Com.Vt(_swapChain, 13))(
                _swapChain, 0, (uint)w, (uint)h, 0, 0), "ResizeBuffers");
        }
        Guid iid = GpuDevice.IidTexture2D;
        IntPtr back;
        Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, uint, Guid*, IntPtr*, int>)Com.Vt(_swapChain, 9))(_swapChain, 0, &iid, &back), "GetBuffer");
        try { _targetView = _gpu.CreateTargetView(back); }
        finally { Marshal.Release(back); }
        _chainW = w; _chainH = h;
    }

    void Bind(int w, int h)
    {
        IntPtr ctx = _gpu.Context;
        _params.Width = w;
        _params.Height = h;
        fixed (Params* p = &_params)
            ((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, uint, IntPtr, void*, uint, uint, void>)Com.Vt(ctx, 48))(ctx, _constants, 0, IntPtr.Zero, p, 0, 0);

        ((delegate* unmanaged[Stdcall]<IntPtr, uint, void>)Com.Vt(ctx, 24))(ctx, 4 /* triangle list */);
        ((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, IntPtr, uint, void>)Com.Vt(ctx, 11))(ctx, _vs, IntPtr.Zero, 0);
        IntPtr sampler = _sampler, constants = _constants;
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, IntPtr*, void>)Com.Vt(ctx, 10))(ctx, 0, 1, &sampler);
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, IntPtr*, void>)Com.Vt(ctx, 16))(ctx, 0, 1, &constants);

    }

    void Draw(IntPtr targetView, int w, int h, float opacity, bool debugView = false)
    {
        _params.Opacity = opacity;
        _params.DebugView = debugView ? 1 : 0;
        Bind(w, h);
        IntPtr none = IntPtr.Zero;
        // GIF-only redraws reuse the density and blur of the unchanged app frame.
        if (_params.Calm > 0 && _fieldDirty && _params.Preview.W == 0)
        {
            int fw = InkField.Columns(w), fh = InkField.Rows(h);
            Pass(_fieldA.Target, _psDensity, fw, fh, _captureView, none, none);
            Pass(_fieldB.Target, _psBlurX, fw, fh, none, none, _fieldA.View);
            Pass(_fieldA.Target, _psBlurY, fw, fh, none, none, _fieldB.View);
            _fieldDirty = false;
            CalmBuildCount++;
        }
        Pass(targetView, _ps, w, h, _captureView, _wallpaperView, _params.Calm > 0 ? _fieldA.View : none, _mediaView);
        Unbind();
    }

    void Pass(IntPtr targetView, IntPtr shader, int w, int h, IntPtr t0, IntPtr t1, IntPtr t2, IntPtr t3 = default)
    {
        IntPtr ctx = _gpu.Context;
        Unbind();
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, IntPtr*, IntPtr, void>)Com.Vt(ctx, 33))(ctx, 1, &targetView, IntPtr.Zero);
        var viewport = new Viewport { W = w, H = h, MaxDepth = 1 };
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, Viewport*, void>)Com.Vt(ctx, 44))(ctx, 1, &viewport);
        IntPtr* views = stackalloc IntPtr[4] { t0, t1, t2, t3 };
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, IntPtr*, void>)Com.Vt(ctx, 8))(ctx, 0, 4, views);
        ((delegate* unmanaged[Stdcall]<IntPtr, IntPtr, IntPtr, uint, void>)Com.Vt(ctx, 9))(ctx, shader, IntPtr.Zero, 0);
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, void>)Com.Vt(ctx, 13))(ctx, 3, 0);
    }

    // Clears shader inputs and the render target, so a texture is never bound as both.
    void Unbind()
    {
        IntPtr ctx = _gpu.Context;
        IntPtr* none = stackalloc IntPtr[4] { default, default, default, default };
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, IntPtr*, void>)Com.Vt(ctx, 8))(ctx, 0, 4, none);
        IntPtr noTarget = IntPtr.Zero;
        ((delegate* unmanaged[Stdcall]<IntPtr, uint, IntPtr*, IntPtr, void>)Com.Vt(ctx, 33))(ctx, 1, &noTarget, IntPtr.Zero);
    }

    public void Render(float opacity, int x, int y)
    {
        if (_capture == IntPtr.Zero || _wallpaper == IntPtr.Zero) return;
        int w = _capW, h = _capH;
        EnsureSwapChain(w, h);
        Draw(_targetView, w, h, opacity);
        Com.Check(((delegate* unmanaged[Stdcall]<IntPtr, uint, uint, int>)Com.Vt(_swapChain, 8))(_swapChain, 1, 0), "Present");
        Place(x, y, w, h);
    }

    // Diagnostics: renders into an offscreen texture and reads the pixels back. With
    // debugView, the output is the calm field (brighter = more of Codex's background kept).
    public void RenderOffscreen(float opacity, bool debugView, GpuDevice.RowsReader reader)
    {
        int w = _capW, h = _capH;
        IntPtr texture = _gpu.CreateTexture(w, h, GpuDevice.UsageDefault, GpuDevice.BindRenderTarget);
        IntPtr view = IntPtr.Zero;
        try
        {
            view = _gpu.CreateTargetView(texture);
            Draw(view, w, h, opacity, debugView);
            _gpu.Read(texture, w, h, reader);
        }
        finally
        {
            Com.Release(ref view);
            Com.Release(ref texture);
        }
    }

    public void Move(int x, int y)
    {
        if (_winX != int.MinValue) Place(x, y, _winW, _winH);
    }

    void Place(int x, int y, int w, int h)
    {
        if (x == _winX && y == _winY && w == _winW && h == _winH && Native.GetWindowRect(Window.Handle, out var at) && at.Left == x && at.Top == y && at.Width == w && at.Height == h) return;
        Native.SetWindowPos(Window.Handle, IntPtr.Zero, x, y, w, h, Native.SWP_NOZORDER | Native.SWP_NOACTIVATE);
        _winX = x; _winY = y; _winW = w; _winH = h;
    }

    public void Dispose()
    {
        _probe.Release();
        Com.Release(ref _probeRead);
        Com.Release(ref _psProbe);
        Com.Release(ref _targetView);
        Com.Release(ref _swapChain);
        _fieldA.Release();
        _fieldB.Release();
        Com.Release(ref _wallpaperView);
        Com.Release(ref _wallpaper);
        Com.Release(ref _captureView);
        Com.Release(ref _capture);
        Com.Release(ref _constants);
        Com.Release(ref _sampler);
        Com.Release(ref _ps);
        Com.Release(ref _psBlurY);
        Com.Release(ref _psBlurX);
        Com.Release(ref _psDensity);
        Com.Release(ref _vs);
        Com.Release(ref _visual);
        Com.Release(ref _target);
        Com.Release(ref _dcomp);
        Com.Release(ref _factory);
        Window?.Dispose();
    }
}
