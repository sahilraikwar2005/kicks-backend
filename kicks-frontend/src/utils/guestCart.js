const STORAGE_KEY = 'aj-sports-guest-cart';
const CHANGE_EVENT = 'aj-sports-guest-cart-updated';

function createMergeId() {
  const values = new Uint8Array(24);
  globalThis.crypto.getRandomValues(values);
  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('');
}

function readState() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (parsed && typeof parsed.mergeId === 'string' && Array.isArray(parsed.items)) return parsed;
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
  }
  return { mergeId: createMergeId(), items: [] };
}

function writeState(state) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function getGuestCartState() {
  return readState();
}

export function getGuestCart() {
  return readState().items;
}

export function addGuestCartItem(product, variant, quantity = 1) {
  const amount = Number(quantity);
  const stock = Number(variant?.stock || 0);
  if (!product?._id || !variant?._id || !Number.isInteger(amount) || amount < 1 || amount > stock) {
    throw new Error('Choose an available product quantity.');
  }

  const state = readState();
  const variantId = String(variant._id);
  const current = state.items.find((item) => String(item.variantId) === variantId);
  const nextQuantity = amount + Number(current?.quantity || 0);
  if (nextQuantity > stock) throw new Error('Requested quantity exceeds available stock.');

  const snapshot = {
    _id: variantId,
    name: product.name,
    slug: product.slug,
    images: product.images || [],
    colorImages: product.colorImages || {},
    brand: product.brand || null,
    category: product.category || null,
    type: product.type || '',
  };
  const item = {
    productId: String(product._id),
    variantId,
    product: snapshot,
    size: variant.size || '',
    color: variant.color || '',
    stock,
    quantity: nextQuantity,
    unitPrice: Number(variant.salePrice ?? variant.price ?? 0),
  };

  if (current) {
    state.items = state.items.map((entry) => (String(entry.variantId) === variantId ? item : entry));
  } else {
    state.items.push(item);
  }
  writeState(state);
  return state.items;
}

export function updateGuestCartItem(variantId, quantity) {
  const state = readState();
  const item = state.items.find((entry) => String(entry.variantId) === String(variantId));
  if (!item) throw new Error('Cart item not found.');
  const amount = Number(quantity);
  if (!Number.isInteger(amount) || amount < 1 || amount > Number(item.stock || 0)) {
    throw new Error('Choose an available product quantity.');
  }
  state.items = state.items.map((entry) => (
    String(entry.variantId) === String(variantId) ? { ...entry, quantity: amount } : entry
  ));
  writeState(state);
  return state.items;
}

export function removeGuestCartItem(variantId) {
  const state = readState();
  state.items = state.items.filter((entry) => String(entry.variantId) !== String(variantId));
  writeState(state);
  return state.items;
}

export function clearGuestCart() {
  window.localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function guestCartUpdatedEvent() {
  return CHANGE_EVENT;
}
