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

// Minimal real image files (1x1 px) for magic-byte detection and storage tests.
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64',
);
export const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaADAAQAAAABAAAAAQAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgAAQABAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A+L6KKK/lM/38P//Z',
  'base64',
);
export const WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');
export const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  'latin1',
);
