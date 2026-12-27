using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using Backdrop;

// An anonymized, in-memory conversation. Dimensions match the observed
// desktop, including the sidebar, centered transcript, input and idle pet.
static unsafe partial class Proof
{
    sealed record Chat(string Name, int W = 1707, int H = 1019, int Sidebar = 260,
        int Dock = 0, bool Night = false, TargetApp Role = TargetApp.Codex, string Side = "auto",
        int Opacity = 30, int Column = 738, int Zoom = 100, bool SharedPaper = false, bool Themed = false)
    {
        public int Right => W - Dock;
        public int Margin => Math.Max(26, (Right - Sidebar - Column) / 2);
        public int Start => Sidebar + Margin;
        public int End => Right - Margin;
        public string Title => Role switch
        {
            TargetApp.Deepseek => "DeepSeek Harness",
            TargetApp.Antigravity => "Antigravity",
            _ => "Codex"
        };
    }

    static Bitmap ChatPage(Chat c)
    {
        var image = new Bitmap(c.W, c.H, PixelFormat.Format32bppPArgb);
        using var g = Graphics.FromImage(image);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
        using var body = new Font("Microsoft YaHei UI", 15, GraphicsUnit.Pixel);
        using var bold = new Font("Microsoft YaHei UI", 16, FontStyle.Bold, GraphicsUnit.Pixel);
        using var small = new Font("Microsoft YaHei UI", 13, GraphicsUnit.Pixel);
        using var code = new Font("Consolas", 15, GraphicsUnit.Pixel);
        Color Tone(int light, int dark) => Color.FromArgb((c.Night ? dark : light) | (255 << 24));
        using var paper = new SolidBrush(Tone(0xffffff, 0x202123));
        using var ink = new SolidBrush(Tone(0x252830, 0xe6e7eb));
        using var muted = new SolidBrush(Tone(0x666b72, 0xadb3bd));
        using var soft = new SolidBrush(Tone(0xf6f7f9, 0x2b2d32));
        using var selected = new SolidBrush(Tone(0xe4e7ee, 0x31343c));
        using var bubble = new SolidBrush(Tone(0xe8f2fc, 0x283f5c));
        using var line = new Pen(Tone(0xe3e5e9, 0x404247));
        void Panel(Brush fill, int x, int y, int w, int h, bool edge = false)
        {
            var box = new Rectangle(x, y, w, h);
            var corner = new Size(16, 16);
            g.FillRoundedRectangle(fill, box, corner);
            if (edge) g.DrawRoundedRectangle(line, box, corner);
        }
        g.Clear(Tone(0xf8f8fc, 0x18191c));
        if (c.Sidebar != 0)
        {
            g.DrawString(c.Title + "  ⌄", bold, ink, 17, 47);
            g.DrawString("＋  新聊天", body, ink, 20, 99);
            g.DrawString("    资料空间", body, ink, 20, 137);
            g.DrawString("    插件", body, ink, 20, 175);
            g.DrawString("项目", small, muted, 19, 235);
            g.DrawString("星图计划", body, ink, 19, 274);
            Panel(selected, 13, 305, c.Sidebar - 26, 37);
            g.DrawString("观测记录", body, ink, 37, 312);
            g.DrawString("标注星座", body, muted, 37, 357);
            g.DrawString("观测地点", body, muted, 37, 400);
        }
        g.FillRectangle(paper, c.Sidebar, 35, c.Right - c.Sidebar, c.H - 35);
        if (c.SharedPaper)
        {
            g.FillRectangle(paper, c.Right, 35, c.Dock, c.H - 35);
            using var rule = new SolidBrush(Tone(0xededed, 0x38393b));
            g.FillRectangle(rule, c.Right, 35, 1, c.H - 35);
        }
        g.DrawString("文件     编辑     视图     帮助", small, muted, 109, 8);
        g.DrawString("观测记录  ⌄", bold, ink, c.Sidebar + 24, 49);
        if (c.Dock != 0) g.DrawString("更改预览", bold, ink, c.Right + 24, 49);
        int left = c.Start, right = c.End;
        Panel(bubble, right - 292, 126, 292, 55);
        g.DrawString("可以帮我把今晚的观测记录排好版吗？", body, ink, right - 276, 142);
        g.DrawString("先按时间排列，再给每个观测点加上方向。", body, ink, left, 232);
        g.DrawString("观测手记", bold, ink, left, 298);
        g.DrawString("时间                 方位                    记录", body, muted, left, 354);
        g.DrawLine(line, left, 390, right, 390);
        g.DrawString("20:15              东南                    云层散开，月亮升起。", body, ink, left, 414);
        g.DrawString("21:30              正东                    第一颗亮星出现。", body, ink, left, 460);
        g.DrawString("可以这样按时间排序。", body, ink, left, 536);
        Panel(soft, left, 579, right - left, 128);
        g.DrawString("TypeScript", small, muted, left + 20, 597);
        g.DrawString("const ordered = observations.toSorted(", code, ink, left + 20, 637);
        g.DrawString("  (a, b) => a.time - b.time);", code, ink, left + 20, 664);
        Panel(paper, left, c.H - 116, right - left, 100, true);
        g.DrawString($"与 {c.Title} 一起工作", body, muted, left + 18, c.H - 98);
        g.DrawString("＋     默认权限", small, muted, left + 18, c.H - 51);
        if (c.Themed)
        {
            // Codex's 12 px context meter has a very faint unfilled track.
            // Only the test host draws a meter. The overlay must leave the real one alone.
            var color = Tone(0x757678, 0xadb3bd);
            using var track = new Pen(Color.FromArgb(41, color), 2);
            using var progress = new Pen(color, 2);
            g.DrawEllipse(track, right - 126, c.H - 50, 10, 10);
            g.DrawArc(progress, right - 126, c.H - 50, 10, 10, -90, 126);
            using var detail = new SolidBrush(color);
            g.DrawString("已完成  ·  12 秒", small, detail, left, 191);
        }
        g.FillEllipse(ink, right - 52, c.H - 62, 33, 33);
        g.DrawString("↑", bold, paper, right - 46, c.H - 58);
        return image;
    }

