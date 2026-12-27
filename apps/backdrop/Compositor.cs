namespace Backdrop;

// Pixel rectangle, end-exclusive.
readonly record struct Rect(int X0, int Y0, int X1, int Y1)
{
    public static readonly Rect Empty = new(0, 0, 0, 0);
    public bool IsEmpty => X1 <= X0 || Y1 <= Y0;
    public Rect Union(Rect o) =>
        IsEmpty ? o : o.IsEmpty ? this : new(Math.Min(X0, o.X0), Math.Min(Y0, o.Y0), Math.Max(X1, o.X1), Math.Max(Y1, o.Y1));
}

// Corner radii of a rounded rectangle, in pixels.
readonly record struct Corners(int TopLeft, int TopRight, int BottomRight, int BottomLeft)
{
    public static readonly Corners None = default;
}

readonly struct BackgroundKeys
{
    public readonly int[] Keys;       // 0xRRGGBB; Keys[0] is the chat background
    public readonly Rect Keyed;       // only pixels inside it, and inside its rounded corners, are keyed
    public readonly Corners Radii;
    public readonly bool Panel;       // layout (Codex panel or Claude/T3 sidebar) was found
    public readonly Rect Pane;        // passed through unchanged; empty when there is none

    public BackgroundKeys(int[] keys, Rect keyed, Corners radii = default, bool panel = false, Rect pane = default)
    {
        Keys = keys; Keyed = keyed; Radii = radii; Panel = panel; Pane = pane;
    }

    public bool IsSet => Keys != null;

    public bool Contains(int x, int y)
    {
        var k = Keyed;
        if (x < k.X0 || y < k.Y0 || x >= k.X1 || y >= k.Y1) return false;
        if (x >= Pane.X0 && x < Pane.X1 && y >= Pane.Y0 && y < Pane.Y1) return false;
        return InCorner(x, y, k.X0, k.Y0, Radii.TopLeft, 1, 1) && InCorner(x, y, k.X1, k.Y0, Radii.TopRight, -1, 1) &&
               InCorner(x, y, k.X1, k.Y1, Radii.BottomRight, -1, -1) && InCorner(x, y, k.X0, k.Y1, Radii.BottomLeft, 1, -1);
    }

    static bool InCorner(int x, int y, int cx, int cy, int r, int dx, int dy)
    {
        if (r <= 0) return true;
        float px = x + 0.5f, py = y + 0.5f;
        float ox = cx + dx * r, oy = cy + dy * r;
        if ((px - ox) * dx >= 0 || (py - oy) * dy >= 0) return true;
        return (px - ox) * (px - ox) + (py - oy) * (py - oy) <= r * r;
    }

    public bool SameAs(BackgroundKeys other) =>
        Keyed == other.Keyed && Radii == other.Radii && Panel == other.Panel && Pane == other.Pane &&
        Keys != null && other.Keys != null && Keys.AsSpan().SequenceEqual(other.Keys);

    public override string ToString() =>
        $"background {string.Join(", ", Keys.Select(k => $"#{k:X6}"))}, wallpaper in {Keyed.X0},{Keyed.Y0} {Keyed.X1 - Keyed.X0}x{Keyed.Y1 - Keyed.Y0}" +
        (Radii == Corners.None ? "" : $" (corners {Radii.TopLeft}/{Radii.TopRight}/{Radii.BottomRight}/{Radii.BottomLeft})") +
        (Pane.IsEmpty ? "" : $", pane {Pane.X0},{Pane.Y0} {Pane.X1 - Pane.X0}x{Pane.Y1 - Pane.Y0}");
}

enum FrameKind { Page, Dialog, Media }

