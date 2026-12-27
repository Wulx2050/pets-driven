namespace Backdrop;

// A lightbox changes the paper around an image, often over several frames.
// Sample only the current surface. Never retain a snapshot of another chat.
readonly record struct PreviewMask(bool Active, int Paper, int Light, Rect Sheet)
{
    public const int Columns = 64, Rows = 40;
    public static readonly PreviewMask Hidden = new(true, -1, 0, default);
    public bool Opaque => Active && Light == 0;

    // The GPU passes point samples, the CPU can sample the frame directly.
    public static unsafe PreviewMask Inspect(byte* data, int stride, int width, int height,
        BackgroundKeys keys, bool sampled = false)
    {
        int X(int i) => (2 * i + 1) * width / (2 * Columns);
        int Y(int j) => (2 * j + 1) * height / (2 * Rows);
        int Read(int i, int j)
        {
            byte* p = data + (sampled ? j : Y(j)) * stride + (sampled ? i : X(i)) * 4;
            return p[3] == 255 ? (p[2] << 16) | (p[1] << 8) | p[0] : -1;
        }

        var page = Layout.Page(keys);
        int before = keys.Keys[0];
        int padX = (page.X1 - page.X0) / 12, padY = (page.Y1 - page.Y0) / 9;
        // The centre may be a photograph on the exact same white as the
        // paper. Sample the rim of the *chat*, excluding any docked app.
        Span<int> rim = stackalloc int[Columns * Rows];
        int n = 0, same = 0, vote = 0, paper = -1;
        for (int j = 0; j < Rows; j++)
        {
            int y = Y(j);
            if (y < page.Y0 || y >= page.Y1) continue;
            for (int i = 0; i < Columns; i++)
            {
                int x = X(i);
                if (x < page.X0 || x >= page.X1) continue;
                if (x >= page.X0 + padX && x < page.X1 - padX &&
                    y >= page.Y0 + padY && y < page.Y1 - padY) continue;
                int rgb = Read(i, j);
                if (rgb < 0) continue;
                rim[n++] = rgb;
                if (rgb == before) same++;
                if (vote == 0) paper = rgb;
                vote += rgb == paper ? 1 : -1;
            }
        }
        if (n < 12) return Hidden;
        // A large white image can cover both sides of a narrow split chat.
        // Its top and bottom margins are still visible on opposite edges.
        // Prefer their common shade over a majority inside the photograph.
        int OppositeEdges()
        {
            int first = 0, last = Rows - 1;
            while (first < last && Y(first) < page.Y0) first++;
            while (last > first && Y(last) >= page.Y1) last--;
            int tone = -1, count = 0, pairs = 0;
            for (int i = 0; i < Columns; i++)
            {
                if (X(i) < page.X0 || X(i) >= page.X1) continue;
                pairs++;
                int top = Read(i, first);
                if (top < 0 || top == before || top != Read(i, last)) continue;
                if (count == 0) tone = top;
                count += top == tone ? 1 : -1;
            }
            return count >= 6 && count * 3 >= pairs * 2 ? tone : -1;
        }
        bool paired = false;
        if (same * 5 >= n || paper == before)
        {
            if (same * 10 >= n * 9) return default;
            paper = OppositeEdges();
            if (paper < 0) return default;
            paired = true;
        }
        int matches = 0;
        foreach (int rgb in rim[..n]) if (rgb == paper) matches++;
        if (!paired && matches * 3 < n) return same * 16 >= n ? default : Hidden;

        // Key only the actual scrim. Never keep using the old white key in
        // a photograph or reinterpret a full theme change as a lightbox.
        static int Sum(int c) => (c >> 16) + (c >> 8 & 255) + (c & 255);
        int light = Sum(paper) * 256 / Math.Max(1, Sum(before));
        if (light < 26 || light >= 256 || !Neutral(paper))
            return same * 12 >= n ? default : Hidden;

        // Protect the interior as well, even when the image contains a
        // patch that happens to equal the shade of the scrim.
        bool Across(int j)
        {
            int blank = 0;
            for (int i = Columns / 3; i < Columns * 2 / 3; i++)
                if (Read(i, j) == paper) blank++;
            return blank <= Columns / 9;
        }
        bool Down(int i)
        {
            // A wide photo can cross into the navigation rail. There the
            // scrim covers the rail's own fill, not the colour of chat paper.
            // Check the bottom of this column before growing the exclusion.
            int rail = X(i) < page.X0 ? Read(i, Rows - 2) : -1;
            if (rail >= 0 && Compositor.Dist(rail >> 16, rail >> 8 & 255, rail & 255, paper) > 20)
                rail = -1;
            int blank = 0;
            for (int j = Rows / 3; j < Rows * 2 / 3; j++)
            {
                int rgb = Read(i, j);
                if (rgb == paper || (rail >= 0 && rgb == rail)) blank++;
            }
            return blank <= Rows / 9;
        }
        int l = Columns / 2, r = l, t = Rows / 2, b = t;
        while (l > 0 && Down(l - 1)) l--;
        while (r < Columns && Down(r)) r++;
        while (t > 0 && Across(t - 1)) t--;
        while (b < Rows && Across(b)) b++;
        // The outer half of a sample cell may already be outside the image.
        // Clip the confirmed interior; at the edge the exact scrim key wins.
        var sheet = r - l < 3 || b - t < 3 ? default :
            new Rect(X(l), Y(t), X(r - 1) + 1, Y(b - 1) + 1);
        if (sheet.IsEmpty && (matches == n || light < 64)) return Hidden;
        return new(true, paper, light, sheet);
    }

    static bool Neutral(int c)
    {
        int r = c >> 16, g = c >> 8 & 255, b = c & 255;
        return Math.Max(r, Math.Max(g, b)) - Math.Min(r, Math.Min(g, b)) < 42;
    }
}
