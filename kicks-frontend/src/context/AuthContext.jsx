import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../api/client';
import { authApi } from '../api/auth.api';
import { cartApi } from '../api/cart.api';
import { clearGuestCart, getGuestCartState } from '../utils/guestCart';
import { AuthContext } from './authContextValue';

/**
 * Silently attempt a cookie-based token refresh.
 * The backend reads the refreshToken from req.cookies automatically —
 * no request body is required. Returns true if new tokens were issued.
 */
async function tryTokenRefresh() {
  try {
    await apiClient.post('/auth/refresh', {});
    return true;
  } catch {
    return false;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    try {
      const response = await apiClient.get('/auth/me');
      const payload = response?.data;
      const nextUser = payload?.data?.user || payload?.user || null;
      setUser(nextUser);
      return nextUser;
    } catch (err) {
      // Access token missing or expired — try a silent cookie-based refresh
      // before giving up, so users with a valid refresh token stay logged in.
      if (err?.status === 401) {
        const refreshed = await tryTokenRefresh();
        if (refreshed) {
          try {
            const retryResponse = await apiClient.get('/auth/me');
            const retryPayload = retryResponse?.data;
            const nextUser = retryPayload?.data?.user || retryPayload?.user || null;
            setUser(nextUser);
            return nextUser;
          } catch {
            // Refresh token also invalid or expired — fall through to clear state.
          }
        }
      }
      setUser(null);
      return null;
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadUser = async () => {
      try {
        await refreshUser();
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadUser();

    return () => {
      isMounted = false;
    };
  }, []);

  const verifyPhoneLogin = async (credentials) => {
    const payload = await authApi.verifyPhoneOtp(credentials);
    const nextUser = payload?.data?.user || payload?.user || null;
    setUser(nextUser);
    return payload;
  };

  const requestPhoneOtp = async (payload) => authApi.requestPhoneOtp(payload);

  const resendPhoneOtp = async (payload) => authApi.resendPhoneOtp(payload);

  const syncGuestCart = async () => {
    const guestCart = getGuestCartState();
    if (!guestCart.items.length) return;
    await cartApi.mergeGuestCart({
      mergeId: guestCart.mergeId,
      items: guestCart.items.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
    });
    clearGuestCart();
  };

  const logout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Swallow network errors — always clear local state.
    }
    setUser(null);
  };

  const value = useMemo(
    () => ({
      user,
      loading,
      verifyPhoneLogin,
      requestPhoneOtp,
      resendPhoneOtp,
      logout,
      refreshUser,
      syncGuestCart,
      isAuthenticated: Boolean(user),
      isAdmin: user?.role === 'ADMIN',
    }),
    [user, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