static unsafe class KeyDetector
{
    public static BackgroundKeys? Detect(byte* rows, int pitch, int w, int h, bool blendSidebar, int current = -1, TargetApp app = TargetApp.Codex)
    {
        if (app == TargetApp.Desktop)
        {
            // Score the actual document, not the toolbar. Transparent tiles count
            // against the threshold so a partly drawn surface is never mistaken
            // for an empty page. Only key neutral backgrounds.
            if (w < 250 || h < 190) return null;
            int upper = Math.Clamp(h / 9, 48, 112);
            int lower = Math.Clamp(h / 22, 20, 48);
            int body = h - lower - upper;
            byte* paper = rows + (long)upper * pitch;
            int tone = Dominant(paper, pitch, 6, w - 6, body, 5, .30, false) ?? -1;
            if (tone < 0 || !IsThemeBackground(tone, app) ||
                Share(paper, pitch, 6, w - 6, body, 7, tone, 0, true) < .32) return null;
            return new BackgroundKeys([tone], new Rect(6, upper, w - 6, h - lower), Corners.None, true);
        }

        int tol = app == TargetApp.Antigravity ? 4 : 0;
        bool bucketed = app == TargetApp.Antigravity;

        int top = current >= 0 && Share(rows, pitch, 0, w, h, 5, current, tol) >= 0.1
            ? current
            : Dominant(rows, pitch, 0, w, h, 5, 0.2, bucketed) ?? -1;
        if (top < 0) return null;

        if (app == TargetApp.Codex)
        {
            Rect panel = FindPanel(rows, pitch, w, h, top);
            // At cold start the sidebar and a wide diff pane can outvote the
            // chat paper. Accept a second key only for a real inset chat panel
            // spanning the middle of the window, never for a floating card.
            if (panel.IsEmpty && !blendSidebar)
            {
                int middle = Dominant(rows, pitch, w / 3, w * 3 / 5, h, 5, .36, false) ?? top;
                if (middle != top && IsThemeBackground(middle) &&
                    Compositor.Dist(middle >> 16, (middle >> 8) & 255, middle & 255, top) <= 24)
                {
                    var inset = FindPanel(rows, pitch, w, h, middle);
                    if (inset.X0 < w / 2 && inset.X1 > w / 2 && inset.Y0 < h / 6 && inset.Y1 > h * 5 / 6)
                    {
                        panel = inset;
                        top = middle;
                    }
                }
            }
            bool found = !panel.IsEmpty;
            if (!blendSidebar && found)
            {
                var split = SharedDivider(rows, pitch, panel, top);
                if (split != 0) panel = panel with { X1 = split };
                return new BackgroundKeys([top], panel, FindCorners(rows, pitch, panel, top), true,
                    split == 0 ? Rect.Empty : new Rect(split, 0, w, h));
            }

            int codexSidebar = Dominant(rows, pitch, 0, Math.Min(w / 4, 160), h, 3, 0.3, false) ?? top;
            bool isCodexSidebar = codexSidebar != top && Compositor.Dist((codexSidebar >> 16) & 255, (codexSidebar >> 8) & 255, codexSidebar & 255, top) <= 24;
            // On borderless chat panes the top edge is flush: FindPanel cannot
            // see a rounded card. Keep the solid sidebar and matching input
            // fields untouched, including when the system switches themes.
            if (!blendSidebar)
            {
                int left = isCodexSidebar ? FindSidebar(rows, pitch, w, h, codexSidebar, top, tol) : 0;
                var body = new Rect(left, 0, w, h);
                var dock = FindPane(rows, pitch, w, h, top, left, tol);
                if (dock.IsEmpty)
                {
                    int divider = SharedDivider(rows, pitch, body, top);
                    if (divider > 0) dock = new Rect(divider, 0, w, h);
                }
                return new BackgroundKeys([top], body, Corners.None, left > 0, dock);
            }
            int[] codexKeys = isCodexSidebar ? new[] { top, codexSidebar } : new[] { top };
            Rect codexPane = found && w - panel.X1 >= 240 ? new Rect(panel.X1, 0, w, h) : Rect.Empty;
            return new BackgroundKeys(codexKeys, new Rect(0, 0, w, h), Corners.None, found, codexPane);
        }

        int sidebar = Dominant(rows, pitch, 0, Math.Min(w / 4, 160), h, 3, 0.3, bucketed) ?? top;
        int sideDist = Compositor.Dist((sidebar >> 16) & 255, (sidebar >> 8) & 255, sidebar & 255, top);
        int minSideDist = app == TargetApp.Antigravity ? 6 : 1;
        int maxSideDist = app == TargetApp.Antigravity ? 38 : 24;
        bool isSidebar = sideDist >= minSideDist && sideDist <= maxSideDist;
        int solidRight = isSidebar && !blendSidebar ? FindSidebar(rows, pitch, w, h, sidebar, top, tol) : 0;
        int[] keys = isSidebar && blendSidebar ? new[] { top, sidebar } : new[] { top };
        bool hasSidebar = solidRight > 0 || keys.Length > 1;
        Rect pane = FindPane(rows, pitch, w, h, top, solidRight, tol);
        return new BackgroundKeys(keys, new Rect(solidRight, 0, w, h), Corners.None, hasSidebar, pane);
    }

    // Between routes the transcript and its toolbar can disappear together.
    // A transient blank sheet supplies no evidence for moving the character.
    public static bool EmptyTransition(byte* rows, int pitch, BackgroundKeys before, BackgroundKeys now)
    {
        if (!before.IsSet || now.Keys[0] != before.Keys[0]) return false;
        var old = Layout.Page(before);
        var p = Layout.Page(now);
        if (old.X0 != p.X0 || old.X1 != p.X1 || p.Y1 != old.Y1 || p.Y0 > old.Y0 ||
            old.Y0 - p.Y0 > (p.Y1 - p.Y0) / 8 || p.IsEmpty) return false;
        return Share(rows + (long)p.Y0 * pitch, pitch, p.X0, p.X1, p.Y1 - p.Y0, 17,
            now.Keys[0], 0, true) > .994;
    }

