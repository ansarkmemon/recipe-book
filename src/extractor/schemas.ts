import { z } from 'zod';

// Mirrors recipe-extractor-new/src/recipe_extractor/models.py. Keys stay snake_case (wire format).
// Not .strict(): extra fields from a newer extractor are tolerated.
export const unitSchema = z.enum([
  'tsp',
  'tbsp',
  'cup',
  'fl_oz',
  'ml',
  'l',
  'g',
  'kg',
  'oz',
  'lb',
  'pinch',
  'dash',
  'clove',
  'slice',
  'piece',
  'can',
  'package',
  'bunch',
  'sprig',
  'stick',
]);

export const ingredientSchema = z.object({
  quantity: z.number().nullable(),
  quantity_max: z.number().nullable(),
  unit: unitSchema.nullable(),
  name: z.string(),
  preparation: z.string().nullable(),
  original_text: z.string(),
});

export const ingredientGroupSchema = z.object({
  name: z.string().nullable(),
  ingredients: z.array(ingredientSchema),
});

export const extractedRecipeSchema = z.object({
  title: z.string().nullable(),
  description: z.string().nullable(),
  servings: z.string().nullable(),
  prep_minutes: z.number().int().nullable(),
  cook_minutes: z.number().int().nullable(),
  total_minutes: z.number().int().nullable(),
  ingredient_groups: z.array(ingredientGroupSchema),
  steps: z.array(z.string()),
  notes: z.array(z.string()),
  source: z.string().nullable(),
  warnings: z.array(z.string()),
});

export const extractionSchema = z.object({
  recipes: z.array(extractedRecipeSchema),
  warnings: z.array(z.string()),
  no_recipe_reason: z.string().nullable(),
});

export type Unit = z.infer<typeof unitSchema>;
export type Ingredient = z.infer<typeof ingredientSchema>;
export type IngredientGroup = z.infer<typeof ingredientGroupSchema>;
export type ExtractedRecipe = z.infer<typeof extractedRecipeSchema>;
export type Extraction = z.infer<typeof extractionSchema>;
