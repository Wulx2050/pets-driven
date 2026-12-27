using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Backdrop;

sealed record PreparedWallpaper(Wallpaper Source, uint[][] Frames, int SmallWidth, int SmallHeight,
    int Width, int Height, Layout Fit, double BlurPx);

sealed class Wallpaper : IDisposable
{
    static readonly object CacheSync = new();
    static readonly Dictionary<string, Wallpaper> Cache = new(StringComparer.OrdinalIgnoreCase);
    string _path;
    DateTime _writeUtc;

    readonly object _sourceLock = new();
    Bitmap _scenery;
    readonly List<Bitmap> _source = new();
    readonly List<int> _delays = new();
    bool _shared;
    int _references;

    public int FrameCount => _source.Count;
    public int Delay(int frame) => _delays[frame];

    public static Wallpaper Load(string path)
    {
        var wp = new Wallpaper();
        using var stream = new MemoryStream(File.ReadAllBytes(path));
        using var img = Image.FromStream(stream);
        int count = 1;
        try { count = img.GetFrameCount(FrameDimension.Time); } catch { }
        byte[] delays = null;
        try { delays = img.GetPropertyItem(0x5100)?.Value; } catch { }
        for (int i = 0; i < count; i++)
        {
            if (count > 1) img.SelectActiveFrame(FrameDimension.Time, i);
            var frame = new Bitmap(img.Width, img.Height, PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(frame)) g.DrawImage(img, 0, 0, img.Width, img.Height);
            wp._source.Add(frame);
            int d = delays != null && delays.Length >= (i + 1) * 4 ? BitConverter.ToInt32(delays, i * 4) * 10 : 100;
            wp._delays.Add(d < 20 ? 100 : d);
        }
        return wp;
    }

    public static Wallpaper AcquireShared(string path)
    {
        string full = Path.GetFullPath(path);
        DateTime writeUtc = File.GetLastWriteTimeUtc(full);
        lock (CacheSync)
        {
            if (Cache.TryGetValue(full, out var cached) && cached._writeUtc == writeUtc)
            {
                cached._references++;
                return cached;
            }
            var loaded = Load(full);
            loaded._shared = true;
            loaded._references = 1;
            loaded._path = full;
            loaded._writeUtc = writeUtc;
            Cache[full] = loaded;
            return loaded;
        }
    }