    // Score flat space near the head and body separately. Prefer the right
    // on ties; a clear margin is required before a resting portrait moves.
    public static string OpenSide(byte* rows, int pitch, int w, int h, BackgroundKeys keys, string previous)
    {
        if (w < 60 || h < 60 || !keys.IsSet) return "right";
        double Score(double center)
        {
            int ink = 0, total = 0;
            for (int j = 0; j < 30; j++)
            {
                int y = (int)(h * (.14 + .77 * j / 30));
                int weight = j < 11 ? 4 : 1;
                for (int i = -7; i <= 7; i++)
                {
                    int x = (int)((center + .013 * i) * w);
                    total += weight;
                    if (!keys.Contains(x, y)) continue;
                    byte* p = rows + (long)y * pitch + x * 4;
                    if (p[3] == 255 && Compositor.Dist(p[2], p[1], p[0], keys.Keys[0]) <= 1)
                        ink += weight;
                }
            }
            return (double)ink / total;
        }
        double left = Score(.225), right = Score(.775);
        return previous == "left" ? (right > left + .14 ? "right" : "left")
            : left > right + (previous == null ? .058 : .14) ? "left" : "right";
    }

    public static double OverlayRatio(byte* rows, int pitch, int w, int h, int now, int before, int tol = 0)
    {
        double Ratio(int shift) => (((now >> shift) & 255) + 0.5) / (((before >> shift) & 255) + 0.5);
        double r = Ratio(16), g = Ratio(8), b = Ratio(0);
        double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
        if (Math.Max((now >> 16) & 255, Math.Max((now >> 8) & 255, now & 255)) <= 2) return 0;
        if (max > 0.97 || max - min >= 0.03) return -1;
        if (min >= 0.25) return min;

        if (Share(rows, pitch, 0, w, h, 5, before, tol) > 0.001) return min;
        int limit = (int)(max * 255) + 40;
        for (int y = 0; y < h; y += 2)
        {
            byte* p = rows + (long)y * pitch;
            for (int x = 0; x < Math.Min(64, w); x++, p += 4)
                if (Math.Max(p[0], Math.Max(p[1], p[2])) > limit) return -1;
        }
        return min;
    }

    public static FrameKind Classify(byte* rows, int pitch, int w, int h, BackgroundKeys found, int current, TargetApp app = TargetApp.Codex)
    {
        int tol = app == TargetApp.Antigravity ? 4 : 0;
        int now = found.Keys[0];
        // A lightbox with a large flat illustration can become the dominant
        // "paper", even on the very first capture. Chat extends from the
        // toolbar to the bottom. A floating card is never a chat surface.
        if (app == TargetApp.Codex && (found.Panel &&
            (found.Keyed.Y0 > h / 6 || found.Keyed.Y1 < h * 5 / 6) || HasFloatingSheet(rows, pitch, w, h)))
            return FrameKind.Dialog;
        if (current < 0) return IsThemeBackground(now, app) ? FrameKind.Page : FrameKind.Media;
        if (HasDimmedBackdrop(rows, pitch, w, h, current)) return FrameKind.Dialog;
        if (Compositor.Dist((now >> 16) & 255, (now >> 8) & 255, now & 255, current) <= tol) return FrameKind.Page;
        // A compact pane may have no sidebar. A large, flat change of theme
        // with opposite luminance must not trap it in media mode.
        if (IsThemeBackground(now, app) && ((current >> 16) >= 160) != ((now >> 16) >= 160)
            && Share(rows, pitch, 0, w, h, 5, now, tol) >= .42 && now > 0x040404)
            return FrameKind.Page;
        double overlay = OverlayRatio(rows, pitch, w, h, now, current, tol);
        if (overlay >= 0.25) return FrameKind.Dialog;
        if (overlay >= 0 || !IsThemeBackground(now, app) || !found.Panel) return FrameKind.Media;
        return FrameKind.Page;
    }

    static bool HasFloatingSheet(byte* rows, int pitch, int w, int h)
    {
        // At cold start the dimmed page behind a wide preview may still
        // win the histogram. Look for one sheet crossing both side rails,
        // bounded above and below. A code block stays in the transcript.
        if (w < 240 || h < 180) return false;
        int rail = w / 14;
        byte* sample = rows + (long)(h / 2) * pitch + 4 * rail;
        int key = (sample[2] << 16) | (sample[1] << 8) | sample[0];
        if (sample[3] != 255 || !IsThemeBackground(key)) return false;
        bool Across(int x0, int x1, int y, int height, double min) =>
            Share(rows + (long)y * pitch, pitch, x0, x1, height, 9, key, 1, true) >= min;
        return Across(rail, 2 * rail, h / 3, h / 3, .42) &&
            Across(w - 2 * rail, w - rail, h / 3, h / 3, .42) &&
            !Across(rail, w - rail, h / 12, h / 8, .12) &&
            !Across(rail, w - rail, h * 4 / 5, h / 8, .12);
    }

