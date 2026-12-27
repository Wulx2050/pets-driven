// The native glyph can be completely unpainted yet unreadable on the
// resulting background. Measure adjacent flat pixels after source-over.
static unsafe partial class Proof
{
    static readonly double[] Linear = Enumerable.Range(0, 256).Select(i =>
        i <= 10 ? i / 3294.6 : Math.Pow((i / 255.0 + .055) / 1.055, 2.4)).ToArray();

    static double Ratio(uint a, uint b)
    {
        static double L(uint c) => .2126 * Linear[c >> 16 & 255] +
            .7152 * Linear[c >> 8 & 255] + .0722 * Linear[c & 255];
        double x = L(a), y = L(b);
        return (Math.Max(x, y) + .05) / (Math.Min(x, y) + .05);
    }

    static void CheckContrast(Chat c, byte* rows, int pitch, uint[] layer, string device,
        uint[] painting = null)
    {
        uint Source(int x, int y) => ((uint*)(rows + y * pitch))[x] & 0xffffff;
        uint Result(int x, int y)
        {
            uint fg = layer[c.W * y + x], bg = Source(x, y);
            uint Channel(int s) => (fg >> s & 255) + ((bg >> s & 255) * (255 - (fg >> 24)) + 127) / 255;
            return Channel(16) << 16 | Channel(8) << 8 | Channel(0);
        }
        uint paper = c.Night ? 0x202123u : 0xffffffu;
        uint ink = c.Night ? 0xe6e7ebu : 0x252830u;
        uint muted = c.Night ? 0xadb3bdu : 0x666b72u;
        var scores = new List<string>();
        void Text(string name, int left, int top, int width, int height, uint color, uint surface)
        {
            double lowest = double.PositiveInfinity;
            for (int y = top; y < top + height; y++)
            for (int x = left; x < left + width; x++)
            {
                if (Source(x, y) != color) continue;
                for (int d = 1; d <= 4; d++)
                {
                    Sample(x + d, y); Sample(x - d, y);
                    Sample(x, y + d); Sample(x, y - d);
                }
                void Sample(int i, int j)
                {
                    if (Source(i, j) == surface)
                        lowest = Math.Min(lowest, Ratio(Result(x, y), Result(i, j)));
                }
            }
            Require(double.IsFinite(lowest) && lowest >= 4.5,
                $"{c.Name} {device} {name} minimum contrast {lowest:F3}");
            scores.Add($"{name}={lowest:F3}");
        }
        Text("body", c.Start, 230, 360, 35, ink, paper);
        Text("detail", c.Start, 190, 140, 30, c.Night ? muted : 0x757678u, paper);
        Text("table", c.Start, 350, 350, 35, muted, paper);
        Text("rail", 14, 350, 145, 80, muted, c.Night ? 0x18191cu : 0xf8f8fcu);
        Text("code", c.Start + 10, 590, 140, 32, muted, c.Night ? 0x2b2d32u : 0xf6f7f9u);
        Text("message", c.End - 276, 140, 266, 32, ink, c.Night ? 0x283f5cu : 0xe8f2fcu);
        Text("composer", c.Start + 14, c.H - 102, 234, 72, muted, paper);
        int right = c.End - 121, mid = c.H - 45;
        double arc = 1, track = 1;
        for (int offset = 4; offset <= 6; offset++)
        {
            arc = Math.Max(arc, Ratio(Result(right, mid), Result(right + offset, mid)));
            track = Math.Max(track, Ratio(Result(right, mid), Result(right - offset, mid)));
        }
        Console.WriteLine($"contrast {device} {c.Name} {string.Join(" ", scores)} arc={arc:F3} track={track:F3}");
        Require(arc >= 3 && track >= 1.15, $"{c.Name} {device} lost the native context indicator");
        Require(Ratio(paper, Result(right, mid)) < 1.04, $"{c.Name} {device} tinted the center of the meter");
        if (painting != null && c.Name is "theme" or "theme-night")
        {
            // The spaced-out table labels should sit on one reading surface.
            // Outside the independently colored controls, keep the full scene.
            double Retained(int x, int y)
            {
                int i = y * c.W + x;
                double expected = (painting[i] >> 24) * c.Opacity / 100.0;
                return (layer[i] >> 24) / expected;
            }
            Require(Retained(c.End - 78, 492) > .98, $"{device} washed out the open sky");
            Require(Retained(c.Start + 68, 364) < .33, $"{device} isolated table labels");
            Require(Retained(c.End - 85, 102) > .98, $"{device} halo above user message");
            Require(Retained(c.Start - 18, 644) > .98, $"{device} halo beside code");
            Require(Retained(c.Start - 50, c.H - 91) > .98, $"{device} halo around input");
        }
    }
}
