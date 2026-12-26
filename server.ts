import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  getEffectivePlanId,
  getModuleForRole,
  getPlanById,
  isRoleAllowedForLicense,
  TRIAL_DURATION_DAYS,
  VALID_EMPLOYEE_ROLES,
  VELO_APP_INFO,
} from './packages/shared/src/pricing.ts';
import { createAuditLogEntry } from './packages/shared/src/syncQueue.ts';
import type {
  OfflineSyncOp,
  OtpDeliveryChannel,
  PlanId,
  PricingPlan,
  SubsActionType,
  UserRole,
  VeloModuleId,
  WarehouseCategory,
} from './packages/shared/src/types.ts';
import {
  applySyncOpToState,
  buildHubSnapshot,
  buildSubsDashboard,
  createDefaultSubsPaymentConfig,
  getDbState,
  hashSecretScrypt,
  issueLicenseRecord,
  persistDbState,
  upsertDemoLicenseRecord,
  verifySecretScrypt,
  type VeloDatabaseState,
} from './server/store.ts';
import { getFirebaseBridgeStatus, syncHubAccountToFirebase, syncOpToFirestore } from './server/firebaseBridge.ts';
import {
  maskOtpDestination,
  normalizePhoneDigits,
  resolveRegisteredOtpDestination,
} from './src/utils/authChallenges.ts';

dotenv.config();