    static bool HasDimmedBackdrop(byte* rows, int pitch, int w, int h, int current)
    {
        int opaque = 0, dimmed = 0, edgeOpaque = 0, edgeDimmed = 0;
        for (int gy = 0; gy < 10; gy++)
            for (int gx = 0; gx < 14; gx++)
            {
                int x = Math.Min(w - 1, (2 * gx + 1) * w / 28);
                int y = Math.Min(h - 1, (2 * gy + 1) * h / 20);
                byte* p = rows + (long)y * pitch + x * 4;
                if (p[3] != 255) continue;
                opaque++;
                bool edge = gx == 0 || gx == 13 || gy == 0 || gy == 9;
                if (edge) edgeOpaque++;
                double r = (p[2] + 0.5) / (((current >> 16) & 255) + 0.5);
                double g = (p[1] + 0.5) / (((current >> 8) & 255) + 0.5);
                double b = (p[0] + 0.5) / ((current & 255) + 0.5);
                double min = Math.Min(r, Math.Min(g, b)), max = Math.Max(r, Math.Max(g, b));
                if (min >= 0.25 && max <= 0.85 && max - min < 0.03)
                {
                    dimmed++;
                    if (edge) edgeDimmed++;
                }
            }
        return opaque > 0 && edgeOpaque > 0 && dimmed * 5 >= opaque * 2 && edgeDimmed * 4 >= edgeOpaque;
    }

    public static bool IsThemeBackground(int c, TargetApp app = TargetApp.Codex)
    {
        int r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
        int max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
        if (app == TargetApp.Antigravity)
        {
            if (max - min > 48) return false;
            return max >= 175 || (max >= 8 && max <= 85);
        }
        if (max - min > 32) return false;
        return max >= 180 || max <= 88;
    }

    static Rect FindPanel(byte* rows, int pitch, int w, int h, int key)
    {
        const double Min = 0.25, RowMin = 0.1;
        bool IsKey(int x, int y)
        {
            byte* p = rows + (long)y * pitch + x * 4;
            return ((p[2] << 16) | (p[1] << 8) | p[0]) == key;
        }
        double ColumnShare(int x, int y0, int y1)
        {
            int hits = 0, n = 0;
            for (int y = y0; y < y1; y += 4, n++) if (IsKey(x, y)) hits++;
            return n == 0 ? 0 : (double)hits / n;
        }
        double RowShare(int y, int x0, int x1)
        {
            int hits = 0, n = 0;
            for (int x = x0; x < x1; x += 4, n++) if (IsKey(x, y)) hits++;
            return n == 0 ? 0 : (double)hits / n;
        }

        int band0 = h / 8, band1 = h - h / 8;
        int left = -1;
        for (int x = 0; x + 3 < w * 3 / 4; x++)
            if (ColumnShare(x, band0, band1) >= Min && ColumnShare(x + 3, band0, band1) >= Min) { left = x; break; }
        if (left < 0) return Rect.Empty;
        int right = w;
        while (right > left && ColumnShare(right - 1, band0, band1) < Min) right--;
        int top = 0, bottom = h;
        while (top < h / 2 && RowShare(top, left, right) < RowMin) top++;
        while (bottom > h / 2 && RowShare(bottom - 1, left, right) < RowMin) bottom--;
        if (left < 4 || top < 4 || right - left < w / 4 || bottom - top < h / 3) return Rect.Empty;
        return new Rect(left, top, right, bottom);
    }

    static Corners FindCorners(byte* rows, int pitch, Rect r, int key)
    {
        int Dist(int x, int y)
        {
            byte* p = rows + (long)y * pitch + x * 4;
            return Compositor.Dist(p[2], p[1], p[0], key);
        }
        int Radius(int x, int y, int dx, int dy)
        {
            int frame = Dist(x, y);
            if (frame == 0) return 0;
            int near = frame / 2;
            for (int d = 1; d < 16; d++)
            {
                int px = x + d * dx, py = y + d * dy;
                if (px < r.X0 || px >= r.X1 || py < r.Y0 || py >= r.Y1) break;
                if (Dist(px, py) <= near) return (int)Math.Round((d - 0.5) / (1 - 1 / Math.Sqrt(2)));
            }
            return 0;
        }
        return new Corners(Radius(r.X0, r.Y0, 1, 1), Radius(r.X1 - 1, r.Y0, -1, 1),
            Radius(r.X1 - 1, r.Y1 - 1, -1, -1), Radius(r.X0, r.Y1 - 1, 1, -1));
    }

