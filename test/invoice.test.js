const assert = require('node:assert/strict');
const test = require('node:test');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');
const reports = require('../lib/reports');

function billedOrder(items, coupon = '') {
  const { subtotal, discount, tax, total } = pricing.computeTotals(items, coupon);
  return { id: 42, status: 'completed', items, coupon, subtotal, discount, tax, total };
}

test('checkout and invoice agree for a full-price 18% item', () => {
  const order = billedOrder([{ name: 'Tea', hsn: '0902', price: 100, qty: 2 }]);
  const figures = invoice.computeInvoiceFigures(order);

  assert.equal(order.total, 236);
  assert.equal(figures.total, 236);
  assert.equal(figures.tax, 36);
  assert.equal(figures.cgst, 18);
  assert.equal(figures.sgst, 18);
  assert.doesNotMatch(invoice.render(order), /Accountant Reconciliation Notice/);
});

test('checkout apportions a capped discount before applying mixed HSN GST rates', () => {
  const items = [
    { id: 1, name: 'Rice', hsn: '1006', price: 500, qty: 2 },
    { id: 2, name: 'Ghee', hsn: '0405', price: 1000, qty: 1 }
  ];

  assert.deepEqual(pricing.computeTotals(items, 'SAVE10'), {
    subtotal: 2000,
    discount: 150,
    taxable: 1850,
    tax: 157.25,
    cgst: 78.63,
    sgst: 78.62,
    total: 2007.25,
    lines: [
      { id: 1, name: 'Rice', hsn: '1006', gstPercent: 5, gross: 1000, discount: 75, taxable: 925, tax: 46.25, net: 971.25 },
      { id: 2, name: 'Ghee', hsn: '0405', gstPercent: 12, gross: 1000, discount: 75, taxable: 925, tax: 111, net: 1036 }
    ]
  });
});

test('invoice and reconciliation match checkout for mixed HSN rates and a capped coupon', () => {
  const order = billedOrder([
    { name: 'Rice', hsn: '1006', price: 500, qty: 2 },
    { name: 'Ghee', hsn: '0405', price: 1000, qty: 1 }
  ], 'SAVE10');
  const { rows, ...totals } = invoice.computeInvoiceFigures(order);

  assert.deepEqual(totals, {
    subtotal: 2000, discount: 150, tax: 157.25, cgst: 78.63, sgst: 78.62, total: 2007.25
  });
  assert.deepEqual(rows.map(({ hsn, gstPercent, lineTax }) => ({ hsn, gstPercent, lineTax })), [
    { hsn: '1006', gstPercent: 5, lineTax: 46.25 },
    { hsn: '0405', gstPercent: 12, lineTax: 111 }
  ]);

  const report = reports.getGstReconciliation({ orders: [order] });
  assert.equal(report.totalChecked, 1);
  assert.equal(report.mismatchCount, 0);
  assert.equal(report.totalDelta, 0);
  assert.deepEqual(report.rows[0], {
    orderId: 42, date: undefined, customer: 'Walk-in', coupon: 'SAVE10',
    ledgerSubtotal: 2000, ledgerDiscount: 150, ledgerTax: 157.25, ledgerTotal: 2007.25,
    invoiceDiscount: 150, invoiceTax: 157.25, invoiceTotal: 2007.25,
    delta: 0, matched: true
  });
});

test('printable invoice shows the billed GST and total for a flat coupon', () => {
  const order = billedOrder([{ name: 'Rice', hsn: '1006', price: 300, qty: 1 }], 'FLAT50');
  assert.equal(order.tax, 12.5);
  assert.equal(order.total, 262.5);

  const html = invoice.render(order);
  assert.match(html, /<th class="r">Taxable Value<\/th>/);
  assert.match(html, /₹250\.00<\/td><td class="r">5%<\/td><td class="r">₹12\.50/);
  assert.match(html, /CGST \+ SGST \(Total GST\)<\/td><td class="r">₹12\.50/);
  assert.match(html, /Invoice Total<\/td><td class="r">₹262\.50/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
});

test('invoice and checkout both sum rounded line GST', () => {
  const order = billedOrder([
    { name: 'Tea', hsn: '0902', price: 0.03, qty: 1 },
    { name: 'Coffee', hsn: '0901', price: 0.03, qty: 1 }
  ]);
  const figures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(figures.rows.map(row => row.lineTax), [0.01, 0.01]);
  assert.equal(figures.tax, 0.02);
  assert.equal(figures.total, 0.08);
  assert.equal(order.tax, 0.02);
  assert.equal(order.total, 0.08);
});

test('invoice matches the billed total and GST for an HSN-only order', () => {
  const order = billedOrder([{ name: 'Rice', hsn: '1006', price: 640, qty: 1 }]);
  const figures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { total: figures.total, tax: figures.tax, rate: figures.rows[0].gstPercent, lineTax: figures.rows[0].lineTax },
    { total: 672, tax: 32, rate: 5, lineTax: 32 }
  );
});
