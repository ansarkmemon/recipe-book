export interface MultipartFile {
  data: Buffer;
  filename: string;
  contentType?: string;
}

/** Builds a multipart/form-data body for `app.inject` via the WHATWG FormData encoder. */
export async function multipartBody(
  files: MultipartFile[],
  fields: Record<string, string> = {},
  fieldName = 'files',
): Promise<{ payload: Buffer; headers: Record<string, string> }> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const f of files) {
    const blob = new Blob([new Uint8Array(f.data)], { type: f.contentType ?? 'image/png' });
    form.append(fieldName, blob, f.filename);
  }
  const req = new Request('http://localhost/', { method: 'POST', body: form });
  return {
    payload: Buffer.from(await req.arrayBuffer()),
    headers: { 'content-type': req.headers.get('content-type')! },
  };
}
