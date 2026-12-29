import test from 'node:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  },
  dispatchEvent: () => {},
};

const {
  addGuestCartItem,
  clearGuestCart,
  getGuestCart,
  getGuestCartState,
  removeGuestCartItem,
  updateGuestCartItem,
} = await import('./guestCart.js');

const product = { _id: 'product-id', name: 'Test shoe', images: [] };
const variant = { _id: 'variant-id', stock: 4, size: '9', color: 'Black', price: 1200 };

test.beforeEach(() => clearGuestCart());

test('stores guest cart items locally and aggregates matching variants', () => {
  addGuestCartItem(product, variant, 1);
  addGuestCartItem(product, variant, 2);

  const state = getGuestCartState();
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].quantity, 3);
  assert.equal(state.items[0].product.name, 'Test shoe');
  assert.match(state.mergeId, /^[0-9a-f]{48}$/);
});

test('guest cart respects stock and supports quantity edits and removal', () => {
  addGuestCartItem(product, variant, 1);
  assert.throws(() => addGuestCartItem(product, variant, 4), /stock/i);
  assert.throws(() => updateGuestCartItem('variant-id', 5), /available product quantity/i);
  updateGuestCartItem('variant-id', 2);
  assert.equal(getGuestCart()[0].quantity, 2);
  removeGuestCartItem('variant-id');
  assert.equal(getGuestCart().length, 0);
});
