import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidIndianMobile, normalizeIndianMobile } from './phone.js';

test('normalizes accepted Indian mobile formats to +91 E.164', () => {
  assert.equal(normalizeIndianMobile('98765 43210'), '+919876543210');
  assert.equal(normalizeIndianMobile('+91 (98765) 43210'), '+919876543210');
  assert.equal(normalizeIndianMobile('0091-98765-43210'), '+919876543210');
  assert.equal(normalizeIndianMobile('919876543210'), '+919876543210');
});

test('rejects invalid Indian mobile numbers', () => {
  for (const value of ['1234567890', '5876543210', '+1 9876543210', '98765432101']) {
    assert.equal(isValidIndianMobile(value), false);
    assert.throws(() => normalizeIndianMobile(value), /valid Indian mobile number/i);
  }
});
