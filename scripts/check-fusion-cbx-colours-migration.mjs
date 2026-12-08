import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Runs the real migration twice against a disposable in-memory copy of the
// tables it touches. The live database is not contacted.
const sql = readFileSync(new URL('../supabase/migrations/20261208150000_fusion_cbx_colours.sql', import.meta.url), 'utf8');
const db = new PGlite();
try {
  await db.exec(`
    create table public.categories (id int primary key, name text);
    create table public.colors (id serial primary key, name text not null, hex_value text, sort_order int, owner_category_id int references public.categories(id), ref_photo_url text);
    create unique index colors_shared_name_key on public.colors (name) where owner_category_id is null;
    create unique index colors_owned_name_key on public.colors (owner_category_id, name) where owner_category_id is not null;
    create table public.category_colors (category_id int, color_id int, primary key (category_id, color_id));
    insert into public.categories values (3, 'Nano'), (10, 'Fusion Stones');
    insert into public.colors (name, hex_value) values ('Ruby Red', '#9B111E'), ('Orange', '#E2793D'), ('Black', '#111');
    insert into public.category_colors values (3, 1), (3, 2), (10, 1), (10, 2);
  `);
  await db.exec(sql);
  await db.query(`update public.colors set ref_photo_url = '/custom.webp' where owner_category_id = 10 and name = 'CBX07'`);
  await db.exec(sql);
  const own = (await db.query(`select name, ref_photo_url from public.colors where owner_category_id = 10 order by sort_order`)).rows;
  assert.equal(own.length, 70);
  assert.equal(own[0].name, 'CBX01');
  assert.equal(own[69].name, 'CBX70');
  assert.equal(own.find((r) => r.name === 'CBX07').ref_photo_url, '/custom.webp');
  for (const r of own) if (r.name !== 'CBX07') assert.ok(existsSync(new URL(`../public${r.ref_photo_url}`, import.meta.url)), r.ref_photo_url);
  const linked = (await db.query(`select c.name from public.category_colors cc join public.colors c on c.id = cc.color_id where cc.category_id = 10`)).rows;
  assert.equal(linked.length, 70);
  assert.ok(linked.every((r) => /^CBX\d{2}$/.test(r.name)), 'old shared colours unlinked from Fusion');
  assert.equal((await db.query(`select count(*)::int n from public.colors where owner_category_id is null`)).rows[0].n, 3, 'shared colours kept');
  assert.equal((await db.query(`select count(*)::int n from public.category_colors where category_id = 3`)).rows[0].n, 2, 'other categories untouched');
  console.log('Fusion CBX colours migration: 70 own colours linked with photos, old shared colours unlinked only from Fusion, repeat-safe.');
} finally {
  await db.close();
}