    static void CheckFit(Chat c, Layout fit, Rectangle figure, BackgroundKeys keys)
    {
        var page = Layout.Page(keys);
        if (c.Themed)
        {
            var skin = fit.Skin;
            Require(skin.Enabled && skin.Dark == c.Night, $"{c.Name}: missing theme");
            Require(skin.Shell >= 0 && skin.Selected >= 0 && skin.Block >= 0 && skin.Message >= 0,
                $"{c.Name}: missing surface keys {skin}");
            Require(!skin.Composer.IsEmpty && Math.Abs(skin.Composer.X0 - c.Start) < 16 &&
                Math.Abs(skin.Composer.Y0 - (c.H - 116)) < 6, $"{c.Name}: incorrect composer {skin.Composer}");
        }
        if (c.SharedPaper) Require(page.X1 == c.Right, "missed same-color preview divider");
        Require(fit.Scene == page, $"{c.Name}: landscape does not fill the chat panel");
        Require(fit.Ambient == (c.Side == "auto" && c.Margin < 110), $"{c.Name}: unexpected room");
        if (fit.Ambient) return;
        Require(figure.Left >= Math.Max(c.Sidebar, page.X0) && figure.Right <= Math.Min(c.Right, page.X1)
            && figure.Top > page.Y0 && figure.Bottom <= c.H - 116, $"{c.Name}: cropped silhouette");
        Require(Math.Abs(figure.Height - figure.Width * (c.Role == TargetApp.Deepseek ? 1.778 : 1.792)) < 2,
            $"{c.Name}: distorted portrait");
        if (c.Side == "auto")
        {
            Require(fit.Position == "left" && figure.Right < c.Start ||
                fit.Position == "right" && figure.Left > c.End, $"{c.Name}: overlaps transcript");
        }
        else Require(fit.Position == c.Side, $"{c.Name}: ignored manual placement");
        if (c.Name == "conversation")
            Require(fit.Position == "left" && figure.Height >= 500, "lost the left full-length pose");
        if (c.Side == "right" && c.Margin > 210)
            Require(figure.Bottom < c.H - 216, "overlapping desktop companion");
    }