    // A preview with the same paper as the transcript may have only a
    // one-pixel rule. A code border or scroll thumb ends within the page.
    static int SharedDivider(byte* rows, int pitch, Rect panel, int paper)
    {
        int height = panel.Y1 - panel.Y0;
        if (height < 260) return 0;
        int start = panel.X0 + Math.Max(320, (panel.X1 - panel.X0) / 5);
        int Tone(int x, int y)
        {
            byte* p = rows + (long)y * pitch + 4 * x;
            return p[3] == 255 ? (p[2] << 16) | (p[1] << 8) | p[0] : -1;
        }
        for (int x = start; x <= panel.X1 - 240; x++)
        {
            int key = Tone(x, panel.Y0 + height / 2);
            if (key == paper || key < 0 || !IsThemeBackground(key) ||
                Compositor.Dist(key >> 16, key >> 8 & 255, key & 255, paper) is < 5 or > 68)
                continue;
            int aligned = 0, thin = 0;
            for (int k = 0; k < 32; k++)
            {
                int y = panel.Y0 + height * (k + 2) / 36;
                if (Tone(x, y) != key) break;
                aligned++;
                if (Tone(x - 4, y) != key && Tone(x + 4, y) != key) thin++;
            }
            if (aligned == 32 && thin >= 24) return x;
        }
        return 0;
    }

    static Rect FindPane(byte* rows, int pitch, int w, int h, int key, int from, int tol)
    {
        const int MinWidth = 240, MinHeight = 200;
        bool IsKey(int x, int y)
        {
            byte* p = rows + (long)y * pitch + x * 4;
            return Compositor.Dist(p[2], p[1], p[0], key) <= tol;
        }
        bool ColumnHasKey(int x, int y0, int y1)
        {
            int hits = 0, n = 0;
            for (int y = y0; y < y1; y += 4, n++) if (IsKey(x, y)) hits++;
            return hits > n / 50;
        }
        bool RowHasKey(int y, int x0, int x1)
        {
            int hits = 0, n = 0;
            for (int x = x0; x < x1; x += 4, n++) if (IsKey(x, y)) hits++;
            return hits > n / 50;
        }
        int LeftEdge(int y0, int y1)
        {
            int left = w;
            while (left > from && !ColumnHasKey(left - 1, y0, y1)) left--;
            return left;
        }

        int left = LeftEdge(h / 4, h);
        if (w - left < MinWidth) return Rect.Empty;
        int top = 0, bottom = h;
        for (int y = 0; y < h / 2; y++) if (RowHasKey(y, left, w)) top = y + 1;
        for (int y = h - 1; y >= h / 2; y--) if (RowHasKey(y, left, w)) bottom = y;
        if (bottom - top < MinHeight) return Rect.Empty;
        left = LeftEdge(top, bottom);
        return w - left < MinWidth ? Rect.Empty : new Rect(left, top, w, bottom);
    }

    static int FindSidebar(byte* rows, int pitch, int w, int h, int sidebar, int background, int tol)
    {
        double ColumnShare(int x, int color)
        {
            int hits = 0, n = 0;
            for (int y = 0; y < h; y += 6, n++)
            {
                byte* p = rows + (long)y * pitch + x * 4;
                if (Compositor.Dist(p[2], p[1], p[0], color) <= tol) hits++;
            }
            return n == 0 ? 0 : (double)hits / n;
        }

        int last = -1;
        for (int x = 0; x < w / 2; x++)
        {
            if (ColumnShare(x, sidebar) >= 0.3) last = x;
            else if (last >= 0 ? x - last > 3 : x > 24) break;
        }
        if (last < 120) return 0;
        int right = last + 1;
        while (right < w && right <= last + 3 && ColumnShare(right, background) < 0.3 && ColumnShare(right, sidebar) < 0.3) right++;
        return right;
    }

