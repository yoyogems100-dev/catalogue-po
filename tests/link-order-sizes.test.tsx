import test from 'node:test';
import assert from 'node:assert/strict';
import { linkOrderSizes, offersAllShapeSizes } from '../lib/link-order-sizes';

// A tiny stand-in for the Supabase client: enough for the reads and upserts
// linkOrderSizes makes.
function fakeDb(tables: Record<string, any[]>) {
  const writes: { table: string; row: any }[] = [];
  const from = (table: string) => {
    const filters: [string, any][] = [];
    let inFilter: [string, any[]] | null = null;
    const rows = () => (tables[table] || []).filter((r) => filters.every(([k, v]) => r[k] === v) && (!inFilter || inFilter[1].includes(r[inFilter[0]])));
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => { filters.push([k, v]); return q; },
      in: (k: string, v: any[]) => { inFilter = [k, v]; return q; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (resolve: any) => resolve({ data: rows(), error: null }),
      upsert: async (row: any) => { writes.push({ table, row }); (tables[table] ||= []).push(row); return { error: null }; }
    };
    return q;
  };
  return { db: { from }, writes };
}

test('a size the shape has but the stone lacks is linked, with its shape', async () => {
  // Hole Punched (20), Baguette 2.5x5 (owner, 2026-12-08).
  const { db, writes } = fakeDb({
    shape_sizes: [{ id: 2067, shape_id: 7, size_mm: '2.5x5' }, { id: 50, shape_id: 1, size_mm: '3' }],
    shapes: [{ id: 7, name: 'Baguette' }, { id: 1, name: 'Round' }],
    category_shape_sizes: [{ category_id: 20, shape_size_id: 50 }],
    category_shapes: [{ category_id: 20, shape_id: 7 }]
  });
  const made = await linkOrderSizes([
    { categoryId: 20, shapeId: 7, sizeId: 2067 },
    { categoryId: 20, shapeId: 1, sizeId: 50 } // already linked
  ], db);
  assert.equal(made, 1);
  assert.deepEqual(writes.map((w) => w.table).sort(), ['category_shape_sizes', 'category_shapes']);
  assert.equal(writes.find((w) => w.table === 'category_shape_sizes')!.row.shape_size_id, 2067);
});

test('nothing is linked for another shape\'s size, no category, or fixed-list stones', async () => {
  const { db, writes } = fakeDb({
    shape_sizes: [{ id: 2067, shape_id: 7, size_mm: '2.5x5' }],
    shapes: [{ id: 7, name: 'Baguette' }]
  });
  const made = await linkOrderSizes([
    { categoryId: 20, shapeId: 1, sizeId: 2067 }, // size is Baguette's, line says Round
    { categoryId: 0, shapeId: 7, sizeId: 2067 }, // stone to confirm
    { categoryId: 29, shapeId: 7, sizeId: 2067 }, // Rainbow Corundum
    { categoryId: 34, shapeId: 7, sizeId: 2067 } // Moissanite
  ], db);
  assert.equal(made, 0);
  assert.equal(writes.length, 0);
  assert.equal(offersAllShapeSizes(20), true);
  assert.equal(offersAllShapeSizes(29), false);
  assert.equal(offersAllShapeSizes(0), false);
});

test('a shape picked without a size is still put on the stone', async () => {
  const { db, writes } = fakeDb({ shapes: [{ id: 32, name: 'Baguette' }], category_shapes: [] });
  assert.equal(await linkOrderSizes([{ categoryId: 20, shapeId: 32, sizeId: null }], db), 1);
  assert.deepEqual(writes, [{ table: 'category_shapes', row: { category_id: 20, shape_id: 32 } }]);
});
