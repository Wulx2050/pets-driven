using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Backdrop;

// The engine. One thread owns everything that touches the Codex window: the overlay
// window, the window-event hooks, the capture session and the renderer, so no window
// call ever crosses threads. The tray UI only passes settings in and reads Status.
sealed unsafe class Backdrop : IDisposable
{
    const int PollMs = 500;
    const int FadeInMs = 160;
    const int MoveFadeInMs = 40;
    const int FreshFrameWaitMs = 150;
    const int SystemAnimationMs = 260;   // restore / desktop-switch animation to wait out

    readonly TargetApp _app;
    readonly Target _target;
    public bool IsAttached => _codex != IntPtr.Zero && _haveFrame && _keys.IsSet && _shownPrepared != null;
    public bool Showing => IsAttached && _visible && !_covered && !_shield.Opaque;
    public string MediaState { get; private set; }
    // Publish only geometry, sampled from the immutable preparation actually
    // being displayed. The interactive pet window can itself cover the page.
    // The host independently requires the same foreground HWND, PID and rect.
    public object Stage
    {
        get
        {
            var frame = _shownPrepared;
            if (!_visible || _kind != FrameKind.Page || _shield.Active || frame == null ||
                frame.Fit.Scene.IsEmpty || frame.Fit.Scene != Layout.Page(_keys) ||
                !Native.GetWindowRect(_target.Window, out var r) ||
                !TryGetOrigin(_target.Window, frame.Width, frame.Height, out int x, out int y)) return null;
            var page = frame.Fit.Scene;
            return new
            {
                hwnd = _target.Handle, pid = _target.Process,
                window = new[] { r.Left, r.Top, r.Width, r.Height },
                pane = new[] { x + page.X0, y + page.Y0, page.X1 - page.X0, page.Y1 - page.Y0 }
            };
        }
    }
    readonly string _appName;
    readonly Thread _thread;
    readonly AutoResetEvent _wake = new(false);
    volatile bool _stop;
    volatile Settings _pendingSettings;

    public string Status { get; private set; } = "Starting";

    // Set by the engine on every pass of its loop, which wakes at least twice a second.
    long _heartbeat = Environment.TickCount64;
    const int StallMs = 15000;

    public TargetApp App => _app;
    public string Source => _target.Source;
    Layout? _layout;
    long _lastSideScan;
    Layout CurrentLayout => _layout ?? _settings.Fit;
    public string AppName => _appName;

    public Backdrop(Target target, Settings settings)
    {
        _target = target;
        _app = target.App;
        _appName = _app.ToString();
        _pendingSettings = settings.Clone();
        _thread = new Thread(Run) { IsBackground = true, Name = ($"Backdrop {_appName} engine") };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
        new Thread(Watchdog) { IsBackground = true, Name = ($"Backdrop {_appName} watchdog") }.Start();
    }

    // The overlay belongs to Codex's window, so Windows ties its input to Codex's: a call
    // the engine makes while Codex is frozen (updating, closing) can block it for good, and
    // Windows then ends the app as hung. A stalled engine cannot be unstuck from outside, so
    // the watchdog starts a fresh copy, which waits for this one, and ends this one.
    void Watchdog()
    {
        while (!_stop)
        {
            Thread.Sleep(2000);
            long stalled = Environment.TickCount64 - Interlocked.Read(ref _heartbeat);
            if (_stop || stalled < StallMs) continue;
            // The Rust supervisor owns restarts and closes the input pipe at exit.
            Environment.Exit(7);
        }
    }

    public void UpdateSettings(Settings s)
    {
        _pendingSettings = s.Clone();
        _wake.Set();
    }

    // ---- Engine thread state ----------------------------------------------------------

    readonly Stopwatch _clock = Stopwatch.StartNew();
    Settings _settings;
    Native.WinEventProc _hookProc;
    IntPtr _foregroundHook;
    readonly List<IntPtr> _hooks = new();

    GpuDevice _gpu;
    WindowCapture _capture;
    IRenderer _renderer;
    IntPtr _codex;
    int _gpuFailures;
    long _retryAt, _nextPoll, _minimizedAt = -1;
    long _lastFrame, _due = -1;
    bool Paused => _inMoveSize || (_covered && _visible && _fadeStart < 0) || _minimizedAt >= 0;
    bool _resumed;

