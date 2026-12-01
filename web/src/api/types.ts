import type { z } from 'zod';
import type { ingredientSchema, unitSchema } from '@shared/extractor/schemas';

export type {
  ApiErrorBody,
  Page,
  RecipeDetail,
  RecipeSummary,
  Screenshot,
  UploadStatus,
  UploadView,
} from '@shared/api-types';
export { UPLOAD_STATUSES } from '@shared/api-types';
export type { RecipeUpdate } from '@shared/recipes/schemas';
export { RecipeUpdateSchema } from '@shared/recipes/schemas';
export type { IngredientGroup } from '@shared/extractor/schemas';
export { unitSchema } from '@shared/extractor/schemas';

export type Ingredient = z.infer<typeof ingredientSchema>;
export type Unit = z.infer<typeof unitSchema>;
