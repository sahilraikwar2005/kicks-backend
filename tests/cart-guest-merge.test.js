import test from 'node:test';
import assert from 'node:assert/strict';
import { connectDatabase, closeDatabase } from '../src/config/database.js';
import Cart from '../src/modules/cart/model.js';
import { cartService } from '../src/modules/cart/service.js';
import Product from '../src/modules/products/model.js';
import User from '../src/modules/users/model.js';

let user;
let product;

test.before(async () => {
  await connectDatabase();
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  user = await User.create({
    firstName: 'Guest',
    lastName: 'Cart',
    email: `guest-cart-${unique}@kicks.test`,
    password: 'not-a-real-password-hash',
  });
  product = await Product.create({
    name: 'Guest Cart Test Shoe',
    slug: `guest-cart-test-${unique}`,
    price: 1200,
    status: 'PUBLISHED',
    variants: [{ sku: `GUEST-CART-${unique}`, size: '9', color: 'Black', price: 1200, stock: 5 }],
  });
});

test.after(async () => {
  if (user) {
    await Cart.deleteMany({ userId: user._id });
    await User.deleteOne({ _id: user._id });
  }
  if (product) await Product.deleteOne({ _id: product._id });
  await closeDatabase();
});

test('guest cart merge validates current catalog and is idempotent for the same merge id', async () => {
  const variant = product.variants[0];
  const payload = {
    mergeId: `guest-cart-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    items: [{ productId: String(product._id), variantId: String(variant._id), quantity: 2 }],
  };

  const first = await cartService.mergeGuestCart(user._id, payload);
  const repeated = await cartService.mergeGuestCart(user._id, payload);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].quantity, 2);
  assert.equal(repeated.items[0].quantity, 2);
  assert.ok(repeated.guestCartMergeIds.includes(payload.mergeId));
});

test('guest cart merge rejects unavailable stock without changing account cart', async () => {
  const variant = product.variants[0];
  await assert.rejects(
    () => cartService.mergeGuestCart(user._id, {
      mergeId: `guest-cart-overstock-${Date.now()}`,
      items: [{ productId: String(product._id), variantId: String(variant._id), quantity: 4 }],
    }),
    (error) => error.statusCode === 400,
  );
  const cart = await Cart.findOne({ userId: user._id });
  assert.equal(cart.items[0].quantity, 2);
});
