const assert = require('node:assert/strict');
const test = require('node:test');
const inventory = require('../lib/inventory');
const orders = require('../lib/orders');

test('the last sellable unit can be sold, cancelled, and sold again', () => {
  const product = { id: 1, name: 'Rice', stock: 3, reserved: 2 };
  const db = { products: [product], orders: [], nextOrderId: 1001 };
  const items = [{ id: 1, qty: 1 }];

  assert.equal(inventory.check(db.products, items).ok, true);
  inventory.reserve(db.products, items);
  assert.equal(inventory.getSellableStock(product), 0);
  assert.equal(inventory.check(db.products, items).ok, false);

  const order = orders.add(db, { items });
  assert.equal(orders.cancel(db, order.id).ok, true);
  assert.equal(product.stock, 3);
  assert.equal(product.reserved, 2);
  assert.equal(inventory.check(db.products, items).ok, true);
});

test('selling fewer units than are sellable deducts physical stock and preserves reservations', () => {
  const product = { id: 1, name: 'Rice', stock: 5, reserved: 2 };
  const items = [{ id: 1, qty: 2 }];

  assert.equal(inventory.getSellableStock(product), 3);
  assert.deepEqual(inventory.check([product], items), { ok: true });

  inventory.reserve([product], items);

  assert.equal(product.stock, 3);
  assert.equal(product.reserved, 2);
  assert.equal(inventory.getSellableStock(product), 1);
});

test('stock check accepts the last sellable unit with or without reservations', () => {
  for (const reserved of [0, 2]) {
    const product = { id: 1, name: 'Rice', stock: reserved + 1, reserved };

    assert.equal(inventory.getSellableStock(product), 1);
    assert.deepEqual(inventory.check([product], [{ id: 1, qty: 1 }]), { ok: true });
  }
});

test('stock check rejects repeated product lines whose combined quantity exceeds sellable stock', () => {
  const product = { id: 1, name: 'Rice', stock: 5, reserved: 2 };
  const items = [{ id: 1, qty: 2 }, { id: '1', qty: 2 }];

  for (const item of items) {
    assert.deepEqual(inventory.check([product], [item]), { ok: true });
  }
  assert.deepEqual(inventory.check([product], items), {
    ok: false,
    msg: 'Rice is out of stock (3 sellable available)'
  });
});

test('cancelling an order with checkout line IDs restores stock exactly once', () => {
  const product = { id: 1, name: 'Rice', stock: 5, reserved: 2 };
  const db = { products: [product], orders: [], nextOrderId: 1001 };
  const items = [{ id: 1, name: 'Rice', price: 100, qty: 2 }];

  assert.deepEqual(inventory.check(db.products, items), { ok: true });
  inventory.reserve(db.products, items);
  const order = orders.add(db, { items });
  assert.equal(product.stock, 3);

  assert.deepEqual(orders.cancel(db, order.id, 'Customer changed their mind'), { ok: true, order });
  assert.equal(order.status, 'cancelled');
  assert.equal(order.cancelReason, 'Customer changed their mind');
  assert.equal(product.stock, 5);
  assert.equal(product.reserved, 2);
  assert.equal(inventory.getSellableStock(product), 3);
  assert.equal(orders.cancel(db, order.id).ok, false);
  assert.equal(product.stock, 5);
});

test('CURRENT BEHAVIOUR: cancellation with a productId line reduces reservations instead of restoring stock', () => {
  const product = { id: 1, name: 'Rice', stock: 3, reserved: 2 };
  const db = {
    products: [product],
    orders: [{ id: 1001, status: 'completed', items: [{ productId: 1, qty: 1 }] }]
  };

  assert.equal(orders.cancel(db, 1001).ok, true);
  assert.equal(product.stock, 3);
  assert.equal(product.reserved, 1);
  assert.equal(inventory.getSellableStock(product), 2);
});