    // Visibility: the overlay shows only when Codex is visible and a fresh frame is ready,
    // then fades in, so it never appears over a restore animation or with outdated content.
    bool _wantVisible, _visible, _inMoveSize, _covered;
    int _codexW, _codexH;
    long _showRequestedAt = -1, _showNotBefore;
    bool _freshSinceRequest, _returningFromHidden, _returningFromMove;
    int _fadeDuration = FadeInMs;
    long _fadeStart = -1;
    float _opacity;

    // Content changes replace the mask, never the HWND or its entrance animation.
    FrameKind _kind;
    PreviewMask _shield;

    bool _haveFrame, _keysDirty = true, _redraw;
    long _lastKeyScan;
    bool _unscanned;
    BackgroundKeys _keys, _pendingKeys;

    Wallpaper _wall;
    string _wallPath;
    PreparedWallpaper _prepared, _shownPrepared;
    ThemeMedia _media;
    PreparedWallpaper _mediaLayout;
    long _mediaRetryAt;
    Task<PreparedWallpaper> _prepTask;
    int _frameIndex, _shownFrame = -1;
    long _nextFrameAt;

    long _statSince, _statRenders, _statFrames, _statDelay, _statDelayMax, _statWork;
    long _frameArrived;

    void Run()
    {
        _hookProc = OnWinEvent;
        _foregroundHook = Native.SetWinEventHook(Native.EVENT_SYSTEM_FOREGROUND, Native.EVENT_SYSTEM_FOREGROUND, IntPtr.Zero,
            _hookProc, 0, 0, Native.WINEVENT_OUTOFCONTEXT | Native.WINEVENT_SKIPOWNPROCESS);
        var handles = new[] { _wake.SafeWaitHandle.DangerousGetHandle() };
        while (!_stop)
        {
            Interlocked.Exchange(ref _heartbeat, Environment.TickCount64);
            Native.MsgWaitForMultipleObjectsEx(1, handles, (uint)NextTimeout(), Native.QS_ALLINPUT, Native.MWMO_INPUTAVAILABLE);
            PumpMessages();
            if (_stop) break;
            try { Step(); }
            catch (Exception ex) { Fail(ex); }
        }
        Detach();
        if (_foregroundHook != IntPtr.Zero) Native.UnhookWinEvent(_foregroundHook);
        try { _prepTask?.Wait(2000); } catch { }
        _wall?.Dispose();
        _gpu?.Dispose();
    }

    void PumpMessages()
    {
        while (Native.PeekMessage(out var msg, IntPtr.Zero, 0, 0, Native.PM_REMOVE))
        {
            Native.TranslateMessage(ref msg);
            Native.DispatchMessage(ref msg);
        }
    }

    int NextTimeout()
    {
        long now = _clock.ElapsedMilliseconds;
        long t = _nextPoll - now;
        if (Paused || _renderer == null) return (int)Math.Clamp(t, 0, PollMs);
        if (_due >= 0) t = Math.Min(t, _due - now);
        if (_fadeStart >= 0 || _showRequestedAt >= 0) t = Math.Min(t, 8);
        if (Animating) t = Math.Min(t, _nextFrameAt - now);
        if (_media != null && _wantVisible && !_shield.Active && !_covered &&
            _keys.IsSet && _haveFrame && _shownPrepared != null)
            t = Math.Min(t, _media.Due - now);
        if (_unscanned || _pendingKeys.IsSet) t = Math.Min(t, _lastKeyScan + 260 - now);
        return (int)Math.Clamp(t, 0, PollMs);
    }

    bool Animating => _visible && !_covered && _prepared != null && _prepared.Frames.Length > 1 && _settings is { Animate: true };

