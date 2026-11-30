import { describe, expect, it } from 'vitest';
import { classifyExtractorResponse, type ExtractorOutcome } from '../src/extractor/outcome.js';
import { nullTitleRecipe, sampleExtraction } from './helpers/fixtures.js';

const cases: Array<[string, number, unknown, ExtractorOutcome]> = [
  ['valid extraction', 200, sampleExtraction, { kind: 'success', extraction: sampleExtraction }],
  ['invalid recipe shape', 200, { recipes: [{ title: 1 }] }, { kind: 'permanent', code: 'invalid_extractor_response' }],
  ['non-json string', 200, 'not json', { kind: 'permanent', code: 'invalid_extractor_response' }],
  [
    'no recipe found',
    422,
    { detail: { code: 'no_recipe_found', reason: 'A cat' } },
    { kind: 'no_recipe', reason: 'A cat' },
  ],
  [
    'no recipe found, null reason',
    422,
    { detail: { code: 'no_recipe_found', reason: null } },
    { kind: 'no_recipe', reason: null },
  ],
  [
    'invalid screenshot count',
    422,
    { detail: { code: 'invalid_screenshot_count', max: 5 } },
    { kind: 'permanent', code: 'invalid_screenshot_count' },
  ],
  [
    'fastapi validation error',
    422,
    { detail: [{ loc: ['body', 'files'], msg: 'Field required' }] },
    { kind: 'permanent', code: 'extractor_error_422' },
  ],
  [
    'unsupported image type',
    415,
    { detail: { code: 'unsupported_image_type' } },
    { kind: 'permanent', code: 'unsupported_image_type' },
  ],
  [
    'screenshot too large',
    413,
    { detail: { code: 'screenshot_too_large' } },
    { kind: 'permanent', code: 'screenshot_too_large' },
  ],
  [
    'extraction failed',
    502,
    { detail: { code: 'extraction_failed' } },
    { kind: 'transient', code: 'extraction_failed' },
  ],
  ['503 null body', 503, null, { kind: 'transient', code: 'extractor_error_503' }],
  ['404 empty body', 404, {}, { kind: 'permanent', code: 'extractor_error_404' }],
];

describe('classifyExtractorResponse', () => {
  it.each(cases)('%s', (_name, status, body, expected) => {
    expect(classifyExtractorResponse(status, body)).toEqual(expected);
  });

  it('treats a recipe with null title and no ingredient groups as success', () => {
    const extraction = { ...sampleExtraction, recipes: [nullTitleRecipe] };
    expect(classifyExtractorResponse(200, extraction)).toEqual({ kind: 'success', extraction });
  });
});
