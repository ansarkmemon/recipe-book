import { describe, expect, it } from 'vitest';
import { detectImageType } from '../src/storage/image-type.js';
import { JPEG, PDF, PNG, WEBP } from './helpers/fixtures.js';

describe('detectImageType', () => {
  it('detects PNG, JPEG and WebP', () => {
    expect(detectImageType(PNG)).toBe('image/png');
    expect(detectImageType(JPEG)).toBe('image/jpeg');
    expect(detectImageType(WEBP)).toBe('image/webp');
  });

  it('rejects non-images and truncated input', () => {
    expect(detectImageType(PDF)).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e]))).toBeNull();
  });

  it('rejects RIFF containers that are not WebP', () => {
    const wav = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x24, 0, 0, 0]),
      Buffer.from('WAVE'),
    ]);
    expect(detectImageType(wav)).toBeNull();
  });
});
