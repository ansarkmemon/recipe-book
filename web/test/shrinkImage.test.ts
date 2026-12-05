import { COVER_MAX_EDGE, COVER_QUALITY, CoverImageError, shrinkImage } from '../src/upload/shrinkImage';

interface Drawn {
  width: number;
  height: number;
  type?: string;
  quality?: unknown;
}

let drawn: Drawn | null;
const close = vi.fn();

function stubDecode(size: { width: number; height: number } | 'fail') {
  const decode = vi.fn(async () => {
    if (size === 'fail') throw new DOMException('decode failed', 'InvalidStateError');
    return { ...size, close } as unknown as ImageBitmap;
  });
  vi.stubGlobal('createImageBitmap', decode);
  return decode;
}

beforeEach(() => {
  drawn = null;
  close.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
    this: HTMLCanvasElement,
    cb: BlobCallback,
    type?: string,
    quality?: unknown,
  ) {
    drawn = { width: this.width, height: this.height, type, quality };
    cb(new Blob(['jpeg'], { type: type ?? 'image/png' }));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const file = (bytes = 10, type = 'image/jpeg') => new File([new Uint8Array(bytes)], 'p.jpg', { type });

test('landscape photo: longest edge becomes 1600, JPEG at 0.85', async () => {
  stubDecode({ width: 4000, height: 3000 });
  const out = await shrinkImage(file());
  expect(drawn).toEqual({ width: 1600, height: 1200, type: 'image/jpeg', quality: 0.85 });
  expect(out.type).toBe('image/jpeg');
  expect(COVER_MAX_EDGE).toBe(1600);
  expect(COVER_QUALITY).toBe(0.85);
  expect(close).toHaveBeenCalled();
});

test('portrait photo keeps its aspect ratio', async () => {
  stubDecode({ width: 3000, height: 4000 });
  await shrinkImage(file());
  expect(drawn).toMatchObject({ width: 1200, height: 1600 });
});

test('small photo is never upscaled', async () => {
  stubDecode({ width: 800, height: 600 });
  await shrinkImage(file());
  expect(drawn).toMatchObject({ width: 800, height: 600 });
});

test('decodes with EXIF orientation applied', async () => {
  const decode = stubDecode({ width: 100, height: 100 });
  const f = file();
  await shrinkImage(f);
  expect(decode).toHaveBeenCalledWith(f, { imageOrientation: 'from-image' });
});

test('undecodable photo under 10 MB is sent as is', async () => {
  stubDecode('fail');
  const f = file(2 * 1024 * 1024);
  await expect(shrinkImage(f)).resolves.toBe(f);
});

test('undecodable photo over 10 MB is rejected', async () => {
  stubDecode('fail');
  await expect(shrinkImage(file(11 * 1024 * 1024))).rejects.toBeInstanceOf(CoverImageError);
});
