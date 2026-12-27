using System.Runtime.InteropServices;

// A real top-level Win32 window with no shell or agent protocol. Move it
// outside all displays BEFORE setting WS_VISIBLE. Never activate it,
// change the foreground application, sample the display or open a dialog.
static class Parked
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr CreateWindowExW(uint exStyle, string name, string title, uint style,
        int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int height, uint flags);
    [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr h, IntPtr screen, ref Point at, ref Size size,
        IntPtr source, ref Point from, uint key, ref uint blend, uint flags);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);

    static void Paint(IntPtr h, int x, int y, string scene)
    {
        bool light = scene != "dark";
        using var bitmap = new Bitmap(960, 580);
        using var canvas = Graphics.FromImage(bitmap);
        using var paper = new SolidBrush(light ? Color.FromArgb(251, 251, 253) : Color.FromArgb(25, 29, 38));
        canvas.FillRectangle(paper, 0, 0, 960, 580);
        using var toolbar = new SolidBrush(light ? Color.FromArgb(225, 230, 233) : Color.FromArgb(41, 47, 61));
        using var text = new SolidBrush(light ? Color.FromArgb(26, 34, 58) : Color.FromArgb(231, 242, 255));
        using var font = new Font("Segoe UI", 18);
        canvas.FillRectangle(toolbar, 0, 0, 960, 60);
        canvas.DrawString("Paper · document", font, text, 24, 14);
        canvas.DrawString("Moonlight at the observatory", font, text, 43, 120);
        for (int i = 0; i < 11; i++) canvas.FillRectangle(text, 43, 185 + i * 27, 288 + i % 3 * 27, 5);
        if (scene.StartsWith("chat-"))
        {
            // Anonymous conversation, empty route, right-hand panel, image
            // viewer and return, all on the same HWND and at the same size.
            canvas.Clear(Color.White);
            canvas.FillRectangle(Brushes.WhiteSmoke, 0, 0, 181, 580);
            if (scene != "chat-empty")
            {
                canvas.FillRectangle(Brushes.WhiteSmoke, 181, 0, 779, 38);
                canvas.DrawString(scene == "chat-a" ? "A" : "B", font, text, 270, 150);
                canvas.FillRectangle(Brushes.LightSteelBlue, 286, 199, 156, 92);
                canvas.FillRectangle(Brushes.WhiteSmoke, 263, 474, 519, 85);
            }
            if (scene == "chat-split")
                canvas.FillRectangle(toolbar, 648, 0, 312, 580);
            if (scene is "chat-photo" or "chat-dim" or "chat-dialog")
            {
                using var veil = new SolidBrush(Color.FromArgb(scene == "chat-dim" ? 44 : 116, Color.Black));
                canvas.FillRectangle(veil, 0, 0, 960, 580);
                canvas.FillRectangle(Brushes.White, 92, 135, 776, 310);
                if (scene != "chat-dialog") canvas.FillEllipse(Brushes.CornflowerBlue, 360, 174, 219, 219);
            }
            if (scene == "chat-media") canvas.Clear(Color.Black);
        }
        // Submit the whole surface even when Windows clips WM_PAINT to a
        // small tile at the edge of the display.
        var picture = bitmap.GetHbitmap();
        var dc = CreateCompatibleDC(0);
        var old = SelectObject(dc, picture);
        var at = new Point(x, y);
        var from = Point.Empty;
        var size = bitmap.Size;
        uint blend = 0x01ff0000;
        try
        {
            if (!UpdateLayeredWindow(h, 0, ref at, ref size, dc, ref from, 0, ref blend, 2))
                throw new InvalidOperationException("Could not draw the test document");
        }
        finally { SelectObject(dc, old); DeleteObject(picture); DeleteDC(dc); }
    }

    public static void Run()
    {
        var right = GetSystemMetrics(76) + GetSystemMetrics(78); // virtual origin and width
        int x = right + 1200 + Environment.ProcessId % 3 * 1050, y = 100;
        if (x <= right || x > 30000) throw new InvalidOperationException("No safe offscreen area");
        var h = CreateWindowExW(0x80000, "STATIC", "Private test document", 0x80000000,
            x, y, 960, 580, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (h == IntPtr.Zero) throw new InvalidOperationException("CreateWindow failed");
        try
        {
            Paint(h, x, y, "dark");
            if (!SetWindowPos(h, 1, x, y, 960, 580, 0x10 | 0x40)) throw new InvalidOperationException("SetWindowPos failed");
            Console.WriteLine(h.ToInt64());
            Console.Out.Flush();
            var input = Task.Run(Console.ReadLine);
            while (true)
            {
                Application.DoEvents();
                if (input.IsCompleted)
                {
                    string line = input.Result;
                    if (line == null || line == "quit") break;
                    Paint(h, x, y, line);
                    Console.WriteLine("ok");
                    Console.Out.Flush();
                    input = Task.Run(Console.ReadLine);
                }
                Thread.Sleep(12);
            }
        }
        finally
        {
            DestroyWindow(h);
        }
    }
}
