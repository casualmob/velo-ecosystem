import React, { useState } from 'react';
import { CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { maskOtpDestination } from '../utils/authChallenges';
import { CaptchaBox, type CaptchaPayload } from './CaptchaBox';

interface ProfileSecurityPanelProps {
  accent: 'hub' | 'subs';
  action: 'change_password' | 'change_email';
  registeredEmail: string;
  registeredPhone?: string;
  sendOtpUrl: string;
  confirmUrl: string;
  idPrefix: string;
  onSuccess: (responseData: Record<string, unknown>, message: string) => void;
}

export function ProfileSecurityPanel({
  accent,
  action,
  registeredEmail,
  sendOtpUrl,
  confirmUrl,
  idPrefix,
  onSuccess,
}: ProfileSecurityPanelProps) {
  const [phase, setPhase] = useState<'request' | 'confirm'>('request');
  const [captcha, setCaptcha] = useState<CaptchaPayload>({
    captchaId: '',
    captchaInput: '',
    checked: false,
  });
  const [captchaRefresh, setCaptchaRefresh] = useState(0);
  const [maskedDest, setMaskedDest] = useState('');
  const [otpPreview, setOtpPreview] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isHub = accent === 'hub';
  const primaryBtn = isHub
    ? 'bg-[#4E65FF] hover:bg-[#3F56F0] text-white'
    : 'bg-[#1D4ED8] hover:bg-blue-800 text-white';

  const emailHint = maskOtpDestination('email', registeredEmail);

  async function handleSendOtp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!captcha.checked) {
      setErrorMsg('Centang kotak verifikasi CAPTCHA terlebih dahulu.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(sendOtpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          channel: 'email',
          captchaId: captcha.captchaId,
          captchaInput: captcha.captchaInput,
        }),
      });
      const data = (await res.json()) as Record<string, unknown>;
      setCaptchaRefresh((n) => n + 1);
      if (!res.ok) {
        setErrorMsg(String(data.error || 'Gagal mengirim OTP verifikasi.'));
        return;
      }
      setMaskedDest(String(data.maskedDestination || emailHint));
      setOtpPreview(data.sandboxOtpPreview ? String(data.sandboxOtpPreview) : null);
      setOtpCode('');
      setPhase('confirm');
    } catch {
      setErrorMsg('Gagal terhubung ke server. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmChange(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch(confirmUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          code: otpCode,
          newPassword: action === 'change_password' ? newPassword : undefined,
          newEmail: action === 'change_email' ? newEmail : undefined,
        }),
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setErrorMsg(String(data.error || 'Gagal menyimpan perubahan keamanan.'));
        return;
      }
      const msg = String(
        data.message ||
          (action === 'change_email' ? 'Email berhasil diperbarui.' : 'Password berhasil diperbarui.'),
      );
      setPhase('request');
      setOtpCode('');
      setNewPassword('');
      setNewEmail('');
      setOtpPreview(null);
      setCaptchaRefresh((n) => n + 1);
      onSuccess(data, msg);
    } catch {
      setErrorMsg('Gagal memverifikasi perubahan keamanan. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  if (phase === 'request') {
    return (
      <form onSubmit={handleSendOtp} className="space-y-3.5">
        <div className="rounded-2xl bg-[#F8F9FD] border border-slate-100 p-3 text-xs text-slate-600 space-y-1">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <ShieldCheck className="w-4 h-4 text-[#4E65FF]" />
            <span>
              {action === 'change_email'
                ? 'Konfirmasi Ganti Email Terdaftar'
                : 'Konfirmasi Ganti Password / Passcode'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            Verifikasi CAPTCHA terlebih dahulu untuk mengirim OTP ke email terdaftar Anda.
          </p>
        </div>

        <div className="rounded-xl bg-[#F8F9FD] border border-slate-200 px-3.5 py-2.5 flex items-center gap-2.5 text-xs">
          <Mail className="w-4 h-4 text-[#4E65FF] shrink-0" />
          <span className="text-slate-600">
            Kode OTP dikirim ke email <strong className="text-slate-900">{emailHint}</strong>
          </span>
        </div>

        <CaptchaBox
          value={captcha}
          onChange={setCaptcha}
          refreshTrigger={captchaRefresh}
          accent={accent}
          idPrefix={`${idPrefix}-cap`}
        />

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
            {errorMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold shadow-xs transition-colors ${primaryBtn}`}
        >
          Kirim Kode OTP ke Email
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleConfirmChange} className="space-y-3.5">
      <div className="rounded-2xl bg-[#EFF2FF] border border-indigo-100 p-3 text-xs text-slate-700 space-y-1">
        <div>
          OTP dikirim ke email <strong>{maskedDest}</strong>.
        </div>
        {otpPreview && (
          <div className="text-emerald-700 font-semibold">
            Kode OTP Preview: <span className="font-mono text-sm tabular-nums">{otpPreview}</span>
          </div>
        )}
      </div>

      <div>
        <label htmlFor={`${idPrefix}-otp`} className="block text-xs font-semibold text-slate-700 mb-1">
          Kode OTP (6 Digit)
        </label>
        <input
          id={`${idPrefix}-otp`}
          required
          maxLength={6}
          value={otpCode}
          onChange={(e) => setOtpCode(e.target.value)}
          placeholder="123456"
          className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-center text-sm font-bold tracking-widest tabular-nums"
        />
      </div>

      {action === 'change_password' ? (
        <div>
          <label
            htmlFor={`${idPrefix}-newpass`}
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            {isHub ? 'Password Baru Owner' : 'Passcode Baru Developer'}
          </label>
          <input
            id={`${idPrefix}-newpass`}
            type="password"
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimal 6 karakter"
            className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
          />
        </div>
      ) : (
        <div>
          <label
            htmlFor={`${idPrefix}-newemail`}
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            {isHub ? 'Email Google Baru Owner' : 'Email Baru Admin Developer'}
          </label>
          <input
            id={`${idPrefix}-newemail`}
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="emailbaru@domain.com"
            className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
          />
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs text-rose-700">
          {errorMsg}
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setPhase('request');
            setCaptchaRefresh((n) => n + 1);
          }}
          className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          Ulangi OTP
        </button>
        <button
          type="submit"
          disabled={busy}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Verifikasi &amp; Simpan</span>
        </button>
      </div>
    </form>
  );
}
