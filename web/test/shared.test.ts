import { RecipeUpdateSchema } from '@shared/recipes/schemas';
import { UPLOAD_STATUSES } from '@shared/api-types';

test('shared backend schemas load through the @shared alias', () => {
  expect(UPLOAD_STATUSES).toContain('processing');
  expect(RecipeUpdateSchema.safeParse({}).success).toBe(false);
});