    static int? Dominant(byte* rows, int pitch, int x0, int x1, int h, int step, double share, bool bucketed)
    {
        if (!bucketed)
        {
            var hist = new Dictionary<int, int>();
            int total = 0;
            for (int y = 0; y < h; y += step)
            {
                byte* row = rows + (long)y * pitch;
                for (int x = x0; x < x1; x += step)
                {
                    byte* p = row + x * 4;
                    if (p[3] != 255) continue;
                    int c = (p[2] << 16) | (p[1] << 8) | p[0];
                    hist[c] = hist.GetValueOrDefault(c) + 1;
                    total++;
                }
            }
            if (total == 0) return null;
            var best = hist.MaxBy(kv => kv.Value);
            return best.Value >= total * share ? best.Key : null;
        }

        var buckets = new Dictionary<int, int>();
        var exact = new Dictionary<int, int>();
        int bTotal = 0;
        for (int y = 0; y < h; y += step)
        {
            byte* row = rows + (long)y * pitch;
            for (int x = x0; x < x1; x += step)
            {
                byte* p = row + x * 4;
                if (p[3] != 255) continue;
                int c = (p[2] << 16) | (p[1] << 8) | p[0];
                int b = ((p[2] >> 2) << 12) | ((p[1] >> 2) << 6) | (p[0] >> 2);
                buckets[b] = buckets.GetValueOrDefault(b) + 1;
                exact[c] = exact.GetValueOrDefault(c) + 1;
                bTotal++;
            }
        }
        if (bTotal == 0) return null;
        int bestCenter = -1, bestNeighborhood = -1;
        foreach (int b in buckets.Keys)
        {
            int br = (b >> 12) & 63, bg = (b >> 6) & 63, bb = b & 63;
            int sum = 0;
            for (int dr = -1; dr <= 1; dr++)
                for (int dg = -1; dg <= 1; dg++)
                    for (int db = -1; db <= 1; db++)
                    {
                        int nr = br + dr, ng = bg + dg, nb = bb + db;
                        if ((uint)nr < 64 && (uint)ng < 64 && (uint)nb < 64)
                            sum += buckets.GetValueOrDefault((nr << 12) | (ng << 6) | nb);
                    }
            if (sum > bestNeighborhood) { bestNeighborhood = sum; bestCenter = b; }
        }
        if (bestNeighborhood < bTotal * share) return null;
        int cr = (bestCenter >> 12) & 63, cg = (bestCenter >> 6) & 63, cb = bestCenter & 63;
        int bestColor = 0, bestCount = -1;
        foreach (var kv in exact)
        {
            int r = (kv.Key >> 16) & 255, g = (kv.Key >> 8) & 255, bl = kv.Key & 255;
            if (Math.Abs((r >> 2) - cr) <= 1 && Math.Abs((g >> 2) - cg) <= 1 && Math.Abs((bl >> 2) - cb) <= 1 && kv.Value > bestCount)
            {
                bestColor = kv.Key;
                bestCount = kv.Value;
            }
        }
        int nearHits = 0;
        foreach (var kv in exact)
        {
            int r = (kv.Key >> 16) & 255, g = (kv.Key >> 8) & 255, bl = kv.Key & 255;
            if (Compositor.Dist(r, g, bl, bestColor) <= 4) nearHits += kv.Value;
        }
        return nearHits >= bTotal * share ? bestColor : null;
    }

    static double Share(byte* rows, int pitch, int x0, int x1, int h, int step, int color, int tol, bool fullArea = false)
    {
        int hits = 0, total = 0;
        for (int y = 0; y < h; y += step)
        {
            byte* row = rows + (long)y * pitch;
            for (int x = x0; x < x1; x += step)
            {
                byte* p = row + x * 4;
                if (p[3] != 255)
                {
                    if (fullArea) total++;
                    continue;
                }
                total++;
                if (Compositor.Dist(p[2], p[1], p[0], color) <= tol) hits++;
            }
        }
        return total == 0 ? 0 : (double)hits / total;
    }
}
sealed unsafe class Compositor
{
    int _w, _h;
    byte[] _cov = Array.Empty<byte>();
    int _tolerance;
    int[] _keys = { 0xFFFFFF };
    BackgroundKeys _background;
    Surfaces _skin;
    byte[] _finish = [];
    readonly uint[] _paint = new uint[4];
    double _wash;
    readonly InkField _ink = new();
    public double Calm { get; set; }
    public PreviewMask Preview { get; set; }

    // Wallpaper sampling (bilinear from the small prepared frame, washed toward the background).
    uint[] _raw = Array.Empty<uint>(), _small = Array.Empty<uint>();
    int _sw, _sh, _mapW = -1, _mapSw = -1;
    int[] _sx0 = Array.Empty<int>(), _sx1 = Array.Empty<int>(), _fx = Array.Empty<int>();
    uint[] _vrow = Array.Empty<uint>();

    public Compositor() => SetKeys(new BackgroundKeys(_keys, new Rect(0, 0, int.MaxValue, int.MaxValue)), 1);

    public int Width => _w;
    public int Height => _h;
    public Rect Full => new(0, 0, _w, _h);

    public void EnsureSize(int w, int h)
    {
        if (w == _w && h == _h) return;
        _w = w; _h = h;
        _cov = new byte[w * h];
        _finish = _skin.Enabled ? new byte[w * h] : [];
        _mapW = -1;
    }

    public void SetKeys(BackgroundKeys background, int tolerance)
    {
        _keys = background.Keys;
        _background = background;
        _tolerance = tolerance;
    }

    public void SetWallpaper(uint[] small, int sw, int sh, Surfaces skin = default)
    {
        _skin = skin;
        if (skin.Enabled && _finish.Length != _w * _h) _finish = new byte[_w * _h];
        if (!skin.Enabled) _finish = [];
        _raw = small; _sw = sw; _sh = sh;
        if (_vrow.Length < sw) _vrow = new uint[sw];
        Wash();
    }

    public void SetWash(double amount)
    {
        _wash = amount;
        Wash();
    }

