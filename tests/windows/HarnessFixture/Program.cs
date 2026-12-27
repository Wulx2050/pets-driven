using System.Runtime.InteropServices;
using System.Drawing.Imaging;
using System.Text.Json;

// A deterministic, content-free chat pane. Screenshots are limited to this
// fixture's own client rectangle and only taken while it is unobscured.
sealed class ChatFixture : Form
{
    [DllImport("user32.dll")] static extern bool SetWindowPos(nint hwnd, nint after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] static extern nint WindowFromPoint(Point p);
    bool light;
    Color Paper => light ? Color.FromArgb(251, 251, 253) : Color.FromArgb(23, 25, 31);
    Color Ink => light ? Color.FromArgb(32, 35, 43) : Color.FromArgb(236, 239, 248);
    public ChatFixture()
    {
        AutoScaleMode = AutoScaleMode.None;
        ClientSize = new Size(1200, 760);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.None;
        Text = "Pets Driven · Background test";
        DoubleBuffered = true;
        BackColor = Paper;
        Shown += (_, _) =>
        {
            RaisePane();
            Console.WriteLine(Handle.ToInt64());
            Console.Out.Flush();
            Task.Run(() =>
            {
                while (Console.ReadLine() is string command)
                {
                    if (command == "quit") break;
                    Invoke(() => HandleCommand(command));
                }
                BeginInvoke(Close);
            });
        };
    }
    void RaisePane()
    {
        SetWindowPos(Handle, -1, 0, 0, 0, 0, 0x13);
        SetWindowPos(Handle, -2, 0, 0, 0, 0, 0x13);
    }
    void HandleCommand(string command)
    {
        if (command == "minimize" || command == "restore")
        {
            WindowState = command == "minimize" ? FormWindowState.Minimized : FormWindowState.Normal;
            if (command == "restore") { RaisePane(); Invalidate(); Update(); }
            Console.WriteLine("ok");
        }
        else if (command == "light" || command == "dark")
        {
            RaisePane();
            light = command == "light"; BackColor = Paper; Invalidate(); Update();
            Console.WriteLine("ok");
        }
        else if (command.StartsWith("check "))
        {
            var pt = PointToScreen(Point.Empty);
            int w = ClientSize.Width, h = ClientSize.Height;
            bool clickable = WindowFromPoint(PointToScreen(new Point(928, 412))) == Handle;
            bool front = true;
            for (int y = 8; y < h; y += 48) for (int x = 8; x < w; x += 48)
                if (WindowFromPoint(PointToScreen(new Point(x, y))) != Handle) front = false;
            if (!front || !clickable)
            {
                Console.WriteLine(JsonSerializer.Serialize(new { front, clickable }));
            }
            else
            {
                using var bmp = new Bitmap(w, h);
                using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(pt, Point.Empty, new Size(w, h));
                int diff = 0, near = 0, far = 0;
                for (int y = 70; y < 690; y += 3) for (int x = 680; x < 1150; x += 3)
                {
                    Color c = bmp.GetPixel(x, y);
                    if (Math.Abs(c.B - Paper.B) + Math.Abs(c.G - Paper.G) + Math.Abs(c.R - Paper.R) > 12) diff++;
                    if (x < 720) near++; else far++;
                }
                int flat = bmp.GetPixel(390, 394).ToArgb() & 0xffffff;
                int ink = bmp.GetPixel(832, 379).ToArgb() & 0xffffff;
                var name = Path.GetFileName(command[6..]);
                var output = Path.Combine(AppContext.BaseDirectory, name + ".png");
                if (flat == (Paper.ToArgb() & 0xffffff) && ink == (Ink.ToArgb() & 0xffffff))
                    bmp.Save(output, ImageFormat.Png);
                Console.WriteLine(JsonSerializer.Serialize(new { front = true, clickable, diff, ink, flat, original = Paper.ToArgb() & 0xffffff, expected = Ink.ToArgb() & 0xffffff, total = near + far }));
            }
        }
        Console.Out.Flush();
    }
    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.Clear(Paper);
        using var dark = new SolidBrush(light ? Color.FromArgb(239, 241, 246) : Color.FromArgb(32, 35, 45));
        using var ink = new SolidBrush(Ink);
        using var muted = new SolidBrush(light ? Color.FromArgb(93, 105, 137) : Color.FromArgb(159, 175, 201));
        using var heading = new Font("Microsoft YaHei UI", 17, FontStyle.Bold, GraphicsUnit.Pixel);
        using var large = new Font("Microsoft YaHei UI", 26, FontStyle.Bold, GraphicsUnit.Pixel);
        using var text = new Font("Microsoft YaHei UI", 17, GraphicsUnit.Pixel);
        g.FillRectangle(dark, 0, 0, 224, Height);
        g.DrawString("桌宠共居", heading, ink, 24, 30);
        g.DrawString("会话预览", text, muted, 24, 99);
        g.DrawString("背景合成测试", text, ink, 24, 150);
        g.DrawString("对话窗口", heading, ink, 260, 30);
        g.DrawString("今天一起做点什么？", large, ink, 274, 158);
        g.FillRectangle(ink, 278, 235, 11, 11);
        g.DrawString("先看看这份任务清单。", text, ink, 302, 227);
        g.DrawString("检查角色、窗口与会话的对应关系。", text, muted, 274, 281);
        g.DrawString("滚动时试试文字能否保持清晰。", text, muted, 274, 322);
        g.FillRectangle(ink, 827, 374, 11, 11);
        g.DrawString("这行文字位于立绘上方。", text, ink, 845, 365);
        g.FillRectangle(dark, 278, 585, 650, 106);
        g.DrawString("输入消息", text, muted, 299, 605);
    }
}

static class Program
{
    [STAThread]
    static void Main()
    {
        if (Environment.GetEnvironmentVariable("PETS_DRIVEN_PARK") == "1"
            && Environment.GetEnvironmentVariable("PETS_DRIVEN_READ_LINK") is string path)
        {
            if (!File.Exists(path) || !path.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase))
                return;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
            var link = shell.CreateShortcut(path);
            Console.OutputEncoding = new System.Text.UTF8Encoding(false);
            Console.WriteLine(JsonSerializer.Serialize(new
            {
                TargetPath = (string)link.TargetPath,
                WorkingDirectory = (string)link.WorkingDirectory,
                IconLocation = (string)link.IconLocation,
                Arguments = (string)link.Arguments,
            }));
            return;
        }
        // Confirm a real process launch without creating any window.
        if (Environment.GetEnvironmentVariable("PETS_DRIVEN_PARK") == "1"
            && Guid.TryParseExact(Environment.GetEnvironmentVariable("PETS_DRIVEN_LAUNCH_PROBE"), "N", out var key))
        {
            var dest = Path.Combine(AppContext.BaseDirectory, $"probe-{key:N}.txt");
            using var file = new FileStream(dest, FileMode.CreateNew, FileAccess.Write);
            using var writer = new StreamWriter(file);
            writer.Write(Environment.GetCommandLineArgs().Length == 1 ? "ok" : "unexpected arguments");
            return;
        }
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        if (Environment.GetEnvironmentVariable("PETS_DRIVEN_PARK") == "1") Parked.Run();
        else Application.Run(new ChatFixture());
    }
}
