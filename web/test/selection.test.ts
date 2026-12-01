import { addFiles, MAX_BYTES, move, remove, type Selected } from '../src/upload/selection';

beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
});

const png = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: 'image/png' });

test('addFiles rejects wrong type, oversize, and a 6th file with the exact messages', () => {
  const heic = new File(['x'], 'IMG_1.heic', { type: 'image/heic' });
  const big = new File([new Uint8Array(MAX_BYTES + 1)], 'big.png', { type: 'image/png' });
  const four = addFiles([], [png('1.png'), png('2.png'), png('3.png'), png('4.png')]).selected;

  const r = addFiles(four, [heic, big, png('5.png'), png('6.png')]);
  expect(r.selected.map((s) => s.file.name)).toEqual(['1.png', '2.png', '3.png', '4.png', '5.png']);
  expect(r.errors).toEqual([
    "IMG_1.heic isn't a PNG, JPEG or WebP image",
    'big.png is larger than 10 MB',
    'You can add up to 5 screenshots',
  ]);
});

test('addFiles accepts jpeg and webp exactly at the size limit', () => {
  const r = addFiles([], [
    new File([new Uint8Array(MAX_BYTES)], 'a.jpg', { type: 'image/jpeg' }),
    new File(['x'], 'b.webp', { type: 'image/webp' }),
  ]);
  expect(r.errors).toEqual([]);
  expect(r.selected).toHaveLength(2);
  expect(r.selected[0]!.previewUrl).toMatch(/^blob:/);
});

test('move reorders', () => {
  const s = addFiles([], [png('1.png'), png('2.png'), png('3.png')]).selected;
  expect(move(s, 2, 0).map((x) => x.file.name)).toEqual(['3.png', '1.png', '2.png']);
});

test('remove drops the item and revokes its preview URL', () => {
  const s: Selected[] = addFiles([], [png('1.png'), png('2.png')]).selected;
  const next = remove(s, s[0]!.id);
  expect(next.map((x) => x.file.name)).toEqual(['2.png']);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(s[0]!.previewUrl);
});
