using Backdrop;
using System.Drawing.Imaging;

static unsafe partial class Proof
{
    static void CheckReturn(string assets, string dest, GpuDevice gpu)
    {
        CheckWideImage();
        foreach (var dark in new[] { false, true })
        {
            var c = new Chat(dark ? "preview-dark" : "preview-light", Night: dark, Opacity: 78, Themed: true);
            using var page = ChatPage(c);
            var bounds = new Rectangle(0, 0, c.W, c.H);
            var art = Path.Combine(assets, "codex.png");
            using var wallpaper = Wallpaper.Load(art);
            var normal = page.LockBits(bounds, ImageLockMode.ReadOnly, page.PixelFormat);
            var keys = KeyDetector.Detect((byte*)normal.Scan0, normal.Stride, c.W, c.H, false).Value;
            var fit = new Layout(c.Role, "auto", 100, false, Themed: true)
                .Arrange((byte*)normal.Scan0, normal.Stride, c.W, c.H, keys);
            page.UnlockBits(normal);
            var wall = wallpaper.Prepare(c.W, c.H, fit, 0);
            var cpu = new Compositor { Calm = InkField.Strength };
            cpu.EnsureSize(c.W, c.H);
            cpu.SetKeys(keys, 1);
            cpu.SetWash(.22);
            cpu.SetWallpaper(wall.Frames[0], wall.SmallWidth, wall.SmallHeight, fit.Skin);
            using var draw = gpu == null ? null : new GpuRenderer(gpu, offscreen: true);
            draw?.SetKeys(keys, 1);
            draw?.SetWash(.22);
            draw?.SetCalm(InkField.Strength);
            draw?.SetWallpaper(wall.Frames[0], wall.SmallWidth, wall.SmallHeight, fit.Skin);
            var texture = gpu?.CreateTexture(c.W, c.H, GpuDevice.UsageDefault, GpuDevice.BindShaderResource) ?? IntPtr.Zero;
            var layer = new uint[c.W * c.H];
            uint[] original = null;
            var sheet = new Rectangle(211, 212, 1285, 591);
            try
            {
                foreach (int dim in new[] { 0, 45, 115, 164, 88, 0, 255, 0 })
                {
                    using var image = (Bitmap)page.Clone();
                    if (dim > 0)
                    {
                        using var g = Graphics.FromImage(image);
                        using var veil = new SolidBrush(Color.FromArgb(dim, Color.Black));
                        g.FillRectangle(veil, bounds);
                    }
                    if (dim is > 0 and < 255)
                    {
                        var grey = image.GetPixel(1425, 182);
                        using var g = Graphics.FromImage(image);
                        using var flat = new SolidBrush(grey);
                        g.FillRectangle(Brushes.White, sheet);
                        g.FillEllipse(Brushes.LightSteelBlue, 640, 314, 395, 330);
                        g.FillRectangle(flat, 725, 431, 69, 77);
                    }
                    var data = image.LockBits(bounds, ImageLockMode.ReadOnly, image.PixelFormat);
                    byte* rows = (byte*)data.Scan0;
                    var mask = PreviewMask.Inspect(rows, data.Stride, c.W, c.H, keys);
                    Require(mask.Active == (dim != 0) && mask.Opaque == (dim == 255),
                        $"{c.Name} {dim}: {mask}");
                    void Check(string renderer)
                    {
                        var id = $"{c.Name} {renderer} {dim}";
                        if (dim == 255) Require(layer.All(v => v == 0), id + " media");
                        if (dim is <= 0 or >= 255) return;
                        for (int y = sheet.Top; y < sheet.Bottom; y++)
                            for (int x = sheet.Left; x < sheet.Right; x++)
                                if (layer[y * c.W + x] != 0)
                                    throw new InvalidOperationException($"{id} photo at {x},{y} in {mask}");
                        int dot = 182 * c.W + 1425;
                        uint now = layer[dot];
                        Require((now >> 24) > 100, id + " missing backdrop");
                        Require(layer[95 * c.W + 25] != 0, id + " missing sidebar");
                        Require(layer[551 * c.W + 35] != 0, id + " rail clipped beside wide image");
                        Require(layer[(sheet.Top - 1) * c.W + 812] != 0, id + " gap at upper edge");
                        Require(layer[sheet.Bottom * c.W + 812] != 0, id + " gap at lower edge");
                        for (int k = 0; k < 24; k += 8)
                        {
                            int target = (int)((original[dot] >> k) & 255) * mask.Light / 256;
                            Require(Math.Abs((int)((now >> k) & 255) - target) <= 3, id + " brightness");
                        }
                    }
                    cpu.Preview = mask;
                    cpu.Analyze(rows, cpu.Full);
                    fixed (uint* p = layer) cpu.Compose(p, cpu.Full);
                    Check("CPU");
                    if (gpu != null)
                    {
                        gpu.Upload(texture, rows, data.Stride);
                        draw.SetCapture(texture, c.W, c.H);
                        Require(draw.Probe(keys) == mask, "CPU/GPU mask disagreement");
                        draw.SetPreview(mask);
                        draw.RenderOffscreen(1, false, (bytes, stride, w, h) =>
                        {
                            fixed (uint* dest = layer)
                                for (int y = 0; y < h; y++)
                                    Buffer.MemoryCopy(bytes + y * stride, dest + y * w, w * 4, w * 4);
                        });
                        Check("GPU");
                    }
                    image.UnlockBits(data);
                    if (dim == 0)
                    {
                        original ??= (uint[])layer.Clone();
                        Require(layer.AsSpan().SequenceEqual(original), "first return frame differs");
                    }
                    if (dim == 115)
                        fixed (uint* p = layer)
                        {
                            using var over = new Bitmap(c.W, c.H, c.W * 4, PixelFormat.Format32bppPArgb, (IntPtr)p);
                            using var g = Graphics.FromImage(image);
                            g.DrawImageUnscaled(over, 0, 0);
                            g.Flush();
                            image.Save(Path.Combine(dest, c.Name + ".png"), ImageFormat.Png);
                        }
                }
            }
            finally { if (texture != IntPtr.Zero) global::Backdrop.Com.Release(ref texture); }
            Console.WriteLine(c.Name + " • clean photo and identical first return frame");
        }
    }

    static void CheckWideImage()
    {
        const int w = 1280, h = 764;
        var keys = new BackgroundKeys([0xffffff], new Rect(195, 18, w, h), pane: new Rect(698, 0, w, h));
        var frame = new uint[w * h];
        foreach (var box in new Rectangle[] { new(47, 114, 1186, 536), new(462, 40, 356, 684),
            new(57, 50, 1166, 664), new(370, 228, 540, 308) })
        {
            Array.Fill(frame, 0xff808080);
            for (int y = box.Top; y < box.Bottom; y++)
                Array.Fill(frame, 0xffffffff, y * w + box.Left, box.Width);
            fixed (uint* p = frame)
            {
                var mask = PreviewMask.Inspect((byte*)p, w * 4, w, h, keys);
                Require(mask.Active, $"white photo painted over in split view {box}");
                Require(!mask.Opaque && mask.Paper == 0x808080, $"missing dimmed split chat {box}");
            }
        }
    }
}
