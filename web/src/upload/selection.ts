export const MAX_FILES = 5;
export const MAX_BYTES = 10_485_760;
export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export interface Selected {
  id: string;
  file: File;
  previewUrl: string;
}

let seq = 0;

/** Validate and append picked files, mirroring the API's limits so errors show before sending. */
export function addFiles(current: Selected[], incoming: File[]): { selected: Selected[]; errors: string[] } {
  const selected = [...current];
  const errors: string[] = [];
  let overflow = false;
  for (const file of incoming) {
    if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
      errors.push(`${file.name} isn't a PNG, JPEG or WebP image`);
    } else if (file.size > MAX_BYTES) {
      errors.push(`${file.name} is larger than 10 MB`);
    } else if (selected.length >= MAX_FILES) {
      overflow = true;
    } else {
      selected.push({ id: `sel-${++seq}`, file, previewUrl: URL.createObjectURL(file) });
    }
  }
  if (overflow) errors.push(`You can add up to ${MAX_FILES} screenshots`);
  return { selected, errors };
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

export function remove(list: Selected[], id: string): Selected[] {
  const gone = list.find((s) => s.id === id);
  if (gone) URL.revokeObjectURL(gone.previewUrl);
  return list.filter((s) => s.id !== id);
}
