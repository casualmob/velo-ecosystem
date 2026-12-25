import type { OtpDeliveryChannel } from '../../packages/shared/src/types';

export interface RegistrationStep1 {
  name: string;
  phone: string;
  password: string;
}

export interface RegistrationStep2 {
  businessName: string;
  businessCategory: 'fnb' | 'retail' | 'bengkel';
  businessAddress: string;
}

export function maskOtpDestination(channel: OtpDeliveryChannel, destination: string): string {
  const clean = destination.trim();
  if (!clean) return '***';
  if (channel === 'email' && clean.includes('@')) {
    const [local, domain] = clean.split('@');
    if (local.length <= 2) {
      return `${local[0] ?? '*'}***@${domain}`;
    }
    if (local.length <= 4) {
      return `${local[0]}${'*'.repeat(Math.max(3, local.length - 1))}${local.slice(-1)}@${domain}`;
    }
    const stars = '*'.repeat(Math.min(7, Math.max(4, local.length - 3)));
    return `${local[0]}${stars}${local.slice(-2)}@${domain}`;
  }
  const digits = clean.replace(/\s+/g, '');
  if (digits.length <= 4) return `***${digits}`;
  return `${digits.slice(0, 4)}••••${digits.slice(-3)}`;
}

export function validatePasswordConfirmation(
  password: string,
  confirmPassword: string,
): { ok: true } | { ok: false; error: string } {
  if (!password || password.length < 6) {
    return { ok: false, error: 'Password baru minimal 6 karakter.' };
  }
  if (password !== confirmPassword) {
    return { ok: false, error: 'Konfirmasi password tidak cocok.' };
  }
  return { ok: true };
}

export function validateRegistrationStep(
  step: 1 | 2,
  data: Partial<RegistrationStep1 & RegistrationStep2>,
): { ok: true } | { ok: false; error: string } {
  if (step === 1) {
    if (!data.name?.trim() || data.name.trim().length < 2) {
      return { ok: false, error: 'Nama lengkap owner minimal 2 karakter.' };
    }
    const digits = (data.phone ?? '').replace(/\D/g, '');
    if (digits.length < 9) {
      return { ok: false, error: 'Nomor WhatsApp / HP valid wajib diisi (minimal 9 digit).' };
    }
    if (!data.password || data.password.length < 6) {
      return { ok: false, error: 'Password akun minimal 6 karakter.' };
    }
    return { ok: true };
  }
  if (!data.businessName?.trim() || data.businessName.trim().length < 2) {
    return { ok: false, error: 'Nama usaha wajib diisi.' };
  }
  if (!data.businessAddress?.trim() || data.businessAddress.trim().length < 4) {
    return { ok: false, error: 'Alamat atau kota operasional usaha wajib diisi.' };
  }
  return { ok: true };
}

export function validateCaptchaInput(expected: string, actual: string, checked: boolean): boolean {
  if (!checked) return false;
  const a = expected.trim().toUpperCase();
  const b = actual.trim().toUpperCase();
  return a.length >= 4 && a === b;
}

export function formatOtpChannelLabel(channel: OtpDeliveryChannel): string {
  if (channel === 'whatsapp') return 'WhatsApp';
  if (channel === 'sms') return 'SMS';
  return 'Email';
}

export function normalizePhoneDigits(raw?: string | null): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('62') && digits.length >= 10) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function resolveRegisteredOtpDestination(params: {
  channel: OtpDeliveryChannel;
  registeredEmail?: string | null;
  registeredPhone?: string | null;
  requestedDestination?: string | null;
}): { ok: true; destination: string } | { ok: false; error: string } {
  const channel = params.channel;
  const cleanEmail = String(params.registeredEmail ?? '').trim().toLowerCase();
  const cleanPhone = String(params.registeredPhone ?? '').trim();

  if (channel === 'email') {
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { ok: false, error: 'Alamat email terdaftar yang valid wajib tersedia.' };
    }
    if (params.requestedDestination?.trim()) {
      const reqEmail = params.requestedDestination.trim().toLowerCase();
      if (reqEmail !== cleanEmail) {
        return {
          ok: false,
          error: 'OTP Email hanya dapat dikirim ke alamat email resmi yang terdaftar di akun ini.',
        };
      }
    }
    return { ok: true, destination: cleanEmail };
  }

  const normalizedRegPhone = normalizePhoneDigits(cleanPhone);
  if (normalizedRegPhone.length < 9) {
    return {
      ok: false,
      error: `Nomor ${formatOtpChannelLabel(channel)} belum terdaftar pada akun ini. Gunakan verifikasi Email terlebih dahulu.`,
    };
  }

  if (params.requestedDestination?.trim()) {
    const normalizedReq = normalizePhoneDigits(params.requestedDestination);
    if (normalizedReq !== normalizedRegPhone) {
      return {
        ok: false,
        error: `Nomor ${formatOtpChannelLabel(channel)} tidak cocok dengan nomor yang terdaftar pada akun ini.`,
      };
    }
  }

  return { ok: true, destination: cleanPhone };
}
