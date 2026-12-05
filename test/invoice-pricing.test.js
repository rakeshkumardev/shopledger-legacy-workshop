'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');

var pricing = require('../lib/pricing');
var invoice = require('../lib/invoice');
var reports = require('../lib/reports');

function makeOrder(item, coupon, ledgerFigures) {
  return {
    id: 42,
    date: '05/12/2026',
    customer: 'In-memory customer',
    paymentMode: 'cash',
    status: 'completed',
    coupon: coupon || '',
    items: [item],
    subtotal: ledgerFigures.subtotal,
    discount: ledgerFigures.discount,
    tax: ledgerFigures.tax,
    total: ledgerFigures.total
  };
}

test('ledger pricing applies the HSN slab after discounting taxable value', function () {
  var items = [{ id: 1, name: 'Rice', hsn: '1006', price: 5000, qty: 1 }];
  var totals = pricing.computeTotals(items, 'SAVE10');

  assert.equal(totals.subtotal, 5000);
  assert.equal(totals.discount, 150); // SAVE10 cap
  assert.equal(totals.tax, 242.5); // (5000 - 150) at the 5% HSN rate
  assert.equal(totals.cgst, 121.25);
  assert.equal(totals.sgst, 121.25);
  assert.equal(totals.total, 5092.5);
});

test('invoice uses an order line HSN slab when gstRate is absent', function () {
  var item = { id: 1, name: 'Rice', hsn: '1006', price: 100, qty: 1 };
  var ledgerFigures = pricing.computeTotals([item], '');
  var order = makeOrder(item, '', ledgerFigures);
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(ledgerFigures.tax, 5);
  assert.equal(ledgerFigures.total, 105);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.tax, 5);
  assert.equal(figures.cgst, 2.5);
  assert.equal(figures.sgst, 2.5);
  assert.equal(figures.total, 105);
});

test('invoice uses the ledger coupon cap and discounted taxable amount', function () {
  var item = { id: 8, name: 'Tea', hsn: '0902', price: 5000, qty: 1 };
  var ledgerFigures = pricing.computeTotals([item], 'SAVE10');
  var order = makeOrder(item, 'SAVE10', ledgerFigures);
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(ledgerFigures.discount, 150);
  assert.equal(ledgerFigures.tax, 873);
  assert.equal(ledgerFigures.total, 5723);
  assert.equal(figures.tax, 873);
  assert.equal(figures.discount, 150);
  assert.equal(figures.total, 5723);
});

test('invoice figures match billed totals and HSN GST after coupon discount', function () {
  var item = { id: 1, name: 'Rice', hsn: '1006', price: 640, qty: 1 };
  var ledgerFigures = pricing.computeTotals([item], 'SAVE10');
  var order = makeOrder(item, 'SAVE10', ledgerFigures);
  var figures = invoice.computeInvoiceFigures(order);

  assert.equal(figures.subtotal, ledgerFigures.subtotal);
  assert.equal(figures.discount, ledgerFigures.discount);
  assert.equal(figures.tax, ledgerFigures.tax);
  assert.equal(figures.cgst, ledgerFigures.cgst);
  assert.equal(figures.sgst, ledgerFigures.sgst);
  assert.equal(figures.total, order.total);
  assert.equal(figures.rows[0].gstPercent, 5);
  assert.equal(figures.rows[0].lineTax, 28.8);

  var html = invoice.render(order);
  assert.match(html, /5%/);
  assert.match(html, /₹28\.80/);
  assert.match(html, /₹604\.80/);
  assert.doesNotMatch(html, /Reconciliation Notice/);
});

test('GST reconciliation matches invoice figures to the billed in-memory order', function () {
  var item = { id: 8, name: 'Tea', hsn: '0902', price: 5000, qty: 1 };
  var ledgerFigures = pricing.computeTotals([item], 'SAVE10');
  var order = makeOrder(item, 'SAVE10', ledgerFigures);
  var result = reports.getGstReconciliation({ orders: [order] });

  assert.equal(result.totalChecked, 1);
  assert.equal(result.mismatchCount, 0);
  assert.equal(result.rows[0].ledgerTax, 873);
  assert.equal(result.rows[0].invoiceTax, 873);
  assert.equal(result.rows[0].ledgerTotal, 5723);
  assert.equal(result.rows[0].invoiceTotal, 5723);
  assert.equal(result.rows[0].delta, 0);
  assert.equal(result.rows[0].matched, true);
});
