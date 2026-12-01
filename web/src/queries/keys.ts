export const recipeKeys = {
  lists: () => ['recipes', 'list'] as const,
  list: (q: string) => ['recipes', 'list', q] as const,
  detail: (id: string) => ['recipes', 'detail', id] as const,
};

export const uploadKeys = {
  list: () => ['uploads', 'list'] as const,
};
