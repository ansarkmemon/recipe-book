import { expect, expectTypeOf, test } from 'vitest';
import { UPLOAD_STATUSES, type UploadStatus } from '../src/api-types.js';
import { uploadStatus, type UploadRow } from '../src/db/schema.js';

test('UPLOAD_STATUSES matches the upload_status database enum', () => {
  expect([...UPLOAD_STATUSES]).toEqual(uploadStatus.enumValues);
});

test('UploadStatus is the same type as the upload row status', () => {
  expectTypeOf<UploadStatus>().toEqualTypeOf<UploadRow['status']>();
});
