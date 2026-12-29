import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { authApi } from '../api/auth.api';
import { useAuth } from '../context/useAuth';
import { useToast } from '../context/useToast';
import { isValidIndianMobile, normalizeIndianMobile } from '../utils/phone';

const emptyCode = ['', '', '', '', '', ''];

function responseData(response) {
  return response?.data?.data || response?.data || {};
}

export default function PhoneLoginPage() {
  const { requestPhoneOtp, verifyPhoneLogin, syncGuestCart, isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [phoneInput, setPhoneInput] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState(emptyCode);
  const [phase, setPhase] = useState('phone');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const isCheckoutIntent = location.state?.from?.pathname === '/checkout';

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => setCooldown((remaining) => Math.max(0, remaining - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const destination = location.state?.from;
    navigate(
      destination?.pathname
        ? `${destination.pathname}${destination.search || ''}`
        : '/account',
      { replace: true },
    );
  }, [isAuthenticated, location.state, navigate]);

  const sendOtp = async (event) => {
    event.preventDefault();
    setError('');
    if (!isValidIndianMobile(phoneInput)) {
      setError('Enter a valid Indian mobile number.');
      return;
    }
    const normalizedPhone = normalizeIndianMobile(phoneInput);
    setBusy(true);
    try {
      const response = await requestPhoneOtp({ phone: normalizedPhone });
      const result = responseData(response);
      setPhone(normalizedPhone);
      setCode(emptyCode);
      setCooldown(Number(result.resendAfterSeconds) || 60);
      setPhase('otp');
      showToast('If this number can be used, a verification code has been sent.', 'success');
    } catch (requestError) {
      setError(requestError?.message || 'Unable to send a verification code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const updateDigit = (index, value) => {
    const digit = String(value || '').replace(/\D/g, '').slice(-1);
    setCode((current) => current.map((currentDigit, digitIndex) => (
      digitIndex === index ? digit : currentDigit
    )));
    setError('');
    if (digit && index < 5) document.getElementById(`phone-login-otp-${index + 1}`)?.focus();
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    const otp = code.join('');
    if (otp.length !== 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    if (name.trim() && name.trim().length < 2) {
      setError('Enter at least 2 characters for your name.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await verifyPhoneLogin({ phone, code: otp, name: name.trim() });
      let cartSyncFailed = false;
      try {
        await syncGuestCart();
      } catch {
        cartSyncFailed = true;
      }
      showToast(
        cartSyncFailed
          ? 'Signed in, but your saved cart could not be synced. Open your cart and try again.'
          : 'Your mobile number is verified. You are signed in.',
        cartSyncFailed ? 'error' : 'success',
      );
      const destination = location.state?.from;
      navigate(
        cartSyncFailed
          ? '/cart'
          : destination?.pathname
            ? `${destination.pathname}${destination.search || ''}`
            : '/account',
        { replace: true },
      );
    } catch (verificationError) {
      setError(verificationError?.message || 'Verification failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const resendOtp = async () => {
    if (busy || cooldown > 0) return;
    setBusy(true);
    setError('');
    try {
      const response = await authApi.resendPhoneOtp({ phone });
      const result = responseData(response);
      setCooldown(Number(result.resendAfterSeconds) || 60);
      setCode(emptyCode);
      showToast('If this number can be used, a new verification code has been sent.', 'success');
    } catch (resendError) {
      const seconds = resendError?.message?.match(/(\d+)\s*seconds?/i)?.[1];
      if (seconds) setCooldown(Number(seconds));
      setError(resendError?.message || 'Unable to resend the verification code.');
    } finally {
      setBusy(false);
    }
  };

  if (isAuthenticated) return null;

  return (
    <div className="mx-auto max-w-[600px] px-4 py-6 sm:py-12 lg:px-8">
      <div className="rounded-[28px] border border-white/10 bg-[#111111] p-6 sm:p-8 md:p-10">
        <p className="kicks-eyebrow">{phase === 'phone' ? 'AJ SPORTS account' : 'Mobile verification'}</p>
        <h1 className="mt-4 kicks-section-title">
          {isCheckoutIntent ? 'Login to continue' : 'Login or create account'}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#a8a8a8]">
          {phase === 'phone'
            ? 'Continue securely with a one-time code sent to your mobile number.'
            : `Enter the 6-digit code sent to ${phone}.`}
        </p>

        {phase === 'phone' ? (
          <form onSubmit={sendOtp} className="mt-8 space-y-5">
            <div>
              <label htmlFor="phone-login-number" className="mb-2 block text-sm text-[#d5d5d5]">Mobile number</label>
              <input
                id="phone-login-number"
                value={phoneInput}
                onChange={(event) => setPhoneInput(event.target.value)}
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                className="w-full kicks-field text-white outline-none transition focus:border-white/25"
                placeholder="+91 98765 43210"
              />
            </div>
            {error && <p role="alert" className="rounded-[14px] border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
            <button type="submit" disabled={busy} className="w-full kicks-btn kicks-btn-primary disabled:cursor-wait disabled:opacity-60">
              {busy ? 'Sending code...' : 'Continue with mobile'}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyOtp} className="mt-8 space-y-5">
            <div>
              <label htmlFor="phone-login-name" className="mb-2 block text-sm text-[#d5d5d5]">Name <span className="text-[#8d8d8d]">(new customers only)</span></label>
              <input
                id="phone-login-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                className="w-full kicks-field text-white outline-none transition focus:border-white/25"
                placeholder="Your full name"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm text-[#d5d5d5]">6-digit code</label>
              <div className="flex justify-between gap-1.5 sm:gap-2" role="group" aria-label="6-digit verification code">
                {code.map((digit, index) => (
                  <input
                    key={index}
                    id={`phone-login-otp-${index}`}
                    value={digit}
                    onChange={(event) => updateDigit(index, event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Backspace' && !code[index] && index > 0) {
                        document.getElementById(`phone-login-otp-${index - 1}`)?.focus();
                      }
                    }}
                    onPaste={(event) => {
                      event.preventDefault();
                      const digits = String(event.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6).split('');
                      if (digits.length) setCode(code.map((_, digitIndex) => digits[digitIndex] || ''));
                    }}
                    inputMode="numeric"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    aria-label={`Digit ${index + 1}`}
                    maxLength={1}
                    className="h-12 min-w-0 flex-1 rounded-[10px] border border-white/10 bg-[#181818] text-center text-lg font-bold text-white outline-none transition focus:border-white/40"
                  />
                ))}
              </div>
            </div>
            {error && <p role="alert" className="rounded-[14px] border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
            <button type="submit" disabled={busy} className="w-full kicks-btn kicks-btn-primary disabled:cursor-wait disabled:opacity-60">
              {busy ? 'Verifying...' : 'Verify and continue'}
            </button>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              {cooldown > 0 ? (
                <span className="text-[#8d8d8d]" aria-live="polite">Resend code in 00:{String(cooldown).padStart(2, '0')}</span>
              ) : (
                <button type="button" onClick={resendOtp} disabled={busy} className="text-white underline disabled:opacity-60">
                  Resend OTP
                </button>
              )}
              <button
                type="button"
                onClick={() => { setPhase('phone'); setError(''); setCode(emptyCode); }}
                className="text-[#a8a8a8] underline"
              >
                Change number
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
