using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

namespace Backdrop;

// Use the same painting as the opening. Moving, hiding or scaling the
// portrait never changes the camera or leaves bare paper behind it.
static class Scenery
{
    public static Bitmap Load(TargetApp role)
    {
        string key = $"Backdrop.{role.ToString().ToLowerInvariant()}.png";
        using var stream = typeof(Scenery).Assembly.GetManifestResourceStream(key);
        if (stream == null) return null;
        using var image = Image.FromStream(stream);
        return new Bitmap(image);
    }

    static double Smooth(double t)
    {
        t = Math.Clamp(t, 0, 1);
        return t * t * (3 - 2 * t);
    }

    public static void Paint(Graphics g, Bitmap art, ImageAttributes attrs, uint[] pixels,
        int sw, int sh, int w, int h, Layout fit)
    {
        // Round outwards. The compositor applies the exact chat outline,
        // including rounded corners and exclusions, at capture resolution.
        var area = fit.Scene;
        var bounds = Rectangle.FromLTRB(area.X0 * sw / w, area.Y0 * sh / h,
            (area.X1 * sw + w - 1) / w, (area.Y1 * sh + h - 1) / h);
        if (bounds.Width <= 0 || bounds.Height <= 0) return;

        // Equivalent to background-size: cover. Keep the eclipse, wave or
        // star in the frame on narrow panes and the floor on wide panes.
        float scale = Math.Max((float)bounds.Width / art.Width, (float)bounds.Height / art.Height);
        float width = bounds.Width / scale;
        float height = bounds.Height / scale;
        float focus = fit.Portrait switch
        {
            TargetApp.Codex => .611f,
            TargetApp.Antigravity => .558f,
            _ => .55f
        };
        g.DrawImage(art, bounds, (art.Width - width) * focus, (art.Height - height) * .78f,
            width, height, GraphicsUnit.Pixel, attrs);
        g.Flush(FlushIntention.Sync);

        // A broad, soft reading veil. Keep a continuous image between lines
        // even on the CPU path. Apply it once before painting the portrait.
        double margin = fit.Gutter * (double)sw / w;
        double feather = Math.Max(1, Math.Min(bounds.Width * .14, bounds.Height * .22));
        Span<double> veil = stackalloc double[bounds.Width];
        for (int x = 0; x < bounds.Width; x++)
        {
            double edge = Math.Min(x, bounds.Width - 1 - x);
            veil[x] = Smooth((edge - margin) / feather + .88);
        }
        for (int y = bounds.Top; y < bounds.Bottom; y++)
        {
            double v = (y - bounds.Top) / (double)bounds.Height;
            double strength = .22 + .08 * Smooth(v / .16) + .06 * Smooth((v - .78) / .12);
            int i = y * sw + bounds.Left;
            for (int x = 0; x < bounds.Width; x++, i++)
            {
                uint c = pixels[i];
                uint a = (uint)(256 * (1 - strength * veil[x]));
                pixels[i] = (((c & 0xff00ff) * a >> 8) & 0xff00ff) |
                    ((((c >> 8) & 0xff00ff) * a) & 0xff00ff00);
            }
        }
    }
}
