import * as React from 'react';
(globalThis as any).React = React;
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import SizeChartPreview from '../components/SizeChartPreview';

const show = (rows: any[]) => renderToStaticMarkup(<SizeChartPreview categoryName="Test" pdfUrl="/x" sections={[{ name: 'Oval', image: null, rows }]} />);

test('a chart with no weights shows sizes only: no DEW heading, note or dashes', () => {
  const html = show([{ size: '3x5', dew: null, pcsPerCt: null }, { size: '4x6', dew: null, pcsPerCt: null }]);
  assert.ok(html.includes('4x6') && html.includes('is-sizes-only'));
  assert.doesNotMatch(html, /DEW|–|<dd/);
});

test('Moissanite-style weights and pieces per carat still show', () => {
  const html = show([{ size: '3x5', dew: 0.25, pcsPerCt: null }, { size: '1', dew: null, pcsPerCt: 200 }]);
  assert.match(html, /DEW \/ 1ct/);
  assert.match(html, /0\.25 ct/);
  assert.match(html, /~200 pcs/);
});
