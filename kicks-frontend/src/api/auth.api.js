import { apiClient } from './client';

export const authApi = {
  requestPhoneOtp: (payload) => apiClient.post('/auth/phone/request-otp', payload).then((response) => response.data),
  resendPhoneOtp: (payload) => apiClient.post('/auth/phone/resend-otp', payload).then((response) => response.data),
  verifyPhoneOtp: (payload) => apiClient.post('/auth/phone/verify-otp', payload).then((response) => response.data),
  logout: () => apiClient.post('/auth/logout').then((response) => response.data),
  logoutAll: () => apiClient.post('/auth/logout-all').then((response) => response.data),
  refresh: (refreshToken) => apiClient.post('/auth/refresh', { refreshToken }).then((response) => response.data),
  me: () => apiClient.get('/auth/me').then((response) => response.data),
  mobileVerificationStatus: () => apiClient.get('/auth/mobile/status').then((response) => response.data),
  startMobileVerification: (payload) => apiClient.post('/auth/mobile/start', payload).then((response) => response.data),
  resendMobileVerification: () => apiClient.post('/auth/mobile/resend').then((response) => response.data),
  verifyMobileVerification: (payload) => apiClient.post('/auth/mobile/verify', payload).then((response) => response.data),
};
