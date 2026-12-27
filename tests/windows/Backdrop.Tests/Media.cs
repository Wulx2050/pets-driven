using System.Diagnostics;
using System.Drawing.Imaging;
using Backdrop;

static unsafe partial class Proof
{
    // Input fixtures are local test patterns. Animated ones should have
    // visibly different frames and a short loop (under ten seconds).
    static void CheckMedia(string assets, string dest, string[] files)
    {
        using var gpu = new GpuDevice();
        var c = new Chat("media", W: 1366, H: 900, Themed: true, Opacity: 78);
        using var page = ChatPage(c);
        using var wp = Wallpaper.Load(Path.Combine(assets, "codex.png"));
        using var renderer = new GpuRenderer(gpu, offscreen: true);
        var bits = page.LockBits(new Rectangle(0, 0, c.W, c.H), ImageLockMode.ReadOnly, page.PixelFormat);
        var texture = gpu.CreateTexture(c.W, c.H, GpuDevice.UsageDefault, GpuDevice.BindShaderResource);
        try
        {
            var data = (byte*)bits.Scan0;
            var keys = KeyDetector.Detect(data, bits.Stride, c.W, c.H, false, -1, c.Role).Value;
            var fit = new Layout(c.Role, "auto", 100, false, Themed: true).Arrange(data, bits.Stride, c.W, c.H, keys);
            var scene = wp.Prepare(c.W, c.H, fit, 0);
            gpu.Upload(texture, data, bits.Stride);
            renderer.SetCapture(texture, c.W, c.H);
            renderer.SetKeys(keys, 1);
            renderer.SetWash(.22);
            renderer.SetCalm(InkField.Strength);
            renderer.SetWallpaper(scene.Frames[0], scene.SmallWidth, scene.SmallHeight, fit.Skin);
            uint[] layer = new uint[c.W * c.H];
            void Draw() => renderer.RenderOffscreen(1, false, (p, stride, w, h) =>
            {
                fixed (uint* output = layer)
                    for (int y = 0; y < h; y++)
                        Buffer.MemoryCopy(p + y * stride, output + y * w, w * 4, w * 4);
            });
            Draw();
            uint[] original = (uint[])layer.Clone();
            foreach (string file in files)
            {
                var settings = new MediaSettings(Path.GetFullPath(file));
                var clock = Stopwatch.StartNew();
                using var media = new ThemeMedia(gpu, settings, 0, false);
                var hashes = new HashSet<int>();
                int frames = 0;
                long first = -1;
                while (clock.ElapsedMilliseconds < 15000)
                {
                    Application.DoEvents();
                    long now = clock.ElapsedMilliseconds;
                    if (first >= 0 && (!media.Moving ||
                        (now - first >= 3700 && frames > hashes.Count && hashes.Count > 3))) break;
                    if (!media.Advance(now)) { Thread.Sleep(3); continue; }
                    if (first < 0) first = now;
                    var fitMedia = MediaPlacement.Fit(fit, media.Width, media.Height, false);
                    renderer.SetMedia(media, scene, fitMedia);
                    Draw();
                    HashCode hash = new();
                    for (int y = 88; y < c.H - 140; y += 17)
                    for (int x = c.Sidebar + 30; x < c.Right - 50; x += 17)
                        hash.Add(layer[y * c.W + x]);
                    hashes.Add(hash.ToHashCode());
                    if (frames++ != 0) continue;
                    Require(!original.SequenceEqual(layer), "media never reached compositor");
                    CheckContrast(c, data, bits.Stride, layer, "GPU");
                    fixed (uint* fg = layer)
                    {
                        using var ink = new Bitmap(c.W, c.H, bits.Stride, page.PixelFormat, bits.Scan0);
                        using var copy = new Bitmap(ink);
                        using var film = new Bitmap(c.W, c.H, c.W * 4, page.PixelFormat, (IntPtr)fg);
                        using (var g = Graphics.FromImage(copy)) g.DrawImageUnscaled(film, 0, 0);
                        copy.Save(Path.Combine(dest, Path.GetFileName(file) + ".png"), ImageFormat.Png);
                    }
                    var inside = MediaPlacement.Fit(fit, media.Width, media.Height, true);
                    renderer.SetMedia(media, scene, inside);
                    Draw();
                    Require(inside.Image.Width <= inside.Page.X1 - inside.Page.X0 + .01f &&
                        inside.Image.Height <= inside.Page.Y1 - inside.Page.Y0 + .01f, "contain cropped media");
                    if (inside.Image.Top > inside.Page.Y0 + 8)
                        Require(layer[(inside.Page.Y0 + 4) * c.W + c.W / 2] == 0, "media escaped letterbox");
                }
                string ext = Path.GetExtension(file).ToLowerInvariant();
                bool animated = ext is ".mp4" or ".m4v" or ".webm" or ".gif";
                if (ext == ".webp")
                {
                    using var stream = File.OpenRead(file);
                    var header = new byte[21];
                    stream.ReadExactly(header);
                    animated = header.AsSpan(12, 4).SequenceEqual("VP8X"u8) && (header[20] & 2) != 0;
                }
                Console.WriteLine($"{ext}: first={first}ms frames={frames} unique={hashes.Count}");
                Require(first >= 0 && (animated ? hashes.Count > 3 && frames > hashes.Count : frames == 1),
                    "missing still, motion or loop");
                renderer.SetMedia(null, scene, default);
                Draw();
                Require(original.SequenceEqual(layer), "default was not restored");
            }
            Require(renderer.CalmBuildCount == 1, "movie frames rebuilt an unchanged reading field");
        }
        finally
        {
            global::Backdrop.Com.Release(ref texture);
            page.UnlockBits(bits);
        }
    }
}