    void Wash()
    {
        if (_small.Length != _raw.Length) _small = new uint[_raw.Length];
        int level = (int)Math.Round(Math.Clamp(1 - _wash, 0, 1) * 256);
        for (int i = 0; i < _raw.Length; i++) _small[i] = Lerp(0, _raw[i], level);
        if (_skin.Enabled)
        {
            var colors = _skin.Colors;
            _paint[1] = Lerp(0, (uint)colors.Jewel | 0xff000000u, Math.Min(112, level));
            _paint[2] = Lerp(0, (uint)colors.Plate | 0xff000000u,
                Math.Min((int)Math.Round(_skin.CodeTint * 256), level + level / 4));
            _paint[3] = Lerp(0, (uint)colors.Letter | 0xff000000u, Math.Min(162, level + level / 2));
        }
    }

    // Refresh the keyed pixels and any neighbouring lines affected by the change.
    public Rect Analyze(byte* cap, Rect changed)
    {
        int w = _w, keyCount = _keys.Length;
        var background = _background;
        var page = Layout.Page(background);
        if (Preview.Active)
        {
            var area = Preview.Sheet;
            int shell = (int)(Lerp(0, (uint)_skin.Shell, Preview.Light) & 0xffffffu);
            bool themed = _skin.Enabled && _skin.Shell >= 0;
            for (int y = changed.Y0; y < changed.Y1; y++)
            {
                int i = y * w + changed.X0;
                uint* pixels = (uint*)cap;
                for (int x = changed.X0; x < changed.X1; x++, i++)
                {
                    if (_skin.Enabled) _finish[i] = 0;
                    _cov[i] = 0;
                    if (Preview.Opaque || (x >= area.X0 && x < area.X1 && y >= area.Y0 && y < area.Y1))
                        continue;
                    bool outside = x < page.X0 || y < page.Y0;
                    if (outside && themed && x < page.X1 && y < page.Y1)
                    {
                        byte* p = (byte*)(pixels + i);
                        if (p[3] == 255 && Dist(p[2], p[1], p[0], shell) <= 2) _cov[i] = 255;
                    }
                    else if (pixels[i] == (0xff000000u | (uint)Preview.Paper) && background.Contains(x, y))
                        _cov[i] = 255;
                }
            }
            return changed;
        }
        bool protect = Calm > 0;
        if (protect) changed = _ink.Update(cap, w, _h, changed, Calm, _skin, page);
        fixed (byte* cov = _cov)
        {
            for (int y = changed.Y0; y < changed.Y1; y++)
            {
                int i = y * w + changed.X0;
                byte* p = cap + (long)i * 4;
                for (int x = changed.X0; x < changed.X1; x++, i++, p += 4)
                {
                    bool paper = background.Contains(x, y);
                    if (_skin.Enabled)
                    {
                        _finish[i] = 0;
                        if (p[3] == 255)
                        {
                            int rgb = (p[2] << 16) | (p[1] << 8) | p[0];
                            if (!paper && _skin.Shell >= 0 && x < page.X1 && y < page.Y1 &&
                                (x < page.X0 || y < page.Y0))
                            {
                                if (rgb == _skin.Selected) _finish[i] = 1;
                                cov[i] = Dist(p[2],p[1],p[0],_skin.Shell) > 7 ? (byte)0 :
                                    protect ? (byte)Math.Min(255, _ink.Paper(x, y)) : (byte)255;
                                continue;
                            }
                            if (paper && rgb == _skin.Block) _finish[i] = 2;
                            if (paper && rgb == _skin.Message) _finish[i] = 3;
                        }
                    }
                    if (p[3] != 255 || !paper) { cov[i] = 0; continue; }
                    int closest = 255;
                    for (int key = 0; key < keyCount; key++)
                        closest = Math.Min(closest, Dist(p[2], p[1], p[0], _keys[key]));
                    int coverage = Math.Clamp(255 - (closest - _tolerance) * 43, 0, 255);
                    cov[i] = (byte)(protect && coverage > 0 ? (coverage * _ink.Paper(x, y) + 128) >> 8 : coverage);
                }
            }
        }
        return changed;
    }

