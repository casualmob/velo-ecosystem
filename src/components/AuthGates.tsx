import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  MailCheck,
  UserPlus,
} from 'lucide-react';
import type {
  HubStateSnapshot,
  WarehouseCategory,
} from '../../packages/shared/src/types';
import {
  maskOtpDestination,
  validatePasswordConfirmation,
  validateRegistrationStep,
} from '../utils/authChallenges';
import { activateOrResumeDemoSession, getDemoQuotaStatus } from '../utils/demoLocalStore';
import { CaptchaBox, type CaptchaPayload } from './CaptchaBox';
import { VeloHubLogo, VeloSubsLogo } from './VeloAppIcons';

interface HubLoginProps {
  defaultEmail: string;
  defaultName: string;
  defaultBusiness: string;
  initialError?: string | null;
  onLoginSuccess: (snapshot: HubStateSnapshot) => void;
  onEnterDemo: (snapshot: HubStateSnapshot) => void;
  onDemoSyncedToSubs?: () => void;
  onGoToSubsPortal: () => void;
}

export function VeloHubLoginGate({
  defaultEmail,
  defaultName,
  defaultBusiness,
  initialError,
  onLoginSuccess,
  onEnterDemo,
  onDemoSyncedToSubs,
  onGoToSubsPortal,
}: HubLoginProps) {
  const [step, setStep] = useState<'login' | 'password' | 'otp' | 'register' | 'recovery' | 'demo'>(
    'login',
  );

  // Google account login inputs
  const [email, setEmail] = useState(defaultEmail || 'budi@kopinusantara.id');
  const [password, setPassword] = useState('');
  const [detectedOwnerName, setDetectedOwnerName] = useState('');
  const [detectedBusinessName, setDetectedBusinessName] = useState('');

  // OTP state for unregistered Google account -> registration
  const [otpCode, setOtpCode] = useState('');
  const [sandboxHint, setSandboxHint] = useState<string | null>(null);
  const [maskedTarget, setMaskedTarget] = useState<string>('');
  const [otpVerifiedToken, setOtpVerifiedToken] = useState('');

  // Multi-step registration state (after Email OTP verification for new Google accounts)
  const [regPhase, setRegPhase] = useState<1 | 2 | 3>(1);
  const [regName, setRegName] = useState(defaultName || '');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regBusinessName, setRegBusinessName] = useState(defaultBusiness || '');
  const [regCategory, setRegCategory] = useState<WarehouseCategory>('fnb');
  const [regAddress, setRegAddress] = useState('');

  // Demo email + OTP verification state
  const [demoPhase, setDemoPhase] = useState<'email' | 'otp'>('email');
  const [demoEmail, setDemoEmail] = useState('');
  const [demoOtpCode, setDemoOtpCode] = useState('');
  const [demoMaskedDest, setDemoMaskedDest] = useState('');
  const [demoOtpPreview, setDemoOtpPreview] = useState<string | null>(null);

  // Forgot Password state (Email OTP + CAPTCHA -> Verify OTP -> New Password)
  const [recPhase, setRecPhase] = useState<'request' | 'verify_otp' | 'new_password'>('request');
  const [recEmail, setRecEmail] = useState('');
  const [recTargetEmail, setRecTargetEmail] = useState('');
  const [recMaskedDest, setRecMaskedDest] = useState('');
  const [recOtpCode, setRecOtpCode] = useState('');
  const [recOtpPreview, setRecOtpPreview] = useState<string | null>(null);
  const [recResetToken, setRecResetToken] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recConfirmPassword, setRecConfirmPassword] = useState('');

  // CAPTCHA state (Forgot Password only)
  const [captcha, setCaptcha] = useState<CaptchaPayload>({
    captchaId: '',
    captchaInput: '',
    checked: false,
  });
  const [captchaRefresh, setCaptchaRefresh] = useState(0);

  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);

  function resetMessages() {
    setErrorMsg(null);
    setInfoMsg(null);
  }

  function openForgotPassword(prefillEmail?: string) {
    resetMessages();
    setRecPhase('request');
    setRecEmail((prefillEmail ?? email).trim());
    setRecTargetEmail('');
    setRecMaskedDest('');
    setRecOtpCode('');
    setRecOtpPreview(null);
    setRecResetToken('');
    setRecNewPassword('');
    setRecConfirmPassword('');
    setCaptchaRefresh((n) => n + 1);
    setStep('recovery');
  }

  function openDemoFlow() {
    resetMessages();
    setDemoPhase('email');
    setDemoEmail('');
    setDemoOtpCode('');
    setDemoMaskedDest('');
    setDemoOtpPreview(null);
    setStep('demo');
  }

  async function handleGoogleContinue(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    setSandboxHint(null);
    setBusy(true);
    try {
      const res = await fetch('/api/hub/auth/check-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memeriksa akun Google.');
        return;
      }
      if (data.registered) {
        setDetectedOwnerName(String(data.ownerName || ''));
        setDetectedBusinessName(String(data.businessName || ''));
        setPassword('');
        setStep('password');
        return;
      }
      // Unregistered account -> auto-sent OTP to email -> OTP verification -> staged registration
      setMaskedTarget(String(data.maskedDestination || maskOtpDestination('email', email)));
      setSandboxHint(data.sandboxOtpPreview ? String(data.sandboxOtpPreview) : null);
      setOtpCode('');
      setStep('otp');
    } catch {
      setErrorMsg('Gagal terhubung ke server Velo. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await fetch('/api/hub/auth/password-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Email atau password Owner tidak sesuai.');
        return;
      }
      onLoginSuccess(data.snapshot as HubStateSnapshot);
    } catch {
      setErrorMsg('Gagal terhubung ke server Velo. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyRegistrationOtp(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await fetch('/api/hub/auth/verify-login-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Kode OTP tidak valid.');
        return;
      }
      if (data.needsRegistration) {
        setOtpVerifiedToken(String(data.otpVerifiedToken || ''));
        setRegName('');
        setRegPhone('');
        setRegPassword('');
        setRegBusinessName('');
        setRegCategory('fnb');
        setRegAddress('');
        setRegPhase(1);
        setStep('register');
        return;
      }
      onLoginSuccess(data.snapshot as HubStateSnapshot);
    } catch {
      setErrorMsg('Gagal memverifikasi OTP ke server. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  function handleNextRegisterPhase(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    if (regPhase === 1) {
      const check = validateRegistrationStep(1, {
        name: regName,
        phone: regPhone,
        password: regPassword,
      });
      if (!check.ok) {
        setErrorMsg(check.error);
        return;
      }
      setRegPhase(2);
      return;
    }
    if (regPhase === 2) {
      const check = validateRegistrationStep(2, {
        businessName: regBusinessName,
        businessCategory: regCategory,
        businessAddress: regAddress,
      });
      if (!check.ok) {
        setErrorMsg(check.error);
        return;
      }
      setRegPhase(3);
    }
  }

  async function handleCompleteRegistration(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await fetch('/api/hub/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          name: regName,
          phone: regPhone,
          password: regPassword,
          businessName: regBusinessName,
          businessCategory: regCategory,
          businessAddress: regAddress,
          otpVerifiedToken,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal menyelesaikan pendaftaran.');
        return;
      }
      onLoginSuccess(data.snapshot as HubStateSnapshot);
    } catch {
      setErrorMsg('Gagal terhubung ke server pendaftaran. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendDemoOtp(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    const cleanEmail = demoEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Alamat email yang valid wajib diisi untuk masuk Akun Demo.');
      return;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      const quota = getDemoQuotaStatus(window.localStorage, cleanEmail);
      if (quota.expired) {
        setErrorMsg(
          `Batas masa berlaku Akun Demo 14 hari untuk ${cleanEmail} telah habis. Silakan daftar dengan Akun Google Anda.`,
        );
        return;
      }
    }

    setBusy(true);
    try {
      const res = await fetch('/api/hub/demo/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengirim OTP ke email Demo.');
        return;
      }
      setDemoMaskedDest(String(data.maskedDestination || maskOtpDestination('email', cleanEmail)));
      setDemoOtpPreview(data.sandboxOtpPreview ? String(data.sandboxOtpPreview) : null);
      setDemoOtpCode('');
      setDemoPhase('otp');
    } catch {
      setErrorMsg('Gagal menghubungi server OTP Demo. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyDemoOtp(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    if (typeof window === 'undefined' || !window.localStorage) return;

    const cleanEmail = demoEmail.trim().toLowerCase();
    const preQuota = getDemoQuotaStatus(window.localStorage, cleanEmail);
    if (preQuota.expired) {
      setErrorMsg(`Masa berlaku Akun Demo 14 hari untuk ${cleanEmail} telah habis.`);
      return;
    }

    setBusy(true);
    try {
      const demoRes = activateOrResumeDemoSession(window.localStorage, cleanEmail);
      if (!demoRes.ok) {
        setErrorMsg(demoRes.error);
        return;
      }

      const res = await fetch('/api/hub/demo/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          code: demoOtpCode,
          name: demoRes.snapshot.owner.name,
          businessName: demoRes.snapshot.owner.businessName,
          startedAt: demoRes.snapshot.demoStartedAt,
          expiresAt: demoRes.snapshot.demoExpiresAt,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Kode OTP Demo tidak sesuai.');
        return;
      }

      onDemoSyncedToSubs?.();
      onEnterDemo(demoRes.snapshot);
    } catch {
      setErrorMsg('Gagal memverifikasi OTP Akun Demo. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendRecoveryOtp(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    if (!captcha.checked) {
      setErrorMsg('Centang kotak verifikasi CAPTCHA terlebih dahulu.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/hub/auth/recovery/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'forgot_password',
          identifier: recEmail,
          channel: 'email',
          captchaId: captcha.captchaId,
          captchaInput: captcha.captchaInput,
        }),
      });
      const data = await res.json();
      setCaptchaRefresh((n) => n + 1);
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengirim OTP reset password.');
        return;
      }
      setRecTargetEmail(String(data.targetEmail || recEmail));
      setRecMaskedDest(String(data.maskedDestination || maskOtpDestination('email', recEmail)));
      setRecOtpPreview(data.sandboxOtpPreview ? String(data.sandboxOtpPreview) : null);
      setRecOtpCode('');
      setRecPhase('verify_otp');
    } catch {
      setErrorMsg('Gagal terhubung ke server pemulihan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyRecoveryOtp(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      const res = await fetch('/api/hub/auth/recovery/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetEmail: recTargetEmail,
          code: recOtpCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Kode OTP tidak sesuai.');
        return;
      }
      setRecResetToken(String(data.resetToken || ''));
      setRecNewPassword('');
      setRecConfirmPassword('');
      setRecPhase('new_password');
    } catch {
      setErrorMsg('Gagal memverifikasi kode OTP. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteRecovery(e: React.FormEvent) {
    e.preventDefault();
    resetMessages();
    const passCheck = validatePasswordConfirmation(recNewPassword, recConfirmPassword);
    if (!passCheck.ok) {
      setErrorMsg(passCheck.error);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/hub/auth/recovery/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetEmail: recTargetEmail,
          resetToken: recResetToken,
          newPassword: recNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal menyimpan password baru.');
        return;
      }
      if (data.recoveredEmail) {
        setEmail(String(data.recoveredEmail));
      }
      setStep('login');
      setCaptchaRefresh((n) => n + 1);
      setInfoMsg(String(data.message || 'Password Owner berhasil diperbarui. Silakan masuk.'));
    } catch {
      setErrorMsg('Gagal menyimpan password baru. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  const recoveryHint = recEmail.includes('@')
    ? maskOtpDestination('email', recEmail)
    : 'n******78@gmail.com';

  return (
    <div className="min-h-screen bg-[#DFE4FA] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white shadow-[0_24px_64px_rgba(78,101,255,0.16)] border border-slate-100 p-7 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <VeloHubLogo className="w-10 h-10" />
            <h1 className="font-display text-lg font-bold text-slate-900">Velo Hub</h1>
          </div>
          {step !== 'login' && (
            <button
              type="button"
              onClick={() => {
                resetMessages();
                setCaptchaRefresh((n) => n + 1);
                setStep('login');
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali</span>
            </button>
          )}
        </div>

        {infoMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800 font-medium">
            {infoMsg}
          </div>
        )}

        {step === 'login' && (
          <div className="space-y-4">
            <form onSubmit={handleGoogleContinue} className="space-y-3.5">
              <div>
                <label htmlFor="hub-login-email" className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Akun Google
                </label>
                <input
                  id="hub-login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@gmail.com"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-sm font-semibold shadow-[0_10px_24px_rgba(78,101,255,0.28)] transition-colors"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
                  <path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z" />
                </svg>
                <span>Masuk dengan Akun Google</span>
              </button>
            </form>

            <div className="flex justify-end text-xs">
              <button
                type="button"
                onClick={() => openForgotPassword()}
                className="font-semibold text-[#4E65FF] hover:underline"
              >
                Lupa Password?
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={openDemoFlow}
                className="w-full py-2.5 px-4 rounded-xl border border-indigo-200 bg-[#F8F9FD] hover:bg-[#EFF2FF] text-xs font-bold text-[#4E65FF] transition-colors"
              >
                Masuk Akun Demo
              </button>
            </div>
          </div>
        )}

        {step === 'password' && (
          <form onSubmit={handlePasswordLogin} className="space-y-4">
            <div className="rounded-2xl bg-[#F8F9FD] border border-slate-200 px-4 py-3 text-xs space-y-0.5">
              <div className="font-bold text-slate-900">
                {detectedOwnerName || 'Akun Owner Terdaftar'}
              </div>
              <div className="text-slate-600">{email}</div>
              {detectedBusinessName && (
                <div className="text-[11px] font-semibold text-[#4E65FF]">{detectedBusinessName}</div>
              )}
            </div>

            <div>
              <label htmlFor="hub-pass-input" className="block text-xs font-semibold text-slate-700 mb-1">
                Password Akun Owner
              </label>
              <input
                id="hub-pass-input"
                type="password"
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password Anda"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-sm font-semibold shadow-[0_10px_24px_rgba(78,101,255,0.28)] transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>Masuk ke Velo Hub</span>
            </button>

            <div className="flex justify-end text-xs">
              <button
                type="button"
                onClick={() => openForgotPassword(email)}
                className="font-semibold text-[#4E65FF] hover:underline"
              >
                Lupa Password?
              </button>
            </div>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleVerifyRegistrationOtp} className="space-y-4">
            <div className="rounded-2xl bg-[#EFF2FF] border border-indigo-100 p-3.5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-[#4E65FF]">
                <MailCheck className="w-4 h-4" />
                <span>Verifikasi Email Pendaftaran Baru</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Akun belum terdaftar. Kode OTP 6 digit telah dikirim otomatis ke email{' '}
                <strong>{maskedTarget || maskOtpDestination('email', email)}</strong>.
              </p>
              {sandboxHint && (
                <div className="pt-1 text-xs text-emerald-700 font-semibold">
                  Kode OTP Preview: <span className="font-mono text-sm tabular-nums">{sandboxHint}</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="hub-login-otp-input" className="block text-xs font-semibold text-slate-700 mb-1">
                Kode OTP (6 Digit)
              </label>
              <input
                id="hub-login-otp-input"
                required
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="123456"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-center text-base font-bold tracking-widest tabular-nums focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs sm:text-sm font-semibold shadow-sm"
            >
              Verifikasi OTP &amp; Lanjut Daftar
            </button>
          </form>
        )}

        {step === 'demo' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[#F8F9FD] border border-indigo-100 p-3.5 space-y-1">
              <div className="flex items-center gap-2 text-xs font-bold text-[#4E65FF]">
                <Mail className="w-4 h-4" />
                <span>Masuk Akun Demo Lokal (14 Hari)</span>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {demoPhase === 'email'
                  ? 'Masukkan alamat email Anda untuk menerima kode OTP otomatis dan mengakses data simulasi lengkap.'
                  : `Kode OTP 6 digit telah dikirim otomatis ke ${demoMaskedDest}.`}
              </p>
              {demoPhase === 'otp' && demoOtpPreview && (
                <div className="pt-1 text-xs text-emerald-700 font-semibold">
                  Kode OTP Preview: <span className="font-mono text-sm tabular-nums">{demoOtpPreview}</span>
                </div>
              )}
            </div>

            {demoPhase === 'email' ? (
              <form onSubmit={handleSendDemoOtp} className="space-y-3.5">
                <div>
                  <label htmlFor="hub-demo-email" className="block text-xs font-semibold text-slate-700 mb-1">
                    Alamat Email Pengguna Demo
                  </label>
                  <input
                    id="hub-demo-email"
                    type="email"
                    required
                    autoFocus
                    value={demoEmail}
                    onChange={(e) => setDemoEmail(e.target.value)}
                    placeholder="namaanda@gmail.com"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs sm:text-sm font-semibold shadow-sm"
                >
                  Kirim Kode OTP ke Email
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyDemoOtp} className="space-y-3.5">
                <div>
                  <label htmlFor="hub-demo-otp" className="block text-xs font-semibold text-slate-700 mb-1">
                    Masukkan Kode OTP (6 Digit)
                  </label>
                  <input
                    id="hub-demo-otp"
                    required
                    maxLength={6}
                    autoFocus
                    value={demoOtpCode}
                    onChange={(e) => setDemoOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-center text-base font-bold tracking-widest tabular-nums focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setDemoPhase('email');
                    }}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Ubah Email
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs sm:text-sm font-semibold shadow-sm"
                  >
                    Verifikasi OTP &amp; Masuk Demo
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {step === 'register' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                  <UserPlus className="w-4 h-4" />
                  <span>Tahapan Pendaftaran Akun Baru</span>
                </div>
                <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                  Tahap {regPhase} dari 3
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[1, 2, 3].map((p) => (
                  <div
                    key={p}
                    className={`h-1.5 rounded-full transition-colors ${
                      regPhase >= p ? 'bg-emerald-600' : 'bg-emerald-200'
                    }`}
                  />
                ))}
              </div>
            </div>

            {regPhase < 3 ? (
              <form onSubmit={handleNextRegisterPhase} className="space-y-3">
                {regPhase === 1 ? (
                  <>
                    <div>
                      <label htmlFor="hub-reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                        Email Google (Terverifikasi OTP)
                      </label>
                      <input
                        id="hub-reg-email"
                        type="email"
                        readOnly
                        value={email}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-slate-50 text-slate-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="hub-reg-name" className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Lengkap Owner
                      </label>
                      <input
                        id="hub-reg-name"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Contoh: Andi Wijaya"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                      />
                    </div>
                    <div>
                      <label htmlFor="hub-reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                        Nomor Telepon / WhatsApp Pemilik
                      </label>
                      <input
                        id="hub-reg-phone"
                        type="tel"
                        required
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="081234567890"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                      />
                    </div>
                    <div>
                      <label htmlFor="hub-reg-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                        Buat Password Akun Owner
                      </label>
                      <input
                        id="hub-reg-pass"
                        type="password"
                        required
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label htmlFor="hub-reg-biz" className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Usaha / Brand
                      </label>
                      <input
                        id="hub-reg-biz"
                        required
                        value={regBusinessName}
                        onChange={(e) => setRegBusinessName(e.target.value)}
                        placeholder="Contoh: Toko Maju Jaya"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                      />
                    </div>
                    <div>
                      <label htmlFor="hub-reg-cat" className="block text-xs font-semibold text-slate-700 mb-1">
                        Kategori Usaha
                      </label>
                      <select
                        id="hub-reg-cat"
                        value={regCategory}
                        onChange={(e) => setRegCategory(e.target.value as WarehouseCategory)}
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                      >
                        <option value="fnb">Kuliner / FnB (Kafe &amp; Resto)</option>
                        <option value="retail">Retail / Toko / Minimarket</option>
                        <option value="bengkel">Bengkel &amp; Layanan Jasa</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="hub-reg-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                        Alamat Cabang / Kota Usaha
                      </label>
                      <input
                        id="hub-reg-addr"
                        required
                        value={regAddress}
                        onChange={(e) => setRegAddress(e.target.value)}
                        placeholder="Contoh: Jl. Sudirman No. 12, Jakarta"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                      />
                    </div>
                  </>
                )}

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  {regPhase === 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        resetMessages();
                        setRegPhase(1);
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Sebelumnya
                    </button>
                  )}
                  <button
                    type="submit"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs sm:text-sm font-semibold transition-colors"
                  >
                    Lanjut ke Tahap {regPhase + 1}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleCompleteRegistration} className="space-y-3.5">
                <div className="rounded-2xl bg-[#F8F9FD] border border-slate-200 p-4 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Building2 className="w-4 h-4 text-[#4E65FF]" />
                    <span>Konfirmasi Data &amp; Aktivasi Paket BASIC</span>
                  </div>
                  <div className="space-y-1 text-slate-600">
                    <div>
                      Owner: <strong className="text-slate-900">{regName}</strong> ({email})
                    </div>
                    <div>
                      Telepon: <strong className="text-slate-900">{regPhone}</strong>
                    </div>
                    <div>
                      Usaha: <strong className="text-slate-900">{regBusinessName}</strong> ({regCategory.toUpperCase()})
                    </div>
                    <div>
                      Alamat: <strong className="text-slate-900">{regAddress}</strong>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200 text-emerald-700 font-semibold">
                    Paket BASIC (Velo POS) otomatis terbuka gratis selamanya.
                  </div>
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setRegPhase(2);
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Ubah
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Daftar &amp; Buka Paket BASIC</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {step === 'recovery' && (
          <div className="space-y-4">
            <div className="text-sm font-bold text-slate-900">Lupa Password</div>

            {recPhase === 'request' && (
              <form onSubmit={handleSendRecoveryOtp} className="space-y-3">
                <div>
                  <label htmlFor="hub-rec-ident" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Terdaftar
                  </label>
                  <input
                    id="hub-rec-ident"
                    type="email"
                    required
                    value={recEmail}
                    onChange={(e) => setRecEmail(e.target.value)}
                    placeholder="budi@kopinusantara.id"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4E65FF]/30"
                  />
                </div>

                <div className="rounded-xl bg-[#F8F9FD] border border-indigo-100 p-3 flex items-start gap-2.5 text-xs">
                  <Mail className="w-4 h-4 text-[#4E65FF] mt-0.5 shrink-0" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-800">Kirim OTP melalui Email</div>
                    <div className="text-slate-600">
                      Kode OTP dikirim ke <strong className="text-slate-900">{recoveryHint}</strong>
                    </div>
                  </div>
                </div>

                <CaptchaBox
                  value={captcha}
                  onChange={setCaptcha}
                  refreshTrigger={captchaRefresh}
                  accent="hub"
                  idPrefix="hub-rec-cap"
                />

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs sm:text-sm font-semibold"
                >
                  Kirim Kode OTP
                </button>
              </form>
            )}

            {recPhase === 'verify_otp' && (
              <form onSubmit={handleVerifyRecoveryOtp} className="space-y-3">
                <div className="rounded-xl bg-[#EFF2FF] border border-indigo-100 p-3 text-xs text-slate-700 space-y-1">
                  <div>
                    Kode OTP dikirim ke <strong>{recMaskedDest}</strong>.
                  </div>
                  {recOtpPreview && (
                    <div className="text-emerald-700 font-semibold">
                      Kode OTP Preview: <span className="font-mono text-sm">{recOtpPreview}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="hub-rec-otp" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode OTP (6 Digit)
                  </label>
                  <input
                    id="hub-rec-otp"
                    required
                    maxLength={6}
                    autoFocus
                    value={recOtpCode}
                    onChange={(e) => setRecOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-center text-sm font-bold tracking-widest tabular-nums"
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#4E65FF] hover:bg-[#3F56F0] text-white text-xs sm:text-sm font-semibold"
                >
                  Verifikasi Kode OTP
                </button>
              </form>
            )}

            {recPhase === 'new_password' && (
              <form onSubmit={handleCompleteRecovery} className="space-y-3">
                <div>
                  <label htmlFor="hub-rec-newpass" className="block text-xs font-semibold text-slate-700 mb-1">
                    Masukkan Password Baru
                  </label>
                  <input
                    id="hub-rec-newpass"
                    type="password"
                    required
                    autoFocus
                    value={recNewPassword}
                    onChange={(e) => setRecNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="hub-rec-confirmpass"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Konfirmasi Password Baru
                  </label>
                  <input
                    id="hub-rec-confirmpass"
                    type="password"
                    required
                    value={recConfirmPassword}
                    onChange={(e) => setRecConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold"
                >
                  Simpan Password Baru
                </button>
              </form>
            )}
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-400">Portal Terpisah</span>
          <button
            type="button"
            onClick={onGoToSubsPortal}
            className="inline-flex items-center gap-1 font-semibold text-[#1D4ED8] hover:underline"
          >
            <span>Login Developer</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

interface SubsLoginProps {
  onLoginSuccess: (dev: { email: string; name: string }) => void;
  onGoToHubPortal: () => void;
}

export function VeloSubsLoginGate({ onLoginSuccess, onGoToHubPortal }: SubsLoginProps) {
  const [step, setStep] = useState<'login' | 'recovery'>('login');
  const [email, setEmail] = useState('dev@velo-ecosystem.id');
  const [passcode, setPasscode] = useState('VELO-DEV-2026');

  // Developer Lupa Password (Email OTP + CAPTCHA -> Verify OTP -> New Password)
  const [recPhase, setRecPhase] = useState<'request' | 'verify_otp' | 'new_password'>('request');
  const [recEmail, setRecEmail] = useState('dev@velo-ecosystem.id');
  const [recMaskedDest, setRecMaskedDest] = useState('');
  const [recOtpCode, setRecOtpCode] = useState('');
  const [recOtpPreview, setRecOtpPreview] = useState<string | null>(null);
  const [recResetToken, setRecResetToken] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recConfirmPassword, setRecConfirmPassword] = useState('');

  const [captcha, setCaptcha] = useState<CaptchaPayload>({
    captchaId: '',
    captchaInput: '',
    checked: false,
  });
  const [captchaRefresh, setCaptchaRefresh] = useState(0);

  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function openDevRecovery() {
    setErrorMsg(null);
    setInfoMsg(null);
    setRecPhase('request');
    setRecEmail(email);
    setRecOtpCode('');
    setRecOtpPreview(null);
    setRecResetToken('');
    setRecNewPassword('');
    setRecConfirmPassword('');
    setCaptchaRefresh((n) => n + 1);
    setStep('recovery');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/subs/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Akses ditolak.');
        return;
      }
      onLoginSuccess({ email: data.developer.email, name: data.developer.name });
    } catch {
      setErrorMsg('Gagal terhubung ke server Velo Subs. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendDevRecoveryOtp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!captcha.checked) {
      setErrorMsg('Centang kotak verifikasi CAPTCHA terlebih dahulu.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/subs/auth/recovery/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'forgot_password',
          identifier: recEmail,
          channel: 'email',
          captchaId: captcha.captchaId,
          captchaInput: captcha.captchaInput,
        }),
      });
      const data = await res.json();
      setCaptchaRefresh((n) => n + 1);
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengirim OTP reset password Developer.');
        return;
      }
      setRecMaskedDest(String(data.maskedDestination || maskOtpDestination('email', recEmail)));
      setRecOtpPreview(data.sandboxOtpPreview ? String(data.sandboxOtpPreview) : null);
      setRecOtpCode('');
      setRecPhase('verify_otp');
    } catch {
      setErrorMsg('Gagal terhubung ke server pemulihan Developer.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyDevOtp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/subs/auth/recovery/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: recOtpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Kode OTP Developer tidak sesuai.');
        return;
      }
      setRecResetToken(String(data.resetToken || ''));
      setRecNewPassword('');
      setRecConfirmPassword('');
      setRecPhase('new_password');
    } catch {
      setErrorMsg('Gagal memverifikasi kode OTP Developer.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteDevRecovery(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const passCheck = validatePasswordConfirmation(recNewPassword, recConfirmPassword);
    if (!passCheck.ok) {
      setErrorMsg(passCheck.error);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/subs/auth/recovery/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken: recResetToken,
          newPassword: recNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memperbarui password Developer.');
        return;
      }
      if (data.recoveredEmail) {
        setEmail(String(data.recoveredEmail));
      }
      setStep('login');
      setCaptchaRefresh((n) => n + 1);
      setInfoMsg(String(data.message || 'Password Developer berhasil diperbarui.'));
    } catch {
      setErrorMsg('Gagal menyimpan password baru Developer.');
    } finally {
      setBusy(false);
    }
  }

  const devRecoveryHint = recEmail.includes('@')
    ? maskOtpDestination('email', recEmail)
    : 'd***@velo-ecosystem.id';

  return (
    <div className="min-h-screen bg-[#E2E6EF] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-[0_24px_60px_rgba(15,23,42,0.12)] border border-slate-100 p-7 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <VeloSubsLogo className="w-9 h-9" />
            <h1 className="font-display text-lg font-bold text-[#1D4ED8]">Velo Subs</h1>
          </div>
          {step !== 'login' && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setCaptchaRefresh((n) => n + 1);
                setStep('login');
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali</span>
            </button>
          )}
        </div>

        {infoMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800 font-medium">
            {infoMsg}
          </div>
        )}

        {step === 'login' ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="subs-login-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Email Developer
              </label>
              <input
                id="subs-login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/25"
              />
            </div>

            <div>
              <label htmlFor="subs-login-pass" className="block text-xs font-semibold text-slate-700 mb-1">
                Password / Passcode Developer
              </label>
              <div className="relative">
                <input
                  id="subs-login-pass"
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 pl-3.5 pr-9 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/25"
                />
                <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white text-sm font-semibold shadow-[0_10px_24px_rgba(29,78,216,0.28)] transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>Masuk dengan Email</span>
            </button>

            <div className="flex justify-end text-xs pt-0.5">
              <button
                type="button"
                onClick={openDevRecovery}
                className="font-semibold text-[#1D4ED8] hover:underline"
              >
                Lupa Password?
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="text-sm font-bold text-slate-900">Lupa Password Developer</div>

            {recPhase === 'request' && (
              <form onSubmit={handleSendDevRecoveryOtp} className="space-y-3">
                <div>
                  <label htmlFor="subs-rec-ident" className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Terdaftar Developer
                  </label>
                  <input
                    id="subs-rec-ident"
                    type="email"
                    required
                    value={recEmail}
                    onChange={(e) => setRecEmail(e.target.value)}
                    placeholder="dev@velo-ecosystem.id"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3 flex items-start gap-2.5 text-xs">
                  <Mail className="w-4 h-4 text-[#1D4ED8] mt-0.5 shrink-0" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-800">Kirim OTP melalui Email</div>
                    <div className="text-slate-600">
                      Kode OTP dikirim ke <strong className="text-slate-900">{devRecoveryHint}</strong>
                    </div>
                  </div>
                </div>

                <CaptchaBox
                  value={captcha}
                  onChange={setCaptcha}
                  refreshTrigger={captchaRefresh}
                  accent="subs"
                  idPrefix="subs-rec-cap"
                />

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold"
                >
                  Kirim Kode OTP
                </button>
              </form>
            )}

            {recPhase === 'verify_otp' && (
              <form onSubmit={handleVerifyDevOtp} className="space-y-3">
                <div className="rounded-xl bg-blue-50 border border-blue-100 p-3 text-xs text-slate-700 space-y-1">
                  <div>
                    Kode OTP dikirim ke <strong>{recMaskedDest}</strong>.
                  </div>
                  {recOtpPreview && (
                    <div className="text-emerald-700 font-semibold">
                      Kode OTP Preview: <span className="font-mono text-sm">{recOtpPreview}</span>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="subs-rec-otp" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode OTP (6 Digit)
                  </label>
                  <input
                    id="subs-rec-otp"
                    required
                    maxLength={6}
                    autoFocus
                    value={recOtpCode}
                    onChange={(e) => setRecOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-center text-sm font-bold tracking-widest tabular-nums"
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold"
                >
                  Verifikasi Kode OTP
                </button>
              </form>
            )}

            {recPhase === 'new_password' && (
              <form onSubmit={handleCompleteDevRecovery} className="space-y-3">
                <div>
                  <label htmlFor="subs-rec-newpass" className="block text-xs font-semibold text-slate-700 mb-1">
                    Masukkan Password / Passcode Baru
                  </label>
                  <input
                    id="subs-rec-newpass"
                    type="password"
                    required
                    autoFocus
                    value={recNewPassword}
                    onChange={(e) => setRecNewPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>

                <div>
                  <label
                    htmlFor="subs-rec-confirmpass"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Konfirmasi Password Baru
                  </label>
                  <input
                    id="subs-rec-confirmpass"
                    type="password"
                    required
                    value={recConfirmPassword}
                    onChange={(e) => setRecConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>

                {errorMsg && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold"
                >
                  Simpan Password Baru
                </button>
              </form>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-slate-400">Owner Usaha?</span>
          <button
            type="button"
            onClick={onGoToHubPortal}
            className="inline-flex items-center gap-1 font-semibold text-[#4E65FF] hover:underline"
          >
            <span>Login Owner</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
