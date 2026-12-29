import test from 'node:test';
import assert from 'node:assert/strict';
import { connectDatabase, closeDatabase } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { transporter } from '../src/config/email.js';
import app from '../src/app.js';
import User from '../src/modules/users/model.js';
import RegistrationRequest from '../src/modules/auth/registration.model.js';
import MobileVerification from '../src/modules/auth/mobileVerification.model.js';
import MobileAuthChallenge from '../src/modules/auth/mobileAuthChallenge.model.js';
import UserSession from '../src/modules/auth/session.model.js';
import Address from '../src/modules/addresses/model.js';
import Cart from '../src/modules/cart/model.js';
import Product from '../src/modules/products/model.js';
import { authService } from '../src/modules/auth/service.js';
import {
  MOBILE_OTP_MAX_ATTEMPTS,
  generateMobileOtp,
  mobileVerificationService,
} from '../src/modules/auth/mobileVerification.service.js';
import { orderService } from '../src/modules/orders/service.js';
import { paymentService } from '../src/modules/payments/service.js';
import { normalizeIndianMobile } from '../src/utils/phone.js';
import { signAccessToken, signRefreshToken, verifyAccessToken } from '../src/utils/jwt.js';
import { verifyCaptchaToken } from '../src/services/captcha.service.js';
import {
  OTP_MAX_ATTEMPTS,
  generateOtp,
  maskEmail,
  normalizeEmail,
  registrationService,
  splitFullName,
} from '../src/modules/auth/registration.service.js';

const originalFetch = globalThis.fetch;
const originalSendMail = transporter.sendMail;

let mailOutbox = [];
let mobileOtpOutbox = [];
let captchaMode = 'valid';
let fetchCalls = [];
const mobileTestUserIds = [];
const mobileAuthPhones = [];
const originalConsoleInfo = console.info;

const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const apiBase = `http://127.0.0.1:${server.address().port}/api/v1`;

test.before(async () => {
  await connectDatabase();
  env.nodeEnv = 'test';
  env.mobileOtpProvider = 'console';
  env.mobileOtpConsoleEnabled = true;
  process.env.RECAPTCHA_SECRET_KEY = 'test-secret-key';
  env.smtpUser = 'mock-user@example.com';
  env.smtpPassword = 'mock-password';
  globalThis.fetch = async (url) => {
    fetchCalls.push(String(url));
    return {
      ok: true,
      json: async () => {
        if (captchaMode === 'valid') return { success: true };
        if (captchaMode === 'expired') return { success: false, 'error-codes': ['timeout-or-duplicate'] };
        if (captchaMode === 'invalid') return { success: false, 'error-codes': ['invalid-input-response'] };
        throw new Error('provider down');
      },
    };
  };
  transporter.sendMail = async (mailOptions) => {
    mailOutbox.push(mailOptions);
    return { messageId: `mock-${Date.now()}` };
  };
  console.info = (message) => mobileOtpOutbox.push(String(message));
});

test.after(async () => {
  globalThis.fetch = originalFetch;
  transporter.sendMail = originalSendMail;
  console.info = originalConsoleInfo;
  delete process.env.RECAPTCHA_SECRET_KEY;
  delete process.env.CAPTCHA_ENABLED;
  await MobileVerification.deleteMany({ user: { $in: mobileTestUserIds } });
  await MobileAuthChallenge.deleteMany({ phone: { $in: mobileAuthPhones } });
  await UserSession.deleteMany({ user: { $in: mobileTestUserIds } });
  await User.deleteMany({ _id: { $in: mobileTestUserIds } });
  await User.deleteMany({ email: /otp-test/i });
  await RegistrationRequest.deleteMany({ email: /otp-test/i });
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await closeDatabase();
});

test.beforeEach(() => {
  mailOutbox = [];
  mobileOtpOutbox = [];
  fetchCalls = [];
  captchaMode = 'valid';
  delete process.env.CAPTCHA_ENABLED;
});

