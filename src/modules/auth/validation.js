import Joi from 'joi';

const emailRule = Joi.string().email({ tlds: false }).lowercase().required();

export const registerSchema = Joi.object({
  name: Joi.string().trim().min(2).max(80).required(),
  email: Joi.string().email({ tlds: false }).lowercase().required(),
  phone: Joi.string().trim().min(10).max(20).required(),
  password: Joi.string().min(8).max(128).required(),
  confirmPassword: Joi.string().optional(),
  captchaToken: Joi.string().min(10).max(4096).optional().allow(''),
}).unknown(false);

export const mobileVerificationStartSchema = Joi.object({
  phone: Joi.string().trim().min(10).max(20).required(),
}).unknown(false);

export const mobileVerificationCodeSchema = Joi.object({
  code: Joi.string().trim().pattern(/^\d{6}$/).required(),
}).unknown(false);

export const phoneOtpRequestSchema = Joi.object({
  phone: Joi.string().trim().min(10).max(20).required(),
}).unknown(false);

export const phoneOtpVerifySchema = Joi.object({
  phone: Joi.string().trim().min(10).max(20).required(),
  code: Joi.string().trim().pattern(/^\d{6}$/).required(),
  name: Joi.string().trim().min(2).max(80).optional().allow(''),
}).unknown(false);

export const verifyOtpSchema = Joi.object({
  identifier: Joi.string().trim().min(3).max(100).required(),
  code: Joi.string().trim().pattern(/^\d{6}$/).required(),
}).unknown(false);

export const resendOtpSchema = Joi.object({
  identifier: Joi.string().trim().min(3).max(100).required(),
}).unknown(false);

export const loginSchema = Joi.object({
  email: emailRule,
  password: Joi.string().required(),
}).unknown(false);

export const refreshSchema = Joi.object({
  refreshToken: Joi.string().optional(),
}).unknown(false);

export const forgotPasswordSchema = Joi.object({
  email: emailRule,
}).unknown(false);

export const resetPasswordSchema = Joi.object({
  token: Joi.string().required(),
  password: Joi.string().min(8).required(),
}).unknown(false);

export const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().min(8).required(),
}).unknown(false);

export const verificationSchema = Joi.object({ token: Joi.string().required() }).unknown(false);

export const passwordResetRequestSchema = Joi.object({
  email: emailRule,
}).unknown(false);

export const passwordResetVerifySchema = Joi.object({
  email: emailRule,
  code: Joi.string().trim().pattern(/^\d{6}$/).required(),
}).unknown(false);

export const passwordResetResendSchema = Joi.object({
  email: emailRule,
}).unknown(false);

export const passwordResetConfirmSchema = Joi.object({
  email: emailRule,
  resetToken: Joi.string().trim().min(16).max(256).required(),
  newPassword: Joi.string().min(8).max(128).required(),
  confirmPassword: Joi.string().optional(),
}).unknown(false);
