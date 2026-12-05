import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import type { RecipeDetail, RecipeSummary, UploadView } from '../src/api/types';

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Stub global fetch with a handler; returns the mock for call inspection. */
export function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init));
  vi.stubGlobal('fetch', fn);
  return fn;
}

export function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

export function withQueryClient(client = newQueryClient()) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

export function summary(over: Partial<RecipeSummary> = {}): RecipeSummary {
  return {
    id: 'r1',
    title: 'Garlic Butter Chicken Thighs',
    servings: '4',
    prepMinutes: 15,
    cookMinutes: 20,
    totalMinutes: 35,
    source: '@weeknightkitchen',
    thumbnailUrl: 'https://img/r1.png',
    createdAt: '2026-11-12T10:00:00.000Z',
    ...over,
  };
}

export function detail(over: Partial<RecipeDetail> = {}): RecipeDetail {
  return {
    ...summary(),
    description: 'Crispy-skinned thighs.',
    ingredientGroups: [
      {
        name: 'For the chicken',
        ingredients: [
          { quantity: 8, quantity_max: null, unit: null, name: 'chicken thighs', preparation: 'bone-in, skin-on', original_text: '8 chicken thighs, bone-in, skin-on' },
          { quantity: 1, quantity_max: null, unit: 'tsp', name: 'kosher salt', preparation: null, original_text: '1 tsp kosher salt' },
        ],
      },
    ],
    steps: ['Heat the oven to 200°C.', 'Sear the thighs.', 'Make the sauce.'],
    notes: ['Drumsticks work too.'],
    warnings: [],
    private: false,
    edited: false,
    uploadId: 'u1',
    updatedAt: '2026-11-12T10:00:00.000Z',
    screenshots: [{ id: 's1', position: 0, url: 'https://img/s1.png' }],
    cover: null,
    ...over,
  };
}

export function upload(over: Partial<UploadView> = {}): UploadView {
  return {
    id: 'u1',
    status: 'succeeded',
    failureCode: null,
    noRecipeReason: null,
    warnings: [],
    attempts: 1,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:30.000Z',
    screenshots: [{ id: 's1', position: 0, url: 'https://img/s1.png' }],
    recipeIds: ['r1'],
    ...over,
  };
}
