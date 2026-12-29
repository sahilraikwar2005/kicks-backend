import express from 'express';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middleware/validate.middleware.js';
import { authRateLimiter } from '../../middleware/rateLimit.middleware.js';
import { protect } from '../../middleware/auth.middleware.js';
import { authController } from './controller.js';
import {
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  passwordResetRequestSchema,
  passwordResetVerifySchema,
  passwordResetResendSchema,
  passwordResetConfirmSchema,
  changePasswordSchema,
  verificationSchema,
  mobileVerificationStartSchema,
  mobileVerificationCodeSchema,
  phoneOtpRequestSchema,
  phoneOtpVerifySchema,
} from './validation.js';

const router = express.Router();

router.post('/phone/request-otp', authRateLimiter, validate(phoneOtpRequestSchema), asyncHandler(authController.requestPhoneOtp));
router.post('/phone/resend-otp', authRateLimiter, validate(phoneOtpRequestSchema), asyncHandler(authController.resendPhoneOtp));
router.post('/phone/verify-otp', authRateLimiter, validate(phoneOtpVerifySchema), asyncHandler(authController.verifyPhoneOtp));
router.get('/mobile/status', protect, asyncHandler(authController.getMobileVerificationStatus));
router.post('/mobile/start', authRateLimiter, protect, validate(mobileVerificationStartSchema), asyncHandler(authController.startMobileVerification));
router.post('/mobile/resend', authRateLimiter, protect, asyncHandler(authController.resendMobileVerification));
router.post('/mobile/verify', authRateLimiter, protect, validate(mobileVerificationCodeSchema), asyncHandler(authController.verifyMobileVerification));
router.post('/login', authRateLimiter, validate(loginSchema), asyncHandler(authController.login));
router.post('/logout', protect, asyncHandler(authController.logout));
router.post('/logout-all', protect, asyncHandler(authController.logoutAll));
router.post('/refresh', validate(refreshSchema), asyncHandler(authController.refresh));
router.get('/me', protect, asyncHandler(authController.getCurrentUser));
router.post('/forgot-password', authRateLimiter, validate(forgotPasswordSchema), asyncHandler(authController.forgotPassword));
router.post('/reset-password', authRateLimiter, validate(resetPasswordSchema), asyncHandler(authController.resetPassword));
router.post('/change-password', protect, validate(changePasswordSchema), asyncHandler(authController.changePassword));
router.post('/verify-email', authRateLimiter, validate(verificationSchema), asyncHandler(authController.verifyEmail));
router.post('/resend-verification', authRateLimiter, protect, asyncHandler(authController.resendVerification));
router.post('/password-reset/request', authRateLimiter, validate(passwordResetRequestSchema), asyncHandler(authController.requestPasswordReset));
router.post('/password-reset/verify', authRateLimiter, validate(passwordResetVerifySchema), asyncHandler(authController.verifyPasswordResetOtp));
router.post('/password-reset/resend', authRateLimiter, validate(passwordResetResendSchema), asyncHandler(authController.resendPasswordResetOtp));
router.post('/password-reset/confirm', authRateLimiter, validate(passwordResetConfirmSchema), asyncHandler(authController.confirmPasswordReset));

export default router;
