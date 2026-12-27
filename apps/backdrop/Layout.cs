namespace Backdrop;

// Area fits the portrait. Scene is the entire chat surface, even if no
// portrait fits. Both rectangles use capture pixels, not texture pixels.
readonly record struct Layout(TargetApp Portrait, string Position, int Zoom, bool Ordinary,
    Rect Area = default, bool Ambient = false, Rect Scene = default, int Gutter = 0,
    bool Themed = false, Surfaces Skin = default)
{
    public static Rect Page(BackgroundKeys keys)
    {
        var page = keys.Keyed;
        if (!keys.Pane.IsEmpty && keys.Pane.X0 > page.X0 && keys.Pane.X0 < page.X1)
            page = page with { X1 = keys.Pane.X0 };
        return page;
    }

    // Measure uninterrupted paper from each side, rather than averaging
    // a strip which may include a toolbar, the transcript or a split view.
    public unsafe Layout Arrange(byte* rows, int pitch, int w, int h, BackgroundKeys keys,
        Layout? previous = null)
    {
        var page = Page(keys);
        if (page.IsEmpty || page.X0 < 0 || page.Y0 < 0 || page.X1 > w || page.Y1 > h)
            return this with { Ambient = true };
        int width = page.X1 - page.X0, height = page.Y1 - page.Y0;
        bool automatic = Position == "auto";
        if (Ordinary)
        {
            string anchor = automatic
                ? KeyDetector.OpenSide(rows, pitch, w, h, keys, previous?.Position) : Position;
            return this with { Position = anchor, Area = page };
        }

        // Skip the title, scroll thumb and composer. The default desktop pet
        // also has a place below the right-hand portrait.
        int top = page.Y0 + height / 10;
        int bottom = page.Y1 - height * 15 / 100;
        int inset = Math.Max(2, Math.Min(width, height) / 60);
        int limit = Math.Min(width / 4, height * 45 / 100);
        int minimum = Math.Clamp(height / 7, 96, 224);
        int left = Margin(rows, pitch, keys.Keys[0], page.X0, 1, top, bottom, inset, limit);
        int right = Margin(rows, pitch, keys.Keys[0], page.X1 - 1, -1, top, bottom, inset, limit);
        var full = this with
        {
            Scene = page, Gutter = Math.Min(left, right),
            Skin = Themed ? Surfaces.Measure(rows, pitch, keys, Portrait) : default
        };
        if (Position == "center")
            return full with { Area = new Rect(page.X0, top, page.X1, bottom) };
        string side = Position;
        if (automatic)
        {
            // Prefer the side opposite the pet. Hold the choice while scrolling
            // unless the other side offers materially more room.
            side = previous?.Position is "right" ? "right" : "left";
            int bias = Math.Max(inset, limit / 8);
            if (left < minimum && right >= minimum || right > left + bias) side = "right";
            if (right < minimum && left >= minimum || left > right + bias) side = "left";
        }
        int available = side == "left" ? left : right;
        bool room = available >= minimum;
        // An explicit alignment keeps a full silhouette even on a narrow screen.
        if (!room)
            available = Math.Min(width / 2, height * 44 / 100);
        if (side == "right") bottom = page.Y1 - height / 4;
        int outer = side == "left" ? page.X0 : page.X1 - available;
        var area = new Rect(outer + inset, top, outer + available - inset, bottom);
        return full with { Position = side, Area = area, Ambient = (automatic && !room) || area.IsEmpty };
    }

    static unsafe int Margin(byte* rows, int pitch, int key, int edge, int direction,
        int top, int bottom, int inset, int limit)
    {
        // Ignore a couple of isolated pixels or separators. Sample only on
        // layout changes and occasional rescans, never per streaming frame.
        Span<int> clear = stackalloc int[96];
        int step = Math.Max(1, limit / 160);
        for (int i = 0; i < clear.Length; i++)
        {
            int y = top + (bottom - top) * i / clear.Length;
            byte* row = rows + (long)y * pitch;
            int d = inset;
            for (; d < limit; d += step)
            {
                byte* p = row + (edge + direction * d) * 4;
                if (p[3] != 255 || Compositor.Dist(p[2], p[1], p[0], key) > 4) break;
            }
            clear[i] = Math.Min(d, limit);
        }
        clear.Sort();
        return clear[2] / 8 * 8;
    }

    public Rectangle Figure(int w, int h, int sw, int sh, int imageWidth, int imageHeight)
    {
        var a = Area.IsEmpty ? new Rect(0, 0, w, h) : Area;
        int x0 = (int)Math.Ceiling((double)a.X0 * sw / w), y0 = (int)Math.Ceiling((double)a.Y0 * sh / h);
        int x1 = (int)((double)a.X1 * sw / w), y1 = (int)((double)a.Y1 * sh / h);
        int width = Math.Max(1, x1 - x0), height = Math.Max(1, y1 - y0);
        double zoom = Zoom / 100.0;
        double maxWidth = width * (Ordinary ? Math.Min(.68, .46 * zoom) : Math.Min(1, .94 * zoom));
        double maxHeight = height * Math.Min(.98, .9 * zoom);
        double scale = Math.Min(maxWidth / imageWidth, maxHeight / imageHeight);
        int pw = Math.Max(1, (int)Math.Round(imageWidth * scale));
        int ph = Math.Max(1, (int)Math.Round(imageHeight * scale));
        int x = x0 + (width - pw) / 2;
        if (Ordinary && Position != "center")
            x = Position == "left" ? x0 + width / 24 : x1 - width / 24 - pw;
        // A smaller figure should still stand on the painted floor.
        int y = Scene.IsEmpty ? y0 + (height - ph) / 2 : y1 - ph;
        return new Rectangle(x, y, pw, ph);
    }
}