    void Step()
    {
        long now = _clock.ElapsedMilliseconds;
        var pending = _pendingSettings;
        if (pending != null && !ReferenceEquals(pending, _settings)) ApplySettings(pending);
        if (_resumed)
        {
            // After sleep the capture session and the device may be stale; rebuild both.
            _resumed = false;
            Log("resumed from sleep; reattaching");
            Detach();
            DropDevice();
            _retryAt = now + 1500;
        }
        if (now >= _nextPoll)
        {
            _nextPoll = now + PollMs;
            Poll(now);
        }
        if (_renderer == null) return;
        if (_capture?.Failure is { } captureFailure)
            throw new InvalidOperationException("Window capture failed", captureFailure);
        // Keep only the newest capture while dragging. Do not copy/read back frames,
        // scan colors or prepare all GIF frames at each intermediate window size.
        if (Paused) { PauseMedia(); LogStats(now); return; }

        // WGC may offer a frame per display refresh while a token streams.
        // Keep only the newest one and cap mask work independently of UI input.
        long started = Stopwatch.GetTimestamp();
        long earliest = _lastFrame + (_renderer is CpuRenderer ? 62 : 30);
        bool changed = false;
        if (!_haveFrame || now >= earliest)
        {
            _due = -1;
            changed = TakeFrame();
            if (changed) _lastFrame = now;
        }
        else if (_capture.HasFrame) _due = earliest;
        if (_capture?.Closed == true) { Detach(); return; }
        if (!_haveFrame) return;

        // Electron often emits an empty startup frame followed by exactly one
        // fully painted frame. Remember that last frame until the scan timer fires,
        // even when all changes were coalesced into the same 250 ms interval.
        _unscanned |= changed;
        PreviewMask? sampled = null;
        if (_keysDirty || ((_unscanned || _pendingKeys.IsSet) && now - _lastKeyScan > 250))
        {
            _unscanned = false;
            _lastKeyScan = now;
            _keysDirty = false;
            changed |= DetectKeys(out sampled);
        }
        if (!_keys.IsSet) { PauseMedia(); return; }
        if (changed || sampled.HasValue) changed |= UpdateShield(sampled);
        changed |= UpdateWallpaper(now);
        changed |= UpdateMedia(now);
        changed |= UpdateVisibility(now);
        changed |= _redraw;
        _redraw = false;

        if (changed && _prepared != null && (_visible || _showRequestedAt >= 0) &&
            TryGetOrigin(_codex, _renderer.Width, _renderer.Height, out int x, out int y))
        {
            _renderer.Render(_visible ? _opacity : 0, x, y);
            long done = Stopwatch.GetTimestamp();
            _statRenders++;
            _statWork += done - started;
            if (_frameArrived != 0)
            {
                // Time from a captured frame reaching this process to its composited copy
                // being handed to the compositor.
                long delay = done - _frameArrived;
                _statFrames++;
                _statDelay += delay;
                _statDelayMax = Math.Max(_statDelayMax, delay);
                _frameArrived = 0;
            }
        }
        LogStats(now);
    }

    void ApplySettings(Settings s)
    {
        bool first = _settings == null;
        if (!first && _settings.Media != s.Media) ReleaseMedia();
        if (first || _settings.Fit != s.Fit) _layout = null;
        _settings = s;
        string wallPath = s.IsAppEnabled(_app) ? s.BackgroundPath : "";
        if (_wallPath != wallPath)
        {
            var old = _wall;
            if (old != null)
            {
                // A running preparation may still read the old frames.
                if (_prepTask != null) _prepTask.ContinueWith(_ => old.Dispose());
                else old.Dispose();
            }
            _wall = null;
            _prepared = _shownPrepared = null;
            _wallPath = wallPath;
            _frameIndex = 0;
            if (!string.IsNullOrEmpty(_wallPath) && File.Exists(_wallPath))
            {
                try { _wall = Wallpaper.AcquireShared(_wallPath); }
                catch (Exception ex) { Log("wallpaper load failed: " + ex.Message); }
            }
        }
        _keysDirty = true;
        _redraw = true;
        if (_renderer != null)
        {
            _renderer.SetCalm(s.Calm);
            _renderer.SetWash(s.Wash);
            if (_keys.IsSet) _renderer.SetKeys(_keys, s.EffectiveTolerance(_app));
        }
        if (!first && _renderer != null && s.Renderer != (_renderer is CpuRenderer ? "cpu" : "auto"))
        {
            Detach(); // switch renderer on the next poll
            _gpuFailures = 0;
        }
        _nextPoll = 0;
    }

    // ---- Attach / detach -----------------------------------------------------------------

