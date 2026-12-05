import { MAX_BYTES } from './selection';

export const COVER_MAX_EDGE = 1600;
export const COVER_QUALITY = 0.85;

/** The photo can't be decoded here and is too big to send as is. */
export class CoverImageError extends Error {
  constructor() {
    super("This photo couldn't be used");
    this.name = 'CoverImageError';
  }
}

/**
 * Re-encodes a picked photo as a JPEG whose longest edge is at most COVER_MAX_EDGE, upright per
 * its EXIF orientation. iPhone photos drop from 3–5 MB to a few hundred KB.
 */
export async function shrinkImage(file: File): Promise<Blob> {
  const fallback = () => {
    if (file.size <= MAX_BYTES) return file;
    throw new CoverImageError();
  };

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return fallback();
  }

  try {
    const scale = Math.min(1, COVER_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback();
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', COVER_QUALITY));
    return blob ?? fallback();
  } finally {
    bitmap.close();
  }
}
