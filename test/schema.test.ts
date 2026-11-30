import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { testDb, truncateAll } from './helpers/db.js';

const { pool } = testDb();

async function insertRecipe(opts: {
  title?: string | null;
  ingredients?: string[];
  ownerId?: string | null;
  uploadId?: string | null;
}): Promise<string> {
  const groups = (opts.ingredients ?? []).length
    ? [{ name: null, ingredients: (opts.ingredients ?? []).map((name) => ({ name })) }]
    : [];
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO recipes (title, ingredient_groups, steps, notes, warnings, owner_id, upload_id)
     VALUES ($1, $2::jsonb, '[]', '[]', '[]', $3, $4) RETURNING id`,
    [opts.title ?? null, JSON.stringify(groups), opts.ownerId ?? null, opts.uploadId ?? null],
  );
  return rows[0]!.id;
}

async function insertUser(email: string | null): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO users (email) VALUES ($1) RETURNING id`,
    [email],
  );
  return rows[0]!.id;
}

async function insertUpload(ownerId: string | null): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO uploads (owner_id, status) VALUES ($1, 'pending') RETURNING id`,
    [ownerId],
  );
  return rows[0]!.id;
}

async function count(table: string): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`);
  return Number(rows[0]!.n);
}

beforeEach(() => truncateAll(pool));
afterAll(() => pool.end());

describe('recipes.search', () => {
  test('search stems english ingredient names', async () => {
    await insertRecipe({ title: null, ingredients: ['Cherry Tomatoes'] });
    const r = await pool.query(
      `SELECT id FROM recipes WHERE search @@ websearch_to_tsquery('english','tomato')`,
    );
    expect(r.rowCount).toBe(1);
  });

  test('search matches non-english names exactly via simple config', async () => {
    await insertRecipe({ ingredients: ['pollo'] });
    const r = await pool.query(
      `SELECT id FROM recipes WHERE search @@ websearch_to_tsquery('simple','pollo')`,
    );
    expect(r.rowCount).toBe(1);
  });

  test('search recomputes on update', async () => {
    const id = await insertRecipe({ ingredients: ['chiken'] });
    const q = `SELECT id FROM recipes WHERE search @@ websearch_to_tsquery('english','chicken')`;
    expect((await pool.query(q)).rowCount).toBe(0);
    await pool.query(`UPDATE recipes SET ingredient_groups = $1::jsonb WHERE id = $2`, [
      JSON.stringify([{ name: null, ingredients: [{ name: 'chicken' }] }]),
      id,
    ]);
    expect((await pool.query(q)).rowCount).toBe(1);
  });

  test('null title and empty ingredient_groups insert fine', async () => {
    const id = await insertRecipe({ title: null, ingredients: [] });
    const r = await pool.query(`SELECT search IS NOT NULL AS ok FROM recipes WHERE id = $1`, [id]);
    expect(r.rows[0].ok).toBe(true);
  });
});

describe('constraints', () => {
  test('users.email is unique', async () => {
    await insertUser('a@example.com');
    await expect(insertUser('a@example.com')).rejects.toMatchObject({ code: '23505' });
  });

  test('users.email allows multiple nulls', async () => {
    await insertUser(null);
    await insertUser(null);
    expect(await count('users')).toBe(2);
  });

  test('deleting a user cascades to uploads and recipes', async () => {
    const u = await insertUser('a@example.com');
    const up = await insertUpload(u);
    await insertRecipe({ ownerId: u, uploadId: up });
    await insertRecipe({ ownerId: u });
    await pool.query(`DELETE FROM users WHERE id = $1`, [u]);
    expect(await count('uploads')).toBe(0);
    expect(await count('recipes')).toBe(0);
  });

  test('deleting an upload sets recipes.upload_id null and deletes screenshots', async () => {
    const up = await insertUpload(null);
    const rid = await insertRecipe({ uploadId: up });
    await pool.query(
      `INSERT INTO screenshots (upload_id, position, storage_key, content_type, size_bytes)
       VALUES ($1, 0, 'k', 'image/png', 10)`,
      [up],
    );
    await pool.query(`DELETE FROM uploads WHERE id = $1`, [up]);
    const r = await pool.query(`SELECT upload_id FROM recipes WHERE id = $1`, [rid]);
    expect(r.rows[0].upload_id).toBeNull();
    expect(await count('screenshots')).toBe(0);
  });

  test('user_identities primary key is (provider, provider_user_id)', async () => {
    const u1 = await insertUser('a@example.com');
    const u2 = await insertUser('b@example.com');
    const ins = (uid: string, provider: string, pid: string) =>
      pool.query(
        `INSERT INTO user_identities (user_id, provider, provider_user_id) VALUES ($1,$2,$3)`,
        [uid, provider, pid],
      );
    await ins(u1, 'clerk', 'x');
    await ins(u1, 'better-auth', 'x');
    await expect(ins(u2, 'clerk', 'x')).rejects.toMatchObject({ code: '23505' });
  });
});
