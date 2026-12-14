import test from 'node:test';
import assert from 'node:assert/strict';
import { looseIncludes, looseKey, sameNameKey } from '../lib/loose-name';
import { searchOptions } from '../lib/option-search';
import { rankItems } from '../lib/admin-search';
import { resolveSizes, suggestSizes } from '../lib/quick-order';

test('a space or # never hides a colour', () => {
  for (const name of ['Ruby #5', 'Ruby#5', 'Ruby 5# Opaque']) {
    for (const q of ['ruby #5', 'ruby#5', 'ruby 5', 'ruby5', 'RUBY  # 5', 'rub']) {
      assert.ok(looseIncludes(name, q), `${q} finds ${name}`);
      assert.equal(searchOptions([{ name }, { name: 'Ruby #3' }], q, true)[0]?.name, name, q);
      assert.equal(rankItems([{ kind: 'colour', label: name, href: '/x' }], q).length, 1, `admin search: ${q} finds ${name}`);
    }
  }
  assert.deepEqual(searchOptions([{ name: 'Ruby #3' }, { name: 'Ruby #5' }], 'ruby5', true).map((o) => o.name), ['Ruby #5']);
});

test('ignoring the space does not join unrelated words or numbers', () => {
  assert.ok(!looseIncludes('Monalisa Pink', 'sap'));
  assert.ok(!looseIncludes('Ruby 1 2', 'ruby 12'));
  assert.equal(looseKey('1 2'), '1 2');
  assert.ok(looseIncludes('Anything', ''));
  assert.ok(!looseIncludes('Anything', '#'));
});

test('a colour that only differs in spacing is the same colour; #46 and 46# are not', () => {
  assert.equal(sameNameKey('Ruby#5'), sameNameKey('ruby #5'));
  assert.notEqual(sameNameKey('#46'), sameNameKey('46#'));
  assert.notEqual(sameNameKey('Ruby #5'), sameNameKey('Ruby #3'));
});

test('the very name typed comes first', () => {
  const list = [{ name: 'Green Nano' }, { name: 'Emerald Green' }, { name: 'Green' }];
  assert.equal(searchOptions(list, 'green', true)[0].name, 'Green');
  assert.equal(searchOptions([{ name: 'Ruby #5' }, { name: '#5' }], '#5', true)[0].name, '#5');
});

test('a size listed under two spellings is added once', () => {
  const sizes = ['1.0', '1.00', '1.5', '1.50', '2.0'].map((size_mm, i) => ({ id: i + 1, shape_id: 1, size_mm }));
  const picked = (text: string) => { const r = resolveSizes(sizes, text); return 'sizes' in r ? r.sizes.map((s) => s.size_mm) : r.error; };
  assert.deepEqual(picked('1-2'), ['1.0', '1.5', '2.0']);
  assert.deepEqual(picked('1.00, 1-1.5'), ['1.0', '1.5']);
  assert.deepEqual(suggestSizes(sizes, '1').map((s) => s.size_mm), ['1.0', '1.5']);
});
