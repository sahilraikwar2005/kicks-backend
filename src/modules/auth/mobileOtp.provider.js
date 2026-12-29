import { env } from '../../config/env.js';

export function assertMobileOtpDeliveryAvailable() {
  if (env.mobileOtpProvider === 'console' && env.mobileOtpConsoleEnabled && env.nodeEnv !== 'production') return;
  const error = new Error('Mobile OTP delivery is not configured.');
  error.statusCode = 503;
  throw error;
}

export async function sendMobileOtp({ phone, otp }) {
  if (env.mobileOtpProvider === 'console' && env.mobileOtpConsoleEnabled && env.nodeEnv !== 'production') {
    console.info(`[AJ SPORTS mobile verification] Mobile: ${phone} | OTP: ${otp}`);
    return;
  }

  assertMobileOtpDeliveryAvailable();
}