    // Thread-safe: locks each source Bitmap only while scaling into the destination frame.
    public PreparedWallpaper Prepare(int w, int h, Layout fit, double blurPx)
    {
        // Static application scenes are prepared only on layout changes.
        // Keep their original pixel grid through QHD and scale continuously
        // above the budget instead of halving the width at a DPI boundary.
        double scale = !fit.Scene.IsEmpty && _source.Count == 1
            ? Math.Max(1, Math.Max(Math.Sqrt((double)w * h / 4194304), Math.Max(w, h) / 4096.0))
            : Math.Max(1, Math.Ceiling(Math.Max(w, h) / 1720.0));
        int sw = Math.Max(1, (int)(w / scale)), sh = Math.Max(1, (int)(h / scale));
        int radius = (int)Math.Round(blurPx / scale);
        var frames = new uint[_source.Count][];
        for (int i = 0; i < _source.Count; i++)
        {
            var px = GC.AllocateArray<uint>(sw * sh, pinned: true);
            using (var dst = new Bitmap(sw, sh, sw * 4, PixelFormat.Format32bppPArgb, Marshal.UnsafeAddrOfPinnedArrayElement(px, 0)))
            using (var g = Graphics.FromImage(dst))
            using (var attrs = new ImageAttributes())
            {
                attrs.SetWrapMode(WrapMode.TileFlipXY);
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.CompositingMode = CompositingMode.SourceCopy;
                lock (_sourceLock)
                {
                    var src = _source[i];
                    g.Clear(Color.Transparent);
                    g.CompositingMode = CompositingMode.SourceOver;
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    var figure = fit.Figure(w, h, sw, sh, src.Width, src.Height);
                    if (!fit.Scene.IsEmpty)
                    {
                        _scenery ??= Scenery.Load(fit.Portrait);
                        if (_scenery != null)
                            Scenery.Paint(g, _scenery, attrs, px, sw, sh, w, h, fit);
                    }
                    int x = figure.X, y = figure.Y, pw = figure.Width, ph = figure.Height;
                    int cx = x + pw / 2;
                    if (fit.Scene.IsEmpty)
                    {
                        int cy = y + ph / 4, r = Math.Max(2, (int)(pw * .77));
                        var color = fit.Portrait == TargetApp.Codex ? Color.FromArgb(102, 204, 192) :
                            fit.Portrait == TargetApp.Antigravity ? Color.FromArgb(191, 142, 235) : Color.FromArgb(75, 161, 235);
                        using var aura = new GraphicsPath();
                        aura.AddEllipse(cx - r, cy - r, r * 2, r * 2);
                        using var glow = new PathGradientBrush(aura)
                        {
                            CenterColor = Color.FromArgb(fit.Ambient ? 48 : 140, color),
                            SurroundColors = [Color.FromArgb(0, color)]
                        };
                        g.FillPath(glow, aura);
                    }
                    if (!fit.Ambient)
                    {
                        using var shade = new GraphicsPath();
                        shade.AddEllipse(cx - pw * .43f, y + ph * .942f, pw * .86f, ph * .074f);
                        using var ground = new PathGradientBrush(shade)
                        {
                            CenterColor = Color.FromArgb(125, 78, 115, 141),
                            SurroundColors = [Color.Transparent]
                        };
                        g.FillPath(ground, shade);
                        g.DrawImage(src, figure, 0, 0, src.Width, src.Height, GraphicsUnit.Pixel, attrs);
                    }
                    if (fit.Skin.Enabled)
                        Inlay.Paint(g, fit, src, sw / (float)w, sh / (float)h);
                }
            }
            if (radius > 0) BoxBlur(px, sw, sh, radius, 3);
            frames[i] = px;
        }
        return new PreparedWallpaper(this, frames, sw, sh, w, h, fit, blurPx);
    }

    static void BoxBlur(uint[] px, int w, int h, int r, int passes)
    {
        var tmp = new uint[px.Length];
        for (int p = 0; p < passes; p++)
        {
            BlurLine(px, tmp, w, h, r, horizontal: true);
            BlurLine(tmp, px, w, h, r, horizontal: false);
        }
    }

    static void BlurLine(uint[] src, uint[] dst, int w, int h, int r, bool horizontal)
    {
        int lines = horizontal ? h : w, len = horizontal ? w : h;
        int step = horizontal ? 1 : w;
        int div = r * 2 + 1;
        for (int l = 0; l < lines; l++)
        {
            int start = horizontal ? l * w : l;
            int sr = 0, sg = 0, sb = 0;
            for (int k = -r; k <= r; k++)
            {
                uint c = src[start + Math.Clamp(k, 0, len - 1) * step];
                sr += (int)(c >> 16) & 255; sg += (int)(c >> 8) & 255; sb += (int)c & 255;
            }
            for (int i = 0; i < len; i++)
            {
                dst[start + i * step] = 0xFF000000u | (uint)(sr / div << 16) | (uint)(sg / div << 8) | (uint)(sb / div);
                uint outC = src[start + Math.Max(i - r, 0) * step];
                uint inC = src[start + Math.Min(i + r + 1, len - 1) * step];
                sr += ((int)(inC >> 16) & 255) - ((int)(outC >> 16) & 255);
                sg += ((int)(inC >> 8) & 255) - ((int)(outC >> 8) & 255);
                sb += ((int)inC & 255) - ((int)outC & 255);
            }
        }
    }

    public void Dispose()
    {
        if (!_shared)
        {
            DisposeCore();
            return;
        }
        lock (CacheSync)
        {
            if (--_references == 0)
            {
                if (Cache.GetValueOrDefault(_path) == this) Cache.Remove(_path);
                DisposeCore();
            }
        }
    }

    void DisposeCore()
    {
        lock (_sourceLock)
        {
            _scenery?.Dispose();
            foreach (var b in _source) b.Dispose();
            _source.Clear();
        }
    }
}