const uniq = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const testEmail = () => `${uniq('otp-test')}@otp-test.kicks.test`;
const testPhone = () => `+919${String(Date.now() + Math.floor(Math.random() * 100000)).slice(-9)}`;
const lastMobileCode = () => mobileOtpOutbox[mobileOtpOutbox.length - 1]?.match(/OTP: (\d{6})/)?.[1];

async function startEmail(email, overrides = {}) {
  return registrationService.startRegistration({
    name: 'Aisha Patel',
    email,
    phone: testPhone(),
    password: 'Password123!',
    confirmPassword: 'Password123!',
    captchaToken: 'test-captcha-token',
    ...overrides,
  });
}

function lastSentCode() {
  const html = mailOutbox[mailOutbox.length - 1]?.html || '';
  return html.match(/(\d{6})/)[1];
}

async function createMobileTestAccount(phone = testPhone()) {
  const email = testEmail();
  await startEmail(email, { phone });
  const result = await registrationService.verifyOtp({ identifier: email, code: lastSentCode() });
  mobileTestUserIds.push(result.user.id);
  return { email, phone, ...result };
}

// ---------- CAPTCHA ----------

test('missing CAPTCHA token is rejected', async () => {
  await assert.rejects(() => verifyCaptchaToken(''), (error) => error.statusCode === 400);
});

test('invalid CAPTCHA token is rejected', async () => {
  captchaMode = 'invalid';
  await assert.rejects(() => verifyCaptchaToken('bad-token'), (error) => error.statusCode === 400);
});

test('expired CAPTCHA token is rejected', async () => {
  captchaMode = 'expired';
  await assert.rejects(() => verifyCaptchaToken('stale-token'), (error) => error.statusCode === 400);
});

test('valid CAPTCHA token is accepted', async () => {
  assert.equal(await verifyCaptchaToken('good-token'), true);
});

test('CAPTCHA provider failure is handled without leaking details', async () => {
  captchaMode = 'down';
  await assert.rejects(
    () => verifyCaptchaToken('any-token'),
    (error) => [502, 503].includes(error.statusCode) && !/secret|key/i.test(error.message),
  );
});

test('registration without CAPTCHA is rejected before any account work', async () => {
  process.env.CAPTCHA_ENABLED = 'true';
  await assert.rejects(
    () => registrationService.startRegistration({
      name: 'No Captcha', email: testEmail(), password: 'Password123!', captchaToken: '',
    }),
    (error) => error.statusCode === 400,
  );
  assert.equal(await RegistrationRequest.countDocuments({ firstName: 'No Captcha' }), 0);
});

test('CAPTCHA disabled → registration allowed without token and provider never called', async () => {
  delete process.env.CAPTCHA_ENABLED;
  const email = testEmail();
  const result = await registrationService.startRegistration({
    name: 'No Captcha Needed',
    email,
    phone: testPhone(),
    password: 'Password123!',
    confirmPassword: 'Password123!',
  });
  assert.ok(result.identifier.includes('@'));
  assert.equal(fetchCalls.filter((url) => url.includes('recaptcha')).length, 0);
  const pending = await RegistrationRequest.findOne({ email });
  await RegistrationRequest.deleteOne({ _id: pending._id });
});

test('CAPTCHA disabled → full email OTP flow still creates CUSTOMER', async () => {
  delete process.env.CAPTCHA_ENABLED;
  const email = testEmail();
  await registrationService.startRegistration({
    name: 'Flag Off User',
    email,
    phone: testPhone(),
    password: 'Password123!',
  });
  const code = mailOutbox[mailOutbox.length - 1].html.match(/(\d{6})/)[1];
  const result = await registrationService.verifyOtp({ identifier: email, code });
  assert.equal(result.user.role, 'CUSTOMER');
  assert.equal(fetchCalls.filter((url) => url.includes('recaptcha')).length, 0);
  await User.deleteOne({ _id: result.user.id });
  await MobileVerification.deleteOne({ user: result.user.id });
  await RegistrationRequest.deleteMany({ email });
});