    void Poll(long now)
    {
        var s = _settings;
        if (!s.IsAppEnabled(_app))
        {
            if (_codex != IntPtr.Zero) Detach();
            Status = "Paused";
            return;
        }
        if (_codex != IntPtr.Zero && !_target.Matches()) Detach();
        if (Native.IsIconic(_target.Window) || Native.IsCloaked(_target.Window))
        {
            if (_minimizedAt < 0) _minimizedAt = now;
            if (_visible) Hide();
            if (_codex != IntPtr.Zero && now - _minimizedAt > 3500)
            {
                // Long-minimized windows should not pin D3D swap chains.
                Detach();
                DropDevice();
                _prepared = _shownPrepared = null;
            }
            return;
        }
        _minimizedAt = -1;
        // Codex frozen (restarting for an update, closing, busy): let go of its window before
        // any call can wait on it, and come back once it answers again.
        if (_codex != IntPtr.Zero && Native.IsHungAppWindow(_codex))
        {
            Log($"{_appName} is not responding; stepping aside until it does");
            Detach();
            _retryAt = now + 1000;
        }
        if (_codex == IntPtr.Zero)
        {
            if (now < _retryAt) return;
            IntPtr h = _target.Matches() ? _target.Window : IntPtr.Zero;
            if (h == IntPtr.Zero) { Status = ($"Waiting for {_appName}"); return; }
            if (Native.IsHungAppWindow(h)) { Status = ($"Waiting for {_appName} to respond"); return; }
            Attach(h);
            if (_codex == IntPtr.Zero) return;
        }
        if (!_inMoveSize) OnCodexMoved();
        RefreshVisibility();
        if (_wall == null)
            Status = string.IsNullOrEmpty(s.BackgroundPath) ? "Choose a background" : "Background could not be loaded";
    }

    void Attach(IntPtr h)
    {
        try
        {
            _gpu ??= new GpuDevice();
            _renderer = CreateRenderer();
            _codex = h;
            _renderer.Window.SetOwner(h);
            _renderer.SetCalm(_settings.Calm);
            _renderer.SetWash(_settings.Wash);
            _renderer.Window.Resumed += OnResumed;
            _capture = new WindowCapture(h, _gpu.WinRTDevice, () => _wake.Set());
            Native.GetWindowThreadProcessId(h, out uint pid);
            foreach (var (min, max) in new[]
            {
                (Native.EVENT_OBJECT_DESTROY, Native.EVENT_OBJECT_LOCATIONCHANGE),
                (Native.EVENT_OBJECT_CLOAKED, Native.EVENT_OBJECT_UNCLOAKED),
                (Native.EVENT_SYSTEM_MOVESIZESTART, Native.EVENT_SYSTEM_MOVESIZEEND),
                (Native.EVENT_SYSTEM_MINIMIZESTART, Native.EVENT_SYSTEM_MINIMIZEEND),
            })
                _hooks.Add(Native.SetWinEventHook(min, max, IntPtr.Zero, _hookProc, pid, 0, Native.WINEVENT_OUTOFCONTEXT));
            _haveFrame = false;
            _keysDirty = true;
            _keys = default;
            _shownFrame = -1;
            _shownPrepared = null;
            _visible = false;
            _inMoveSize = false;
            _returningFromMove = false;
            _codexW = _codexH = 0;
            OnCodexMoved();
            Status = $"Attached ({_renderer.Name})";
            Log($"[{_appName}] attached to window 0x{h:X} with the {_renderer.Name} renderer");
        }
        catch (Exception ex)
        {
            Log("attach failed: " + ex);
            Detach();
            DropDevice();
            Status = "Capture failed; retrying";
            _retryAt = _clock.ElapsedMilliseconds + 3000;
        }
    }

    IRenderer CreateRenderer()
    {
        if (_settings.Renderer != "cpu" && _gpuFailures < 3)
        {
            try { return new GpuRenderer(_gpu, caption: $"Backdrop - {_appName}"); }
            catch (Exception ex)
            {
                _gpuFailures++;
                Log("GPU renderer unavailable, using the CPU renderer: " + ex.Message);
            }
        }
        return new CpuRenderer(_gpu, caption: $"Backdrop - {_appName}");
    }

    void Detach()
    {
        foreach (var hook in _hooks) if (hook != IntPtr.Zero) Native.UnhookWinEvent(hook);
        _hooks.Clear();
        // The overlay is owned by Codex's window. Destroy it before the capture, whose
        // teardown can stall while Codex is closing, so Codex never waits on this thread.
        if (_renderer != null)
        {
            // Ownership first: it is what ties this thread's input to Codex's.
            Native.ShowWindow(_renderer.Window.Handle, Native.SW_HIDE);
            _renderer.Window.SetOwner(IntPtr.Zero);
            _renderer.Window.Resumed -= OnResumed;
            _renderer.Dispose();
            _renderer = null;
        }
        ReleaseMedia();
        _capture?.Dispose();
        _capture = null;
        _codex = IntPtr.Zero;
        _layout = null;
        _visible = false;
        _haveFrame = false;
        _pendingKeys = default;
        _kind = FrameKind.Page;
        _shield = default;
        _due = -1;
        _showRequestedAt = -1;
        _fadeStart = -1;
    }

