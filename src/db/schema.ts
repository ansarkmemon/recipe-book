import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { IngredientGroup } from '../extractor/schemas.js';

export const uploadStatus = pgEnum('upload_status', [
  'pending',
  'processing',
  'succeeded',
  'no_recipe',
  'failed',
]);

export const coverSource = pgEnum('cover_source', ['uploaded', 'generated']);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique(),
  displayName: text('display_name'),
  createdAt: createdAt(),
});

export const userIdentities = pgTable(
  'user_identities',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerUserId: text('provider_user_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerUserId] }),
    index('user_identities_user_id_idx').on(t.userId),
  ],
);

export const uploads = pgTable(
  'uploads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
    status: uploadStatus('status').notNull(),
    failureCode: text('failure_code'),
    noRecipeReason: text('no_recipe_reason'),
    warnings: jsonb('warnings').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    attempts: integer('attempts').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('uploads_created_at_id_idx').on(t.createdAt.desc(), t.id.desc())],
);

export const screenshots = pgTable(
  'screenshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    uploadId: uuid('upload_id')
      .notNull()
      .references(() => uploads.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    storageKey: text('storage_key').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
  },
  (t) => [uniqueIndex('screenshots_upload_id_position_idx').on(t.uploadId, t.position)],
);

// `search` (generated tsvector) is intentionally absent: it lives in the raw SQL
// migration drizzle/0001_recipe_search.sql.
export const recipes = pgTable(
  'recipes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    uploadId: uuid('upload_id').references(() => uploads.id, { onDelete: 'set null' }),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
    private: boolean('private').notNull().default(false),
    title: text('title'),
    description: text('description'),
    servings: text('servings'),
    prepMinutes: integer('prep_minutes'),
    cookMinutes: integer('cook_minutes'),
    totalMinutes: integer('total_minutes'),
    source: text('source'),
    ingredientGroups: jsonb('ingredient_groups').$type<IngredientGroup[]>().notNull(),
    steps: jsonb('steps').$type<string[]>().notNull(),
    notes: jsonb('notes').$type<string[]>().notNull(),
    warnings: jsonb('warnings').$type<string[]>().notNull(),
    edited: boolean('edited').notNull().default(false),
    // Both null, or both set (recipes_cover_pair).
    coverStorageKey: text('cover_storage_key'),
    coverSource: coverSource('cover_source'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('recipes_created_at_id_idx').on(t.createdAt.desc(), t.id.desc()),
    check('recipes_cover_pair', sql`(${t.coverStorageKey} IS NULL) = (${t.coverSource} IS NULL)`),
  ],
);

export type UploadRow = typeof uploads.$inferSelect;
export type ScreenshotRow = typeof screenshots.$inferSelect;
export type RecipeRow = typeof recipes.$inferSelect;
