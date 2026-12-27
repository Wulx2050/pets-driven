using Windows.Graphics.DirectX.Direct3D11;
using Windows.Media.Core;
using Windows.Media.Playback;
using Windows.Storage.Streams;

namespace Backdrop;

sealed record MediaSettings(string File, bool Contain = false, bool Animate = true, int Fps = 30);

readonly record struct MediaPlacement(Rect Page, Rect Editor, RectangleF Image)
{
    public static MediaPlacement Fit(Layout layout, int width, int height, bool contain)
    {
        Rect page = layout.Ordinary ? layout.Area : layout.Scene;
        float w = page.X1 - page.X0, h = page.Y1 - page.Y0;
        float scale = contain ? Math.Min(w / width, h / height) : Math.Max(w / width, h / height);
        float dw = Math.Max(1, width * scale), dh = Math.Max(1, height * scale);
        return new(page, layout.Skin.Composer,
            new RectangleF(page.X0 + (w - dw) / 2, page.Y0 + (h - dh) / 2, dw, dh));
    }
}

// One source texture per visible window, independent of conversation count
// and movie duration. Player callbacks only signal availability. All D3D
// access stays on the thread that owns the renderer and capture session.
sealed class ThemeMedia : IDisposable
{
    readonly GpuDevice _gpu;
    readonly MediaSettings _options;
    readonly int _period;
    long _start;
    MediaPlayer _player;
    MediaSource _source;
    IRandomAccessStream _stream;
    IDirect3DSurface _surface;
    FileStream _file;
    Task<RasterFrames> _load;
    IntPtr _texture, _view;
    int _available;
    volatile bool _failed;
    bool _paused;
    long _due;

    public int Width { get; private set; }
    public int Height { get; private set; }
    public IntPtr View => _view;
    public IntPtr Texture => _texture;
    public bool Ready { get; private set; }
    public long Due => _due;
    public bool Moving => _options.Animate && (_player != null || _load != null);

    public ThemeMedia(GpuDevice gpu, MediaSettings options, long now, bool cpu)
    {
        _gpu = gpu;
        _options = options;
        _period = (int)Math.Ceiling(1000.0 / Math.Clamp(options.Fps, 8, cpu ? 12 : 30));
        _start = now;
        string path = options.File;
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path) ||
            path[1] != ':' || path.AsSpan(2).Contains(':')) throw new InvalidDataException("Not a local file");
        string ext = Path.GetExtension(path).ToLowerInvariant();
        if (ext is ".png" or ".jpg" or ".jpeg" or ".gif" or ".bmp" or ".webp")
        {
            _load = Task.Run(() => RasterFrames.First(path));
            return;
        }
        if (ext is not (".mp4" or ".m4v" or ".webm")) throw new InvalidDataException("Unsupported movie");
        try
        {
            _file = Open(path);
            _stream = _file.AsRandomAccessStream();
            _source = MediaSource.CreateFromStream(_stream, ext == ".webm" ? "video/webm" : "video/mp4");
            _player = new MediaPlayer { AutoPlay = false, IsMuted = true, Volume = 0 };
            _player.CommandManager.IsEnabled = false;
            _player.SystemMediaTransportControls.IsEnabled = false;
            _player.IsVideoFrameServerEnabled = true;
            _player.IsLoopingEnabled = true;
            _player.VideoFrameAvailable += Available;
            _player.MediaFailed += Failed;
            _player.Source = _source;
            _player.Play();
        }
        catch { Dispose(); throw; }
    }

    internal static FileStream Open(string path) => new(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
    void Available(MediaPlayer sender, object args) => Interlocked.Exchange(ref _available, 1);
    void Failed(MediaPlayer sender, MediaPlayerFailedEventArgs args) => _failed = true;

    public void Pause(bool pause)
    {
        if (_paused == pause) return;
        _paused = pause;
        if (pause && !Ready) _start = -1;
        if (_player == null) return;
        if (pause) _player.Pause();
        else _player.Play();
    }

    void Allocate(int w, int h)
    {
        Width = w;
        Height = h;
        _texture = _gpu.CreateTexture(w, h, GpuDevice.UsageDefault,
            GpuDevice.BindShaderResource | GpuDevice.BindRenderTarget);
        _view = _gpu.CreateView(_texture);
        if (_player != null) _surface = GpuDevice.SurfaceOf(_texture);
    }

    public bool Advance(long now)
    {
        if (_paused || _due == long.MaxValue) return false;
        if (_start < 0) _start = now;
        if (_failed || (!Ready && now - _start > 5000))
            throw new InvalidDataException("Media did not produce a frame");
        if (now < _due) return false;
        _due = now + _period;
        if (_player != null)
        {
            if (Interlocked.Exchange(ref _available, 0) == 0) return false;
            if (_surface == null)
            {
                int w = (int)_player.PlaybackSession.NaturalVideoWidth;
                int h = (int)_player.PlaybackSession.NaturalVideoHeight;
                if (w <= 0 || h <= 0) return false;
                var size = Bound(w, h, 1920);
                Allocate(size.Width, size.Height);
            }
            _player.CopyFrameToVideoSurface(_surface);
        }
        else
        {
            if (_load == null || !_load.IsCompleted) return false;
            var raster = _load.GetAwaiter().GetResult();
            _load = null;
            try
            {
                if (!Ready) Allocate(raster.Size.Width, raster.Size.Height);
                raster.Upload(_gpu, _texture);
                _due = now + Math.Max(raster.Delay, _period);
                if (_options.Animate && raster.Animated)
                    _load = Task.Run(raster.Next);
            }
            finally { if (_load == null) raster.Dispose(); }
        }
        Ready = true;
        if (!Moving)
        {
            // A still frame lives in the texture, so quiet mode need not pin
            // a decoder, an open movie or a video playback session.
            ReleaseVideo();
            _due = long.MaxValue;
        }
        return true;
    }

    internal static Size Bound(int w, int h, int edge)
    {
        if (w <= 0 || h <= 0 || (long)w * h > 64_000_000) throw new InvalidDataException("Invalid media size");
        double scale = Math.Min(1, edge / (double)Math.Max(w, h));
        return new(Math.Max(1, (int)Math.Round(w * scale)), Math.Max(1, (int)Math.Round(h * scale)));
    }

    void ReleaseVideo()
    {
        if (_player != null)
        {
            _player.VideoFrameAvailable -= Available;
            _player.MediaFailed -= Failed;
            _player.Dispose();
        }
        _source?.Dispose();
        _stream?.Dispose();
        _file?.Dispose();
        _surface?.Dispose();
        _player = null;
        _source = null;
        _stream = null;
        _file = null;
        _surface = null;
    }

    public void Dispose()
    {
        ReleaseVideo();
        Com.Release(ref _view);
        Com.Release(ref _texture);
        _load?.ContinueWith(t =>
        {
            if (t.IsCompletedSuccessfully) t.Result.Dispose();
            else _ = t.Exception;
        });
    }
}
