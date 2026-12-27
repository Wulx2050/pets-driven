using System.Text.Json;
using System.Diagnostics;

namespace Backdrop;

enum TargetApp { Codex, Antigravity, Deepseek, Desktop }
sealed record Target(TargetApp App, long Handle, uint Process, TargetApp? Portrait = null,
    string Image = null, string Source = null, string Position = "auto", int? Opacity = null,
    int Zoom = 100, bool Themed = true, MediaSettings Media = null)
{
    public IntPtr Window => (IntPtr)Handle;
    public Target Identity() => this with { Portrait = null, Position = "auto", Opacity = null, Zoom = 100, Themed = true, Media = null };
    public bool Matches()
    {
        if (!Enum.IsDefined(App) || Window == IntPtr.Zero || !Native.IsWindow(Window)) return false;
        Native.GetWindowThreadProcessId(Window, out uint pid);
        if (pid != Process) return false;
        string path = Native.ImagePathOf(pid)?.ToLowerInvariant() ?? "";
        string exe = Path.GetFileName(path);
        if (App == TargetApp.Desktop)
        {
            // Only attach to the exact executable the rule resolved. Recheck
            // on every poll, including after HWND or PID reuse.
            return !string.IsNullOrWhiteSpace(Image) && Path.IsPathFullyQualified(Image) &&
                Image.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
                path.Equals(Image, StringComparison.OrdinalIgnoreCase) &&
                Source != null && Source.StartsWith("app-", StringComparison.Ordinal);
        }
        if (Environment.GetEnvironmentVariable("PETS_DRIVEN_LAB") == "1" && exe == "harnessfixture.exe") return true;
        return App switch
        {
            TargetApp.Codex => exe is "codex.exe" or "codex desktop.exe" ||
                (exe == "chatgpt.exe" && (path.Contains(@"\openai.codex_") || path.Contains(@"\codex\"))),
            TargetApp.Antigravity => exe is "antigravity.exe" or "antigravity insiders.exe",
            TargetApp.Deepseek => exe is "deepseek harness.exe" or "dsh-desktop.exe",
            _ => false
        };
    }
}

sealed record Frame(int Opacity, Target[] Targets);

sealed class Settings
{
    public string BackgroundPath { get; init; }
    public MediaSettings Media { get; init; }
    public Layout Fit { get; init; }
    public bool Animate => false;
    public bool Enabled => true;
    public bool IsAppEnabled(TargetApp app) => true;
    public double Wash { get; init; }
    public double Calm => InkField.Strength;
    public bool Trace => Environment.GetEnvironmentVariable("PETS_DRIVEN_DIAGNOSTIC") == "1";
    public int EffectiveTolerance(TargetApp app) => app == TargetApp.Antigravity ? 3 : 1;
    public bool BlendSidebar => false;
    public double BlurPx => 0;
    public string Renderer => Environment.GetEnvironmentVariable("PETS_DRIVEN_CPU") == "1" ? "cpu" : "auto";
    public Settings Clone() => (Settings)MemberwiseClone();
}

static class Program
{
    // Rust owns the lifecycle. Only validated application/window/process triples can be
    // attached, one compositor each. The images are immutable build resources.
    static readonly Dictionary<Target, Backdrop> Engines = new();
    static readonly object Gate = new();

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length != 1 || args[0] != "--pipe" || !Console.IsInputRedirected) return 2;
        Console.InputEncoding = new System.Text.UTF8Encoding(false);
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try { Task.Run(WindowCapture.RequestBorderlessAsync).Wait(1500); } catch { }
        using var status = new System.Threading.Timer(_ => Report(), null, 500, 900);
        try
        {
            while (Console.ReadLine() is string line)
            {
                if (line.Length > 65536) break;
                Frame frame;
                try { frame = JsonSerializer.Deserialize<Frame>(line); }
                catch (JsonException) { continue; }
                if (frame?.Targets == null) break;
                lock (Gate) Reconcile(frame);
            }
        }
        finally
        {
            lock (Gate)
            {
                foreach (var engine in Engines.Values) engine.Dispose();
                Engines.Clear();
            }
        }
        return 0;
    }

    static void Reconcile(Frame frame)
    {
        var valid = new Dictionary<Target, Target>();
        foreach (var input in frame.Targets)
        {
            if (input == null || !input.Matches()) continue;
            var role = input.Portrait ?? input.App;
            if (role is not (TargetApp.Codex or TargetApp.Antigravity or TargetApp.Deepseek)) continue;
            valid[input.Identity()] = input;
        }
        foreach (var key in Engines.Keys.Where(k => !valid.ContainsKey(k)).ToArray())
        {
            Engines[key].Dispose();
            Engines.Remove(key);
        }
        foreach (var (target, style) in valid)
        {
            var portrait = style.Portrait ?? style.App;
            string file = Path.Combine(AppContext.BaseDirectory, "portraits", portrait.ToString().ToLowerInvariant() + ".png");
            if (!File.Exists(file)) continue;
            string pos = style.Position is "left" or "right" or "center" ? style.Position : "auto";
            var options = new Settings
            {
                Fit = new Layout(portrait, pos, Math.Clamp(style.Zoom, 55, 135), target.App == TargetApp.Desktop,
                    Themed: style.Themed && target.App != TargetApp.Desktop),
                BackgroundPath = file,
                Media = style.Media,
                Wash = 1 - Math.Clamp(style.Opacity ?? frame.Opacity, 5,
                    target.App == TargetApp.Desktop ? 65 : 90) / 100.0
            };
            if (Engines.TryGetValue(target, out var engine)) engine.UpdateSettings(options);
            else Engines[target] = new Backdrop(target, options);
        }
        Report();
    }

    static void Report()
    {
        lock (Gate)
        {
            try
            {
                var rows = Engines.Values.Select(e => new
                {
                    app = e.App.ToString().ToLowerInvariant(),
                    source = e.Source,
                    attached = e.IsAttached,
                    visible = e.Showing,
                    media = e.MediaState,
                    stage = e.Stage,
                    engine = e.Status.Contains("CPU", StringComparison.OrdinalIgnoreCase) ? "cpu" : "gpu"
                }).ToArray();
                Console.WriteLine(JsonSerializer.Serialize(rows));
                Console.Out.Flush();
            }
            catch (IOException) { Environment.Exit(0); }
        }
    }
}
