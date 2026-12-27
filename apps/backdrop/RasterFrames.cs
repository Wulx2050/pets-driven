using System.Buffers.Binary;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;

namespace Backdrop;

// The native decoders handle palettes, disposal and partial-frame composition.
// Decode ahead by one frame, reusing the upload buffer. Only Upload runs on the
// compositor thread. A dropped or replaced sequence is disposed after its task.
sealed class RasterFrames : IDisposable
{
    FileStream _input;
    Image _image;
    Bitmap _frame;
    BitmapDecoder _webp;
    IRandomAccessStream _stream;
    IBuffer _target;
    byte[] _pixels;
    int[] _delays;
    int _index;

    public Size Size { get; private set; }
    public bool Animated => _delays is { Length: > 1 };
    public int Delay { get; private set; }
    RasterFrames() { }

    public static async Task<RasterFrames> First(string path)
    {
        var sequence = new RasterFrames();
        try
        {
            sequence._input = ThemeMedia.Open(path);
            if (path.EndsWith(".webp", StringComparison.OrdinalIgnoreCase))
                await sequence.OpenWebP();
            else
                sequence.OpenBitmap();
        }
        catch { sequence.Dispose(); throw; }
        return await sequence.Next();
    }

    void OpenBitmap()
    {
        _image = Image.FromStream(_input, false, false);
        if (_image.RawFormat.Guid == ImageFormat.Gif.Guid)
        {
            int count = _image.GetFrameCount(FrameDimension.Time);
            var bytes = _image.PropertyIdList.Contains(0x5100) ? _image.GetPropertyItem(0x5100)?.Value : null;
            _delays = new int[count];
            for (int i = 0; i < count; i++)
                _delays[i] = bytes?.Length >= (i + 1) * 4 ? BitConverter.ToInt32(bytes, i * 4) * 10 : 100;
        }
        else if (_image.PropertyIdList.Contains(0x112))
        {
            int orientation = _image.GetPropertyItem(0x112)?.Value?[0] ?? 1;
            ReadOnlySpan<int> transforms = [0, 0, 4, 2, 6, 5, 1, 7, 3];
            if (orientation is >= 2 and <= 8) _image.RotateFlip((RotateFlipType)transforms[orientation]);
        }
        Size = ThemeMedia.Bound(_image.Width, _image.Height, Animated ? 1600 : 4096);
        _pixels = GC.AllocateArray<byte>(4 * Size.Width * Size.Height, pinned: true);
        _frame = new Bitmap(Size.Width, Size.Height, Size.Width * 4, PixelFormat.Format32bppPArgb,
            Marshal.UnsafeAddrOfPinnedArrayElement(_pixels, 0));
    }

    async Task OpenWebP()
    {
        _delays = WebPDelays(_input);
        _input.Position = 0;
        _stream = _input.AsRandomAccessStream();
        _webp = await BitmapDecoder.CreateAsync(_stream);
        if (_webp.FrameCount != Math.Max(1, _delays.Length))
            throw new InvalidDataException("This WebP codec cannot animate the file");
        Size = ThemeMedia.Bound((int)_webp.PixelWidth, (int)_webp.PixelHeight, Animated ? 1600 : 4096);
        _pixels = new byte[4 * Size.Width * Size.Height];
        _target = _pixels.AsBuffer();
    }

    // WIC supplies complete WebP frames. Read the 24-bit per-frame duration
    // from each ANMF header, skipping compressed data and even-byte padding.
    static int[] WebPDelays(Stream stream)
    {
        Span<byte> header = stackalloc byte[16];
        stream.ReadExactly(header[..12]);
        if (!header[..4].SequenceEqual("RIFF"u8) || !header[8..12].SequenceEqual("WEBP"u8))
            throw new InvalidDataException("Not a WebP image");
        List<int> delays = [];
        while (stream.Position + 8 <= stream.Length)
        {
            stream.ReadExactly(header[..8]);
            uint length = BinaryPrimitives.ReadUInt32LittleEndian(header[4..]);
            long end = stream.Position + length + (length & 1);
            if (end > stream.Length) throw new InvalidDataException("Incomplete WebP chunk");
            if (header[..4].SequenceEqual("ANMF"u8))
            {
                if (length < 16) throw new InvalidDataException("Incomplete frame header");
                stream.ReadExactly(header);
                delays.Add(header[12] | (header[13] << 8) | (header[14] << 16));
            }
            stream.Position = end;
        }
        return delays.ToArray();
    }

    public async Task<RasterFrames> Next()
    {
        try
        {
            if (_webp != null)
            {
                var input = await _webp.GetFrameAsync((uint)_index);
                var scale = new BitmapTransform { ScaledWidth = (uint)Size.Width, ScaledHeight = (uint)Size.Height };
                using var bitmap = await input.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8,
                    BitmapAlphaMode.Premultiplied, scale, ExifOrientationMode.IgnoreExifOrientation,
                    ColorManagementMode.DoNotColorManage);
                bitmap.CopyToBuffer(_target);
            }
            else
            {
                if (Animated) _image.SelectActiveFrame(FrameDimension.Time, _index);
                using var g = Graphics.FromImage(_frame);
                g.CompositingMode = CompositingMode.SourceCopy;
                g.InterpolationMode = Animated ? InterpolationMode.Bilinear : InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(_image, new Rectangle(Point.Empty, Size));
            }
            if (Animated)
            {
                Delay = _delays[_index] < 20 ? 100 : _delays[_index];
                _index = (_index + 1) % _delays.Length;
            }
            return this;
        }
        catch { Dispose(); throw; }
    }

    public unsafe void Upload(GpuDevice gpu, IntPtr texture)
    {
        fixed (byte* pixels = _pixels) gpu.Upload(texture, pixels, Size.Width * 4);
    }

    public void Dispose()
    {
        _frame?.Dispose();
        _image?.Dispose();
        _stream?.Dispose();
        _input?.Dispose();
    }
}
