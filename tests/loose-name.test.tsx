import test from 'node:test';
import assert from 'node:assert/strict';
import { looseIncludes, looseKey, sameNameKey } from '../lib/loose-name';
import { searchOptions } from '../lib/option-search';
import { rankItems } from '../lib/admin-search';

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