    void DropDevice()
    {
        _gpu?.Dispose();
        _gpu = null;
    }

    // Device lost (driver update, sleep), capture failure or a renderer bug: start over
    // with a fresh device. Repeated GPU failures fall back to the CPU renderer.
    void Fail(Exception ex)
    {
        Log("engine failure: " + ex);
        if (_renderer is GpuRenderer) _gpuFailures++;
        Detach();
        DropDevice();
        Status = "Recovering";
        _retryAt = _clock.ElapsedMilliseconds + 1000;
    }

    // Raised inside the overlay's window procedure, so the rebuild happens in Step.
    void OnResumed() => _resumed = true;

    // ---- Window events -------------------------------------------------------------------

    void OnWinEvent(IntPtr hook, uint evt, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
    {
        try
        {
            if (evt == Native.EVENT_SYSTEM_FOREGROUND)
            {
                // Any activation can uncover or cover Codex; re-check right away so the
                // wallpaper resumes the moment the user tabs back in.
                if (_codex != IntPtr.Zero) RefreshVisibility();
                return;
            }
            if (hwnd != _codex || idObject != 0 || idChild != 0) return;
            switch (evt)
            {
                case Native.EVENT_OBJECT_DESTROY:
                    Detach();
                    break;
                case Native.EVENT_OBJECT_LOCATIONCHANGE:
                    OnCodexMoved();
                    break;
                case Native.EVENT_SYSTEM_MOVESIZESTART:
                    // Show plain Codex while the window is dragged or resized; the copy
                    // comes back in place when the user lets go.
                    _inMoveSize = true;
                    RefreshVisibility();
                    break;
                case Native.EVENT_SYSTEM_MOVESIZEEND:
                    _inMoveSize = false;
                    _returningFromMove = true;
                    _keysDirty = _redraw = true;
                    RefreshVisibility();
                    break;
                default:
                    RefreshVisibility();
                    break;
            }
        }
        catch (Exception ex) { Fail(ex); }
    }

    void OnCodexMoved()
    {
        if (_renderer == null || !Native.TryGetFrameBounds(_codex, out var bounds)) return;
        bool resized = _codexW != 0 && (bounds.Width != _codexW || bounds.Height != _codexH);
        _codexW = bounds.Width;
        _codexH = bounds.Height;
        if (resized && _visible && !_inMoveSize)
        {
            // Maximize, restore or snap: Windows animates the size change. Show plain Codex
            // until it is over and a frame at the new size has arrived.
            Hide();
            _returningFromHidden = true;
            return;
        }
        if (!_inMoveSize && _renderer.Width > 0 && TryGetOrigin(_codex, _renderer.Width, _renderer.Height, out int x, out int y))
            _renderer.Move(x, y);
    }

    void RefreshVisibility()
    {
        if (_codex == IntPtr.Zero || _renderer == null) return;
        bool away = !Native.IsWindowVisible(_codex) || Native.IsIconic(_codex) || Native.IsCloaked(_codex);
        if (away) _returningFromHidden = true;
        _wantVisible = _settings.Enabled && !_inMoveSize && !away;
        if (!_wantVisible && _visible) Hide();
        bool covered = _wantVisible && IsFullyCovered();
        if (covered != _covered) Trace(covered ? "covered, animation paused" : "uncovered");
        _covered = covered;
        if (_visible) KeepAboveCodex();
    }

    bool UpdateVisibility(long now)
    {
        if (!_wantVisible)
        {
            _showRequestedAt = -1;
            return false;
        }
        if (!_visible)
        {
            if (_showRequestedAt < 0)
            {
                _showRequestedAt = now;
                // TakeFrame has already consumed the latest frame on this pass.
                // After a drag, do not discard that freshness and wait another 150 ms.
                _freshSinceRequest = _returningFromMove && _frameArrived != 0;
                _fadeDuration = _returningFromMove ? MoveFadeInMs : FadeInMs;
                _returningFromMove = false;
                // Coming back from minimized, hidden or another desktop, Windows animates the
                // real window first; the copy fades in once that animation is over.
                _showNotBefore = _returningFromHidden && Native.WindowAnimationsEnabled() ? now + SystemAnimationMs : now;
                _returningFromHidden = false;
                Trace("show requested");
            }
            bool ready = _prepared != null && MediaState != "loading" && now >= _showNotBefore &&
                         (_freshSinceRequest || now - _showRequestedAt >= FreshFrameWaitMs);
            if (!ready) return false;
            _showRequestedAt = -1;
            Show();
            _fadeStart = now;
            _opacity = 0;
            return true;
        }
        if (_fadeStart >= 0)
        {
            _opacity = Math.Min(1f, (now - _fadeStart) / (float)_fadeDuration);
            if (_opacity >= 1)
            {
                _fadeStart = -1;
                Trace("fade-in complete");
            }
            return true;
        }
        return false;
    }

    void Show()
    {
        // Replace whatever the swap chain held from before the hide with a transparent
        // frame, so the first composited frame can never be an outdated copy.
        if (TryGetOrigin(_codex, _renderer.Width, _renderer.Height, out int x, out int y)) _renderer.Render(0, x, y);
        _visible = true;
        KeepAboveCodex(show: true);
        Trace("overlay shown");
    }

    void Hide()
    {
        Native.ShowWindow(_renderer.Window.Handle, Native.SW_HIDE);
        _visible = false;
        _showRequestedAt = -1;
        _frameArrived = 0;
        Trace("overlay hidden");
        _fadeStart = -1;
        _opacity = 0;
    }

    // Keeps the overlay directly above Codex, never above other apps. Ownership normally
    // does this; activation of other windows is checked anyway.
    void KeepAboveCodex(bool show = false)
    {
        IntPtr overlay = _renderer.Window.Handle;
        IntPtr above = Native.GetWindow(_codex, Native.GW_HWNDPREV);
        if (above == overlay && !show) return;
        if (above == overlay) above = Native.GetWindow(overlay, Native.GW_HWNDPREV);
        uint flags = Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE | (show ? Native.SWP_SHOWWINDOW : 0);
        Native.SetWindowPos(overlay, above, 0, 0, 0, 0, flags);
        if (((long)Native.GetWindowLongPtr(overlay, Native.GWL_EXSTYLE) & Native.WS_EX_TOPMOST) != 0)
            Native.SetWindowPos(overlay, Native.HWND_NOTOPMOST, 0, 0, 0, 0, Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE);
    }

    // True when one opaque window above Codex hides it completely; the wallpaper then
    // stops animating.
    bool IsFullyCovered()
    {
        if (!Native.TryGetFrameBounds(_codex, out var c)) return false;
        IntPtr overlay = _renderer.Window.Handle;
        for (IntPtr h = Native.GetWindow(_codex, Native.GW_HWNDPREV); h != IntPtr.Zero; h = Native.GetWindow(h, Native.GW_HWNDPREV))
        {
            if (h == overlay || !Native.IsWindowVisible(h) || Native.IsIconic(h) || Native.IsCloaked(h)) continue;
            if (((long)Native.GetWindowLongPtr(h, Native.GWL_EXSTYLE) & Native.WS_EX_TRANSPARENT) != 0) continue;
            if (!Native.TryGetFrameBounds(h, out var r)) continue;
            if (r.Left <= c.Left && r.Top <= c.Top && r.Right >= c.Right && r.Bottom >= c.Bottom) return true;
        }
        return false;
    }

    // Maps the captured frame onto the screen: the capture covers either the full window
    // rect or the DWM visible frame bounds, depending on window state.
    static bool TryGetOrigin(IntPtr codex, int w, int h, out int x, out int y)
    {
        x = y = 0;
        if (!Native.GetWindowRect(codex, out var wr)) return false;
        if (wr.Width == w && wr.Height == h) { x = wr.Left; y = wr.Top; return true; }
        if (Native.TryGetFrameBounds(codex, out var fr)) { x = fr.Left; y = fr.Top; return true; }
        x = wr.Left; y = wr.Top;
        return true;
    }

    // ---- Frames, keys and wallpaper ------------------------------------------------------

    bool TakeFrame()
    {
        long arrived = 0;
        using var frame = _capture?.TakeLatest(out arrived);
        if (frame == null) return false;
        var size = frame.ContentSize;
        if (size.Width <= 0 || size.Height <= 0) return false;
        IntPtr texture = GpuDevice.TextureOf(frame.Surface);
        bool resized = _renderer.Width != size.Width || _renderer.Height != size.Height;
        try { _renderer.SetCapture(texture, size.Width, size.Height); }
        finally { Marshal.Release(texture); }
        if (resized)
        {
            if (_visible) Hide();
            _keysDirty = true;
            _keys = _pendingKeys = default;
            _kind = FrameKind.Page;
            _shield = default;
            _renderer.SetPreview(default);
            _prepared = _shownPrepared = null;
            _layout = null;
        }

        _frameArrived = arrived;
        _haveFrame = true;
        if (_showRequestedAt >= 0) _freshSinceRequest = true;
        return true;
    }

    bool DetectKeys(out PreviewMask? sampled)
    {
        BackgroundKeys? found = null;
        PreviewMask? probe = null;
        bool blend = _settings.BlendSidebar;
        int current = _keys.IsSet ? _keys.Keys[0] : -1;
        var kind = FrameKind.Page;
        _renderer.ReadCapture((rows, pitch, w, h) =>
        {
            // Reuse a scheduled layout read. Between scans only the small
            // probe needs to cross from GPU to CPU.
            if (_app != TargetApp.Desktop && _keys.IsSet)
                probe = PreviewMask.Inspect(rows, pitch, w, h, _keys);
            found = KeyDetector.Detect(rows, pitch, w, h, blend, current, _app);
            if (found is not { } f) return;
            kind = KeyDetector.Classify(rows, pitch, w, h, f, current, _app);
            if (probe is { Active: true, Opaque: false } && f.Keys[0] == current)
                kind = FrameKind.Dialog; // a large white image can outvote the original paper
            if (kind == FrameKind.Page && _app != TargetApp.Desktop &&
                KeyDetector.EmptyTransition(rows, pitch, _keys, f))
            {
                found = _keys;
                return;
            }
            bool same = f.SameAs(_keys);
            if (kind == FrameKind.Page && (!_keys.IsSet || same || f.SameAs(_pendingKeys)) &&
                (_layout == null || !same || _clock.ElapsedMilliseconds - _lastSideScan >= 5000))
            {
                _layout = _settings.Fit.Arrange(rows, pitch, w, h, f, same ? _layout : null);
                _lastSideScan = _clock.ElapsedMilliseconds;
            }
        });
        sampled = probe;
        if (found == null) kind = FrameKind.Media;
        bool changed = kind != _kind;
        _kind = kind;
        if (changed) Trace($"content: {kind}");
        if (kind != FrameKind.Page || found is not { } keys)
        {
            // A photo must never train the page detector or replace its artwork.
            _pendingKeys = default;
            return changed;
        }
        if (keys.SameAs(_keys))
        {
            _pendingKeys = default;
            return changed;
        }
        // Other changes (theme switch, sidebar shown or hidden) must persist across two scans,
        // so a frame caught mid-transition never flashes the sidebar or the background.
        if (_keys.IsSet && !keys.SameAs(_pendingKeys))
        {
            _pendingKeys = keys;
            return changed;
        }
        _pendingKeys = default;
        // Apply the new clip to the current capture immediately. The old
        // painting contains no captured pixels and stays until its replacement
        // is ready. A different HWND or capture size still invalidates both.
        _keys = keys;
        sampled = null; // the pending mask was measured against the old page
        _renderer.SetKeys(keys, _settings.EffectiveTolerance(_app));
        Log($"[{_appName}] {keys}");
        return true;
    }

    bool UpdateShield(PreviewMask? sampled)
    {
        var next = _app == TargetApp.Desktop
            ? (_kind == FrameKind.Page ? default : PreviewMask.Hidden)
            : sampled ?? _renderer.Probe(_keys);
        if (next == _shield) return false;
        if (_shield.Active != next.Active || _shield.Opaque != next.Opaque)
            Trace(next.Opaque ? "preview: protected" : next.Active ? "preview: dim" : "preview: clear");
        _shield = next;
        _renderer.SetPreview(next);
        return true;
    }

    bool UpdateWallpaper(long now)
    {
        if (_wall == null || _layout == null) return false;

        // Keep drawing the previous painting through the live clip until
        // the replacement exactly matches the current window and layout.
        if (_prepTask is { IsCompleted: true })
        {
            if (_prepTask.IsCompletedSuccessfully)
            {
                var p = _prepTask.Result;
                if (p.Source == _wall && p.Width == _renderer.Width && p.Height == _renderer.Height &&
                    p.Fit == CurrentLayout && p.BlurPx == _settings.BlurPx) _prepared = p;
            }
            else if (_prepTask.IsFaulted) Log($"[{_appName}] wallpaper prepare failed: " + _prepTask.Exception?.GetBaseException().Message);
            _prepTask = null;
        }
        if (_prepTask == null && NeedsPrepare())
        {
            var wall = _wall;
            var s = _settings;
            int w = _renderer.Width, h = _renderer.Height;
            var layout = CurrentLayout;
            _prepTask = Task.Run(() => wall.Prepare(w, h, layout, s.BlurPx));
            _prepTask.ContinueWith(_ => _wake.Set());
        }

        var prep = _prepared;
        if (prep == null) return false;
        int frames = prep.Frames.Length;
        if (_frameIndex >= frames) _frameIndex = 0;
        if (Animating && now >= _nextFrameAt)
        {
            _frameIndex = (_frameIndex + 1) % frames;
            _nextFrameAt = now + Math.Max(prep.Source.Delay(_frameIndex), 16);
        }
        if (_frameIndex == _shownFrame && prep == _shownPrepared) return false;
        _renderer.SetWallpaper(prep.Frames[_frameIndex], prep.SmallWidth, prep.SmallHeight, prep.Fit.Skin);
        _shownFrame = _frameIndex;
        _shownPrepared = prep;
        return true;
    }

    bool NeedsPrepare()
    {
        var p = _prepared;
        var s = _settings;
        return p == null || p.Source != _wall || p.Width != _renderer.Width || p.Height != _renderer.Height ||
               p.Fit != CurrentLayout || p.BlurPx != s.BlurPx;
    }

    void ReleaseMedia()
    {
        var old = _media;
        _media = null;
        if (_mediaLayout != null) _renderer?.SetMedia(null, _shownPrepared, default);
        _mediaLayout = null;
        MediaState = null;
        _mediaRetryAt = 0;
        try { old?.Dispose(); } catch (Exception) { Trace("media release failed"); }
    }

    void PauseMedia()
    {
        if (_media == null) return;
        try
        {
            _media.Pause(true);
            if (_media.Ready && _media.Moving) MediaState = "paused";
        }
        catch (Exception) { ReleaseMedia(); }
    }

    bool UpdateMedia(long now)
    {
        var options = _settings.Media;
        if (options == null || now < _mediaRetryAt) return false;
        if (!_wantVisible || _covered || _shield.Active || _shownPrepared == null)
        {
            PauseMedia();
            return false;
        }
        try
        {
            if (_media == null)
            {
                _media = new ThemeMedia(_gpu, options, now, _renderer is CpuRenderer);
                MediaState = "loading";
            }
            _media.Pause(_media.Ready && !options.Animate);
            bool changed = _media.Advance(now);
            if (!_media.Ready) return false;
            MediaState = _media.Moving ? "playing" : "still";
            if (!changed && _mediaLayout == _shownPrepared) return false;
            var placement = MediaPlacement.Fit(_shownPrepared.Fit, _media.Width, _media.Height, options.Contain);
            _renderer.SetMedia(_media, _shownPrepared, placement);
            if (_mediaLayout == null) Trace($"custom media {MediaState} {_media.Width}x{_media.Height}");
            _mediaLayout = _shownPrepared;
            return true;
        }
        catch (Exception ex)
        {
            // Missing or unsupported media should never tear down capture,
            // expose a file path to the roster or dim the original app.
            Trace($"media fallback: {ex.GetType().Name}");
            ReleaseMedia();
            _mediaRetryAt = now + 30_000;
            MediaState = "fallback";
            return true;
        }
    }

    void LogStats(long now)
    {
        if (now - _statSince < 60000) return;
        if (_statRenders == 0) { _statSince = now; return; }
        double ms(long ticks) => ticks * 1000.0 / Stopwatch.Frequency;
        Log($"[{_appName}] stats: {_renderer?.Name} renderer, {_statRenders} renders ({_statFrames} of new frames) in {(now - _statSince) / 1000}s; " +
            $"engine elapsed {(_statRenders == 0 ? 0 : ms(_statWork) / _statRenders):F2} ms per render; frame arrival to submission " +
            $"{(_statFrames == 0 ? 0 : ms(_statDelay) / _statFrames):F2} ms avg, {ms(_statDelayMax):F2} ms max");
        _statSince = now;
        _statRenders = _statFrames = _statDelay = _statDelayMax = _statWork = 0;
    }

    void Trace(string message)
    {
        if (_settings is { Trace: true }) Log($"trace {_clock.ElapsedMilliseconds}: {message}");
    }

    public static void Log(string message)
    {
        if (Environment.GetEnvironmentVariable("PETS_DRIVEN_DIAGNOSTIC") == "1")
            Console.Error.WriteLine(message);
    }

    public void Dispose()
    {
        _stop = true;
        _wake.Set();
        _thread.Join(3000);
    }
}