const PORT = Number(process.env.PORT ?? 3000);
const MIDTRANS_SERVER_KEY = process.env.MIDTRANS_SERVER_KEY ?? '';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // =========================================================================
  // CAPTCHA, AUTHENTICATION, STAGED REGISTRATION & RECOVERY (OWNER + DEV)
  // =========================================================================
  function sanitizeEmailChannel(raw: unknown): OtpDeliveryChannel {
    if (raw === 'whatsapp' || raw === 'sms') {
      return raw;
    }
    return 'email';
  }

  function verifyCaptchaChallenge(
    state: VeloDatabaseState,
    captchaId: unknown,
    captchaInput: unknown,
  ): { ok: true } | { ok: false; error: string } {
    const id = String(captchaId ?? '').trim();
    const input = String(captchaInput ?? '').trim().toUpperCase();
    const rec = state.pendingCaptchas[id];
    if (!rec) {
      return { ok: false, error: 'CAPTCHA kedaluwarsa atau belum diverifikasi. Silakan muat ulang CAPTCHA.' };
    }
    if (Date.now() > Date.parse(rec.expiresAt)) {
      delete state.pendingCaptchas[id];
      return { ok: false, error: 'CAPTCHA sudah kedaluwarsa. Silakan masukkan kode CAPTCHA baru.' };
    }
    if (rec.code !== input) {
      return { ok: false, error: 'Kode CAPTCHA tidak sesuai. Periksa kembali kotak CAPTCHA.' };
    }
    delete state.pendingCaptchas[id];
    return { ok: true };
  }

  app.get('/api/auth/captcha', async (_req, res) => {
    const state = await getDbState();
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    const id = `cap-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    state.pendingCaptchas[id] = {
      id,
      code,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
    // Trim expired CAPTCHAs lazily
    const now = Date.now();
    for (const [key, item] of Object.entries(state.pendingCaptchas)) {
      if (now > Date.parse(item.expiresAt)) {
        delete state.pendingCaptchas[key];
      }
    }
    persistDbState(state);
    res.json({ captchaId: id, chars: code.split('') });
  });

  app.post('/api/hub/auth/check-google', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Email akun Google yang valid wajib diisi.' });
      return;
    }

    const existingLic = state.licenses.find(
      (l) => !l.isDemo && l.ownerEmail.toLowerCase() === email,
    );
    const existingCred = state.ownerCredentials[email];

    if (existingLic) {
      res.json({
        ok: true,
        registered: true,
        email,
        ownerName: existingCred?.name || existingLic.ownerName,
        businessName: existingCred?.businessName || existingLic.businessName,
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    state.pendingOtps[`login:${email}`] = {
      email,
      code,
      channel: 'email',
      destination: email,
      purpose: 'register',
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    state.emailLogs.unshift({
      id: `eml-reg-otp-${Date.now()}`,
      recipient: email,
      subject: `[OTP Email] Kode Verifikasi Pendaftaran Velo Hub: ${code}`,
      template: 'trial_welcome',
      licenseKey: `OTP-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      registered: false,
      email,
      maskedDestination: maskOtpDestination('email', email),
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/hub/auth/request-login-otp', async (req, res) => {
    const state = await getDbState();

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const requestedChannel = sanitizeEmailChannel(req.body?.channel);
    if (requestedChannel !== 'email') {
      res.status(400).json({ error: 'Verifikasi OTP hanya dikirim melalui Email terdaftar.' });
      return;
    }

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Email Google yang valid wajib diisi.' });
      return;
    }

    const existingLic = state.licenses.find(
      (l) => !l.isDemo && l.ownerEmail.toLowerCase() === email,
    );
    const existingCred = state.ownerCredentials[email];

    const code = String(crypto.randomInt(100000, 999999));
    state.pendingOtps[`login:${email}`] = {
      email,
      code,
      channel: 'email',
      destination: email,
      purpose: existingLic ? 'login' : 'register',
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    state.emailLogs.unshift({
      id: `eml-login-otp-${Date.now()}`,
      recipient: email,
      subject: `[OTP Email] Kode Verifikasi ${existingLic ? 'Login' : 'Pendaftaran'} Velo Hub: ${code}`,
      template: 'trial_welcome',
      licenseKey: `OTP-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      registered: Boolean(existingLic),
      email,
      channel: 'email',
      maskedDestination: maskOtpDestination('email', email),
      ownerName: existingLic?.ownerName,
      businessName: existingLic?.businessName || existingCred?.businessName,
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/hub/auth/verify-login-otp', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').trim();

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Email Google tidak valid.' });
      return;
    }
    const otpKey = `login:${email}`;
    const record = state.pendingOtps[otpKey];
    if (!record) {
      res.status(400).json({ error: 'Belum ada OTP yang dikirim ke akun ini.' });
      return;
    }
    if (Date.now() > Date.parse(record.expiresAt)) {
      delete state.pendingOtps[otpKey];
      persistDbState(state);
      res.status(400).json({ error: 'Kode OTP sudah kedaluwarsa. Kirim ulang OTP.' });
      return;
    }
    if (record.code !== code) {
      res.status(401).json({ error: 'Kode OTP salah. Periksa kembali kode OTP Anda.' });
      return;
    }

    const channel = record.channel ?? 'email';
    delete state.pendingOtps[otpKey];

    const existingLic = state.licenses.find(
      (l) => !l.isDemo && l.ownerEmail.toLowerCase() === email,
    );
    if (!existingLic) {
      const regToken = `regtok-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
      state.verifiedRegTokens[regToken] = {
        email,
        channel,
        expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      };
      persistDbState(state);
      res.json({
        ok: true,
        needsRegistration: true,
        email,
        otpVerifiedToken: regToken,
      });
      return;
    }

    const existingCred = state.ownerCredentials[email];
    state.owner.id = existingLic.ownerId;
    state.owner.name = existingLic.ownerName;
    state.owner.email = existingLic.ownerEmail;
    state.owner.phone = existingCred?.phone ?? state.owner.phone;
    state.owner.businessName = existingLic.businessName || state.owner.businessName;
    state.owner.businessCategory = existingCred?.businessCategory ?? state.owner.businessCategory;
    state.owner.loggedInWithGoogle = true;
    state.owner.otpVerifiedForTrial = existingLic.planId !== 'basic' && !existingLic.revoked;

    persistDbState(state);
    res.json({ ok: true, needsRegistration: false, snapshot: buildHubSnapshot(state) });
  });

  app.post('/api/hub/auth/password-login', async (req, res) => {
    const state = await getDbState();

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const cred = state.ownerCredentials[email];
    if (!cred || !verifySecretScrypt(password, cred.passwordHash)) {
      res.status(401).json({ error: 'Email atau password Owner tidak sesuai.' });
      return;
    }

    const existingLic = state.licenses.find(
      (l) => !l.isDemo && l.ownerEmail.toLowerCase() === email,
    );
    if (!existingLic) {
      res.status(404).json({ error: 'Lisensi Owner tidak ditemukan. Silakan daftar terlebih dahulu.' });
      return;
    }

    state.owner.id = existingLic.ownerId;
    state.owner.name = cred.name;
    state.owner.email = cred.email;
    state.owner.phone = cred.phone;
    state.owner.businessName = cred.businessName;
    state.owner.businessCategory = cred.businessCategory;
    state.owner.loggedInWithGoogle = true;
    state.owner.otpVerifiedForTrial = existingLic.planId !== 'basic' && !existingLic.revoked;

    persistDbState(state);
    res.json({ ok: true, snapshot: buildHubSnapshot(state) });
  });

  app.post('/api/hub/auth/register', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const name = String(req.body?.name ?? '').trim();
    const phone = String(req.body?.phone ?? '').trim();
    const password = String(req.body?.password ?? '');
    const businessName = String(req.body?.businessName ?? '').trim();
    const businessCategory = (['fnb', 'retail', 'bengkel'].includes(String(req.body?.businessCategory))
      ? String(req.body?.businessCategory)
      : 'fnb') as WarehouseCategory;
    const businessAddress = String(req.body?.businessAddress ?? '').trim();
    const otpVerifiedToken = String(req.body?.otpVerifiedToken ?? '').trim();

    const regTokenRec = state.verifiedRegTokens[otpVerifiedToken];
    if (
      !regTokenRec ||
      regTokenRec.email !== email ||
      Date.now() > Date.parse(regTokenRec.expiresAt)
    ) {
      res.status(403).json({
        error: 'Sesi verifikasi OTP pendaftaran tidak valid atau kedaluwarsa. Ulangi verifikasi OTP.',
      });
      return;
    }

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Email Google yang valid wajib diisi.' });
      return;
    }
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Nama lengkap owner wajib diisi.' });
      return;
    }
    if (phone.replace(/\D/g, '').length < 9) {
      res.status(400).json({ error: 'Nomor WhatsApp / HP yang valid wajib diisi.' });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'Password akun minimal 6 karakter.' });
      return;
    }
    if (!businessName) {
      res.status(400).json({ error: 'Nama usaha wajib diisi.' });
      return;
    }

    const existingLic = state.licenses.find(
      (l) => !l.isDemo && l.ownerEmail.toLowerCase() === email,
    );
    if (existingLic) {
      res.status(409).json({
        error: 'Email Google ini sudah terdaftar. Silakan masuk menggunakan OTP atau Password.',
      });
      return;
    }

    delete state.verifiedRegTokens[otpVerifiedToken];

    const ownerId = `owner-${Date.now().toString().slice(-6)}`;
    state.owner.id = ownerId;
    state.owner.name = name;
    state.owner.email = email;
    state.owner.phone = phone;
    state.owner.businessName = businessName;
    state.owner.businessCategory = businessCategory;
    state.owner.loggedInWithGoogle = true;
    state.owner.otpVerifiedForTrial = false;

    state.ownerCredentials[email] = {
      ownerId,
      email,
      name,
      businessName,
      phone,
      businessCategory,
      passwordHash: hashSecretScrypt(password),
    };

    if (businessAddress) {
      const existingFirstBranch = state.branches[0];
      if (existingFirstBranch) {
        existingFirstBranch.address = businessAddress;
      }
    }

    await issueLicenseRecord(state, {
      ownerId,
      ownerName: name,
      ownerEmail: email,
      businessName,
      isNewUser: true,
      planId: 'basic',
      isTrial: false,
      durationDays: 365,
      template: 'paid_license',
      subject: 'Pendaftaran Selesai — Paket BASIC Velo POS Langsung Terbuka',
    });

    state.notifications.unshift({
      id: `not-reg-${Date.now()}`,
      title: 'Selamat Datang di Velo Hub (Paket BASIC)',
      message: 'Pendaftaran bertahap selesai dan Velo POS Paket BASIC langsung terbuka gratis.',
      targetNav: 'subscription',
      read: false,
      createdAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.status(201).json({ ok: true, snapshot: buildHubSnapshot(state) });
  });

  app.post('/api/hub/demo/send-otp', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Alamat email yang valid wajib diisi untuk Akun Demo.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    state.pendingOtps[`demo:${email}`] = {
      email,
      code,
      channel: 'email',
      destination: email,
      purpose: 'demo',
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    state.emailLogs.unshift({
      id: `eml-demo-otp-${Date.now()}`,
      recipient: email,
      subject: `[OTP Akun Demo] Kode Verifikasi Simulasi 14 Hari: ${code}`,
      template: 'trial_welcome',
      licenseKey: `DEMO-OTP-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      email,
      maskedDestination: maskOtpDestination('email', email),
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/hub/demo/verify-otp', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').trim();

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Alamat email Akun Demo tidak valid.' });
      return;
    }

    const otpKey = `demo:${email}`;
    const record = state.pendingOtps[otpKey];
    if (!record) {
      res.status(400).json({ error: 'Belum ada kode OTP Demo yang dikirim ke email ini.' });
      return;
    }
    if (Date.now() > Date.parse(record.expiresAt)) {
      delete state.pendingOtps[otpKey];
      persistDbState(state);
      res.status(400).json({ error: 'Kode OTP Demo kedaluwarsa. Kirim ulang OTP.' });
      return;
    }
    if (record.code !== code) {
      res.status(401).json({ error: 'Kode OTP Demo tidak sesuai.' });
      return;
    }

    delete state.pendingOtps[otpKey];
    const startedAt = String(req.body?.startedAt ?? new Date().toISOString());
    const expiresAt = String(
      req.body?.expiresAt ?? new Date(Date.now() + 14 * 86_400_000).toISOString(),
    );
    const derivedName =
      String(req.body?.name ?? '').trim() ||
      email
        .split('@')[0]
        .replace(/[._-]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());

    const { license } = await upsertDemoLicenseRecord(state, {
      ownerEmail: email,
      ownerName: derivedName,
      businessName: String(req.body?.businessName ?? `Demo — ${derivedName}`).trim(),
      startedAt,
      expiresAt,
    });

    persistDbState(state);
    res.json({ ok: true, email, license, dashboard: buildSubsDashboard(state) });
  });

  app.post('/api/hub/auth/recovery/send-otp', async (req, res) => {
    const state = await getDbState();
    const captchaCheck = verifyCaptchaChallenge(
      state,
      req.body?.captchaId,
      req.body?.captchaInput,
    );
    if (!captchaCheck.ok) {
      persistDbState(state);
      res.status(400).json({ error: captchaCheck.error });
      return;
    }

    const mode = String(req.body?.mode ?? 'forgot_password');
    if (mode !== 'forgot_password') {
      res.status(400).json({
        error: 'Pemulihan di halaman depan hanya mendukung reset password melalui email terdaftar.',
      });
      return;
    }

    const requestedChannel = sanitizeEmailChannel(req.body?.channel);
    if (requestedChannel !== 'email') {
      res.status(400).json({ error: 'OTP Lupa Password hanya dikirim melalui Email terdaftar.' });
      return;
    }

    const emailInput = String(req.body?.identifier ?? req.body?.email ?? '').trim().toLowerCase();
    if (!emailInput || !emailInput.includes('@')) {
      res.status(400).json({ error: 'Masukkan alamat email terdaftar akun Owner Anda.' });
      return;
    }

    const matchedCred = state.ownerCredentials[emailInput];
    const matchedLic = matchedCred
      ? undefined
      : state.licenses.find(
          (l) => !l.isDemo && l.ownerEmail.toLowerCase() === emailInput,
        );

    const targetEmail = matchedCred?.email ?? matchedLic?.ownerEmail;
    if (!targetEmail) {
      res.status(404).json({ error: 'Email akun Owner tidak ditemukan atau belum terdaftar.' });
      return;
    }

    const destCheck = resolveRegisteredOtpDestination({
      channel: 'email',
      registeredEmail: targetEmail,
    });
    if (!destCheck.ok) {
      res.status(400).json({ error: destCheck.error });
      return;
    }

    const resolvedDest = destCheck.destination;
    const code = String(crypto.randomInt(100000, 999999));
    state.pendingOtps[`hub_rec:${targetEmail.toLowerCase()}`] = {
      email: targetEmail.toLowerCase(),
      code,
      channel: 'email',
      destination: resolvedDest,
      purpose: 'forgot_password',
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    state.emailLogs.unshift({
      id: `eml-rec-${Date.now()}`,
      recipient: resolvedDest,
      subject: `[Reset Password Owner] Kode OTP Velo Hub: ${code}`,
      template: 'trial_welcome',
      licenseKey: `REC-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      targetEmail,
      channel: 'email',
      maskedDestination: maskOtpDestination('email', resolvedDest),
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/hub/auth/recovery/verify-otp', async (req, res) => {
    const state = await getDbState();
    const targetEmail = String(req.body?.targetEmail ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').trim();

    const otpKey = `hub_rec:${targetEmail}`;
    const record = state.pendingOtps[otpKey];
    if (!record) {
      res.status(400).json({ error: 'Belum ada kode OTP reset password yang aktif.' });
      return;
    }
    if (Date.now() > Date.parse(record.expiresAt)) {
      delete state.pendingOtps[otpKey];
      persistDbState(state);
      res.status(400).json({ error: 'Kode OTP kedaluwarsa. Silakan kirim ulang OTP.' });
      return;
    }
    if (record.code !== code) {
      res.status(401).json({ error: 'Kode OTP tidak sesuai. Periksa kembali kode dari email Anda.' });
      return;
    }

    delete state.pendingOtps[otpKey];
    const resetToken = `hubrst-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    state.verifiedRegTokens[resetToken] = {
      email: targetEmail,
      channel: 'email',
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };

    persistDbState(state);
    res.json({ ok: true, targetEmail, resetToken });
  });

  app.post('/api/hub/auth/recovery/complete', async (req, res) => {
    const state = await getDbState();
    const targetEmail = String(req.body?.targetEmail ?? '').trim().toLowerCase();
    const resetToken = String(req.body?.resetToken ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');

    const tokenRec = state.verifiedRegTokens[resetToken];
    if (
      !tokenRec ||
      tokenRec.email !== targetEmail ||
      Date.now() > Date.parse(tokenRec.expiresAt)
    ) {
      res.status(403).json({ error: 'Sesi verifikasi OTP reset password kedaluwarsa. Silakan ulangi.' });
      return;
    }

    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      return;
    }

    const existingCred = state.ownerCredentials[targetEmail];
    const lic = state.licenses.find(
      (l) => !l.isDemo && l.ownerEmail.toLowerCase() === targetEmail,
    );
    if (existingCred) {
      existingCred.passwordHash = hashSecretScrypt(newPassword);
    } else if (lic) {
      state.ownerCredentials[targetEmail] = {
        ownerId: lic.ownerId,
        email: targetEmail,
        name: lic.ownerName,
        businessName: lic.businessName ?? state.owner.businessName,
        phone: state.owner.phone ?? '081280001001',
        businessCategory: state.owner.businessCategory ?? 'fnb',
        passwordHash: hashSecretScrypt(newPassword),
      };
    } else {
      res.status(404).json({ error: 'Akun Owner tidak ditemukan.' });
      return;
    }

    delete state.verifiedRegTokens[resetToken];
    persistDbState(state);
    res.json({
      ok: true,
      recoveredEmail: targetEmail,
      message: 'Password akun Owner berhasil diperbarui. Silakan masuk.',
    });
  });

  app.post('/api/hub/auth/logout', async (_req, res) => {
    const state = await getDbState();
    state.owner.loggedInWithGoogle = false;
    persistDbState(state);
    res.json({ ok: true });
  });

  app.post('/api/subs/auth/login', async (req, res) => {
    const state = await getDbState();

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const passcode = String(req.body?.passcode ?? '').trim();
    if (!email || !passcode) {
      res.status(400).json({ error: 'Email developer dan password/passcode wajib diisi.' });
      return;
    }
    const dev = state.developerAccount;
    if (email !== dev.email.toLowerCase() || !verifySecretScrypt(passcode, dev.passcodeHash)) {
      res.status(401).json({ error: 'Email atau password developer tidak sesuai.' });
      return;
    }
    res.json({
      ok: true,
      developer: {
        email: dev.email,
        name: dev.name,
        phone: dev.phone,
        role: 'developer_owner',
      },
    });
  });

  app.post('/api/subs/auth/recovery/send-otp', async (req, res) => {
    const state = await getDbState();
    const captchaCheck = verifyCaptchaChallenge(
      state,
      req.body?.captchaId,
      req.body?.captchaInput,
    );
    if (!captchaCheck.ok) {
      persistDbState(state);
      res.status(400).json({ error: captchaCheck.error });
      return;
    }

    const mode = String(req.body?.mode ?? 'forgot_password');
    if (mode !== 'forgot_password') {
      res.status(400).json({
        error: 'Pemulihan akun Developer hanya mendukung reset password via Email.',
      });
      return;
    }

    const requestedChannel = sanitizeEmailChannel(req.body?.channel);
    if (requestedChannel !== 'email') {
      res.status(400).json({ error: 'OTP Lupa Password Developer hanya dikirim melalui Email terdaftar.' });
      return;
    }

    const emailInput = String(req.body?.identifier ?? req.body?.email ?? '').trim().toLowerCase();
    const dev = state.developerAccount;

    if (!emailInput || emailInput !== dev.email.toLowerCase()) {
      res.status(404).json({ error: 'Email Developer tidak terdaftar.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    state.pendingOtps[`dev_rec:${dev.email.toLowerCase()}`] = {
      email: dev.email.toLowerCase(),
      code,
      channel: 'email',
      destination: dev.email,
      purpose: 'forgot_password',
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    state.emailLogs.unshift({
      id: `eml-dev-rec-${Date.now()}`,
      recipient: dev.email,
      subject: `[Reset Password Developer Velo Subs] Kode OTP: ${code}`,
      template: 'trial_welcome',
      licenseKey: `DEV-OTP-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      targetEmail: dev.email,
      channel: 'email',
      maskedDestination: maskOtpDestination('email', dev.email),
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/subs/auth/recovery/verify-otp', async (req, res) => {
    const state = await getDbState();
    const dev = state.developerAccount;
    const otpKey = `dev_rec:${dev.email.toLowerCase()}`;
    const code = String(req.body?.code ?? '').trim();

    const record = state.pendingOtps[otpKey];
    if (!record) {
      res.status(400).json({ error: 'Belum ada kode OTP Developer yang aktif.' });
      return;
    }
    if (Date.now() > Date.parse(record.expiresAt)) {
      delete state.pendingOtps[otpKey];
      persistDbState(state);
      res.status(400).json({ error: 'Kode OTP Developer kedaluwarsa. Kirim ulang OTP.' });
      return;
    }
    if (record.code !== code) {
      res.status(401).json({ error: 'Kode OTP Developer tidak valid.' });
      return;
    }

    delete state.pendingOtps[otpKey];
    const resetToken = `devrst-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    state.verifiedRegTokens[resetToken] = {
      email: dev.email.toLowerCase(),
      channel: 'email',
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };

    persistDbState(state);
    res.json({ ok: true, targetEmail: dev.email, resetToken });
  });

  app.post('/api/subs/auth/recovery/complete', async (req, res) => {
    const state = await getDbState();
    const dev = state.developerAccount;
    const resetToken = String(req.body?.resetToken ?? '').trim();
    const newPasscode = String(req.body?.newPassword ?? '').trim();

    const tokenRec = state.verifiedRegTokens[resetToken];
    if (
      !tokenRec ||
      tokenRec.email !== dev.email.toLowerCase() ||
      Date.now() > Date.parse(tokenRec.expiresAt)
    ) {
      res.status(403).json({ error: 'Sesi verifikasi OTP reset password Developer kedaluwarsa.' });
      return;
    }

    if (!newPasscode || newPasscode.length < 6) {
      res.status(400).json({ error: 'Password / passcode baru minimal 6 karakter.' });
      return;
    }

    dev.passcodeHash = hashSecretScrypt(newPasscode);
    delete state.verifiedRegTokens[resetToken];
    persistDbState(state);
    res.json({
      ok: true,
      recoveredEmail: dev.email,
      message: 'Password Developer berhasil diperbarui. Silakan masuk.',
    });
  });

  // =========================================================================
  // IN-APP PROFILE SECURITY (GANTI PASSWORD & GANTI EMAIL VIA EMAIL OTP + CAPTCHA)
  // =========================================================================
  app.post('/api/hub/profile/security/send-otp', async (req, res) => {
    const state = await getDbState();
    const captchaCheck = verifyCaptchaChallenge(
      state,
      req.body?.captchaId,
      req.body?.captchaInput,
    );
    if (!captchaCheck.ok) {
      persistDbState(state);
      res.status(400).json({ error: captchaCheck.error });
      return;
    }

    const action = req.body?.action === 'change_email' ? 'change_email' : 'change_password';
    const requestedChannel = sanitizeEmailChannel(req.body?.channel);
    if (requestedChannel !== 'email') {
      res.status(400).json({ error: 'OTP verifikasi keamanan hanya dikirim ke Email terdaftar.' });
      return;
    }

    const ownerEmail = state.owner.email.trim().toLowerCase();
    const destCheck = resolveRegisteredOtpDestination({
      channel: 'email',
      registeredEmail: state.owner.email,
    });
    if (!destCheck.ok) {
      res.status(400).json({ error: destCheck.error });
      return;
    }

    const resolvedDest = destCheck.destination;
    const code = String(crypto.randomInt(100000, 999999));
    state.pendingOtps[`hub_sec:${ownerEmail}:${action}`] = {
      email: ownerEmail,
      code,
      channel: 'email',
      destination: resolvedDest,
      purpose: action,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    const actionLabel = action === 'change_email' ? 'Ganti Email Owner' : 'Ganti Password Owner';
    state.emailLogs.unshift({
      id: `eml-hub-sec-${Date.now()}`,
      recipient: resolvedDest,
      subject: `[Keamanan Velo Hub via Email] OTP ${actionLabel}: ${code}`,
      template: 'trial_welcome',
      licenseKey: `SEC-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      action,
      channel: 'email',
      maskedDestination: maskOtpDestination('email', resolvedDest),
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/hub/profile/security/confirm', async (req, res) => {
    const state = await getDbState();
    const action = req.body?.action === 'change_email' ? 'change_email' : 'change_password';
    const code = String(req.body?.code ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');
    const newEmail = String(req.body?.newEmail ?? '').trim().toLowerCase();
    const currentEmail = state.owner.email.trim().toLowerCase();
    const otpKey = `hub_sec:${currentEmail}:${action}`;

    const record = state.pendingOtps[otpKey];
    if (!record) {
      res.status(400).json({ error: 'Belum ada kode OTP keamanan yang aktif. Kirim OTP terlebih dahulu.' });
      return;
    }
    if (Date.now() > Date.parse(record.expiresAt)) {
      delete state.pendingOtps[otpKey];
      persistDbState(state);
      res.status(400).json({ error: 'Kode OTP sudah kedaluwarsa. Kirim ulang OTP.' });
      return;
    }
    if (record.code !== code) {
      res.status(401).json({ error: 'Kode OTP konfirmasi tidak sesuai.' });
      return;
    }

    if (action === 'change_password') {
      if (!newPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }
      const existingCred = state.ownerCredentials[currentEmail];
      if (existingCred) {
        existingCred.passwordHash = hashSecretScrypt(newPassword);
      } else {
        state.ownerCredentials[currentEmail] = {
          ownerId: state.owner.id,
          email: state.owner.email,
          name: state.owner.name,
          businessName: state.owner.businessName,
          phone: state.owner.phone ?? '081280001001',
          businessCategory: state.owner.businessCategory ?? 'fnb',
          passwordHash: hashSecretScrypt(newPassword),
        };
      }
      delete state.pendingOtps[otpKey];
      const audit = createAuditLogEntry({
        module: 'hub',
        actor: state.owner.name,
        role: 'owner',
        action: 'Mengubah Password Owner (Email OTP + CAPTCHA)',
        target: state.owner.email,
        unitName: 'Profil Akun Owner',
      });
      if (audit) state.auditLogs.unshift(audit);
      persistDbState(state);
      res.json({
        ok: true,
        message: 'Password Owner berhasil diperbarui.',
        snapshot: buildHubSnapshot(state),
      });
      return;
    }

    if (!newEmail || !newEmail.includes('@')) {
      res.status(400).json({ error: 'Alamat email baru yang valid wajib diisi.' });
      return;
    }
    if (
      newEmail !== currentEmail &&
      (state.ownerCredentials[newEmail] ||
        state.licenses.some((l) => !l.isDemo && l.ownerEmail.toLowerCase() === newEmail))
    ) {
      res.status(409).json({ error: 'Email baru sudah digunakan akun Owner lain.' });
      return;
    }

    state.owner.email = newEmail;
    const oldCred = state.ownerCredentials[currentEmail];
    if (oldCred) {
      delete state.ownerCredentials[currentEmail];
      oldCred.email = newEmail;
      state.ownerCredentials[newEmail] = oldCred;
    }
    state.licenses.forEach((l) => {
      if (!l.isDemo && l.ownerEmail.toLowerCase() === currentEmail) {
        l.ownerEmail = newEmail;
      }
    });
    state.orders.forEach((o) => {
      if (o.ownerEmail.toLowerCase() === currentEmail) {
        o.ownerEmail = newEmail;
      }
    });

    delete state.pendingOtps[otpKey];
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Mengubah Email Owner (Email OTP + CAPTCHA)',
      target: `${currentEmail} -> ${newEmail}`,
      unitName: 'Profil Akun Owner',
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    res.json({
      ok: true,
      message: `Email akun Owner berhasil diperbarui menjadi ${newEmail}.`,
      snapshot: buildHubSnapshot(state),
    });
  });

  app.put('/api/subs/profile', async (req, res) => {
    const state = await getDbState();
    const { name, phone } = req.body ?? {};
    const dev = state.developerAccount;

    if (typeof name === 'string' && name.trim().length >= 2) {
      dev.name = name.trim();
    }
    if (typeof phone === 'string') {
      if (normalizePhoneDigits(phone).length < 9) {
        res.status(400).json({ error: 'Nomor WhatsApp / HP Admin minimal 9 digit.' });
        return;
      }
      dev.phone = phone.trim();
    }
    persistDbState(state);
    res.json({
      ok: true,
      developer: { name: dev.name, email: dev.email, phone: dev.phone },
      dashboard: buildSubsDashboard(state),
    });
  });

  app.post('/api/subs/profile/security/send-otp', async (req, res) => {
    const state = await getDbState();
    const captchaCheck = verifyCaptchaChallenge(
      state,
      req.body?.captchaId,
      req.body?.captchaInput,
    );
    if (!captchaCheck.ok) {
      persistDbState(state);
      res.status(400).json({ error: captchaCheck.error });
      return;
    }

    const action = req.body?.action === 'change_email' ? 'change_email' : 'change_password';
    const requestedChannel = sanitizeEmailChannel(req.body?.channel);
    if (requestedChannel !== 'email') {
      res.status(400).json({ error: 'OTP verifikasi keamanan Admin hanya dikirim ke Email terdaftar.' });
      return;
    }

    const dev = state.developerAccount;
    const code = String(crypto.randomInt(100000, 999999));
    state.pendingOtps[`dev_sec:${action}`] = {
      email: dev.email.toLowerCase(),
      code,
      channel: 'email',
      destination: dev.email,
      purpose: action,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    const actionLabel =
      action === 'change_email' ? 'Ganti Email Admin Developer' : 'Ganti Passcode Admin Developer';
    state.emailLogs.unshift({
      id: `eml-dev-sec-${Date.now()}`,
      recipient: dev.email,
      subject: `[Keamanan Velo Subs via Email] OTP ${actionLabel}: ${code}`,
      template: 'trial_welcome',
      licenseKey: `DEVSEC-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      action,
      channel: 'email',
      maskedDestination: maskOtpDestination('email', dev.email),
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/subs/profile/security/confirm', async (req, res) => {
    const state = await getDbState();
    const action = req.body?.action === 'change_email' ? 'change_email' : 'change_password';
    const code = String(req.body?.code ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '').trim();
    const newEmail = String(req.body?.newEmail ?? '').trim().toLowerCase();
    const dev = state.developerAccount;
    const otpKey = `dev_sec:${action}`;

    const record = state.pendingOtps[otpKey];
    if (!record) {
      res.status(400).json({ error: 'Belum ada kode OTP keamanan Admin yang dikirim.' });
      return;
    }
    if (Date.now() > Date.parse(record.expiresAt)) {
      delete state.pendingOtps[otpKey];
      persistDbState(state);
      res.status(400).json({ error: 'Kode OTP sudah kedaluwarsa. Kirim ulang OTP.' });
      return;
    }
    if (record.code !== code) {
      res.status(401).json({ error: 'Kode OTP konfirmasi Admin tidak valid.' });
      return;
    }

    if (action === 'change_password') {
      if (!newPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'Passcode / password baru minimal 6 karakter.' });
        return;
      }
      dev.passcodeHash = hashSecretScrypt(newPassword);
      delete state.pendingOtps[otpKey];
      persistDbState(state);
      res.json({
        ok: true,
        message: 'Passcode Admin Developer berhasil diperbarui.',
        developer: { name: dev.name, email: dev.email, phone: dev.phone },
        dashboard: buildSubsDashboard(state),
      });
      return;
    }

    if (!newEmail || !newEmail.includes('@')) {
      res.status(400).json({ error: 'Email Admin Developer baru yang valid wajib diisi.' });
      return;
    }
    dev.email = newEmail;
    delete state.pendingOtps[otpKey];
    persistDbState(state);
    res.json({
      ok: true,
      message: `Email Admin Developer berhasil diperbarui menjadi ${newEmail}.`,
      developer: { name: dev.name, email: dev.email, phone: dev.phone },
      dashboard: buildSubsDashboard(state),
    });
  });

  app.post('/api/subs/demo-register', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email ?? 'demo-lokal@velo.sim').trim().toLowerCase();
    const name = String(req.body?.name ?? 'Owner Simulasi').trim();
    const businessName = String(req.body?.businessName ?? 'Kedai Simulasi Nusantara (Demo)').trim();
    const startedAt = String(req.body?.startedAt ?? new Date().toISOString());
    const expiresAt = String(
      req.body?.expiresAt ?? new Date(Date.now() + 14 * 86_400_000).toISOString(),
    );

    const { license } = await upsertDemoLicenseRecord(state, {
      ownerEmail: email,
      ownerName: name,
      businessName,
      startedAt,
      expiresAt,
    });

    persistDbState(state);
    res.json({ ok: true, license, dashboard: buildSubsDashboard(state) });
  });

  // =========================================================================
  // OTP TRIAL FLOW (VELO SUBS SENDS OTP AUTOMATICALLY TO REGISTERED EMAIL)
  // =========================================================================
  app.post('/api/trial/send-otp', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email || state.owner.email).trim().toLowerCase();
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Email terdaftar tidak valid.' });
      return;
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    state.pendingOtps[email] = {
      email,
      code,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };

    state.emailLogs.unshift({
      id: `eml-otp-${Date.now()}`,
      recipient: email,
      subject: `[Velo Subs OTP] Kode Verifikasi Trial 14 Hari: ${code}`,
      template: 'trial_welcome',
      licenseKey: `OTP-${code}`,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({
      ok: true,
      email,
      message: `Velo Subs telah mengirim OTP otomatis ke ${email}.`,
      sandboxOtpPreview: code,
    });
  });

  app.post('/api/trial/verify-otp', async (req, res) => {
    const state = await getDbState();
    const email = String(req.body?.email || state.owner.email).trim().toLowerCase();
    const code = String(req.body?.code ?? '').trim();

    const record = state.pendingOtps[email];
    if (!record) {
      res.status(400).json({ error: 'Belum ada OTP yang dikirim ke email ini.' });
      return;
    }
    if (Date.now() > Date.parse(record.expiresAt)) {
      res.status(400).json({ error: 'Kode OTP sudah kedaluwarsa. Kirim ulang OTP.' });
      return;
    }
    if (record.code !== code) {
      res.status(400).json({ error: 'Kode OTP salah. Periksa kembali email Anda.' });
      return;
    }

    delete state.pendingOtps[email];
    state.owner.otpVerifiedForTrial = true;

    const license = await issueLicenseRecord(state, {
      ownerId: state.owner.id,
      ownerName: state.owner.name,
      ownerEmail: email,
      planId: 'pro_bundle',
      isTrial: true,
      durationDays: TRIAL_DURATION_DAYS,
      template: 'trial_welcome',
      subject: `Verifikasi OTP Berhasil — Trial ${TRIAL_DURATION_DAYS} Hari Velo PRO Bundle Aktif`,
    });

    state.notifications.unshift({
      id: `not-${Date.now()}`,
      title: 'Trial 14 Hari Velo PRO Aktif',
      message: 'Modul Velo Flow, Velo HRIS, dan Velo ESS kini terbuka penuh.',
      targetNav: 'subscription',
      read: false,
      createdAt: new Date().toISOString(),
    });

    persistDbState(state);
    res.json({ ok: true, license, snapshot: buildHubSnapshot(state) });
  });

  // =========================================================================
  // VELO HUB ROUTES
  // =========================================================================
  app.get('/api/hub/state', async (_req, res) => {
    const state = await getDbState();
    res.json(buildHubSnapshot(state));
  });

  app.put('/api/hub/owner', async (req, res) => {
    const state = await getDbState();
    const { name, phone, businessName, loggedInWithGoogle, backupPath } = req.body ?? {};
    if (typeof name === 'string' && name.trim()) state.owner.name = name.trim();
    if (typeof phone === 'string' && phone.trim()) {
      if (normalizePhoneDigits(phone).length < 9) {
        res.status(400).json({ error: 'Nomor WhatsApp / HP Owner minimal 9 digit.' });
        return;
      }
      state.owner.phone = phone.trim();
    }
    if (typeof businessName === 'string' && businessName.trim()) {
      state.owner.businessName = businessName.trim();
    }
    if (typeof loggedInWithGoogle === 'boolean') {
      state.owner.loggedInWithGoogle = loggedInWithGoogle;
    }
    if (typeof backupPath === 'string' && backupPath.trim()) {
      state.owner.backupPath = backupPath.trim();
    }

    const cred = state.ownerCredentials[state.owner.email.toLowerCase()];
    if (cred) {
      cred.name = state.owner.name;
      cred.businessName = state.owner.businessName;
      if (state.owner.phone) cred.phone = state.owner.phone;
    }
    state.licenses.forEach((l) => {
      if (!l.isDemo && l.ownerEmail.toLowerCase() === state.owner.email.toLowerCase()) {
        l.ownerName = state.owner.name;
        l.businessName = state.owner.businessName;
      }
    });

    persistDbState(state);
    res.json(buildHubSnapshot(state));
  });

  app.put('/api/hub/payment-settings', async (req, res) => {
    const state = await getDbState();
    const body = req.body ?? {};
    state.storePayment = {
      activeMethod: body.activeMethod === 'midtrans_own' ? 'midtrans_own' : 'qris_static',
      midtransMerchantId: String(body.midtransMerchantId ?? state.storePayment.midtransMerchantId),
      midtransClientKey: String(body.midtransClientKey ?? state.storePayment.midtransClientKey),
      midtransServerKeyMasked: String(
        body.midtransServerKeyMasked ?? state.storePayment.midtransServerKeyMasked,
      ),
      midtransEnvironment:
        body.midtransEnvironment === 'production' ? 'production' : 'sandbox',
      qrisMerchantName: String(body.qrisMerchantName ?? state.storePayment.qrisMerchantName),
      qrisNmid: String(body.qrisNmid ?? state.storePayment.qrisNmid),
      qrisImageDataUrl:
        typeof body.qrisImageDataUrl === 'string'
          ? body.qrisImageDataUrl
          : state.storePayment.qrisImageDataUrl,
      updatedAt: new Date().toISOString(),
    };

    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Update Pembayaran Toko',
      target:
        state.storePayment.activeMethod === 'qris_static'
          ? `QRIS Statis (${state.storePayment.qrisMerchantName})`
          : `Midtrans Merchant (${state.storePayment.midtransMerchantId})`,
      unitName: 'Owner Control Center',
    });
    if (audit) state.auditLogs.unshift(audit);

    persistDbState(state);
    res.json(buildHubSnapshot(state));
  });

  app.post('/api/hub/notifications/read', async (req, res) => {
    const state = await getDbState();
    const { id, markAll } = req.body ?? {};
    if (markAll) {
      state.notifications.forEach((n) => {
        n.read = true;
      });
    } else if (typeof id === 'string') {
      const target = state.notifications.find((n) => n.id === id);
      if (target) target.read = true;
    }
    persistDbState(state);
    res.json(buildHubSnapshot(state));
  });

  app.post('/api/hub/branches', async (req, res) => {
    const state = await getDbState();
    const { name, type, category, address } = req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Nama cabang/gudang wajib diisi.' });
      return;
    }
    const newBranch = {
      id: `unit-${Date.now().toString().slice(-5)}`,
      name: name.trim(),
      type: type === 'warehouse' ? ('warehouse' as const) : ('branch' as const),
      category:
        category === 'retail' || category === 'bengkel' ? category : ('fnb' as const),
      address: typeof address === 'string' && address.trim() ? address.trim() : 'Indonesia',
      activeDevices: 1,
      syncStatus: 'online' as const,
      lastSyncAt: new Date().toISOString(),
    };
    state.branches.unshift(newBranch);
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: `Menambah ${newBranch.type === 'warehouse' ? 'Gudang' : 'Cabang'} Baru`,
      target: `${newBranch.name} (${newBranch.category.toUpperCase()})`,
      unitName: newBranch.name,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    res.status(201).json(buildHubSnapshot(state));
  });

  app.put('/api/hub/branches/:id', async (req, res) => {
    const state = await getDbState();
    const branch = state.branches.find((b) => b.id === req.params.id);
    if (!branch) {
      res.status(404).json({ error: 'Unit cabang/gudang tidak ditemukan.' });
      return;
    }
    const { name, type, category, address } = req.body ?? {};
    if (typeof name === 'string' && name.trim()) {
      branch.name = name.trim();
      for (const acc of state.accounts) {
        if (acc.assignedUnitId === branch.id) {
          acc.assignedUnitName = branch.name;
        }
      }
    }
    if (type === 'branch' || type === 'warehouse') {
      branch.type = type;
    }
    if (category === 'fnb' || category === 'retail' || category === 'bengkel') {
      branch.category = category;
    }
    if (typeof address === 'string' && address.trim()) {
      branch.address = address.trim();
    }
    branch.lastSyncAt = new Date().toISOString();

    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Mengubah Unit Cabang/Gudang',
      target: `${branch.name} (${branch.category.toUpperCase()})`,
      unitName: branch.name,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    res.json(buildHubSnapshot(state));
  });

  app.delete('/api/hub/branches/:id', async (req, res) => {
    const state = await getDbState();
    const idx = state.branches.findIndex((b) => b.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Unit tidak ditemukan.' });
      return;
    }
    const [removed] = state.branches.splice(idx, 1);
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Menghapus Unit Cabang/Gudang',
      target: removed.name,
      unitName: removed.name,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    res.json(buildHubSnapshot(state));
  });

  function validateEmployeeRoleForActivePlan(
    state: VeloDatabaseState,
    rawRole: unknown,
  ):
    | { ok: true; role: UserRole; appModule: VeloModuleId }
    | { ok: false; status: number; error: string } {
    const roleStr = String(rawRole ?? '').trim() as UserRole;
    if (!VALID_EMPLOYEE_ROLES.includes(roleStr)) {
      return { ok: false, status: 400, error: 'Role karyawan tidak valid.' };
    }
    const mod = getModuleForRole(roleStr);
    if (mod === 'hub') {
      return {
        ok: false,
        status: 400,
        error: 'Role owner tidak dapat dibuat sebagai akun karyawan.',
      };
    }
    const ownerLic = buildHubSnapshot(state).license;
    if (!isRoleAllowedForLicense(ownerLic, roleStr, state.pricingPlans)) {
      const plan = getPlanById(getEffectivePlanId(ownerLic), state.pricingPlans);
      const appName = VELO_APP_INFO[mod]?.name ?? mod.toUpperCase();
      return {
        ok: false,
        status: 403,
        error: `Paket aktif Anda (${plan.name}) tidak mencakup ${appName}. Upgrade paket di Velo Subs untuk menambah atau mengaktifkan role ${roleStr}.`,
      };
    }
    return { ok: true, role: roleStr, appModule: mod };
  }

  app.post('/api/hub/sync-firebase-account', async (req, res) => {
    const acc = req.body as Record<string, unknown> | undefined;
    if (!acc || !acc.username || !acc.email) {
      res.status(400).json({ ok: false, error: 'Invalid account payload' });
      return;
    }
    const result = await syncHubAccountToFirebase({
      id: String(acc.id || `acc-${Date.now()}`),
      username: String(acc.username),
      fullName: String(acc.fullName || acc.username),
      email: String(acc.email),
      role: (acc.role as UserRole) || 'pos_kasir',
      appModule: (acc.appModule as VeloModuleId) || 'pos',
      assignedUnitId: String(acc.assignedUnitId || 'unit-kemang'),
      assignedUnitName: String(acc.assignedUnitName || 'Cabang Kemang'),
      active: acc.active !== false,
      pinCode: String(acc.pinCode || '1234'),
      lastActiveAt: new Date().toISOString(),
    });
    res.json({ ok: result.synced, uid: result.uid, reason: result.reason });
  });

  app.post('/api/hub/accounts', async (req, res) => {
    const state = await getDbState();
    const { username, fullName, email, role, assignedUnitId, pinCode } = req.body ?? {};
    if (!username || !fullName || !role) {
      res.status(400).json({ error: 'Username, nama lengkap, dan role wajib diisi.' });
      return;
    }
    const roleCheck = validateEmployeeRoleForActivePlan(state, role);
    if (!roleCheck.ok) {
      res.status(roleCheck.status).json({ error: roleCheck.error });
      return;
    }
    const unit =
      state.branches.find((b) => b.id === assignedUnitId) ?? state.branches[0];
    const newAccount = {
      id: `acc-${Date.now().toString().slice(-5)}`,
      username: String(username).trim().toLowerCase().replace(/\s+/g, '_'),
      fullName: String(fullName).trim(),
      email: typeof email === 'string' && email.trim() ? email.trim() : `${username}@kopinusantara.id`,
      role: roleCheck.role,
      appModule: roleCheck.appModule,
      assignedUnitId: unit?.id ?? 'unit-kemang',
      assignedUnitName: unit?.name ?? 'Cabang Kemang',
      active: true,
      pinCode: typeof pinCode === 'string' && pinCode.trim() ? pinCode.trim() : '1234',
      lastActiveAt: new Date().toISOString(),
    };
    state.accounts.unshift(newAccount);
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Provisioning Akun Karyawan',
      target: `${newAccount.username} (${newAccount.role})`,
      unitName: newAccount.assignedUnitName,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    void syncHubAccountToFirebase(newAccount);
    res.status(201).json(buildHubSnapshot(state));
  });

  app.patch('/api/hub/accounts/:id', async (req, res) => {
    const state = await getDbState();
    const account = state.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    const { active, fullName, username, email, role, assignedUnitId, pinCode } = req.body ?? {};
    const targetRole = typeof role === 'string' ? role : account.role;
    if (typeof role === 'string' || active === true) {
      const roleCheck = validateEmployeeRoleForActivePlan(state, targetRole);
      if (!roleCheck.ok) {
        res.status(roleCheck.status).json({ error: roleCheck.error });
        return;
      }
      if (typeof role === 'string') {
        account.role = roleCheck.role;
        account.appModule = roleCheck.appModule;
      }
    }
    if (typeof active === 'boolean') account.active = active;
    if (typeof fullName === 'string' && fullName.trim()) account.fullName = fullName.trim();
    if (typeof username === 'string' && username.trim()) {
      account.username = username.trim().toLowerCase().replace(/\s+/g, '_');
    }
    if (typeof email === 'string' && email.trim()) account.email = email.trim();
    if (typeof pinCode === 'string' && pinCode.trim()) account.pinCode = pinCode.trim();
    if (typeof assignedUnitId === 'string') {
      const unit = state.branches.find((b) => b.id === assignedUnitId);
      if (unit) {
        account.assignedUnitId = unit.id;
        account.assignedUnitName = unit.name;
      }
    }
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: account.active ? 'Update Akun Karyawan' : 'Nonaktifkan Akun',
      target: `${account.username} (${account.role})`,
      unitName: account.assignedUnitName,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    void syncHubAccountToFirebase(account);
    res.json(buildHubSnapshot(state));
  });

  app.put('/api/hub/accounts/:id', async (req, res) => {
    const state = await getDbState();
    const account = state.accounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    const { active, fullName, username, email, role, assignedUnitId, pinCode } = req.body ?? {};
    const targetRole = typeof role === 'string' ? role : account.role;
    if (typeof role === 'string' || active === true) {
      const roleCheck = validateEmployeeRoleForActivePlan(state, targetRole);
      if (!roleCheck.ok) {
        res.status(roleCheck.status).json({ error: roleCheck.error });
        return;
      }
      if (typeof role === 'string') {
        account.role = roleCheck.role;
        account.appModule = roleCheck.appModule;
      }
    }
    if (typeof active === 'boolean') account.active = active;
    if (typeof fullName === 'string' && fullName.trim()) account.fullName = fullName.trim();
    if (typeof username === 'string' && username.trim()) {
      account.username = username.trim().toLowerCase().replace(/\s+/g, '_');
    }
    if (typeof email === 'string' && email.trim()) account.email = email.trim();
    if (typeof pinCode === 'string' && pinCode.trim()) account.pinCode = pinCode.trim();
    if (typeof assignedUnitId === 'string') {
      const unit = state.branches.find((b) => b.id === assignedUnitId);
      if (unit) {
        account.assignedUnitId = unit.id;
        account.assignedUnitName = unit.name;
      }
    }
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Mengubah Data Akun Karyawan',
      target: `${account.username} (${account.role})`,
      unitName: account.assignedUnitName,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    void syncHubAccountToFirebase(account);
    res.json(buildHubSnapshot(state));
  });

  app.delete('/api/hub/accounts/:id', async (req, res) => {
    const state = await getDbState();
    const idx = state.accounts.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    const [removed] = state.accounts.splice(idx, 1);
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Menghapus Akun Karyawan',
      target: `${removed.username} (${removed.role})`,
      unitName: removed.assignedUnitName,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    void syncHubAccountToFirebase({ ...removed, active: false });
    res.json(buildHubSnapshot(state));
  });

  app.post('/api/hub/approvals/bulk-decision', async (req, res) => {
    const state = await getDbState();
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : [];
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    if (ids.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu item approval.' });
      return;
    }

    let updated = 0;
    for (const item of state.approvals) {
      if (ids.includes(item.id)) {
        item.status = decision;
        updated += 1;
      }
    }

    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action:
        decision === 'approved'
          ? `Bulk Approve (${updated} batch)`
          : `Bulk Reject (${updated} batch)`,
      target: ids.join(', '),
      unitName: 'Owner Control Center',
    });
    if (audit) state.auditLogs.unshift(audit);

    persistDbState(state);
    res.json(buildHubSnapshot(state));
  });

  app.post('/api/hub/approvals/:id/decision', async (req, res) => {
    const state = await getDbState();
    const item = state.approvals.find((a) => a.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Item approval tidak ditemukan.' });
      return;
    }
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    item.status = decision;
    if (typeof req.body?.notes === 'string' && req.body.notes.trim()) {
      item.notes = req.body.notes.trim();
    }
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: decision === 'approved' ? 'Menyetujui Batch Approval' : 'Menolak Batch Approval',
      target: `${item.title} (${item.unitName})`,
      unitName: item.unitName,
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    res.json(buildHubSnapshot(state));
  });

  app.post('/api/hub/backup', async (_req, res) => {
    const state = await getDbState();
    const stamp = new Date().toISOString().slice(0, 10);
    state.owner.lastBackupAt = new Date().toISOString();
    state.owner.backupPath = `Documents\\VeloBackups\\velo-hub-${stamp}.json`;
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: state.owner.name,
      role: 'owner',
      action: 'Backup Lokal PC',
      target: state.owner.backupPath,
      unitName: 'Owner Control Center',
    });
    if (audit) state.auditLogs.unshift(audit);
    persistDbState(state);
    res.json({
      snapshot: buildHubSnapshot(state),
      backupBundle: {
        exportedAt: state.owner.lastBackupAt,
        backupPath: state.owner.backupPath,
        owner: state.owner,
        storePayment: state.storePayment,
        branches: state.branches,
        accounts: state.accounts,
        approvals: state.approvals,
      },
    });
  });

  // =========================================================================
  // WORKER ENDPOINTS (/api/trial, /api/midtrans, /api/sync, /api/subs)
  // =========================================================================
  app.post('/api/trial/request', async (req, res) => {
    const state = await getDbState();
    const ownerEmail =
      typeof req.body?.ownerEmail === 'string' && req.body.ownerEmail.trim()
        ? req.body.ownerEmail.trim()
        : state.owner.email;
    const ownerName =
      typeof req.body?.ownerName === 'string' && req.body.ownerName.trim()
        ? req.body.ownerName.trim()
        : state.owner.name;
    const planId: PlanId = (req.body?.planId as PlanId) || 'pro_bundle';
    const businessName =
      typeof req.body?.businessName === 'string' && req.body.businessName.trim()
        ? req.body.businessName.trim()
        : state.owner.businessName;

    state.owner.otpVerifiedForTrial = true;
    const license = await issueLicenseRecord(state, {
      ownerId: state.owner.id,
      ownerName,
      ownerEmail,
      businessName,
      planId,
      isTrial: true,
      durationDays: TRIAL_DURATION_DAYS,
      template: 'trial_welcome',
      subject: `Aktivasi Trial ${TRIAL_DURATION_DAYS} Hari ${getPlanById(planId, state.pricingPlans).name}`,
    });
    persistDbState(state);
    res.json({ ok: true, license, snapshot: buildHubSnapshot(state) });
  });

  app.post('/api/midtrans/checkout', async (req, res) => {
    const state = await getDbState();
    const subsPay = state.subsPayment ?? createDefaultSubsPaymentConfig();
    const planId = String(req.body?.planId || 'pro_bundle') as PlanId;
    const billingCycle: 'monthly' | 'annual' =
      req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';
    const plan = getPlanById(planId, state.pricingPlans);
    const grossAmount = billingCycle === 'annual' ? plan.annualPriceIdr : plan.monthlyPriceIdr;
    const orderId = `VELO-ORD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    const isProd = subsPay.midtransEnvironment === 'production';
    const snapHost = isProd ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com';
    const envPrefix = isProd ? 'snap-prod' : 'snap-sandbox';
    let snapToken = `${envPrefix}-${orderId.slice(-6)}`;
    let redirectUrl = `${snapHost}/snap/v2/vtweb/${snapToken}`;

    const configuredServerKey =
      subsPay.midtransServerKeyMasked && !subsPay.midtransServerKeyMasked.includes('••')
        ? subsPay.midtransServerKeyMasked
        : MIDTRANS_SERVER_KEY;

    if (subsPay.activeMethod === 'midtrans_own' && configuredServerKey) {
      try {
        const auth = Buffer.from(`${configuredServerKey}:`).toString('base64');
        const midtransRes = await fetch(`${snapHost}/snap/v1/transactions`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Basic ${auth}`,
          },
          body: JSON.stringify({
            transaction_details: { order_id: orderId, gross_amount: grossAmount },
            customer_details: {
              first_name: state.owner.name,
              email: state.owner.email,
            },
            item_details: [
              {
                id: plan.id,
                price: grossAmount,
                quantity: 1,
                name: `${plan.name} (${billingCycle})`,
              },
            ],
          }),
        });
        if (midtransRes.ok) {
          const data = (await midtransRes.json()) as { token?: string; redirect_url?: string };
          if (data.token) snapToken = data.token;
          if (data.redirect_url) redirectUrl = data.redirect_url;
        }
      } catch {
        // Fallback to simulated token
      }
    }

    const orderRecord = {
      orderId,
      ownerId: state.owner.id,
      ownerEmail: state.owner.email,
      ownerName: state.owner.name,
      planId,
      billingCycle,
      grossAmount,
      status: 'pending' as const,
      snapToken,
      redirectUrl,
      createdAt: new Date().toISOString(),
    };
    state.orders.unshift(orderRecord);
    persistDbState(state);

    res.json({
      orderId,
      snapToken,
      redirectUrl,
      paymentMethod: subsPay.activeMethod,
      environment: subsPay.midtransEnvironment,
      order: orderRecord,
    });
  });

  app.get('/api/midtrans/status', async (req, res) => {
    const state = await getDbState();
    const subsPay = state.subsPayment ?? createDefaultSubsPaymentConfig();
    const orderId = String(req.query.orderId ?? '');
    const order = state.orders.find((o) => o.orderId === orderId);
    if (!order) {
      res.status(404).json({ error: 'Order tidak ditemukan.' });
      return;
    }

    const configuredServerKey =
      subsPay.midtransServerKeyMasked && !subsPay.midtransServerKeyMasked.includes('••')
        ? subsPay.midtransServerKeyMasked
        : MIDTRANS_SERVER_KEY;
    const apiHost =
      subsPay.midtransEnvironment === 'production'
        ? 'https://api.midtrans.com'
        : 'https://api.sandbox.midtrans.com';

    const shouldSimulateSettle = req.query.simulate === 'settlement';
    if (shouldSimulateSettle && order.status !== 'settlement') {
      order.status = 'settlement';
      order.settledAt = new Date().toISOString();
    } else if (configuredServerKey && order.status === 'pending') {
      try {
        const auth = Buffer.from(`${configuredServerKey}:`).toString('base64');
        const statusRes = await fetch(
          `${apiHost}/v2/${encodeURIComponent(orderId)}/status`,
          { headers: { Authorization: `Basic ${auth}` } },
        );
        if (statusRes.ok) {
          const body = (await statusRes.json()) as { transaction_status?: string };
          if (body.transaction_status === 'settlement' || body.transaction_status === 'capture') {
            order.status = 'settlement';
            order.settledAt = new Date().toISOString();
          }
        }
      } catch {
        // Keep status
      }
    }

    let issuedLicense = null;
    if (order.status === 'settlement') {
      const durationDays = order.billingCycle === 'annual' ? 365 : 30;
      issuedLicense = await issueLicenseRecord(state, {
        ownerId: order.ownerId,
        ownerName: order.ownerName,
        ownerEmail: order.ownerEmail,
        planId: order.planId,
        isTrial: false,
        durationDays,
        template: 'paid_license',
        subject: `Lisensi ${order.billingCycle === 'annual' ? 'Tahunan' : 'Bulanan'} ${getPlanById(order.planId, state.pricingPlans).name} Aktif`,
      });
    }

    persistDbState(state);
    res.json({
      order,
      license: issuedLicense,
      snapshot: buildHubSnapshot(state),
    });
  });

  app.post('/api/midtrans/webhook', async (req, res) => {
    const state = await getDbState();
    const { order_id, status_code, gross_amount, signature_key, transaction_status } = req.body ?? {};
    if (MIDTRANS_SERVER_KEY && signature_key) {
      const expected = crypto
        .createHash('sha512')
        .update(`${order_id}${status_code}${gross_amount}${MIDTRANS_SERVER_KEY}`)
        .digest('hex');
      if (expected !== signature_key) {
        res.status(403).json({ error: 'Signature Midtrans tidak valid.' });
        return;
      }
    }

    const order = state.orders.find((o) => o.orderId === order_id);
    if (!order) {
      res.status(404).json({ error: 'Order tidak ditemukan.' });
      return;
    }

    if (transaction_status === 'settlement' || transaction_status === 'capture') {
      order.status = 'settlement';
      order.settledAt = new Date().toISOString();
      const durationDays = order.billingCycle === 'annual' ? 365 : 30;
      await issueLicenseRecord(state, {
        ownerId: order.ownerId,
        ownerName: order.ownerName,
        ownerEmail: order.ownerEmail,
        planId: order.planId,
        isTrial: false,
        durationDays,
        template: 'paid_license',
        subject: `Lisensi ${getPlanById(order.planId, state.pricingPlans).name} Aktif`,
      });
      persistDbState(state);
    }

    res.json({ ok: true });
  });

  app.get('/api/system/integrations', async (_req, res) => {
    const firebase = getFirebaseBridgeStatus();
    const midtransConfigured = Boolean(MIDTRANS_SERVER_KEY && !MIDTRANS_SERVER_KEY.includes('••'));
    res.json({
      ok: true,
      midtrans: {
        configured: midtransConfigured,
        environment: process.env.MIDTRANS_IS_PRODUCTION === 'true' ? 'production' : 'sandbox',
      },
      firebase,
      cloudflareWorker: {
        configuredUrl: process.env.VITE_CLOUDFLARE_WORKER_URL || null,
      },
    });
  });

  app.get('/api/modules/state', async (_req, res) => {
    const state = await getDbState();
    res.json({ ok: true, moduleOps: state.moduleOps });
  });

  app.post('/api/sync/op', async (req, res) => {
    const state = await getDbState();
    const op = req.body as OfflineSyncOp;
    if (!op || !op.opId || !op.module || !op.action) {
      res.status(400).json({ ok: false, error: 'Payload op tidak valid.' });
      return;
    }

    const result = applySyncOpToState(state, op);
    persistDbState(state);
    const firestoreSync = result.duplicate
      ? { synced: false, reason: 'duplicate_skipped' }
      : await syncOpToFirestore(op, state.moduleOps);

    res.json({
      ok: true,
      duplicate: result.duplicate,
      firestoreSynced: firestoreSync.synced,
      snapshot: buildHubSnapshot(state),
      moduleOps: state.moduleOps,
    });
  });

  // =========================================================================
  // VELO SUBS DASHBOARD, PAYMENT SETTINGS & BUNDLE PLANS CRUD
  // =========================================================================
  app.get('/api/subs/dashboard', async (_req, res) => {
    const state = await getDbState();
    res.json(buildSubsDashboard(state));
  });

  app.put('/api/subs/payment-settings', async (req, res) => {
    const state = await getDbState();
    const curr = state.subsPayment ?? createDefaultSubsPaymentConfig();
    const body = req.body ?? {};
    state.subsPayment = {
      activeMethod: body.activeMethod === 'qris_static' ? 'qris_static' : 'midtrans_own',
      midtransMerchantId: String(body.midtransMerchantId ?? curr.midtransMerchantId),
      midtransClientKey: String(body.midtransClientKey ?? curr.midtransClientKey),
      midtransServerKeyMasked: String(
        body.midtransServerKeyMasked ?? curr.midtransServerKeyMasked,
      ),
      midtransEnvironment:
        body.midtransEnvironment === 'production' ? 'production' : 'sandbox',
      qrisMerchantName: String(body.qrisMerchantName ?? curr.qrisMerchantName),
      qrisNmid: String(body.qrisNmid ?? curr.qrisNmid),
      qrisImageDataUrl:
        typeof body.qrisImageDataUrl === 'string'
          ? body.qrisImageDataUrl
          : curr.qrisImageDataUrl,
      updatedAt: new Date().toISOString(),
    };

    const audit = createAuditLogEntry({
      module: 'hub',
      actor: 'Developer Admin (Velo Subs)',
      role: 'owner',
      action: 'Update Gateway Pembayaran Velo Subs',
      target:
        state.subsPayment.activeMethod === 'qris_static'
          ? `QRIS Statis (${state.subsPayment.qrisMerchantName})`
          : `Midtrans ${state.subsPayment.midtransEnvironment.toUpperCase()} (${state.subsPayment.midtransMerchantId})`,
      unitName: 'Velo Subs Console',
    });
    if (audit) state.auditLogs.unshift(audit);

    persistDbState(state);
    res.json(buildSubsDashboard(state));
  });

  app.post('/api/subs/plans', async (req, res) => {
    const state = await getDbState();
    const { id, name, tagline, modules, monthlyPriceIdr, annualPriceIdr, policy, features } =
      req.body ?? {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Nama paket wajib diisi.' });
      return;
    }
    const cleanId =
      (typeof id === 'string' && id.trim()
        ? id.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')
        : `bundle_${Date.now().toString().slice(-4)}`) as PlanId;

    const newPlan: PricingPlan = {
      id: cleanId,
      name: name.trim(),
      tagline: typeof tagline === 'string' && tagline.trim() ? tagline.trim() : 'Paket bundle kustom Velo',
      modules:
        Array.isArray(modules) && modules.length > 0
          ? (modules as VeloModuleId[])
          : ['pos'],
      monthlyPriceIdr: Math.max(0, Number(monthlyPriceIdr) || 0),
      annualPriceIdr: Math.max(0, Number(annualPriceIdr) || 0),
      policy: typeof policy === 'string' && policy.trim() ? policy.trim() : 'Paket langganan fleksibel',
      features: Array.isArray(features) && features.length > 0 ? features : ['Velo POS + Sinkronisasi Cloud'],
    };

    state.pricingPlans.push(newPlan);
    persistDbState(state);
    res.status(201).json(buildSubsDashboard(state));
  });

  app.put('/api/subs/plans/:id', async (req, res) => {
    const state = await getDbState();
    const plan = state.pricingPlans.find((p) => p.id === req.params.id);
    if (!plan) {
      res.status(404).json({ error: 'Paket tidak ditemukan.' });
      return;
    }
    const { name, tagline, modules, monthlyPriceIdr, annualPriceIdr, policy, features } =
      req.body ?? {};
    if (typeof name === 'string' && name.trim()) plan.name = name.trim();
    if (typeof tagline === 'string') plan.tagline = tagline.trim();
    if (Array.isArray(modules) && modules.length > 0) plan.modules = modules as VeloModuleId[];
    if (monthlyPriceIdr !== undefined) plan.monthlyPriceIdr = Math.max(0, Number(monthlyPriceIdr) || 0);
    if (annualPriceIdr !== undefined) plan.annualPriceIdr = Math.max(0, Number(annualPriceIdr) || 0);
    if (typeof policy === 'string') plan.policy = policy.trim();
    if (Array.isArray(features)) plan.features = features;

    persistDbState(state);
    res.json(buildSubsDashboard(state));
  });

  app.delete('/api/subs/plans/:id', async (req, res) => {
    const state = await getDbState();
    if (req.params.id === 'basic') {
      res.status(400).json({ error: 'Paket BASIC bawaan tidak dapat dihapus.' });
      return;
    }
    const idx = state.pricingPlans.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Paket tidak ditemukan.' });
      return;
    }
    state.pricingPlans.splice(idx, 1);
    persistDbState(state);
    res.json(buildSubsDashboard(state));
  });

  app.post('/api/subs/action', async (req, res) => {
    const state = await getDbState();
    const {
      action,
      licenseKey,
      ownerEmail,
      ownerName,
      businessName,
      planId,
      durationDays,
      isTrial,
    } = (req.body ?? {}) as {
      action: SubsActionType;
      licenseKey?: string;
      ownerEmail?: string;
      ownerName?: string;
      businessName?: string;
      planId?: PlanId;
      durationDays?: number;
      isTrial?: boolean;
    };

    if (action === 'issue_manual') {
      if (!ownerEmail || !ownerEmail.trim()) {
        res.status(400).json({ error: 'Email owner wajib diisi.' });
        return;
      }
      const targetPlan: PlanId = planId || 'pro_bundle';
      const days = Number(durationDays) > 0 ? Number(durationDays) : isTrial ? 14 : 30;
      await issueLicenseRecord(state, {
        ownerId: `owner-${Date.now().toString().slice(-4)}`,
        ownerName: ownerName?.trim() || ownerEmail.split('@')[0],
        ownerEmail: ownerEmail.trim(),
        businessName: businessName?.trim(),
        planId: targetPlan,
        isTrial: Boolean(isTrial),
        durationDays: days,
        template: isTrial ? 'trial_welcome' : 'paid_license',
        subject: `Penerbitan Manual ${getPlanById(targetPlan, state.pricingPlans).name} (${days} Hari)`,
      });
      persistDbState(state);
      res.json(buildSubsDashboard(state));
      return;
    }

    const license = state.licenses.find((l) => l.licenseKey === licenseKey);
    if (!license) {
      res.status(404).json({ error: 'Lisensi tidak ditemukan.' });
      return;
    }

    if (action === 'revoke') {
      license.revoked = true;
      state.emailLogs.unshift({
        id: `eml-${Date.now()}`,
        recipient: license.ownerEmail,
        subject: `Pemberitahuan Nonaktif Lisensi ${license.licenseKey}`,
        template: 'license_revoked',
        licenseKey: license.licenseKey,
        status: 'sent',
        sentAt: new Date().toISOString(),
      });
    } else if (action === 'restore') {
      license.revoked = false;
      state.emailLogs.unshift({
        id: `eml-${Date.now()}`,
        recipient: license.ownerEmail,
        subject: `Pemulihan Lisensi ${license.licenseKey} Aktif Kembali`,
        template: 'paid_license',
        licenseKey: license.licenseKey,
        status: 'sent',
        sentAt: new Date().toISOString(),
      });
    } else if (action === 'extend_7d') {
      const baseMs = Math.max(Date.now(), Date.parse(license.expiresAt) || Date.now());
      license.expiresAt = new Date(baseMs + 7 * 86400_000).toISOString();
      license.revoked = false;
      state.emailLogs.unshift({
        id: `eml-${Date.now()}`,
        recipient: license.ownerEmail,
        subject: `Perpanjangan +7 Hari Lisensi ${license.licenseKey}`,
        template: 'license_extended',
        licenseKey: license.licenseKey,
        status: 'sent',
        sentAt: new Date().toISOString(),
      });
    } else if (action === 'resend_email') {
      state.emailLogs.unshift({
        id: `eml-${Date.now()}`,
        recipient: license.ownerEmail,
        subject: `[Kirim Ulang] Detail Lisensi ${license.licenseKey}`,
        template: license.isTrial ? 'trial_welcome' : 'paid_license',
        licenseKey: license.licenseKey,
        status: 'sent',
        sentAt: new Date().toISOString(),
      });
    }

    persistDbState(state);
    res.json(buildSubsDashboard(state));
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API Velo tidak ditemukan.' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Terjadi kesalahan internal pada server Velo.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Velo Ecosystem server listening on http://localhost:${PORT}`);
  });
}

startServer();
