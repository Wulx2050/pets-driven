namespace Backdrop;

// CPU counterpart of the GPU reading field. Share the feather curve so a
// fallback never changes how much of the scene shows behind a line of type.
sealed class InkField
{
    public const double Strength = 1;
    // Nearby labels share paper along the line. Keep the finer vertical
    // resolution to isolate a caption from the darker body text below it.
    public const int CellWidth = 8, CellHeight = 6;
    public static int Columns(int w) => (w + CellWidth - 1) / CellWidth;
    public static int Rows(int h) => (h + CellHeight - 1) / CellHeight;
    public static readonly int[] Across = [255, 255, 255, 255, 245, 223, 189, 149, 113, 75, 38, 14, 2];
    public static readonly int[] Down = [255, 255, 240, 213, 176, 133, 97, 62, 37, 20, 10, 4, 1];

    // Track both local detail and high-contrast ink. Black body text can
    // retain more of the painting than lighter captions and controls.
    readonly record struct Mark(byte Detail, byte Strong);
    int _stride, _rows;
    Mark[] _ink = [], _lines = [];
    byte[] _weight = [];

    // The composer is an independent sheet. A caret or the context meter
    // can lighten it without casting a glow onto the desktop around it.
    static Mark Spread(Mark[] marks, int at, int step, int pos, int count, int[] curve,
        int start = 0, int end = 0)
    {
        int a = 0, b = 0, radius = curve.Length - 1;
        int first = 0, last = count;
        if (end > start)
        {
            first = pos < start ? 0 : pos < end ? start : end;
            last = pos < start ? start : pos < end ? end : count;
        }
        for (int i = Math.Max(-radius, first - pos); i <= Math.Min(radius, last - 1 - pos); i++)
        {
            Mark mark = marks[at + i * step];
            int w = curve[Math.Abs(i)];
            a = Math.Max(a, mark.Detail * w);
            b = Math.Max(b, mark.Strong * (2 * w - 255));
        }
        return new((byte)((a + 127) / 255), (byte)((b + 127) / 255));
    }

    public unsafe Rect Update(byte* frame, int w, int h, Rect changed, double calm,
        Surfaces skin = default, Rect page = default)
    {
        static int Luma(int rgb) => rgb < 0 ? -1 :
            (54 * (rgb >> 16) + 183 * (rgb >> 8 & 255) + 19 * (rgb & 255) + 128) >> 8;
        int block = Luma(skin.Block), bubble = Luma(skin.Message);
        int cols = Columns(w), rows = Rows(h);
        if (cols + 2 != _stride || rows != _rows)
        {
            _stride = cols + 2;
            _rows = rows;
            int n = _stride * (rows + 2);
            _ink = new Mark[n];
            _lines = new Mark[n];
            _weight = new byte[n];
            changed = new Rect(0, 0, w, h);
        }
        int l = changed.X0 / CellWidth, t = changed.Y0 / CellHeight;
        int r = Columns(changed.X1), b = Rows(changed.Y1);
        for (int y = t; y < b; ++y)
        for (int x = l; x < r; ++x)
        {
            int lo = 255, hi = 0;
            int endY = Math.Min((y + 1) * CellHeight, h), endX = Math.Min((x + 1) * CellWidth, w);
            for (int j = y * CellHeight; j < endY; ++j)
            {
                byte* p = frame + ((long)j * w + x * CellWidth) * 4;
                for (int i = x * CellWidth; i < endX; ++i, p += 4)
                {
                    if (p[3] != 255) continue;
                    int light = (54 * p[2] + 183 * p[1] + 19 * p[0] + 128) >> 8;
                    lo = Math.Min(lo, light);
                    hi = Math.Max(hi, light);
                }
            }
            int range = hi - lo;
            // A message or code block has its own continuous fill. Its
            // lettering should not cast a second halo onto the scene outside.
            if (skin.Enabled && x * CellWidth >= page.X0 && y * CellHeight >= page.Y0)
            {
                int baseTone = skin.Dark ? lo : hi;
                if (baseTone == block || baseTone == bubble) range = 0;
            }
            _ink[(y + 1) * _stride + x + 1] = new(
                (byte)Math.Clamp((range - 29) * 255 / 48, 0, 255),
                (byte)Math.Clamp((range - 146) * 255 / 50, 0, 255));
        }

        // Recompute the expanded horizontal range, then only vertical
        // columns that depend on it. Clearing a glyph also clears its falloff.
        var box = skin.Composer;
        int x0 = Math.Clamp(box.X0 / CellWidth, 0, cols), x1 = Math.Clamp(Columns(box.X1), 0, cols);
        int y0 = Math.Clamp(box.Y0 / CellHeight, 0, rows), y1 = Math.Clamp(Rows(box.Y1), 0, rows);
        l = Math.Max(0, l - Across.Length + 1); r = Math.Min(cols, r + Across.Length - 1);
        for (int y = t; y < b; ++y)
        for (int x = l; x < r; ++x)
        {
            int at = (y + 1) * _stride + x + 1;
            _lines[at] = Spread(_ink, at, 1, x, cols, Across, x0, y >= y0 && y < y1 ? x1 : 0);
        }
        t = Math.Max(0, t - Down.Length + 1); b = Math.Min(rows, b + Down.Length - 1);
        for (int y = t; y < b; ++y)
        for (int x = l; x < r; ++x)
        {
            int at = (y + 1) * _stride + x + 1;
            var mark = Spread(_lines, at, _stride, y, rows, Down, y0, x >= x0 && x < x1 ? y1 : 0);
            _weight[at] = (byte)Math.Round((mark.Detail - .353 * mark.Strong) * calm);
        }
        return new Rect(Math.Max(0, l * CellWidth - CellWidth / 2), Math.Max(0, t * CellHeight - CellHeight / 2),
            Math.Min(w, r * CellWidth + CellWidth / 2), Math.Min(h, b * CellHeight + CellHeight / 2));
    }

    public int Paper(int x, int y)
    {
        x += CellWidth / 2; y += CellHeight / 2;
        int i = (y / CellHeight) * _stride + x / CellWidth, j = i + _stride;
        int u = x % CellWidth, v = y % CellHeight;
        int a = _weight[i] * (CellWidth - u) + _weight[i + 1] * u;
        int b = _weight[j] * (CellWidth - u) + _weight[j + 1] * u;
        // Apply the 5% headroom after interpolation, as the shader does.
        const int scale = 20 * CellWidth * CellHeight;
        return 256 - Math.Min(255, ((a * (CellHeight - v) + b * v) * 21 + scale / 2) / scale);
    }
}