    static void CheckPixels(Chat c, byte* rows, int pitch, BackgroundKeys keys, uint[] layer)
    {
        // Check the actual surface, including the blank space between lines.
        // The panel can be narrower than the portrait and still needs its sky.
        var page = Layout.Page(keys);
        int paper = 0, filled = 0;
        for (int y = 0; y < c.H; y++)
        for (int x = 0; x < c.W; x++)
        {
            uint shade = layer[y * c.W + x];
            byte* p = rows + (long)y * pitch + x * 4;
            int d = Compositor.Dist(p[2], p[1], p[0], keys.Keys[0]);
            if (c.Themed && x < c.Right)
            {
                int source = (p[2] << 16) | (p[1] << 8) | p[0];
                bool chrome = x < page.X0 || y < page.Y0;
                bool control = c.Night
                    ? source is 0x31343c or 0x2b2d32 or 0x283f5c
                    : source is 0xe4e7ee or 0xf6f7f9 or 0xe8f2fc;
                if (control || (chrome && Compositor.Dist(p[2], p[1], p[0], c.Night ? 0x18191c : 0xf8f8fc) <= 7))
                    continue;
            }
            if (x < c.Sidebar || x >= c.Right || !keys.Contains(x, y) || d >= 12)
            {
                if (shade != 0)
                    throw new InvalidOperationException($"{c.Name}: painted over chrome or ink at {x},{y}");
            }
            else if (d == 0)
            {
                paper++;
                if ((shade >> 24) != 0) filled++;
            }
        }
        Require(paper > 0 && filled >= paper * .995, $"{c.Name}: only {filled}/{paper} paper pixels covered");
        if (c.Themed)
        {
            uint Pixel(int x, int y) => layer[y * c.W + x];
            Require(Pixel(24, 108) != 0 || Pixel(24, 82) != 0, "missing navigation");
            Require(Pixel(43, 318) != 0 || Pixel(26, 320) != 0, "missing active row");
            Require(Pixel(c.Start + 140, 620) != 0 && Pixel(c.End - 75, 138) != 0, "plain code or message");
            Require(Pixel(c.Start + 140, 620) != Pixel(c.End - 75, 138), "every surface has the same tint");
        }
        // Sample across unobstructed strips near the top, between paragraphs
        // and below the code. Reject a flat tint or a side-only illustration.
        foreach (int y in new[] { 92, 513, c.H - 137 })
        {
            var colors = new HashSet<uint>();
            for (int x = page.X0 + 9; x < page.X1 - 9; x += 7)
            {
                uint shade = layer[y * c.W + x];
                Require((shade >> 24) > 2, $"{c.Name}: gap in landscape at {x},{y}");
                colors.Add(shade & 0xffffff);
            }
            Require(colors.Count > 16, $"{c.Name}: missing details at y={y}");
        }
    }

    static void ComposeGpu(GpuDevice gpu, Chat c, byte* rows, int pitch, BackgroundKeys keys,
        PreparedWallpaper scene, uint[] layer)
    {
        using var renderer = new GpuRenderer(gpu, offscreen: true);
        IntPtr texture = gpu.CreateTexture(c.W, c.H, GpuDevice.UsageDefault, GpuDevice.BindShaderResource);
        try
        {
            gpu.Upload(texture, rows, pitch);
            renderer.SetCapture(texture, c.W, c.H);
            Require(!renderer.Probe(keys).Active, $"{c.Name} normal page masked");
            renderer.SetKeys(keys, c.Role == TargetApp.Antigravity ? 3 : 1);
            renderer.SetWash(1 - c.Opacity / 100.0);
            renderer.SetCalm(InkField.Strength);
            renderer.SetWallpaper(scene.Frames[0], scene.SmallWidth, scene.SmallHeight, scene.Fit.Skin);
            renderer.RenderOffscreen(1, false, (pixels, stride, w, h) =>
            {
                Require(w == c.W && h == c.H, "wrong GPU size");
                fixed (uint* dest = layer)
                    for (int y = 0; y < h; y++)
                        Buffer.MemoryCopy(pixels + y * stride, dest + y * w, w * 4, w * 4);
            });
        }
        finally { global::Backdrop.Com.Release(ref texture); }
    }

