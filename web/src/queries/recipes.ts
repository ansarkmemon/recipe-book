import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  deleteRecipe,
  getRecipe,
  listRecipes,
  RECIPE_PAGE_SIZE,
  removeCover,
  setCover,
  updateRecipe,
} from '../api/endpoints';
import type { RecipeDetail, RecipeUpdate } from '../api/types';
import type { CoverChange } from '../edit/cover';
import { recipeKeys } from './keys';

export function useRecipeList(q: string) {
  const trimmed = q.trim();
  return useInfiniteQuery({
    queryKey: recipeKeys.list(trimmed),
    queryFn: ({ pageParam }) => listRecipes({ q: trimmed, cursor: pageParam, limit: RECIPE_PAGE_SIZE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useRecipe(id: string) {
  return useQuery({ queryKey: recipeKeys.detail(id), queryFn: () => getRecipe(id) });
}

function onRecipeSaved(qc: QueryClient, recipe: RecipeDetail) {
  qc.setQueryData(recipeKeys.detail(recipe.id), recipe);
  void qc.invalidateQueries({ queryKey: recipeKeys.lists() });
}

export function useUpdateRecipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RecipeUpdate }) => updateRecipe(id, body),
    onSuccess: (recipe) => onRecipeSaved(qc, recipe),
  });
}

export function useSaveCover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, change }: { id: string; change: CoverChange }) =>
      change.kind === 'set' ? setCover(id, change.image) : removeCover(id),
    onSuccess: (recipe) => onRecipeSaved(qc, recipe),
  });
}

export function useDeleteRecipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteRecipe(id),
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: recipeKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: recipeKeys.lists() });
    },
  });
}
