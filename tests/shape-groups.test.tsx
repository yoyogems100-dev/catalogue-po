import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PGlite } from '@electric-sql/pglite';
import { parseShapeGroup, shapeGroupOf, shapeGroupsFor } from '../lib/shape-groups';
import PriceListDownloadButton from '../components/admin/PriceListDownloadButton';
(globalThis as any).React = React;

const sql = (f: string) => readFileSync(`supabase/migrations/${f}.sql`, 'utf8');
const shapesSql = sql('20261221140000_excellent_fancy_shapes');
const photosSql = sql('20261221150000_excellent_fancy_photos');
const photoRows = [...photosSql.matchAll(/\((\d+), '([^']+)', '([^']+)'\)/g)].map((m) => ({ id: Number(m[1]), name: m[2], url: m[3] }));

test('Excellent splits into the sheet’s 20 fancy shapes and regular; no other category does', () => {
  assert.equal(photoRows.length, 20);
  for (const s of photoRows) { assert.equal(shapeGroupOf(57, s.id), 'fancy', s.name); assert.ok(existsSync(`public${s.url}`), s.url); }
  for (const id of [1, 4, 66, 68, 71]) assert.equal(shapeGroupOf(57, id), 'regular');
  assert.deepEqual(shapeGroupsFor(34), []);
  assert.equal(shapeGroupOf(34, 14), null);
  assert.equal(parseShapeGroup(57, 'regular'), 'regular');
  assert.equal(parseShapeGroup(57, 'x'), null);
  assert.equal(parseShapeGroup(34, 'fancy'), null);
});

test('the download pop-up asks Fancy or Regular for Excellent only', () => {
  const html = renderToStaticMarkup(<PriceListDownloadButton categoryId={57} />);
  assert.match(html, /Fancy shapes/); assert.match(html, /Regular/);
  assert.doesNotMatch(renderToStaticMarkup(<PriceListDownloadButton categoryId={34} />), /Fancy shapes/);
});

test('the shapes join Excellent with only the sheet’s sizes, even with the default-sizes trigger', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table shapes(id int primary key, name text);
      create table shape_sizes(id serial primary key, shape_id int, size_mm text);
      create table category_shapes(category_id int, shape_id int, ref_photo_url text, reference_style text not null default 'vector', primary key(category_id, shape_id));
      create table category_shape_sizes(category_id int, shape_size_id int, primary key(category_id, shape_size_id));
      insert into shapes values ${photoRows.map((s) => `(${s.id}, '${s.name}')`).join(',')}, (1, 'Round');
      insert into shape_sizes(shape_id, size_mm) values (21,'0.8'),(21,'4x4'),(14,'3x6'),(1,'1.0');
      create function dflt() returns trigger language plpgsql as $f$ begin
        insert into category_shape_sizes select new.category_id, id from shape_sizes where shape_id = new.shape_id on conflict do nothing; return new; end $f$;
      create trigger t after insert on category_shapes for each row execute function dflt();
      insert into category_shapes(category_id, shape_id) values (57,14), (57,1), (20,21);`);
    for (let i = 0; i < 2; i++) { await db.exec(shapesSql); await db.exec(photosSql); }
    const one = async (q: string) => (await db.query<any>(q)).rows[0].n;
    assert.equal(await one('select count(*)::int n from category_shapes where category_id = 57'), 21);
    assert.equal(await one('select count(*)::int n from category_shape_sizes where category_id = 57'), 96 + 2); // + Kite and Round, untouched
    assert.equal(await one(`select count(*)::int n from category_shape_sizes l join shape_sizes z on z.id = l.shape_size_id where l.category_id = 57 and z.size_mm = '0.8'`), 0);
    assert.equal(await one('select count(*)::int n from category_shape_sizes where category_id = 20'), 2); // other category keeps its own
    assert.equal(await one('select count(*)::int n from category_shapes where ref_photo_url is not null and category_id <> 57'), 0);
    assert.equal(await one('select count(*)::int n from category_shapes where ref_photo_url is not null'), 20);
  } finally { await db.close(); }
});
