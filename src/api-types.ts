// API response shapes, shared with the web client. Keep this file free of runtime
// dependencies (no drizzle, pg, S3): clients import it directly.
import type { IngredientGroup } from './extractor/schemas.js';

export const UPLOAD_STATUSES = ['pending', 'processing', 'succeeded', 'no_recipe', 'failed'] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

export interface Screenshot {
  id: string;
  position: number;
  url: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface RecipeSummary {
  id: string;
  title: string | null;
  servings: string | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  source: string | null;
  thumbnailUrl: string | null;
  createdAt: string;
}

export interface RecipeDetail extends RecipeSummary {
  description: string | null;
  ingredientGroups: IngredientGroup[];
  steps: string[];
  notes: string[];
  warnings: string[];
  private: boolean;
  edited: boolean;
  uploadId: string | null;
  updatedAt: string;
  screenshots: Screenshot[];
}

export interface UploadView {
  id: string;
  status: UploadStatus;
  failureCode: string | null;
  noRecipeReason: string | null;
  warnings: string[];
  attempts: number;
  createdAt: string;
  updatedAt: string;
  screenshots: Screenshot[];
  recipeIds: string[];
}