    // Writes premultiplied BGRA output pixels for `area`.
    public void Compose(uint* dst, Rect area)
    {
        if (area.IsEmpty || _small.Length == 0) return;
        int w = _w, h = _h;
        // A native-size scene has already been resampled once while painting.
        // No intermediate row or second interpolation is needed.
        if (w == _sw && h == _sh)
        {
            for (int y = area.Y0; y < area.Y1; y++)
                for (int i = y * w + area.X0, end = y * w + area.X1; i < end; i++)
                {
                    if (_skin.Enabled && _finish[i] != 0) { dst[i] = _paint[_finish[i]]; continue; }
                    int coverage = _cov[i];
                    dst[i] = coverage == 255 ? Lit(_small[i]) : coverage == 0 ? 0 : Fade(_small[i], coverage);
                }
            return;
        }
        EnsureWallpaperMap();

        fixed (byte* cov = _cov)
        fixed (int* sx0 = _sx0, sx1 = _sx1, fx = _fx)
        fixed (uint* small = _small, vrow = _vrow)
        {
            for (int y = area.Y0; y < area.Y1; y++)
            {
                // Wallpaper row: blend the two nearest source rows once per output row.
                float sy = (y + 0.5f) * _sh / h - 0.5f;
                int sr0 = (int)MathF.Floor(sy);
                int fy = (int)((sy - sr0) * 256);
                if (sr0 < 0) { sr0 = 0; fy = 0; }
                if (sr0 >= _sh - 1) { sr0 = _sh - 1; fy = 0; }
                int sr1 = Math.Min(sr0 + 1, _sh - 1);
                uint* rowA = small + sr0 * _sw, rowB = small + sr1 * _sw;
                for (int j = sx0[area.X0], jEnd = sx1[area.X1 - 1]; j <= jEnd; j++)
                    vrow[j] = Lerp(rowA[j], rowB[j], fy);

                int i = y * w + area.X0;
                for (int x = area.X0; x < area.X1; x++, i++)
                {
                    if (_skin.Enabled && _finish[i] != 0) { dst[i] = _paint[_finish[i]]; continue; }
                    int coverage = cov[i];
                    if (coverage == 0) { dst[i] = 0; continue; }
                    uint wp = Lerp(vrow[sx0[x]], vrow[sx1[x]], fx[x]);
                    dst[i] = coverage == 255 ? Lit(wp) : Fade(wp, coverage);
                }
            }
        }
    }

    // A one-step alpha floor keeps the painting continuous at low opacity.
    // Transparent areas of the source stay transparent.
    static uint Fade(uint art, int coverage)
    {
        uint c = Lerp(0, art, coverage);
        return c == 0 && art >= 0x01000000 ? 0x01000000u : c;
    }

    // The scrim has already dimmed the native paper. Scale premultiplied
    // colour only, keeping its alpha, so the scene dims in the same ratio.
    uint Lit(uint art) => !Preview.Active ? art :
        (art & 0xff000000u) | (Lerp(0, art, Preview.Light) & 0xffffffu);

    void EnsureWallpaperMap()
    {
        if (_mapW == _w && _mapSw == _sw && _sx0.Length == _w) return;
        _mapW = _w; _mapSw = _sw;
        _sx0 = new int[_w]; _sx1 = new int[_w]; _fx = new int[_w];
        for (int x = 0; x < _w; x++)
        {
            float sx = (x + 0.5f) * _sw / _w - 0.5f;
            int s0 = (int)MathF.Floor(sx);
            int f = (int)((sx - s0) * 256);
            if (s0 < 0) { s0 = 0; f = 0; }
            if (s0 >= _sw - 1) { s0 = _sw - 1; f = 0; }
            _sx0[x] = s0; _sx1[x] = Math.Min(s0 + 1, _sw - 1); _fx[x] = f;
        }
    }

    static uint Lerp(uint a, uint b, int f)
    {
        uint g = (uint)f, ig = 256u - g;
        uint rb = (((a & 0x00FF00FFu) * ig + (b & 0x00FF00FFu) * g) >> 8) & 0x00FF00FFu;
        uint ag = (((a >> 8) & 0x00FF00FFu) * ig + ((b >> 8) & 0x00FF00FFu) * g) & 0xFF00FF00u;
        return rb | ag;
    }

    public static int Dist(int r, int g, int b, int key)
    {
        int dr = Math.Abs(r - ((key >> 16) & 255));
        int dg = Math.Abs(g - ((key >> 8) & 255));
        int db = Math.Abs(b - (key & 255));
        return Math.Max(dr, Math.Max(dg, db));
    }

    // Bounding box of pixels that differ between two BGRA frames of the same size.
    public static Rect Diff(byte[] a, byte[] b, int w, int h)
    {
        int stride = w * 4;
        int y0 = -1, y1 = -1, x0 = w, x1 = 0;
        for (int y = 0; y < h; y++)
        {
            var ra = new ReadOnlySpan<byte>(a, y * stride, stride);
            var rb = new ReadOnlySpan<byte>(b, y * stride, stride);
            int first = ra.CommonPrefixLength(rb);
            if (first == stride) continue;
            if (y0 < 0) y0 = y;
            y1 = y;
            x0 = Math.Min(x0, first / 4);
            int end = stride;
            while (end > first)
            {
                int chunk = Math.Min(64, end - first);
                if (!ra.Slice(end - chunk, chunk).SequenceEqual(rb.Slice(end - chunk, chunk)))
                {
                    int q = end - 1;
                    while (ra[q] == rb[q]) q--;
                    end = q;
                    break;
                }
                end -= chunk;
            }
            x1 = Math.Max(x1, end / 4 + 1);
        }
        return y0 < 0 ? Rect.Empty : new Rect(x0, y0, Math.Max(x1, x0 + 1), y1 + 1);
    }
}
