import crypto from 'node:crypto';
import MobileVerification from './mobileVerification.model.js';
import MobileAuthChallenge from './mobileAuthChallenge.model.js';
import User from '../users/model.js';
import { authService } from './service.js';
import { env } from '../../config/env.js';
import { normalizeIndianMobile } from '../../utils/phone.js';
import { assertMobileOtpDeliveryAvailable, sendMobileOtp } from './mobileOtp.provider.js';

export const MOBILE_OTP_TTL_MS = 10 * 60 * 1000;
export const MOBILE_OTP_MAX_ATTEMPTS = 5;
export const MOBILE_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const CHALLENGE_TTL_MS = 30 * 60 * 1000;

function mobileError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export function generateMobileOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function hashMobileOtp(otp, salt, userId) {
  return crypto
    .createHmac('sha256', env.sessionSecret)
    .update(`${userId}:${salt}:${otp}`)
    .digest('hex');
}

function hashLoginOtp(otp, salt, phone) {
  return crypto
    .createHmac('sha256', env.sessionSecret)
    .update(`phone-login:${phone}:${salt}:${otp}`)
    .digest('hex');
}

function safeEqualHex(leftHex, rightHex) {
  const left = Buffer.from(String(leftHex || ''), 'hex');
  const right = Buffer.from(String(rightHex || ''), 'hex');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

function generateOtpDifferentFrom(challenge, userId) {
  let otp = generateMobileOtp();
  while (
    challenge?.otpHash
    && safeEqualHex(hashMobileOtp(otp, challenge.salt, userId), challenge.otpHash)
  ) {
    otp = generateMobileOtp();
  }
  return otp;
}

function generateLoginOtpDifferentFrom(challenge, phone) {
  let otp = generateMobileOtp();
  while (
    challenge?.otpHash
    && safeEqualHex(hashLoginOtp(otp, challenge.salt, phone), challenge.otpHash)
  ) {
    otp = generateMobileOtp();
  }
  return otp;
}

function maskMobile(phone) {
  return `${phone.slice(0, 5)}******${phone.slice(-2)}`;
}

function challengeResponse(phone, now = new Date()) {
  return {
    verified: false,
    maskedPhone: maskMobile(phone),
    expiresInSeconds: Math.ceil(MOBILE_OTP_TTL_MS / 1000),
    resendAfterSeconds: Math.ceil(MOBILE_OTP_RESEND_COOLDOWN_MS / 1000),
    otpExpiresAt: new Date(now.getTime() + MOBILE_OTP_TTL_MS),
    resendAvailableAt: new Date(now.getTime() + MOBILE_OTP_RESEND_COOLDOWN_MS),
  };
}

export const mobileVerificationService = {
  ensureAvailable() {
    assertMobileOtpDeliveryAvailable();
  },

  async requestLoginOtp(value) {
    this.ensureAvailable();
    const phone = normalizeIndianMobile(value);
    const now = new Date();
    let challenge = await MobileAuthChallenge.findOne({ phone }).select('+otpHash +salt');
    if (challenge && challenge.resendAvailableAt > now) {
      const waitSeconds = Math.ceil((challenge.resendAvailableAt - now) / 1000);
      throw mobileError(`Resend available in ${waitSeconds} seconds.`, 429);
    }

    const otp = generateLoginOtpDifferentFrom(challenge, phone);
    const salt = crypto.randomBytes(16).toString('hex');
    const fields = {
      otpHash: hashLoginOtp(otp, salt, phone),
      salt,
      attempts: 0,
      otpExpiresAt: new Date(now.getTime() + MOBILE_OTP_TTL_MS),
      resendAvailableAt: new Date(now.getTime() + MOBILE_OTP_RESEND_COOLDOWN_MS),
      expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
    };

    if (challenge) {
      Object.assign(challenge, fields);
      await challenge.save();
    } else {
      try {
        challenge = await MobileAuthChallenge.create({ phone, ...fields });
      } catch (error) {
        if (error?.code === 11000) throw mobileError('Resend available in 60 seconds.', 429);
        throw error;
      }
    }

    await sendMobileOtp({ phone, otp });
    return {
      maskedPhone: maskMobile(phone),
      expiresInSeconds: Math.ceil(MOBILE_OTP_TTL_MS / 1000),
      resendAfterSeconds: Math.ceil(MOBILE_OTP_RESEND_COOLDOWN_MS / 1000),
    };
  },

  async verifyLoginOtp(value, submittedCode, fullName = '') {
    const phone = normalizeIndianMobile(value);
    const code = String(submittedCode || '').trim();
    if (!/^\d{6}$/.test(code)) throw mobileError('Enter the 6-digit verification code.', 400);

    const now = new Date();
    const challenge = await MobileAuthChallenge.findOne({
      phone,
      otpExpiresAt: { $gt: now },
    }).select('+otpHash +salt');
    if (!challenge) throw mobileError('Mobile verification code is invalid or expired.', 400);
    if (challenge.attempts >= MOBILE_OTP_MAX_ATTEMPTS) {
      throw mobileError('Too many attempts. Request a new code.', 429);
    }

    if (!safeEqualHex(hashLoginOtp(code, challenge.salt, phone), challenge.otpHash)) {
      const updated = await MobileAuthChallenge.findOneAndUpdate(
        { _id: challenge._id, attempts: { $lt: MOBILE_OTP_MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
        { new: true },
      );
      if (!updated) throw mobileError('Too many attempts. Request a new code.', 429);
      throw mobileError('Incorrect verification code.', 400);
    }

    const matches = await User.find({
      $or: [{ phone }, { pendingPhone: phone }],
    }).limit(2);
    if (matches.length > 1) {
      await MobileAuthChallenge.deleteOne({ _id: challenge._id, otpHash: challenge.otpHash });
      throw mobileError('This mobile number cannot be used to sign in. Contact customer support.', 409);
    }

    let user = matches[0];
    if (user?.role === 'ADMIN' || (user && !user.isActive)) {
      await MobileAuthChallenge.deleteOne({ _id: challenge._id, otpHash: challenge.otpHash });
      throw mobileError('This mobile number cannot be used to sign in.', 401);
    }

    let nameParts;
    if (!user) {
      const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
      if (parts.length === 0 || parts[0].length < 2) {
        throw mobileError('Enter your name to create a customer account.', 400);
      }
      nameParts = {
        firstName: parts[0],
        lastName: parts.slice(1).join(' ') || parts[0],
      };
    }

    const consumed = await MobileAuthChallenge.findOneAndDelete({
      _id: challenge._id,
      otpHash: challenge.otpHash,
      otpExpiresAt: { $gt: now },
    });
    if (!consumed) throw mobileError('Mobile verification code has already been used.', 409);

    if (user) {
      if (user.pendingPhone === phone) user.pendingPhone = '';
      user.phone = phone;
      user.phoneVerified = true;
      try {
        await user.save();
      } catch (error) {
        if (error?.code === 11000) throw mobileError('This mobile number cannot be used to sign in.', 409);
        throw error;
      }
      await MobileVerification.deleteOne({ user: user._id });
    } else {
      try {
        user = await User.create({
          ...nameParts,
          phone,
          phoneVerified: true,
          role: 'CUSTOMER',
        });
      } catch (error) {
        if (error?.code === 11000) throw mobileError('This mobile number cannot be used to sign in.', 409);
        throw error;
      }
    }

    const session = await authService.loginWithVerifiedPhone(user);
    return session;
  },

  async status(userId) {
    const user = await User.findById(userId).select('phone phoneVerified pendingPhone').lean();
    if (!user) throw mobileError('Account not found.', 404);
    const challenge = await MobileVerification.findOne({ user: userId }).select('otpExpiresAt resendAvailableAt').lean();
    return {
      phone: user.phone || '',
      verified: Boolean(user.phoneVerified && !user.pendingPhone),
      pending: Boolean(user.pendingPhone),
      pendingPhone: user.pendingPhone || '',
      maskedPhone: user.pendingPhone ? maskMobile(user.pendingPhone) : '',
      expiresInSeconds: challenge
        ? Math.max(0, Math.ceil((challenge.otpExpiresAt.getTime() - Date.now()) / 1000))
        : 0,
      resendAfterSeconds: challenge
        ? Math.max(0, Math.ceil((challenge.resendAvailableAt.getTime() - Date.now()) / 1000))
        : 0,
      resendAvailableAt: challenge?.resendAvailableAt || null,
    };
  },

  async start(userId, value) {
    const phone = normalizeIndianMobile(value);
    const user = await User.findById(userId).select('phone phoneVerified pendingPhone');
    if (!user) throw mobileError('Account not found.', 404);

    if (user.phoneVerified && !user.pendingPhone && user.phone === phone) {
      return { verified: true, maskedPhone: maskMobile(phone), expiresInSeconds: 0, resendAfterSeconds: 0 };
    }
    this.ensureAvailable();

    const numberInUse = await User.exists({
      _id: { $ne: userId },
      $or: [
        { phone, phoneVerified: true },
        { pendingPhone: phone },
      ],
    });
    if (numberInUse) throw mobileError('This mobile number cannot be used.', 409);

    const now = new Date();
    let challenge = await MobileVerification.findOne({ user: userId }).select('+otpHash +salt');
    if (challenge && challenge.resendAvailableAt > now) {
      const waitSeconds = Math.ceil((challenge.resendAvailableAt - now) / 1000);
      throw mobileError(`Resend available in ${waitSeconds} seconds.`, 429);
    }

    const otp = generateOtpDifferentFrom(challenge, userId);
    const salt = crypto.randomBytes(16).toString('hex');
    const challengeFields = {
      phone,
      otpHash: hashMobileOtp(otp, salt, userId),
      salt,
      attempts: 0,
      otpExpiresAt: new Date(now.getTime() + MOBILE_OTP_TTL_MS),
      resendAvailableAt: new Date(now.getTime() + MOBILE_OTP_RESEND_COOLDOWN_MS),
      expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS),
    };

    if (challenge) {
      Object.assign(challenge, challengeFields);
      await challenge.save();
    } else {
      challenge = await MobileVerification.create({ user: userId, ...challengeFields });
    }

    user.pendingPhone = phone;
    await user.save();
    await sendMobileOtp({ phone, otp });
    return challengeResponse(phone, now);
  },

  async resend(userId) {
    const challenge = await MobileVerification.findOne({ user: userId }).select('+otpHash +salt');
    const now = new Date();
    if (!challenge || challenge.expiresAt <= now) {
      throw mobileError('Mobile verification code is invalid or expired. Request a new code.', 400);
    }
    if (challenge.resendAvailableAt > now) {
      const waitSeconds = Math.ceil((challenge.resendAvailableAt - now) / 1000);
      throw mobileError(`Resend available in ${waitSeconds} seconds.`, 429);
    }

    const otp = generateOtpDifferentFrom(challenge, userId);
    const salt = crypto.randomBytes(16).toString('hex');
    challenge.otpHash = hashMobileOtp(otp, salt, userId);
    challenge.salt = salt;
    challenge.otpExpiresAt = new Date(now.getTime() + MOBILE_OTP_TTL_MS);
    challenge.resendAvailableAt = new Date(now.getTime() + MOBILE_OTP_RESEND_COOLDOWN_MS);
    challenge.expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
    challenge.attempts = 0;
    await challenge.save();
    await sendMobileOtp({ phone: challenge.phone, otp });
    return challengeResponse(challenge.phone, now);
  },

  async verify(userId, value) {
    const code = String(value || '').trim();
    if (!/^\d{6}$/.test(code)) throw mobileError('Enter the 6-digit verification code.', 400);

    const now = new Date();
    const challenge = await MobileVerification.findOne({
      user: userId,
      otpExpiresAt: { $gt: now },
    }).select('+otpHash +salt');
    if (!challenge) throw mobileError('Mobile verification code is invalid or expired.', 400);
    if (challenge.attempts >= MOBILE_OTP_MAX_ATTEMPTS) {
      throw mobileError('Too many attempts. Request a new code.', 429);
    }

    const submittedHash = hashMobileOtp(code, challenge.salt, userId);
    if (!safeEqualHex(submittedHash, challenge.otpHash)) {
      const updated = await MobileVerification.findOneAndUpdate(
        { _id: challenge._id, attempts: { $lt: MOBILE_OTP_MAX_ATTEMPTS } },
        { $inc: { attempts: 1 } },
        { new: true },
      );
      if (!updated) throw mobileError('Too many attempts. Request a new code.', 429);
      throw mobileError('Incorrect verification code.', 400);
    }

    const duplicatePhone = await User.exists({
      _id: { $ne: userId },
      phone: challenge.phone,
      phoneVerified: true,
    });
    if (duplicatePhone) throw mobileError('This mobile number cannot be used.', 409);

    const consumed = await MobileVerification.findOneAndDelete({
      _id: challenge._id,
      otpHash: challenge.otpHash,
    });
    if (!consumed) throw mobileError('Mobile verification code has already been used.', 409);

    const user = await User.findById(userId);
    if (!user || user.pendingPhone !== challenge.phone) {
      throw mobileError('Mobile verification could not be completed. Request a new code.', 409);
    }
    user.phone = challenge.phone;
    user.pendingPhone = '';
    user.phoneVerified = true;
    try {
      await user.save();
    } catch (error) {
      if (error?.code === 11000) throw mobileError('This mobile number cannot be used.', 409);
      throw error;
    }
    return {
      phone: user.phone,
      phoneVerified: user.phoneVerified,
      mobileVerificationPending: false,
    };
  },
};
