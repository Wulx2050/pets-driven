using System.Drawing.Imaging;
using Backdrop;

// No window, clipboard or system screenshot is involved. Compose onto an
// in-memory test page with the same detector, layout and CPU mask as the app.
static unsafe partial class Proof
{
    const int Width = 1080, Height = 676;
    const int Pitch = Width * 4;
    const int Dark = 0x191D26, Light = 0xFBFBFD;

    static void Require(bool ok, string message)
    {
        if (!ok) throw new InvalidOperationException(message);
    }

    static BackgroundKeys? Detect(byte* p) =>
        KeyDetector.Detect(p, Pitch, Width, Height, false, -1, TargetApp.Desktop);

    static void CheckEmpty()
    {
        var px = new uint[Width * Height];
        fixed (uint* p = px)
        {
            Require(Detect((byte*)p) == null, "empty");
            Array.Fill(px, 0xFFE1E6E9, 0, Width * 118);
            Require(Detect((byte*)p) == null, "a toolbar over transparent content");
            Array.Fill(px, 0xFF1E9CFA);
            Require(Detect((byte*)p) == null, "saturated color");
            var random = new Random(8);
            for (int i = 0; i < px.Length; i++) px[i] = 0xFF000000 | (uint)random.Next(0xffffff);
            Require(Detect((byte*)p) == null, "a textured surface");
        }
    }

    static void Draw(Bitmap image, bool dark, bool textOnRight)
    {
        int x = textOnRight ? 628 : 64;
        using var g = Graphics.FromImage(image);
        using var paper = new SolidBrush(Color.FromArgb((int)0xff << 24 | (dark ? Dark : Light)));
        using var bar = new SolidBrush(dark ? Color.FromArgb(40,45,60) : Color.FromArgb(230,234,242));
        using var darkInk = new SolidBrush(dark ? Color.White : Color.FromArgb(34,45,65));
        using var gray = new SolidBrush(dark ? Color.FromArgb(158,177,206) : Color.FromArgb(79,103,127));
        using var rule = new SolidBrush(dark ? Color.FromArgb(52,63,84) : Color.FromArgb(213,220,234));
        using var name = new Font("Microsoft YaHei UI", 13);
        using var display = new Font("Microsoft YaHei UI", 24, FontStyle.Bold);
        using var body = new Font("Microsoft YaHei UI", 15);
        g.FillRectangle(paper, 0, 0, Width, Height);
        g.FillRectangle(bar, 0, 0, Width, 60);
        g.FillRectangle(bar, 0, Height - 30, Width, 30);
        g.DrawString("星光笔记       /       观测手记", name, darkInk, 32, 17);
        g.DrawString("—       □       ×", name, gray, Width - 160, 17);
        g.DrawString("观星手记", display, darkInk, x, 134);
        g.DrawString("周六    ·    晴间多云", name, gray, x, 202);
        g.FillRectangle(rule, x, 250, 368, 1);
        string[] lines = ["今晚云层很薄。", "一颗星从窗外飞来，", "在掌心停了一会儿。", "再抬头时，月亮已经升起来了。"];
        for (int i = 0; i < lines.Length; i++)
            g.DrawString(lines[i], body, darkInk, x, 292 + 54 * i);
        g.DrawString("已保存", name, gray, 26, Height - 29);
    }

    static void Check(string assets, string dest, TargetApp role, bool dark, bool right, string forced = null)
    {
        string file = role.ToString().ToLowerInvariant();
        using var wallpaper = Wallpaper.Load(Path.Combine(assets, file + ".png"));
        using var page = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb);
        Draw(page, dark, right);
        var pixels = page.LockBits(new Rectangle(0,0,Width,Height), ImageLockMode.ReadOnly, page.PixelFormat);
        uint[] tint = new uint[Width * Height];
        int inkCount = 0, active = 0;
        string side;
        try
        {
            Require(pixels.Stride == Pitch, "test stride");
            byte* rows = (byte*)pixels.Scan0;
            var keys = Detect(rows) ?? throw new InvalidOperationException("document not recognized");
            Require(keys.Keys[0] == (dark ? Dark : Light), "incorrect document color");
            string choice = KeyDetector.OpenSide(rows, Pitch, Width, Height, keys, null);
            Require(choice == (right ? "left" : "right"), "picked the side with text");
            side = forced ?? choice;
            var fit = new Layout(role, side, 100, true).Arrange(rows, Pitch, Width, Height, keys);
            var scene = wallpaper.Prepare(Width, Height, fit, 0);
            var engine = new Compositor();
            engine.EnsureSize(Width, Height);
            engine.SetKeys(keys, 1);
            engine.SetWash(.68);
            engine.SetWallpaper(scene.Frames[0], scene.SmallWidth, scene.SmallHeight);
            var changed = engine.Analyze(rows, engine.Full);
            fixed (uint* layer = tint) engine.Compose(layer, changed);
            for (int i = 0; i < tint.Length; i++)
            {
                var c = (uint*)rows + i;
                int x = i % Width, y = i / Width;
                bool ink = Compositor.Dist(((byte*)c)[2], ((byte*)c)[1], *(byte*)c, keys.Keys[0]) >= 8;
                if (ink || !keys.Contains(x, y))
                {
                    Require(tint[i] == 0, "touched text or protected chrome");
                    if (ink && keys.Contains(x, y)) inkCount++;
                }
                if ((tint[i] >> 24) > 20) active++;
            }
            Require(active > 23000 && inkCount > 4000, "missing portrait or ink");
        }
        finally { page.UnlockBits(pixels); }
        fixed (uint* layer = tint)
        {
            using var image = new Bitmap(Width, Height, Pitch, PixelFormat.Format32bppPArgb, (IntPtr)layer);
            using var canvas = Graphics.FromImage(page);
            canvas.DrawImageUnscaled(image, 0, 0);
        }
        string label = $"{file}-{(dark ? "dark" : "light")}-{side}{(forced != null ? "-manual" : "")}";
        page.Save(Path.Combine(dest, label + ".png"), ImageFormat.Png);
        Console.WriteLine($"{label} • {inkCount} text pixels kept, {active} shaded");
    }
    [STAThread]
    static void Main(string[] args)
    {
        if (args.Length >= 4 && args[2] == "--media")
        {
            Directory.CreateDirectory(args[1]);
            CheckMedia(args[0], args[1], args[3..]);
            return;
        }
        if (args.Length != 2 && !(args.Length == 3 && args[2] == "--gpu"))
            throw new ArgumentException("portraits-path output-directory [--gpu | --media files...]");
        Directory.CreateDirectory(args[1]);
        CheckEmpty();
        using var gpu = args.Length == 3 ? new GpuDevice() : null;
        CheckConversations(args[0], args[1], gpu);
        foreach (var role in new[] { TargetApp.Codex, TargetApp.Antigravity, TargetApp.Deepseek })
        {
            Check(args[0], args[1], role, true, false);
            Check(args[0], args[1], role, false, true);
            // Deliberately put the illustration on top of the words. Every
            // foreground glyph must still pass through the mask unchanged.
            Check(args[0], args[1], role, true, false, "left");
        }
    }
}