test('CAPTCHA enabled → missing token rejected, valid token accepted end-to-end', async () => {
  process.env.CAPTCHA_ENABLED = 'true';
  const email = testEmail();
  await assert.rejects(
    () => registrationService.startRegistration({ name: 'Flag On User', email, phone: testPhone(), password: 'Password123!' }),
    (error) => error.statusCode === 400,
  );
  await registrationService.startRegistration({
    name: 'Flag On User',
    email,
    phone: testPhone(),
    password: 'Password123!',
    captchaToken: 'test-captcha-token',
  });
  assert.ok(fetchCalls.some((url) => url.includes('recaptcha')));
  const code = mailOutbox[mailOutbox.length - 1].html.match(/(\d{6})/)[1];
  const result = await registrationService.verifyOtp({ identifier: email, code });
  assert.equal(result.user.email, email.toLowerCase());
  await User.deleteOne({ _id: result.user.id });
  await MobileVerification.deleteOne({ user: result.user.id });
  await RegistrationRequest.deleteMany({ email });
});

// ---------- helpers ----------

test('full name splits into first and last names', () => {
  assert.deepEqual(splitFullName('Aisha Patel'), { firstName: 'Aisha', lastName: 'Patel' });
  assert.deepEqual(splitFullName('  Ravi Kumar Singh  '), { firstName: 'Ravi', lastName: 'Kumar Singh' });
  assert.throws(() => splitFullName('A'), /full name/i);
});

test('email normalization trims and lowercases', () => {
  assert.equal(normalizeEmail('  Aisha@Example.COM '), 'aisha@example.com');
  assert.throws(() => normalizeEmail('not-an-email'), /valid email/i);
});

test('Indian mobile numbers normalize to +91 E.164 format', () => {
  assert.equal(normalizeIndianMobile('98765 43210'), '+919876543210');
  assert.equal(normalizeIndianMobile('+91 (98765) 43210'), '+919876543210');
  assert.equal(normalizeIndianMobile('0091-98765-43210'), '+919876543210');
  assert.throws(() => normalizeIndianMobile('12345'));
});

test('generated OTPs are 6 digits and identifiers are masked', () => {
  assert.match(generateOtp(), /^\d{6}$/);
  assert.match(generateMobileOtp(), /^\d{6}$/);
  assert.equal(maskEmail('sanya@gmail.com'), 's***@gmail.com');
});

