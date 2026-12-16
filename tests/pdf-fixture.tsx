import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import OrderPdfDocument from '../lib/pdf/OrderPdfDocument';
import PriceListPdfDocument from '../lib/pdf/PriceListPdfDocument';
async function check() {
  const logoUrl = `data:image/png;base64,${readFileSync('public/brand/yoyo-gems-pdf-wordmark.png').toString('base64')}`;
  const order = await renderToBuffer(<OrderPdfDocument data={{
    orderId: 1, statusLabel: 'Placed', requestType: 'Request Quotation', createdAt: '2026-09-08T00:00:00Z',
    customerName: 'Test buyer', customerPhone: null, customerCompany: null, comment: 'Pack each size separately.',
    items: [{ categoryName: 'Glass Pearls', shapeName: 'Round', sizeMm: '6', colorName: 'White', quantity: 500, unitPrice: 2, requestType: 'Request Quotation' },
      { orderSpecs:{kind:'rainbow',colorMode:'custom',stonesPerStrip:100,colors:[{id:1,name:'Blue'},{id:2,name:'Pink'}]}, categoryName: 'Rainbow Corundum', shapeName: 'Oval', sizeMm: '4x6', colorName: 'Custom colors', quantity: 200, unitPrice: null, requestType: 'Place Order' }, {categoryName:'Hole Punched Stones',shapeName:'Round',sizeMm:'6',colorName:'White',quantity:100,unitPrice:null,requestType:'Place Order',orderSpecs:{kind:'drilled',drill:'half'}}],
    contactWhatsapp: null, contactLocation: 'Jaipur', logoUrl
  }} /> as any);
  if (process.env.PDF_QA_OUTPUT) writeFileSync(process.env.PDF_QA_OUTPUT, order);
  const prices = await renderToBuffer(<PriceListPdfDocument data={{
    categoryName: 'Glass Pearls', generatedAt: '2026-09-08T00:00:00Z',
    groups: [{ id: 1, name: 'White' }], sections: [{ shapeName: 'Round', rows: [{ sizeMm: '6', prices: { 1: 2 } }] }],
    logoUrl, contactWhatsapp: null, contactLocation: null
  }} /> as any);
  if (process.env.PRICE_PDF_QA_OUTPUT) writeFileSync(process.env.PRICE_PDF_QA_OUTPUT, prices);
  // The supplier's copy: structured lines with rates, and free-text supplier-order lines.
  const supplierCopy = await renderToBuffer(<OrderPdfDocument data={{
    orderId: 2, statusLabel: '', requestType: 'Place Order', createdAt: '2026-12-16T00:00:00Z', refLabel: 'Ref: Order #2',
    customerName: null, customerPhone: null, customerCompany: null, comment: null, currency: 'RMB', supplier: { name: 'Test supplier', phone: '+86 1' },
    items: [{ categoryName: 'CZ', shapeName: 'Round', sizeMm: '3', colorName: 'Red', quantity: 5000, unitPrice: 0.12, requestType: 'Place Order' }],
    contactWhatsapp: null, contactLocation: 'Jaipur', logoUrl
  }} /> as any);
  const supplierOrder = await renderToBuffer(<OrderPdfDocument data={{
    orderId: 3, statusLabel: '', requestType: 'Place Order', createdAt: '2026-12-16', refLabel: 'PO #3',
    customerName: null, customerPhone: null, customerCompany: null, comment: 'Send by air', supplier: { name: 'Test supplier' },
    items: [{ description: 'CZ · Round 3 mm · Red', categoryName: '', shapeName: '', sizeMm: '', colorName: '', quantity: 0, unitPrice: null, requestType: 'Place Order' }],
    contactWhatsapp: null, contactLocation: null, logoUrl
  }} /> as any);
  for (const buffer of [order, prices, supplierCopy, supplierOrder]) {
    assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
    assert.ok(buffer.length > 1000);
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
