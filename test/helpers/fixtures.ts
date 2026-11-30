import type { Extraction, ExtractedRecipe } from '../../src/extractor/schemas.js';

export const sampleExtraction: Extraction = {
  recipes: [
    {
      title: 'Garlic Butter Pasta',
      description: 'A quick weeknight pasta.',
      servings: '4',
      prep_minutes: 10,
      cook_minutes: 15,
      total_minutes: 25,
      ingredient_groups: [
        {
          name: null,
          ingredients: [
            {
              quantity: 200,
              quantity_max: null,
              unit: 'g',
              name: 'spaghetti',
              preparation: null,
              original_text: '200g spaghetti',
            },
          ],
        },
        {
          name: 'For the sauce',
          ingredients: [
            {
              quantity: 2,
              quantity_max: 3,
              unit: 'clove',
              name: 'garlic',
              preparation: 'finely chopped',
              original_text: '2-3 cloves garlic, finely chopped',
            },
            {
              quantity: 3,
              quantity_max: null,
              unit: 'tbsp',
              name: 'butter',
              preparation: null,
              original_text: '3 tbsp butter',
            },
            {
              quantity: null,
              quantity_max: null,
              unit: null,
              name: 'salt',
              preparation: 'to taste',
              original_text: 'Salt, to taste',
            },
          ],
        },
      ],
      steps: [
        'Boil the pasta in salted water until al dente.',
        'Melt the butter and saute the garlic for one minute.',
        'Toss the pasta in the sauce and serve.',
      ],
      notes: ['Add chili flakes for heat.'],
      source: '@pastaqueen',
      warnings: [],
    },
    {
      title: 'Lemon Cookies',
      description: null,
      servings: '12 cookies',
      prep_minutes: 15,
      cook_minutes: 12,
      total_minutes: null,
      ingredient_groups: [
        {
          name: null,
          ingredients: [
            {
              quantity: 1.5,
              quantity_max: null,
              unit: 'cup',
              name: 'flour',
              preparation: 'sifted',
              original_text: '1 1/2 cups flour, sifted',
            },
            {
              quantity: 1,
              quantity_max: null,
              unit: 'stick',
              name: 'butter',
              preparation: 'softened',
              original_text: '1 stick butter, softened',
            },
          ],
        },
      ],
      steps: ['Mix everything.', 'Bake at 180C for 12 minutes.'],
      notes: [],
      source: null,
      warnings: ['Steps may be truncated'],
    },
  ],
  warnings: [],
  no_recipe_reason: null,
};

export const nullTitleRecipe: ExtractedRecipe = {
  title: null,
  description: null,
  servings: null,
  prep_minutes: null,
  cook_minutes: null,
  total_minutes: null,
  ingredient_groups: [],
  steps: ['Stir well.'],
  notes: [],
  source: null,
  warnings: [],
};
