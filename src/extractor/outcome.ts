import { extractionSchema, type Extraction } from './schemas.js';

export type ExtractorOutcome =
  | { kind: 'success'; extraction: Extraction }
  | { kind: 'no_recipe'; reason: string | null }
  | { kind: 'transient'; code: string } // retry
  | { kind: 'permanent'; code: string }; // fail now

function detailOf(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null) return null;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) return null;
  return detail as Record<string, unknown>;
}

export function classifyExtractorResponse(status: number, body: unknown): ExtractorOutcome {
  if (status === 200) {
    const parsed = extractionSchema.safeParse(body);
    return parsed.success
      ? { kind: 'success', extraction: parsed.data }
      : { kind: 'permanent', code: 'invalid_extractor_response' };
  }

  const detail = detailOf(body);
  const code = typeof detail?.code === 'string' ? detail.code : `extractor_error_${status}`;

  if (status >= 500) return { kind: 'transient', code };
  if (detail?.code === 'no_recipe_found') {
    return { kind: 'no_recipe', reason: typeof detail.reason === 'string' ? detail.reason : null };
  }
  return { kind: 'permanent', code };
}