    static void CheckLightbox()
    {
        using var frame = ChatPage(new Chat("viewer"));
        using (var g = Graphics.FromImage(frame))
        {
            using var overlay = new SolidBrush(Color.FromArgb(209, 223, 222, 221));
            using var sheet = new SolidBrush(Color.FromArgb(252, 249, 248));
            g.FillRectangle(overlay, 0, 0, frame.Width, frame.Height);
            g.FillRoundedRectangle(sheet, new Rectangle(72, 267, 1562, 488), new Size(16, 16));
            g.FillEllipse(Brushes.LightBlue, 196, 310, 231, 313);
            g.FillEllipse(Brushes.LightBlue, 780, 320, 245, 340);
            g.FillEllipse(Brushes.LightBlue, 1320, 300, 160, 320);
        }
        int w = frame.Width, h = frame.Height;
        var pixels = frame.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, frame.PixelFormat);
        try
        {
            byte* rows = (byte*)pixels.Scan0;
            foreach (int key in new[] { -1, 0xffffff, 0xfcf9f8 })
            {
                var found = KeyDetector.Detect(rows, pixels.Stride, w, h, false, key);
                Require(found == null || KeyDetector.Classify(rows, pixels.Stride, w, h, found.Value, key)
                    != FrameKind.Page, $"decorated a floating preview: {found}");
            }
        }
        finally { frame.UnlockBits(pixels); }
    }

    static void CheckReadingField()
    {
        // A caret can change a single edge pixel. Erasing a whole line must
        // also clear its surrounding contrast falloff, even on odd dimensions.
        const int w = 351, h = 159;
        var pixels = new uint[w * h];
        Array.Fill(pixels, 0xffffffffu);
        var field = new InkField();
        var full = new Rect(0, 0, w, h);
        fixed (uint* p = pixels)
        {
            field.Update((byte*)p, w, h, full, InkField.Strength);
            foreach (var edit in new[] { new Rect(68, 34, 147, 59), new Rect(w - 9, h - 8, w, h), new Rect(0, 0, 8, 8) })
            {
                foreach (var color in new[] { 0xff121212u, 0xffffffffu })
                {
                    for (int y = edit.Y0; y < edit.Y1; y++)
                    for (int x = edit.X0; x < edit.X1; x += 3) p[y * w + x] = color;
                    var dirty = field.Update((byte*)p, w, h, edit, InkField.Strength);
                    var reference = new InkField();
                    reference.Update((byte*)p, w, h, full, InkField.Strength);
                    for (int y = 0; y < h; y++)
                    for (int x = 0; x < w; x++)
                    {
                        int v = field.Paper(x, y);
                        Require(v == reference.Paper(x, y), "stale CPU reading field");
                        if (x < dirty.X0 || x >= dirty.X1 || y < dirty.Y0 || y >= dirty.Y1 || color == 0xffffffffu)
                            Require(v == 256, "adjusted empty paper");
                    }
                    if (edit.X0 == 68 && color != 0xffffffffu)
                        Require(field.Paper(98, 45) < 177, "letter contrast not protected");
                }
            }
        }
    }

    static void CheckConversations(string assets, string dest, GpuDevice gpu)
    {
        CheckReadingField();
        CheckLightbox();
        CheckReturn(assets, dest, gpu);
        Chat[] chats = [
            new("canvas", 2560, 1528, 390, Column: 1107, Themed: true, Opacity: 78),
            new("canvas-split", 2560, 1528, 390, Dock: 1164, Column: 1107, SharedPaper: true, Themed: true, Opacity: 78),
            new("canvas-dark", 2560, 1528, 390, Column: 1107, Themed: true, Night: true, Opacity: 78),
            new("theme", Themed: true, Opacity: 78),
            new("theme-night", Themed: true, Night: true, Opacity: 78),
            new("theme-shared", 2560, 1528, 390, Dock: 1164, Column: 1107, SharedPaper: true, Themed: true),
            new("theme-deep", Themed: true, Night: true, Opacity: 78, Role: TargetApp.Deepseek),
            new("theme-cat", Themed: true, Opacity: 78, Role: TargetApp.Antigravity),
            new("theme-auto", Themed: true),
            new("theme-dock", Themed: true, Dock: 516, SharedPaper: true, Opacity: 78),
            new("theme-max", Themed: true, Opacity: 90, Night: true),
            new("conversation"), new("observed-left", Side: "left"),
            new("night", Night: true), new("right", Side: "right"),
            new("smaller", 1366, 860), new("with-dock", Dock: 516),
            new("shared", 2560, 1528, 390, Dock: 1164, Column: 1107, SharedPaper: true),
            new("shared-night", Dock: 516, Night: true, SharedPaper: true),
            new("more-ink", Opacity: 50), new("night-ink", Night: true, Opacity: 50),
            new("day-full", Opacity: 65), new("night-full", Night: true, Opacity: 65),
            new("closed-sidebar", Sidebar: 0), new("compact", 1050, 892, 238),
            new("deep", Role: TargetApp.Deepseek, Night: true, Opacity: 46),
            new("cat", Role: TargetApp.Antigravity, Opacity: 46),
            new("scaled", 2560, 1528, 390, Column: 1107),
            new("manual-small", 1050, 892, 238, Side: "left", Zoom: 55),
            new("manual-center", Side: "center", Zoom: 135),
            new("large", Side: "right", Zoom: 135),
            new("small", Side: "left", Zoom: 55)];
        foreach (var c in chats)
        {
            using var page = ChatPage(c);
            var path = Path.Combine(assets, c.Role.ToString().ToLowerInvariant() + ".png");
            using var wp = Wallpaper.Load(path);
            using var original = Image.FromFile(path);
            var bits = page.LockBits(new Rectangle(0, 0, c.W, c.H), ImageLockMode.ReadOnly, page.PixelFormat);
            var layer = new uint[c.W * c.H];
            Rectangle figure;
            try
            {
                byte* rows = (byte*)bits.Scan0;
                var keys = KeyDetector.Detect(rows, bits.Stride, c.W, c.H, false, -1, c.Role)
                    ?? throw new InvalidOperationException("Missing conversation");
                Require(KeyDetector.Classify(rows, bits.Stride, c.W, c.H, keys, -1, c.Role) == FrameKind.Page,
                    $"ignored the real conversation in {c.Name}");
                Require(!PreviewMask.Inspect(rows, bits.Stride, c.W, c.H, keys).Active, $"covered {c.Name}");
                var fit = new Layout(c.Role, c.Side, c.Zoom, false, Themed: c.Themed)
                    .Arrange(rows, bits.Stride, c.W, c.H, keys);
                var scene = wp.Prepare(c.W, c.H, fit, 0);
                Require(scene.SmallWidth == c.W && scene.SmallHeight == c.H,
                    $"{c.Name}: dropped wallpaper resolution on a high-DPI display");
                figure = fit.Figure(c.W, c.H, c.W, c.H, original.Width, original.Height);
                CheckFit(c, fit, figure, keys);
                Console.WriteLine($"{c.Name} • {keys} • {fit.Position} • {figure} • ambient {fit.Ambient}");
                var engine = new Compositor { Calm = InkField.Strength };
                engine.EnsureSize(c.W, c.H);
                engine.SetKeys(keys, c.Role == TargetApp.Antigravity ? 3 : 1);
                engine.SetWash(1 - c.Opacity / 100.0);
                engine.SetWallpaper(scene.Frames[0], scene.SmallWidth, scene.SmallHeight, fit.Skin);
                var changed = engine.Analyze(rows, engine.Full);
                fixed (uint* p = layer) engine.Compose(p, changed);
                CheckPixels(c, rows, bits.Stride, keys, layer);
                if (c.Themed) CheckContrast(c, rows, bits.Stride, layer, "CPU", scene.Frames[0]);
                if (gpu != null)
                {
                    ComposeGpu(gpu, c, rows, bits.Stride, keys, scene, layer);
                    CheckPixels(c, rows, bits.Stride, keys, layer);
                    if (c.Themed) CheckContrast(c, rows, bits.Stride, layer, "GPU", scene.Frames[0]);
                }
            }
            finally { page.UnlockBits(bits); }
            fixed (uint* p = layer)
            {
                using var image = new Bitmap(c.W, c.H, c.W * 4, PixelFormat.Format32bppPArgb, (IntPtr)p);
                using var g = Graphics.FromImage(page);
                g.DrawImageUnscaled(image, 0, 0);
                if (c.Name == "theme")
                {
                    // An empty desktop for testing the live pet and its return from a scene.
                    g.Flush();
                    page.Save(Path.Combine(dest, "theme-stage.png"), ImageFormat.Png);
                }
                if (c.Margin > 210 || c.Dock > 210)
                    g.DrawImage(original, new Rectangle(c.W - 185, c.H - 216, 104, 186));
            }
            page.Save(Path.Combine(dest, c.Name + ".png"), ImageFormat.Png);
        }
    }
}
