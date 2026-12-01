import { z } from 'zod';
import { ingredientGroupSchema } from '../extractor/schemas.js';

const minutes = z.number().int().min(0).nullable();

/** Request body for PUT /v1/recipes/:id: every editable field, snake_case like the extractor. */
export const RecipeUpdateSchema = z.strictObject({
  title: z.string().nullable(),
  description: z.string().nullable(),
  servings: z.string().nullable(),
  prep_minutes: minutes,
  cook_minutes: minutes,
  total_minutes: minutes,
  source: z.string().nullable(),
  ingredient_groups: z.array(ingredientGroupSchema),
  steps: z.array(z.string()),
  notes: z.array(z.string()),
  private: z.boolean(),
});

export type RecipeUpdate = z.infer<typeof RecipeUpdateSchema>;