test('legacy email registration endpoint is unavailable', async () => {
  const response = await originalFetch(`${apiBase}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Phone User',
      email: testEmail(),
      password: 'Password123!',
      captchaToken: 'test-captcha-token',
    }),
  });
  assert.ok([401, 404].includes(response.status));
});

// ---------- EMAIL SIGNUP FLOW ----------

test('1. email-only registration succeeds and 2. email is normalized', async () => {
  const email = testEmail();
  const result = await startEmail(email);
  assert.equal(result.identifier, maskEmail(email.toLowerCase()));
  const pending = await RegistrationRequest.findOne({ email: email.toLowerCase() });
  assert.ok(pending);
  assert.equal(pending.email, email.toLowerCase());
  await RegistrationRequest.deleteOne({ _id: pending._id });
});

test('3-4. invalid and missing emails are rejected', async () => {
  await assert.rejects(() => startEmail('not-an-email'), (error) => error.statusCode === 400);
  await assert.rejects(
    () => registrationService.startRegistration({
      name: 'No Email', password: 'Password123!', captchaToken: 'test-captcha-token',
    }),
    (error) => error.statusCode === 400,
  );
});

test('8. pending registration created, 10. OTP email sent, 11-12. OTP hashed and never in response', async () => {
  const email = testEmail();
  const result = await startEmail(email);
  assert.equal(mailOutbox.length, 1);
  assert.equal(mailOutbox[0].to, email);
  assert.match(mailOutbox[0].subject, /verification code/i);
  assert.match(mailOutbox[0].html, /\d{6}/);
  const serialized = JSON.stringify(result).replace(/expiresInSeconds|resendAfterSeconds/gi, '');
  assert.ok(!/\d{6}/.test(serialized));
  const pending = await RegistrationRequest.findOne({ email }).select('+otpHash +passwordHash');
  assert.match(pending.otpHash, /^[0-9a-f]{64}$/);
  assert.ok(pending.passwordHash.startsWith('$2'));
  await RegistrationRequest.deleteOne({ _id: pending._id });
});

test('13-14. wrong and expired OTPs are rejected', async () => {
  const email = testEmail();
  await startEmail(email);
  await assert.rejects(
    () => registrationService.verifyOtp({ identifier: email, code: '000000' }),
    (error) => error.statusCode === 400,
  );
  const pending = await RegistrationRequest.findOne({ email });
  assert.equal(pending.attempts, 1);
  await RegistrationRequest.updateOne({ _id: pending._id }, { $set: { otpExpiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(
    () => registrationService.verifyOtp({ identifier: email, code: '000000' }),
    (error) => error.statusCode === 400,
  );
  await RegistrationRequest.deleteOne({ _id: pending._id });
});

test('15-16. max attempts and resend cooldown are enforced', async () => {
  const email = testEmail();
  await startEmail(email);
  for (let index = 0; index < OTP_MAX_ATTEMPTS; index += 1) {
    await assert.rejects(() => registrationService.verifyOtp({ identifier: email, code: '222222' }));
  }
  await assert.rejects(
    () => registrationService.verifyOtp({ identifier: email, code: '222222' }),
    (error) => error.statusCode === 429,
  );
  await assert.rejects(
    () => registrationService.resendOtp({ identifier: email }),
    (error) => error.statusCode === 429,
  );
  const pending = await RegistrationRequest.findOne({ email });
  await RegistrationRequest.deleteOne({ _id: pending._id });
});

test('17-18. resend invalidates the previous OTP, correct OTP verifies', async () => {
  const email = testEmail();
  await startEmail(email);
  const firstCode = lastSentCode();
  const pending = await RegistrationRequest.findOne({ email });
  await RegistrationRequest.updateOne({ _id: pending._id }, { $set: { resendAvailableAt: new Date(Date.now() - 1000) } });
  await registrationService.resendOtp({ identifier: email });
  assert.equal(mailOutbox.length, 2);
  const secondCode = lastSentCode();
  await assert.rejects(
    () => registrationService.verifyOtp({ identifier: email, code: firstCode }),
    (error) => error.statusCode === 400,
  );
  const result = await registrationService.verifyOtp({ identifier: email, code: secondCode });
  assert.equal(result.user.email, email.toLowerCase());
  assert.equal(result.user.role, 'CUSTOMER');
  assert.ok(result.accessToken && result.refreshToken);
  await User.deleteOne({ _id: result.user.id });
  await MobileVerification.deleteOne({ user: result.user.id });
  await RegistrationRequest.deleteMany({ email });
});

test('19-20. account created exactly once; OTP invalidated after success', async () => {
  const email = testEmail();
  await startEmail(email);
  const code = lastSentCode();
  const outcomes = await Promise.allSettled([
    registrationService.verifyOtp({ identifier: email, code }),
    registrationService.verifyOtp({ identifier: email, code }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'rejected').length, 1);
  assert.equal(await User.countDocuments({ email }), 1);
  await assert.rejects(
    () => registrationService.verifyOtp({ identifier: email, code }),
    (error) => error.statusCode === 400 || error.statusCode === 409,
  );
  const userIds = await User.find({ email }).distinct('_id');
  await MobileVerification.deleteMany({ user: { $in: userIds } });
  await User.deleteMany({ email });
  await RegistrationRequest.deleteMany({ email });
});

test('9. pending registration creates no user; unverified users cannot login', async () => {
  const email = testEmail();
  await startEmail(email);
  assert.equal(await User.countDocuments({ email }), 0);
  await assert.rejects(() => authService.login({ email, password: 'Password123!' }), (error) => error.statusCode === 401);
  const pending = await RegistrationRequest.findOne({ email });
  await RegistrationRequest.deleteOne({ _id: pending._id });
});

test('duplicate verified email is protected; verified user is CUSTOMER', async () => {
  const email = testEmail();
  await startEmail(email);
  const result = await registrationService.verifyOtp({ identifier: email, code: lastSentCode() });
  assert.equal(result.user.role, 'CUSTOMER');
  assert.equal(result.user.emailVerified, true);
  await assert.rejects(() => startEmail(email), (error) => error.statusCode === 409);
  await assert.rejects(
    () => authService.login({ email, password: 'Password123!' }),
    (error) => error.statusCode === 401,
  );
  await User.deleteOne({ _id: result.user.id });
  await MobileVerification.deleteOne({ user: result.user.id });
  await RegistrationRequest.deleteMany({ email });
});

test('phone OTP creates a customer only after successful verification and issues a refresh-backed session', async () => {
  const phone = testPhone();
  mobileAuthPhones.push(phone);
  const request = await mobileVerificationService.requestLoginOtp(phone);
  const otp = lastMobileCode();
  assert.match(otp, /^\d{6}$/);
  assert.ok(!JSON.stringify(request).includes(otp));

  const challenge = await MobileAuthChallenge.findOne({ phone }).select('+otpHash +salt');
  assert.ok(challenge);
  assert.match(challenge.otpHash, /^[0-9a-f]{64}$/);
  assert.equal(challenge.otpHash.includes(otp), false);
  assert.equal(await User.countDocuments({ phone }), 0);

  await assert.rejects(
    () => mobileVerificationService.verifyLoginOtp(phone, otp),
    (error) => error.statusCode === 400 && /name/i.test(error.message),
  );
  assert.equal(await User.countDocuments({ phone }), 0);
  assert.equal(await MobileAuthChallenge.countDocuments({ phone }), 1);

  const session = await mobileVerificationService.verifyLoginOtp(phone, otp, 'New Customer');
  mobileTestUserIds.push(session.user.id);
  assert.equal(session.user.role, 'CUSTOMER');
  assert.equal(session.user.phone, phone);
  assert.equal(session.user.phoneVerified, true);
  assert.ok(session.accessToken);
  assert.ok(session.refreshToken);
  assert.equal(verifyAccessToken(session.accessToken).authMethod, 'mobile_otp');
  const refreshed = await authService.refresh(session.refreshToken);
  assert.equal(verifyAccessToken(refreshed.accessToken).authMethod, 'mobile_otp');
  assert.equal(await UserSession.countDocuments({ user: session.user.id, revokedAt: null }), 1);
  await assert.rejects(
    () => mobileVerificationService.verifyLoginOtp(phone, otp, 'New Customer'),
    (error) => error.statusCode === 400,
  );
});

test('legacy customer password sessions cannot be refreshed after switching to mobile OTP', async () => {
  const user = await User.create({
    firstName: 'Legacy',
    lastName: 'Session',
    phone: testPhone(),
    phoneVerified: true,
    role: 'CUSTOMER',
  });
  mobileTestUserIds.push(user._id);
  const oldRefreshToken = signRefreshToken({ sub: String(user._id), role: 'CUSTOMER' });
  await assert.rejects(
    () => authService.refresh(oldRefreshToken),
    (error) => error.statusCode === 401,
  );
});

test('verified phone customer can create an order with a checkout email', async () => {
  const phone = testPhone();
  mobileAuthPhones.push(phone);
  await mobileVerificationService.requestLoginOtp(phone);
  const session = await mobileVerificationService.verifyLoginOtp(phone, lastMobileCode(), 'Checkout Customer');
  const userId = session.user.id;
  mobileTestUserIds.push(userId);
  const unique = uniq('phone-checkout');
  const product = await Product.create({
    name: 'Phone OTP Checkout Shoe',
    slug: unique.toLowerCase(),
    price: 1200,
    status: 'PUBLISHED',
    variants: [{ sku: unique, size: '9', color: 'Black', price: 1200, stock: 5 }],
  });
  const variant = product.variants[0];
  const address = await Address.create({
    user: userId,
    firstName: 'Checkout',
    lastName: 'Customer',
    phone,
    addressLine1: '12 Stadium Road',
    city: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400001',
  });
  await Cart.create({
    userId,
    items: [{
      productId: product._id,
      variantId: String(variant._id),
      quantity: 1,
      unitPrice: variant.price,
    }],
  });

  try {
    const order = await orderService.createOrderFromCart(userId, {
      addressId: String(address._id),
      email: `${unique}@checkout.kicks.test`,
    });
    assert.equal(order.customerSnapshot.email, `${unique.toLowerCase()}@checkout.kicks.test`);
    assert.equal(order.customerSnapshot.phone, phone);
    assert.equal(order.items[0].quantity, 1);
    assert.equal(order.paymentStatus, 'PENDING');
  } finally {
    await Cart.deleteMany({ userId });
    await Address.deleteOne({ _id: address._id });
    await Product.deleteOne({ _id: product._id });
  }
});

test('phone OTP safely verifies an existing customer and does not create a duplicate', async () => {
  const phone = testPhone();
  mobileAuthPhones.push(phone);
  const email = testEmail();
  const user = await User.create({
    firstName: 'Existing',
    lastName: 'Customer',
    email,
    phone,
    phoneVerified: false,
    role: 'CUSTOMER',
  });
  mobileTestUserIds.push(user._id);

  await mobileVerificationService.requestLoginOtp(phone);
  const session = await mobileVerificationService.verifyLoginOtp(phone, lastMobileCode());
  assert.equal(String(session.user.id), String(user._id));
  assert.equal(session.user.phoneVerified, true);
  assert.equal(await User.countDocuments({ phone }), 1);
});

test('phone OTP login enforces cooldown, attempt limits, expiry, and resend invalidation', async () => {
  const phone = testPhone();
  mobileAuthPhones.push(phone);
  await mobileVerificationService.requestLoginOtp(phone);
  const firstCode = lastMobileCode();
  await assert.rejects(
    () => mobileVerificationService.requestLoginOtp(phone),
    (error) => error.statusCode === 429,
  );

  const challenge = await MobileAuthChallenge.findOne({ phone });
  const wrongCode = firstCode === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < MOBILE_OTP_MAX_ATTEMPTS; attempt += 1) {
    await assert.rejects(
      () => mobileVerificationService.verifyLoginOtp(phone, wrongCode, 'Attempt User'),
      (error) => error.statusCode === 400,
    );
  }
  await assert.rejects(
    () => mobileVerificationService.verifyLoginOtp(phone, wrongCode, 'Attempt User'),
    (error) => error.statusCode === 429,
  );

  await MobileAuthChallenge.updateOne(
    { _id: challenge._id },
    { $set: { resendAvailableAt: new Date(Date.now() - 1000) } },
  );
  await mobileVerificationService.requestLoginOtp(phone);
  const replacementCode = lastMobileCode();
  assert.notEqual(replacementCode, firstCode);
  await assert.rejects(
    () => mobileVerificationService.verifyLoginOtp(phone, firstCode, 'Attempt User'),
    (error) => error.statusCode === 400,
  );

  await MobileAuthChallenge.updateOne(
    { phone },
    { $set: { otpExpiresAt: new Date(Date.now() - 1000) } },
  );
  await assert.rejects(
    () => mobileVerificationService.verifyLoginOtp(phone, replacementCode, 'Attempt User'),
    (error) => error.statusCode === 400,
  );
});

test('phone OTP endpoints never return a code and only issue a session after verification', async () => {
  const phone = testPhone();
  mobileAuthPhones.push(phone);
  const requestResponse = await originalFetch(`${apiBase}/auth/phone/request-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  const requestText = await requestResponse.text();
  const otp = lastMobileCode();
  assert.equal(requestResponse.status, 200);
  assert.equal(requestText.includes(otp), false);
  assert.equal(requestResponse.headers.get('set-cookie'), null);

  const verifyResponse = await originalFetch(`${apiBase}/auth/phone/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, code: otp, name: 'Route Customer' }),
  });
  const verifyText = await verifyResponse.text();
  const verified = JSON.parse(verifyText);
  mobileTestUserIds.push(verified.data.user.id);
  assert.equal(verifyResponse.status, 200);
  assert.equal(verifyText.includes(otp), false);
  assert.match(verifyResponse.headers.get('set-cookie') || '', /accessToken=/);
});

test('registration leaves mobile unverified and stores only a hash while console delivery never enters responses', async () => {
  const account = await createMobileTestAccount();
  const otp = lastMobileCode();
  assert.match(otp, /^\d{6}$/);
  assert.equal(account.user.phone, account.phone);
  assert.equal(account.user.phoneVerified, false);
  assert.equal(account.user.mobileVerificationPending, true);
  assert.equal(account.mobileVerification.maskedPhone, `${account.phone.slice(0, 5)}******${account.phone.slice(-2)}`);
  assert.ok(!JSON.stringify(account.mobileVerification).includes(otp));
  assert.ok(mobileOtpOutbox.at(-1).includes(`Mobile: ${account.phone} | OTP: ${otp}`));

  const challenge = await MobileVerification.findOne({ user: account.user.id }).select('+otpHash +salt');
  assert.match(challenge.otpHash, /^[0-9a-f]{64}$/);
  assert.equal(challenge.otpHash.includes(otp), false);
  assert.equal(challenge.otp, undefined);

  await assert.rejects(
    () => orderService.createOrderFromCart(account.user.id, {}),
    (error) => error.statusCode === 403,
  );
  await assert.rejects(
    () => paymentService.createOrder(account.user.id, '507f1f77bcf86cd799439011'),
    (error) => error.statusCode === 403,
  );
  await assert.rejects(
    () => paymentService.verifyPayment(account.user.id, {}),
    (error) => error.statusCode === 403,
  );

  const unverifiedCustomerToken = signAccessToken({
    sub: account.user.id,
    role: 'CUSTOMER',
    authMethod: 'mobile_otp',
  });
  const orderResponse = await originalFetch(`${apiBase}/orders/checkout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${unverifiedCustomerToken}`,
    },
    body: JSON.stringify({ addressId: '507f1f77bcf86cd799439011' }),
  });
  assert.equal(orderResponse.status, 403);

  const response = await originalFetch(`${apiBase}/auth/mobile/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${unverifiedCustomerToken}`,
    },
    body: JSON.stringify({ code: otp }),
  });
  const responseText = await response.text();
  assert.equal(response.status, 200);
  assert.equal(responseText.includes(otp), false);
  assert.equal(JSON.parse(responseText).data.mobileVerification.phoneVerified, true);
});

test('mobile OTP rejects wrong and expired codes, resend invalidates the old code, and success consumes it', async () => {
  const account = await createMobileTestAccount();
  const firstOtp = lastMobileCode();
  await assert.rejects(
    () => mobileVerificationService.verify(account.user.id, '111111' === firstOtp ? '222222' : '111111'),
    (error) => error.statusCode === 400,
  );

  await MobileVerification.updateOne(
    { user: account.user.id },
    { $set: { otpExpiresAt: new Date(Date.now() - 1000), resendAvailableAt: new Date(Date.now() - 1000) } },
  );
  await assert.rejects(
    () => mobileVerificationService.verify(account.user.id, firstOtp),
    (error) => error.statusCode === 400,
  );
  const resend = await mobileVerificationService.resend(account.user.id);
  const nextOtp = lastMobileCode();
  assert.equal(resend.maskedPhone, account.mobileVerification.maskedPhone);
  assert.ok(!JSON.stringify(resend).includes(nextOtp));
  await assert.rejects(
    () => mobileVerificationService.verify(account.user.id, firstOtp),
    (error) => error.statusCode === 400,
  );

  const verified = await mobileVerificationService.verify(account.user.id, nextOtp);
  assert.equal(verified.phoneVerified, true);
  assert.equal(verified.phone, account.phone);
  assert.equal(await MobileVerification.countDocuments({ user: account.user.id }), 0);
  await assert.rejects(
    () => mobileVerificationService.verify(account.user.id, nextOtp),
    (error) => error.statusCode === 400,
  );
});

test('mobile OTP enforces attempt limits and resend cooldown', async () => {
  const account = await createMobileTestAccount();
  const actualOtp = lastMobileCode();
  const wrongOtp = actualOtp === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < MOBILE_OTP_MAX_ATTEMPTS; attempt += 1) {
    await assert.rejects(
      () => mobileVerificationService.verify(account.user.id, wrongOtp),
      (error) => error.statusCode === 400,
    );
  }
  await assert.rejects(
    () => mobileVerificationService.verify(account.user.id, wrongOtp),
    (error) => error.statusCode === 429,
  );
  await assert.rejects(
    () => mobileVerificationService.resend(account.user.id),
    (error) => error.statusCode === 429,
  );

  await MobileVerification.updateOne(
    { user: account.user.id },
    { $set: { resendAvailableAt: new Date(Date.now() - 1000) } },
  );
  await mobileVerificationService.resend(account.user.id);
  const replacementOtp = lastMobileCode();
  assert.notEqual(replacementOtp, actualOtp);
  assert.equal((await mobileVerificationService.verify(account.user.id, replacementOtp)).phoneVerified, true);
});

test('changing a verified phone retains the old number but blocks orders until the replacement is verified', async () => {
  const account = await createMobileTestAccount();
  const firstOtp = lastMobileCode();
  await mobileVerificationService.verify(account.user.id, firstOtp);

  const replacementPhone = testPhone();
  await mobileVerificationService.start(account.user.id, replacementPhone);
  let user = await User.findById(account.user.id);
  assert.equal(user.phone, account.phone);
  assert.equal(user.phoneVerified, true);
  assert.equal(user.pendingPhone, replacementPhone);
  assert.deepEqual(await mobileVerificationService.status(account.user.id).then((status) => ({
    verified: status.verified,
    pending: status.pending,
    pendingPhone: status.pendingPhone,
  })), { verified: false, pending: true, pendingPhone: replacementPhone });
  await assert.rejects(
    () => orderService.createOrderFromCart(account.user.id, {}),
    (error) => error.statusCode === 403,
  );

  await mobileVerificationService.verify(account.user.id, lastMobileCode());
  user = await User.findById(account.user.id);
  assert.equal(user.phone, replacementPhone);
  assert.equal(user.phoneVerified, true);
  assert.equal(user.pendingPhone, '');
  await assert.rejects(
    () => orderService.createOrderFromCart(account.user.id, {}),
    (error) => error.statusCode === 400 && error.message === 'Cart is empty',
  );
});

test('ADMIN role enum is unchanged and admins are unaffected', async () => {
  assert.deepEqual(User.schema.path('role').enumValues, ['CUSTOMER', 'ADMIN']);
  await assert.rejects(User.create({ firstName: 'X', lastName: 'Y', email: testEmail(), password: 'x'.repeat(60), role: 'SUPER_ADMIN' }));
});

test('expired pending registrations are rejected and TTL-cleaned', async () => {
  const email = testEmail();
  await startEmail(email);
  const pending = await RegistrationRequest.findOne({ email });
  await RegistrationRequest.updateOne({ _id: pending._id }, { $set: { otpExpiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(
    () => registrationService.verifyOtp({ identifier: email, code: '123456' }),
    (error) => error.statusCode === 400,
  );
  const indexes = await RegistrationRequest.collection.indexes();
  assert.ok(indexes.some((index) => index.expireAfterSeconds === 0 && index.key && index.key.expiresAt === 1));
  await RegistrationRequest.deleteOne({ _id: pending._id });
});

test('route: POST /auth/register is unavailable', async () => {
  process.env.CAPTCHA_ENABLED = 'true';
  const response = await originalFetch(`${apiBase}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Route Test', email: 'otp-test-route@otp-test.kicks.test', password: 'Password123!' }),
  });
  assert.ok([401, 404].includes(response.status));
});

test('route: POST /auth/register/verify-otp is unavailable', async () => {
  const response = await originalFetch(`${apiBase}/auth/register/verify-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'otp-test-route@otp-test.kicks.test', code: '12' }),
  });
  assert.ok([401, 404].includes(response.status));
});

test('route: POST /auth/register/resend-otp is unavailable', async () => {
  const response = await originalFetch(`${apiBase}/auth/register/resend-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'otp-test-nothing@otp-test.kicks.test' }),
  });
  assert.ok([401, 404].includes(response.status));
});
