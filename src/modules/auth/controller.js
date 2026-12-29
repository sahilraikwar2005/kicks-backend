import { apiSuccess } from '../../utils/apiResponse.js';
import { authService } from './service.js';
import { passwordResetService } from './passwordReset.service.js';
import { mobileVerificationService } from './mobileVerification.service.js';

export const authController = {
  requestPhoneOtp: async (req, res) => {
    const result = await mobileVerificationService.requestLoginOtp(req.body.phone);
    return res.status(200).json(apiSuccess('If this number can be used, a verification code has been sent.', result));
  },

  resendPhoneOtp: async (req, res) => {
    const result = await mobileVerificationService.requestLoginOtp(req.body.phone);
    return res.status(200).json(apiSuccess('If this number can be used, a verification code has been sent.', result));
  },

  verifyPhoneOtp: async (req, res) => {
    const result = await mobileVerificationService.verifyLoginOtp(req.body.phone, req.body.code, req.body.name);
    authService.setAuthCookies(res, result.accessToken, result.refreshToken);
    return res.status(200).json(apiSuccess('Phone verification successful', { user: result.user }));
  },

  startMobileVerification: async (req, res) => {
    const result = await mobileVerificationService.start(req.user._id, req.body.phone);
    return res.status(200).json(apiSuccess(
      result.verified ? 'Mobile number already verified' : 'Mobile verification code sent',
      { mobileVerification: result },
    ));
  },

  resendMobileVerification: async (req, res) => {
    const result = await mobileVerificationService.resend(req.user._id);
    return res.status(200).json(apiSuccess('Mobile verification code sent', { mobileVerification: result }));
  },

  verifyMobileVerification: async (req, res) => {
    const result = await mobileVerificationService.verify(req.user._id, req.body.code);
    return res.status(200).json(apiSuccess('Mobile number verified successfully', { mobileVerification: result }));
  },

  getMobileVerificationStatus: async (req, res) => {
    const result = await mobileVerificationService.status(req.user._id);
    return res.status(200).json(apiSuccess('Mobile verification status fetched', { mobileVerification: result }));
  },

  login: async (req, res) => {
    const result = await authService.login(req.body);
    authService.setAuthCookies(res, result.accessToken, result.refreshToken);
    return res.status(200).json(apiSuccess('Login successful', { user: result.user }));
  },

  logout: async (req, res) => {
    await authService.logout(req.user._id);
    authService.clearAuthCookies(res);
    return res.status(200).json(apiSuccess('Logged out successfully', { ok: true }));
  },

  logoutAll: async (req, res) => {
    await authService.logoutAll(req.user._id);
    authService.clearAuthCookies(res);
    return res.status(200).json(apiSuccess('All sessions logged out', { ok: true }));
  },

  refresh: async (req, res) => {
    const refreshToken = req.cookies?.refreshToken || req.body.refreshToken;
    const result = await authService.refresh(refreshToken);
    authService.setAuthCookies(res, result.accessToken, result.refreshToken);
    return res.status(200).json(apiSuccess('Token refreshed', { ok: true }));
  },

  getCurrentUser: async (req, res) => {
    return res.status(200).json(apiSuccess('Current user fetched', { user: req.user }));
  },

  forgotPassword: async (req, res) => {
    await authService.forgotPassword(req.body.email);
    return res.status(200).json(apiSuccess('If the account exists, a password reset link was sent.', { ok: true }));
  },

  resetPassword: async (req, res) => {
    await authService.resetPassword(req.body.token, req.body.password);
    authService.clearAuthCookies(res);
    return res.status(200).json(apiSuccess('Password reset successfully', { ok: true }));
  },

  changePassword: async (req, res) => {
    await authService.changePassword(req.user._id, req.body.currentPassword, req.body.newPassword);
    authService.clearAuthCookies(res);
    return res.status(200).json(apiSuccess('Password changed successfully', { ok: true }));
  },

  verifyEmail: async (req, res) => res.status(200).json(apiSuccess('Email verified', { user: await authService.verifyEmail(req.body.token) })),
  resendVerification: async (req, res) => { await authService.resendVerification(req.user._id); return res.status(200).json(apiSuccess('Verification email sent', { ok: true })); },

  requestPasswordReset: async (req, res) => {
    const result = await passwordResetService.requestReset({ email: req.body.email });
    return res.status(200).json(apiSuccess('If an account exists for this email, a verification code has been sent.', result));
  },

  verifyPasswordResetOtp: async (req, res) => {
    const result = await passwordResetService.verifyOtp({ email: req.body.email, code: req.body.code });
    return res.status(200).json(apiSuccess('Code verified. Choose a new password.', result));
  },

  resendPasswordResetOtp: async (req, res) => {
    const result = await passwordResetService.resendOtp({ email: req.body.email });
    return res.status(200).json(apiSuccess('If an account exists for this email, a verification code has been sent.', result));
  },

  confirmPasswordReset: async (req, res) => {
    await passwordResetService.confirmReset({
      email: req.body.email,
      resetToken: req.body.resetToken,
      newPassword: req.body.newPassword,
      confirmPassword: req.body.confirmPassword,
    });
    authService.clearAuthCookies(res);
    return res.status(200).json(apiSuccess('Password reset successfully. Please log in again.', { ok: true }));
  },
};
