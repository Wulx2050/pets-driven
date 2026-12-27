namespace Backdrop;

// Derive material keys from broad flat fills. Appearance follows native
// scrolling, even while the artwork is cached. No control text is needed.
readonly record struct Surfaces(bool Enabled, TargetApp Role, bool Dark, int Shell,
    int Selected, int Block, int Message, Rect Composer)
{
    public Palette Colors => Palette.For(Role, Dark);
    // Code contains muted labels as well as primary ink. Keep one even
    // material across the whole block, including its unoccupied space.
    public float CodeTint => Dark ? .605f : .17f;

    public static unsafe Surfaces Measure(byte* rows, int pitch, BackgroundKeys keys, TargetApp role)
    {
        var p = Layout.Page(keys);
        int paper = keys.Keys[0], width = p.X1 - p.X0;
        bool dark = paper >> 16 < 128;
        int Read(int x, int y)
        {
            byte* px = rows + (long)y * pitch + 4 * x;
            return px[3] == 255 ? (px[2] << 16) | (px[1] << 8) | px[0] : -1;
        }
        static int Distance(int tone, int other) =>
            Compositor.Dist(tone >> 16, tone >> 8 & 255, tone & 255, other);
        bool Usable(int tone)
        {
            if (tone < 0) return false;
            int r = tone >> 16, g = tone >> 8 & 255, b = tone & 255;
            return dark ? Math.Max(r, Math.Max(g, b)) < 104 : Math.Min(r, Math.Min(g, b)) >= 209;
        }

        // Require several long runs. Avoid bright badges, warnings, syntax
        // ink and red/green diff highlights even when they occupy a full row.
        Dictionary<int,int> Fields(int left, int top, int right, int bottom)
        {
            Dictionary<int,int> tones = new();
            int step = Math.Clamp((right - left) / 84, 6, 18);
            for (int y = top + 3; y < bottom; y += 6)
            {
                int last = -1, length = 0;
                for (int x = left + 4; x < right - 4; x += step)
                {
                    int tone = Read(x, y);
                    length = tone == last ? length + step : 0;
                    last = tone;
                    if (length < 42 || !Usable(tone)) continue;
                    tones[tone] = tones.GetValueOrDefault(tone) + 1;
                }
            }
            return tones;
        }
        static int Best(Dictionary<int,int> colors, Func<int,bool> test)
        {
            int best = -1, score = 5;
            foreach (var (tone, n) in colors)
                if (n > score && test(tone)) (best, score) = (tone, n);
            return best;
        }
        static bool Neutral(int c) => Math.Abs((c >> 16) - (c & 255)) <= 12 &&
            Math.Abs((c >> 8 & 255) - (c & 255)) <= 10;
        static bool Blue(int c) => (c & 255) - (c >> 16) >= 14 &&
            (c & 255) >= (c >> 8 & 255) && (c >> 8 & 255) > (c >> 16);
        var rail = Fields(0, p.Y0, p.X0, p.Y1);
        int shell = Best(rail, Neutral);
        if (shell < 0 && p.Y0 >= 12)
            shell = Best(Fields(p.X0, 0, p.X1, p.Y0), Neutral);
        int selected = shell < 0 ? -1 : Best(rail, c =>
            (Neutral(c) || Blue(c)) && Distance(c, shell) is >= 7 and <= 54);
        var surfaces = Fields(p.X0, p.Y0, p.X1, p.Y1 - (p.Y1 - p.Y0) / 7);
        int panel = Best(surfaces, c => Neutral(c) && Distance(c, paper) is >= 7 and <= 28);
        int bubble = Best(surfaces, c => Blue(c) && Distance(c, paper) is >= 12 and <= 66);

        // A composer outline is two centered, separated horizontal strokes
        // near the foot of the pane. Do not invent a box on an empty canvas.
        Rect composer = default;
        int mid = (p.X0 + p.X1) / 2, height = p.Y1 - p.Y0;
        int foot = -1;
        for (int y = p.Y1 - 3; y > p.Y1 - height * .27 && width >= 310; y--)
        {
            int key = Read(mid, y);
            if (!Usable(key) || !Neutral(key) || Distance(key, paper) is < 10 or > 55 ||
                Read(mid - width / 8, y) != key || Read(mid + width / 8, y) != key) continue;
            int x0 = mid, x1 = mid;
            while (x0 > p.X0 && Read(x0 - 1, y) == key) x0--;
            while (x1 < p.X1 && Read(x1, y) == key) x1++;
            if (x1 - x0 < width * .30 || x1 - x0 >= width - 10 || Math.Abs(mid * 2 - x0 - x1) > width * .08) continue;
            if (foot < 0)
            {
                if (y < p.Y1 - height * .08) break;
                foot = y;
            }
            else if (foot - y > Math.Max(50, height / 19))
            {
                int extension = Math.Min((foot - y) / 6, (width - x1 + x0) / 4);
                composer = new Rect(Math.Max(x0 - extension, p.X0 + 5), y,
                    Math.Min(x1 + extension, p.X1 - 5), foot);
                break;
            }
        }
        return new(true, role, dark, shell, selected, panel, bubble, composer);
    }
}

readonly record struct Palette(int Base, int Shade, int Line, int Jewel, int Plate, int Letter)
{
    public static Palette For(TargetApp role, bool dark) => (role, dark) switch
    {
        (TargetApp.Codex, false) => new(0xfff4dc, 0x72b2bc, 0xa2682f, 0x12807f, 0xb4ccd0, 0xffcf78),
        (TargetApp.Codex, true) => new(0x092333, 0x135765, 0xffd18a, 0x49c6bb, 0x10455a, 0x976133),
        (TargetApp.Deepseek, false) => new(0xd4fbfa, 0x4b9dea, 0x155594, 0x13acb8, 0x9acfe8, 0x54e1da),
        (TargetApp.Deepseek, true) => new(0x041733, 0x0a4d83, 0x62f5f6, 0x47cefe, 0x123762, 0x0b778a),
        (_, false) => new(0xffebeb, 0x9581e1, 0x774293, 0xc95f9c, 0xd1bbe6, 0xf8a5d2),
        _ => new(0x1e173e, 0x523370, 0xffbb96, 0xcba3ff, 0x432c61, 0x8b426c)
    };

    public static Color Tone(int rgb, int alpha = 255) =>
        Color.FromArgb(alpha, rgb >> 16, rgb >> 8 & 255, rgb & 255);
}
