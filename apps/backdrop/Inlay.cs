using System.Drawing.Drawing2D;
using static Backdrop.Palette;

namespace Backdrop;

// A single static painting for the rail and composer. All ornament is
// clipped to native chrome and then keyed against each fresh frame.
static class Inlay
{
    public static void Paint(Graphics g, Layout fit, Image portrait, float sx, float sy)
    {
        var skin = fit.Skin;
        var colors = skin.Colors;
        var page = fit.Scene;
        var state = g.Save();
        g.ScaleTransform(sx, sy);
        float w = page.X0, h = page.Y1;
        if (skin.Shell >= 0)
        {
            if (page.Y0 >= 10)
            {
                var bar = new Rectangle(0, 0, page.X1, page.Y0);
                using var silk = new LinearGradientBrush(bar, Tone(colors.Base), Tone(colors.Shade), 0f);
                g.FillRectangle(silk, bar);
                using var rim = new Pen(Tone(colors.Line, 174), 2);
                g.DrawLine(rim, w, page.Y0 - 1, page.X1, page.Y0 - 1);
            }
            if (w >= 100)
            {
                var rail = g.Save();
                g.SetClip(new RectangleF(0, 0, w, h));
                using var enamel = new LinearGradientBrush(new RectangleF(0, 0, w, h),
                    Tone(colors.Base), Tone(colors.Shade), 84f);
                g.FillRectangle(enamel, 0, 0, w, h);
                float stroke = Math.Max(1, w / 245);
                using var edge = new Pen(Tone(colors.Line, 196), stroke * 1.5f);
                g.DrawLine(edge, w - stroke, 0, w - stroke, h);
                using var fine = new Pen(Tone(colors.Line, 100), stroke);
                using var bright = new Pen(Tone(colors.Line, 208), stroke * 1.3f);
                using var gem = new SolidBrush(Tone(colors.Jewel, 214));
                float y = Math.Max(h * .64f, h - w * .83f);
                if (fit.Portrait == TargetApp.Codex)
                    Orrery(g, w, y, fine, bright, gem);
                else if (fit.Portrait == TargetApp.Deepseek)
                    Waves(g, w, h, fine, bright, gem);
                else
                    Railway(g, w, h, fine, bright, gem);
                // The portrait moves to the navigation illustration only
                // when there is no safe gutter in the conversation.
                if (fit.Ambient)
                {
                    float ph = Math.Min(h * .405f, w * 1.54f) * Math.Min(1, fit.Zoom / 100f);
                    float pw = ph * portrait.Width / portrait.Height;
                    float foot = h * .925f;
                    using var ground = new SolidBrush(Tone(colors.Jewel, 84));
                    g.FillEllipse(ground, (w - pw) / 2, foot - ph * .045f, pw, ph * .064f);
                    g.DrawImage(portrait, (w - pw) / 2, foot - ph, pw, ph);
                }
                g.Restore(rail);
            }
        }
        if (!skin.Composer.IsEmpty)
        {
            Rect rect = skin.Composer;
            int hBox = rect.Y1 - rect.Y0, r = Math.Clamp(hBox / 5, 10, 32);
            var box = new Rectangle(rect.X0 + 3, rect.Y0 + 2, rect.X1 - rect.X0 - 6, hBox - 4);
            using var glass = new LinearGradientBrush(box, Tone(colors.Base), Tone(colors.Plate), 6f);
            using var line = new Pen(Tone(colors.Line, 210), Math.Max(1.6f, hBox * .017f));
            g.FillRoundedRectangle(glass, box, new Size(r,r));
            g.DrawRoundedRectangle(line, box, new Size(r,r));
            using var glint = new SolidBrush(Tone(colors.Line));
            Star(g, glint, box.Left + box.Width * .5f, box.Top + 1, r * .38f);
            Star(g, glint, box.Left + box.Width * .5f - r, box.Top + 1, r * .16f);
            Star(g, glint, box.Left + box.Width * .5f + r, box.Top + 1, r * .16f);
        }
        g.Restore(state);
    }

    static void Star(Graphics g, Brush b, float x, float y, float d)
    {
        float s = .21f * d;
        g.FillPolygon(b, new PointF[] { new(x,y-d), new(x+s,y-s), new(x+d,y), new(x+s,y+s),
            new(x,y+d), new(x-s,y+s), new(x-d,y), new(x-s,y-s) });
    }

    static void Orrery(Graphics g, float w, float y, Pen fine, Pen bright, Brush gem)
    {
        float x = w * .48f, r = w * .379f;
        foreach (float k in new[] { .35f, .48f, .83f, 1, 1.05f, 1.52f })
            g.DrawEllipse(k == 1 ? bright : fine, x-r*k, y-r*k, 2*r*k, 2*r*k);
        for (int i = 0; i < 60; ++i)
        {
            float angle = MathF.Tau * i / 60, u = MathF.Cos(angle) * r, v = MathF.Sin(angle) * r;
            float a = i%5 == 0 ? .86f : .95f;
            g.DrawLine(fine, x+u, y+v, x+u*a, y+v*a);
            if (i%15 == 0) Star(g, gem, x+u, y+v, .109f*r);
        }
        var state = g.Save();
        g.TranslateTransform(x, y);
        g.RotateTransform(-26);
        g.DrawEllipse(bright, -1.45f*r, -.265f*r, 2.9f*r, .53f*r);
        g.FillEllipse(gem, -.75f*r, .15f*r, .16f*r, .16f*r);
        Star(g, gem, 0, 0, .385f*r);
        g.Restore(state);
    }

    static void Waves(Graphics g, float w, float h, Pen fine, Pen bright, Brush gem)
    {
        for (int i = 0; i < 15; i++)
        {
            float y = h - w * (1.24f - i*.063f);
            g.DrawBezier(i%5 == 0 ? bright : fine, -w*.18f, y, .37f*w, y+w*.62f, .48f*w,
                y-w*(.47f-i*.027f), 1.2f*w, y-w*.09f);
        }
        for (int i = 0; i < 12; i++)
        {
            float r = (.013f + .006f*(i%5))*w, x = w*(.49f+.37f*MathF.Sin(i*2.6f)), y = h-w*(.7f+i*.096f);
            g.DrawEllipse(fine, x-r,y-r,2*r,2*r);
            g.FillEllipse(gem, x-.59f*r,y-.6f*r,.49f*r,.49f*r);
        }
    }

    static void Railway(Graphics g, float w, float h, Pen fine, Pen bright, Brush gem)
    {
        for (int i = 0; i < 5; i++)
        {
            float y = h - w*(.36f+.09f*i);
            g.DrawBezier(i == 3 ? bright : fine, -w*.1f, y, .63f*w, y-w*.12f, .72f*w,
                y-w*.38f, 1.14f*w, y-w*(1.04f+.053f*i));
        }
        for (int i = 0; i < 21; i++)
            Star(g, gem, w*(.51f+.42f*MathF.Cos(i*4.1f)), h-w*(.32f+i*.09f),
                w * (i%5 == 0 ? .073f : .017f));
    }
}
