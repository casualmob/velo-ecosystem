import {
  getModuleForRole,
  isRoleAllowedForLicense,
  VALID_EMPLOYEE_ROLES,
  VELO_PRICING_PLANS,
} from '../../packages/shared/src/pricing';
import { createAuditLogEntry } from '../../packages/shared/src/syncQueue';
import type {
  ApprovalBatchItem,
  BranchUnitRecord,
  HubStateSnapshot,
  PlanId,
  UserAccountRecord,
  UserRole,
  WarehouseCategory,
} from '../../packages/shared/src/types';

export const DEMO_DURATION_DAYS = 14;
export const DEMO_DURATION_MS = DEMO_DURATION_DAYS * 86_400_000;

const QUOTA_STORAGE_KEY = 'velo_demo_quota_map_v1';
const SNAPSHOTS_STORAGE_KEY = 'velo_demo_snapshots_v1';
const ACTIVE_USER_KEY = 'velo_active_demo_user_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DemoQuotaRecord {
  userKey: string;
  startedAt: string;
  expiresAt: string;
}

export interface DemoQuotaStatus {
  userKey: string;
  hasStarted: boolean;
  expired: boolean;
  daysRemaining: number;
  startedAt?: string;
  expiresAt?: string;
}

export function normalizeDemoUserKey(raw?: string): string {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  if (!cleaned) return 'demo-lokal@velo.sim';
  return cleaned;
}

function readJsonMap<T>(storage: StorageLike, key: string): Record<string, T> {
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(storage: StorageLike, key: string, map: Record<string, T>): void {
  try {
    storage.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function computeDemoDaysRemaining(expiresAtIso: string, nowMs = Date.now()): number {
  const diff = Date.parse(expiresAtIso) - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return 0;
  return Math.max(1, Math.min(DEMO_DURATION_DAYS, Math.ceil(diff / 86_400_000)));
}

export function getDemoQuotaStatus(
  storage: StorageLike,
  rawUserKey?: string,
  nowMs = Date.now(),
): DemoQuotaStatus {
  const userKey = normalizeDemoUserKey(rawUserKey);
  const quotas = readJsonMap<DemoQuotaRecord>(storage, QUOTA_STORAGE_KEY);
  const record = quotas[userKey];
  if (!record) {
    return {
      userKey,
      hasStarted: false,
      expired: false,
      daysRemaining: DEMO_DURATION_DAYS,
    };
  }
  const expiresMs = Date.parse(record.expiresAt);
  const expired = !Number.isFinite(expiresMs) || nowMs >= expiresMs;
  return {
    userKey,
    hasStarted: true,
    expired,
    daysRemaining: expired ? 0 : computeDemoDaysRemaining(record.expiresAt, nowMs),
    startedAt: record.startedAt,
    expiresAt: record.expiresAt,
  };
}

export function createDemoSimulationSnapshot(
  userKey: string,
  startedAt: string,
  expiresAt: string,
  daysRemaining: number,
  displayName?: string,
): HubStateSnapshot {
  const isoNow = new Date(Date.parse(startedAt) || Date.now()).toISOString();
  const safeName =
    displayName?.trim() ||
    (userKey.includes('@') && !userKey.startsWith('demo-lokal@')
      ? userKey.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
      : 'Owner Simulasi');

  return {
    owner: {
      id: `demo-${userKey.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'local'}`,
      name: safeName,
      email: userKey,
      businessName: 'Kedai Simulasi Nusantara (Demo)',
      loggedInWithGoogle: true,
      otpVerifiedForTrial: true,
      backupPath: 'BrowserLocalStorage\\velo-demo-simulasi.json',
      lastBackupAt: isoNow,
    },
    license: {
      licenseKey: 'VELO-DEMO-LOKAL-14D',
      ownerId: `demo-${userKey}`,
      ownerName: safeName,
      ownerEmail: userKey,
      businessName: 'Kedai Simulasi Nusantara (Demo)',
      isNewUser: true,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: true,
      issuedAt: startedAt,
      expiresAt,
      revoked: false,
      signature: 'LOCAL-DEMO-SIMULATION-14D',
    },
    pricingPlans: VELO_PRICING_PLANS,
    storePayment: {
      activeMethod: 'qris_static',
      midtransMerchantId: 'DEMO-M1001',
      midtransClientKey: 'SB-Mid-client-DemoLokal',
      midtransServerKeyMasked: 'SB-Mid-server-••••••••demo',
      midtransEnvironment: 'sandbox',
      qrisMerchantName: 'Kedai Simulasi Nusantara',
      qrisNmid: 'ID2026990011223',
      qrisImageDataUrl: '',
      updatedAt: isoNow,
    },
    subsPayment: {
      activeMethod: 'midtrans_own',
      midtransMerchantId: 'G990128300',
      midtransClientKey: 'SB-Mid-client-VeloSubsWorker',
      midtransEnvironment: 'sandbox',
      qrisMerchantName: 'PT Velo Digital Indonesia',
      qrisNmid: 'ID2026009182736',
      qrisImageDataUrl: '',
      updatedAt: isoNow,
    },
    notifications: [
      {
        id: 'demo-not-1',
        title: 'Mode Akun Demo Lokal Aktif',
        message: `Semua modul terbuka selama ${daysRemaining} hari. Data di bawah adalah data simulasi lokal yang bisa diedit.`,
        targetNav: 'dashboard',
        read: false,
        createdAt: isoNow,
      },
      {
        id: 'demo-not-2',
        title: 'Simulasi Approval Restock',
        message: '1 batch simulasi menunggu persetujuan di Gudang Simulasi.',
        targetNav: 'approvals',
        targetItemId: 'demo-app-1',
        read: false,
        createdAt: isoNow,
      },
    ],
    branches: [
      {
        id: 'demo-unit-1',
        name: 'Outlet Simulasi Utama',
        type: 'branch',
        category: 'fnb',
        address: 'Jl. Simulasi Bisnis No. 10, Jakarta',
        activeDevices: 2,
        syncStatus: 'online',
        lastSyncAt: isoNow,
      },
      {
        id: 'demo-unit-2',
        name: 'Gudang Simulasi Bahan',
        type: 'warehouse',
        category: 'fnb',
        address: 'Kawasan Simulasi Blok B2',
        activeDevices: 1,
        syncStatus: 'online',
        lastSyncAt: isoNow,
      },
      {
        id: 'demo-unit-3',
        name: 'Outlet Retail Simulasi',
        type: 'branch',
        category: 'retail',
        address: 'Jl. Niaga Simulasi No. 45, Bandung',
        activeDevices: 2,
        syncStatus: 'online',
        lastSyncAt: isoNow,
      },
    ],
    accounts: [
      {
        id: 'demo-acc-1',
        username: 'kasir_demo1',
        fullName: 'Rani Simulasi',
        email: 'rani.demo@simulasi.local',
        role: 'pos_kasir',
        appModule: 'pos',
        assignedUnitId: 'demo-unit-1',
        assignedUnitName: 'Outlet Simulasi Utama',
        active: true,
        pinCode: '1234',
        lastActiveAt: isoNow,
      },
      {
        id: 'demo-acc-2',
        username: 'gudang_demo',
        fullName: 'Bima Simulasi',
        email: 'bima.demo@simulasi.local',
        role: 'flow_pengawas',
        appModule: 'flow',
        assignedUnitId: 'demo-unit-2',
        assignedUnitName: 'Gudang Simulasi Bahan',
        active: true,
        pinCode: '2345',
        lastActiveAt: isoNow,
      },
      {
        id: 'demo-acc-3',
        username: 'hris_demo',
        fullName: 'Citra Simulasi',
        email: 'citra.demo@simulasi.local',
        role: 'hris_admin',
        appModule: 'hris',
        assignedUnitId: 'demo-unit-1',
        assignedUnitName: 'Outlet Simulasi Utama',
        active: true,
        pinCode: '3456',
        lastActiveAt: isoNow,
      },
      {
        id: 'demo-acc-4',
        username: 'ess_demo',
        fullName: 'Dodi Simulasi',
        email: 'dodi.demo@simulasi.local',
        role: 'ess_karyawan',
        appModule: 'ess',
        assignedUnitId: 'demo-unit-1',
        assignedUnitName: 'Outlet Simulasi Utama',
        active: true,
        pinCode: '4567',
        lastActiveAt: isoNow,
      },
    ],
    approvals: [
      {
        id: 'demo-app-1',
        title: '[Simulasi] Restock Biji Kopi & Susu',
        unitName: 'Outlet Simulasi Utama',
        category: 'fnb',
        module: 'flow',
        submittedBy: 'gudang_demo',
        submittedAt: isoNow.slice(0, 16).replace('T', ' '),
        amountIdr: 1_850_000,
        itemCount: 8,
        status: 'pending',
        notes: 'Data simulasi lokal — Anda bisa menyetujui atau menolak batch ini.',
      },
      {
        id: 'demo-app-2',
        title: '[Simulasi] Rekonsiliasi Shift Kasir Pagi',
        unitName: 'Outlet Retail Simulasi',
        category: 'retail',
        module: 'pos',
        submittedBy: 'kasir_demo1',
        submittedAt: isoNow.slice(0, 16).replace('T', ' '),
        amountIdr: 3_420_000,
        itemCount: 54,
        status: 'approved',
      },
    ],
    auditLogs: [
      {
        id: 'demo-aud-1',
        module: 'hub',
        actor: safeName,
        role: 'owner',
        action: 'Inisialisasi Sandbox Demo Lokal (14 Hari)',
        target: 'Semua Modul Aktif (POS, Flow, HRIS, ESS)',
        timestamp: isoNow,
        unitName: 'Sandbox Lokal',
      },
    ],
    analytics: {
      dailySales: [
        { label: 'Sen', posRevenue: 2_450_000, flowStockValue: 980_000 },
        { label: 'Sel', posRevenue: 2_980_000, flowStockValue: 1_120_000 },
        { label: 'Rab', posRevenue: 3_340_000, flowStockValue: 1_310_000 },
        { label: 'Kam', posRevenue: 2_870_000, flowStockValue: 1_050_000 },
        { label: 'Jum', posRevenue: 4_120_000, flowStockValue: 1_580_000 },
        { label: 'Sab', posRevenue: 4_760_000, flowStockValue: 1_790_000 },
      ],
      reportRows: [
        {
          id: 'demo-rep-1',
          date: isoNow.slice(0, 10),
          unitName: 'Outlet Simulasi Utama',
          category: 'fnb',
          transactions: 78,
          posRevenueIdr: 4_760_000,
          bomCostIdr: 1_790_000,
          paymentMethod: 'QRIS Statis',
        },
        {
          id: 'demo-rep-2',
          date: isoNow.slice(0, 10),
          unitName: 'Outlet Retail Simulasi',
          category: 'retail',
          transactions: 54,
          posRevenueIdr: 3_420_000,
          bomCostIdr: 1_410_000,
          paymentMethod: 'Tunai / Transfer',
        },
        {
          id: 'demo-rep-3',
          date: isoNow.slice(0, 10),
          unitName: 'Gudang Simulasi Bahan',
          category: 'fnb',
          transactions: 18,
          posRevenueIdr: 1_850_000,
          bomCostIdr: 920_000,
          paymentMethod: 'Transfer B2B',
        },
      ],
    },
    isDemo: true,
    demoStartedAt: startedAt,
    demoExpiresAt: expiresAt,
    demoDaysRemaining: daysRemaining,
  };
}

export function activateOrResumeDemoSession(
  storage: StorageLike,
  rawUserKey?: string,
  displayName?: string,
  nowMs = Date.now(),
):
  | { ok: true; snapshot: HubStateSnapshot; status: DemoQuotaStatus }
  | { ok: false; expired: true; error: string; status: DemoQuotaStatus } {
  const userKey = normalizeDemoUserKey(rawUserKey);
  const quotas = readJsonMap<DemoQuotaRecord>(storage, QUOTA_STORAGE_KEY);
  const existingQuota = quotas[userKey];

  let startedAt: string;
  let expiresAt: string;

  if (existingQuota) {
    const expiresMs = Date.parse(existingQuota.expiresAt);
    if (!Number.isFinite(expiresMs) || nowMs >= expiresMs) {
      storage.removeItem(ACTIVE_USER_KEY);
      return {
        ok: false,
        expired: true,
        error: `Batas masa berlaku Akun Demo 14 hari untuk ${userKey} telah habis. Silakan daftar atau masuk dengan akun Google Anda.`,
        status: {
          userKey,
          hasStarted: true,
          expired: true,
          daysRemaining: 0,
          startedAt: existingQuota.startedAt,
          expiresAt: existingQuota.expiresAt,
        },
      };
    }
    startedAt = existingQuota.startedAt;
    expiresAt = existingQuota.expiresAt;
  } else {
    startedAt = new Date(nowMs).toISOString();
    expiresAt = new Date(nowMs + DEMO_DURATION_MS).toISOString();
    quotas[userKey] = { userKey, startedAt, expiresAt };
    writeJsonMap(storage, QUOTA_STORAGE_KEY, quotas);
  }

  const daysRemaining = computeDemoDaysRemaining(expiresAt, nowMs);
  const snapshots = readJsonMap<HubStateSnapshot>(storage, SNAPSHOTS_STORAGE_KEY);
  let snapshot = snapshots[userKey];
  if (!snapshot) {
    snapshot = createDemoSimulationSnapshot(userKey, startedAt, expiresAt, daysRemaining, displayName);
  } else {
    snapshot = {
      ...snapshot,
      isDemo: true,
      demoStartedAt: startedAt,
      demoExpiresAt: expiresAt,
      demoDaysRemaining: daysRemaining,
      license: {
        ...snapshot.license,
        expiresAt,
      },
    };
  }
  snapshots[userKey] = snapshot;
  writeJsonMap(storage, SNAPSHOTS_STORAGE_KEY, snapshots);
  storage.setItem(ACTIVE_USER_KEY, userKey);

  return {
    ok: true,
    snapshot,
    status: {
      userKey,
      hasStarted: true,
      expired: false,
      daysRemaining,
      startedAt,
      expiresAt,
    },
  };
}

export function getActiveDemoUserKey(storage: StorageLike): string | null {
  try {
    return storage.getItem(ACTIVE_USER_KEY);
  } catch {
    return null;
  }
}

export function restoreActiveDemoSession(
  storage: StorageLike,
  nowMs = Date.now(),
): { active: boolean; expired: boolean; snapshot: HubStateSnapshot | null; userKey: string | null } {
  const activeKey = getActiveDemoUserKey(storage);
  if (!activeKey) {
    return { active: false, expired: false, snapshot: null, userKey: null };
  }
  const res = activateOrResumeDemoSession(storage, activeKey, undefined, nowMs);
  if (!res.ok) {
    return { active: false, expired: true, snapshot: null, userKey: activeKey };
  }
  return { active: true, expired: false, snapshot: res.snapshot, userKey: activeKey };
}

export function exitDemoSession(storage: StorageLike): void {
  try {
    storage.removeItem(ACTIVE_USER_KEY);
  } catch {
    // ignore
  }
}

export function resetDemoSimulationData(
  storage: StorageLike,
  rawUserKey?: string,
  nowMs = Date.now(),
): HubStateSnapshot | null {
  const userKey = normalizeDemoUserKey(rawUserKey ?? getActiveDemoUserKey(storage) ?? undefined);
  const quota = getDemoQuotaStatus(storage, userKey, nowMs);
  if (!quota.hasStarted || quota.expired || !quota.startedAt || !quota.expiresAt) {
    return null;
  }
  const fresh = createDemoSimulationSnapshot(
    userKey,
    quota.startedAt,
    quota.expiresAt,
    quota.daysRemaining,
  );
  const snapshots = readJsonMap<HubStateSnapshot>(storage, SNAPSHOTS_STORAGE_KEY);
  snapshots[userKey] = fresh;
  writeJsonMap(storage, SNAPSHOTS_STORAGE_KEY, snapshots);
  return fresh;
}

function saveDemoSnapshot(storage: StorageLike, userKey: string, snapshot: HubStateSnapshot): void {
  const snapshots = readJsonMap<HubStateSnapshot>(storage, SNAPSHOTS_STORAGE_KEY);
  snapshots[userKey] = snapshot;
  writeJsonMap(storage, SNAPSHOTS_STORAGE_KEY, snapshots);
}

export function processDemoHubRequest(
  storage: StorageLike,
  urlStr: string,
  method: string,
  body: Record<string, unknown> = {},
  nowMs = Date.now(),
): { status: number; data: unknown } {
  const activeKey = getActiveDemoUserKey(storage);
  if (!activeKey) {
    return { status: 401, data: { error: 'Sesi demo tidak aktif.' } };
  }
  const resumed = activateOrResumeDemoSession(storage, activeKey, undefined, nowMs);
  if (!resumed.ok) {
    return { status: 403, data: { error: resumed.error, expired: true } };
  }
  const snapshot: HubStateSnapshot = JSON.parse(JSON.stringify(resumed.snapshot)) as HubStateSnapshot;
  const upperMethod = method.toUpperCase();
  const parsedUrl = new URL(urlStr, 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/hub/state' && upperMethod === 'GET') {
    return { status: 200, data: snapshot };
  }

  if (pathname === '/api/hub/auth/logout' && upperMethod === 'POST') {
    exitDemoSession(storage);
    return { status: 200, data: { ok: true } };
  }

  if (pathname === '/api/hub/owner' && upperMethod === 'PUT') {
    if (typeof body.name === 'string' && body.name.trim()) {
      snapshot.owner.name = body.name.trim();
      snapshot.license.ownerName = snapshot.owner.name;
    }
    if (typeof body.phone === 'string' && body.phone.trim()) {
      snapshot.owner.phone = body.phone.trim();
    }
    if (typeof body.businessName === 'string' && body.businessName.trim()) {
      snapshot.owner.businessName = body.businessName.trim();
      snapshot.license.businessName = snapshot.owner.businessName;
    }
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 200, data: snapshot };
  }

  if (pathname === '/api/hub/payment-settings' && upperMethod === 'PUT') {
    snapshot.storePayment = {
      activeMethod: body.activeMethod === 'midtrans_own' ? 'midtrans_own' : 'qris_static',
      midtransMerchantId: String(body.midtransMerchantId ?? snapshot.storePayment.midtransMerchantId),
      midtransClientKey: String(body.midtransClientKey ?? snapshot.storePayment.midtransClientKey),
      midtransServerKeyMasked: String(
        body.midtransServerKeyMasked ?? snapshot.storePayment.midtransServerKeyMasked,
      ),
      midtransEnvironment: body.midtransEnvironment === 'production' ? 'production' : 'sandbox',
      qrisMerchantName: String(body.qrisMerchantName ?? snapshot.storePayment.qrisMerchantName),
      qrisNmid: String(body.qrisNmid ?? snapshot.storePayment.qrisNmid),
      qrisImageDataUrl: String(body.qrisImageDataUrl ?? snapshot.storePayment.qrisImageDataUrl),
      updatedAt: new Date(nowMs).toISOString(),
    };
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 200, data: snapshot };
  }

  if (pathname === '/api/hub/branches' && upperMethod === 'POST') {
    const newBranch: BranchUnitRecord = {
      id: `demo-unit-${nowMs}`,
      name: String(body.name ?? 'Cabang Simulasi Baru'),
      type: body.type === 'warehouse' ? 'warehouse' : 'branch',
      category: (['fnb', 'retail', 'bengkel'].includes(String(body.category))
        ? body.category
        : 'fnb') as WarehouseCategory,
      address: String(body.address ?? 'Alamat Simulasi'),
      activeDevices: 1,
      syncStatus: 'online',
      lastSyncAt: new Date(nowMs).toISOString(),
    };
    snapshot.branches.push(newBranch);
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: snapshot.owner.name,
      role: 'owner',
      action: '[Demo] Menambah Unit Cabang/Gudang',
      target: `${newBranch.name} (${newBranch.category.toUpperCase()})`,
      unitName: newBranch.name,
    });
    if (audit) snapshot.auditLogs.unshift(audit);
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 201, data: snapshot };
  }

  const branchPatchMatch = pathname.match(/^\/api\/hub\/branches\/([^/]+)$/);
  if (branchPatchMatch) {
    const branchId = decodeURIComponent(branchPatchMatch[1]);
    if (upperMethod === 'PATCH' || upperMethod === 'PUT') {
      const target = snapshot.branches.find((b) => b.id === branchId);
      if (!target) return { status: 404, data: { error: 'Cabang/gudang simulasi tidak ditemukan.' } };
      if (typeof body.name === 'string' && body.name.trim()) target.name = body.name.trim();
      if (body.type === 'warehouse' || body.type === 'branch') target.type = body.type;
      if (['fnb', 'retail', 'bengkel'].includes(String(body.category))) {
        target.category = body.category as WarehouseCategory;
      }
      if (typeof body.address === 'string') target.address = body.address.trim();
      target.lastSyncAt = new Date(nowMs).toISOString();
      saveDemoSnapshot(storage, activeKey, snapshot);
      return { status: 200, data: snapshot };
    }
    if (upperMethod === 'DELETE') {
      snapshot.branches = snapshot.branches.filter((b) => b.id !== branchId);
      saveDemoSnapshot(storage, activeKey, snapshot);
      return { status: 200, data: snapshot };
    }
  }

  if (pathname === '/api/hub/accounts' && upperMethod === 'POST') {
    const requestedRole = String(body.role ?? 'pos_kasir').trim() as UserRole;
    if (
      !VALID_EMPLOYEE_ROLES.includes(requestedRole) ||
      !isRoleAllowedForLicense(snapshot.license, requestedRole, snapshot.pricingPlans, nowMs)
    ) {
      return {
        status: 403,
        data: { error: `Role ${requestedRole} tidak tercakup pada paket aktif Anda.` },
      };
    }
    const derivedMod = getModuleForRole(requestedRole);
    const unit =
      snapshot.branches.find((b) => b.id === body.assignedUnitId) ?? snapshot.branches[0];
    const cleanUsername = String(body.username ?? `user_${nowMs.toString().slice(-4)}`)
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');
    const resolvedEmail =
      typeof body.email === 'string' && body.email.trim()
        ? body.email.trim().toLowerCase()
        : `${cleanUsername}@kopinusantara.id`;
    const newAcc: UserAccountRecord = {
      id: `demo-acc-${nowMs}`,
      username: cleanUsername,
      fullName: String(body.fullName ?? 'Karyawan Simulasi'),
      email: resolvedEmail,
      role: requestedRole,
      appModule: derivedMod === 'hub' ? 'pos' : derivedMod,
      assignedUnitId: unit?.id ?? 'demo-unit-1',
      assignedUnitName: unit?.name ?? 'Outlet Simulasi Utama',
      active: true,
      pinCode: String(body.pinCode ?? '1234'),
      lastActiveAt: new Date(nowMs).toISOString(),
    };
    snapshot.accounts.unshift(newAcc);
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 201, data: snapshot };
  }

  const accMatch = pathname.match(/^\/api\/hub\/accounts\/([^/]+)$/);
  if (accMatch) {
    const accId = decodeURIComponent(accMatch[1]);
    if (upperMethod === 'PATCH' || upperMethod === 'PUT') {
      const acc = snapshot.accounts.find((a) => a.id === accId);
      if (!acc) return { status: 404, data: { error: 'Akun simulasi tidak ditemukan.' } };
      const targetRole = typeof body.role === 'string' ? (body.role as UserRole) : acc.role;
      if (typeof body.role === 'string' || body.active === true) {
        if (
          !VALID_EMPLOYEE_ROLES.includes(targetRole) ||
          !isRoleAllowedForLicense(snapshot.license, targetRole, snapshot.pricingPlans, nowMs)
        ) {
          return {
            status: 403,
            data: { error: `Role ${targetRole} tidak tercakup pada paket aktif Anda.` },
          };
        }
      }
      if (typeof body.fullName === 'string' && body.fullName.trim()) acc.fullName = body.fullName.trim();
      if (typeof body.username === 'string' && body.username.trim()) acc.username = body.username.trim();
      if (typeof body.role === 'string') {
        acc.role = targetRole;
        const derivedMod = getModuleForRole(targetRole);
        acc.appModule = derivedMod === 'hub' ? acc.appModule : derivedMod;
      }
      if (typeof body.pinCode === 'string') acc.pinCode = body.pinCode;
      if (typeof body.active === 'boolean') acc.active = body.active;
      if (typeof body.assignedUnitId === 'string') {
        const unit = snapshot.branches.find((b) => b.id === body.assignedUnitId);
        if (unit) {
          acc.assignedUnitId = unit.id;
          acc.assignedUnitName = unit.name;
        }
      }
      saveDemoSnapshot(storage, activeKey, snapshot);
      return { status: 200, data: snapshot };
    }
    if (upperMethod === 'DELETE') {
      snapshot.accounts = snapshot.accounts.filter((a) => a.id !== accId);
      saveDemoSnapshot(storage, activeKey, snapshot);
      return { status: 200, data: snapshot };
    }
  }

  if (pathname === '/api/hub/notifications/read' && upperMethod === 'POST') {
    if (body.markAll === true || body.all === true) {
      snapshot.notifications.forEach((n) => {
        n.read = true;
      });
    } else if (typeof body.id === 'string') {
      const target = snapshot.notifications.find((n) => n.id === body.id);
      if (target) target.read = true;
    }
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 200, data: snapshot };
  }

  const approvalDecisionMatch = pathname.match(/^\/api\/hub\/approvals\/([^/]+)\/decision$/);
  if (approvalDecisionMatch && upperMethod === 'POST') {
    const appId = decodeURIComponent(approvalDecisionMatch[1]);
    const item = snapshot.approvals.find((a) => a.id === appId);
    if (!item) return { status: 404, data: { error: 'Approval simulasi tidak ditemukan.' } };
    const status: ApprovalBatchItem['status'] =
      body.decision === 'reject' || body.decision === 'rejected' ? 'rejected' : 'approved';
    item.status = status;
    const audit = createAuditLogEntry({
      module: item.module,
      actor: snapshot.owner.name,
      role: 'owner',
      action: status === 'approved' ? '[Demo] Setujui Batch' : '[Demo] Tolak Batch',
      target: item.title,
      unitName: item.unitName,
    });
    if (audit) snapshot.auditLogs.unshift(audit);
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 200, data: snapshot };
  }

  if (
    (pathname === '/api/hub/approvals/bulk-decision' ||
      pathname === '/api/hub/approvals/batch-decision') &&
    upperMethod === 'POST'
  ) {
    const ids = Array.isArray(body.ids) ? (body.ids as string[]) : [];
    const status: ApprovalBatchItem['status'] =
      body.decision === 'reject' || body.decision === 'rejected' ? 'rejected' : 'approved';
    snapshot.approvals.forEach((item) => {
      if (ids.includes(item.id)) item.status = status;
    });
    const audit = createAuditLogEntry({
      module: 'hub',
      actor: snapshot.owner.name,
      role: 'owner',
      action: status === 'approved' ? '[Demo] Setujui Batch Masal' : '[Demo] Tolak Batch Masal',
      target: `${ids.length} item approval`,
      unitName: 'Semua Cabang',
    });
    if (audit) snapshot.auditLogs.unshift(audit);
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 200, data: snapshot };
  }

  if (pathname === '/api/trial/send-otp' && upperMethod === 'POST') {
    return {
      status: 200,
      data: {
        ok: true,
        email: snapshot.owner.email,
        sandboxOtpPreview: '123456',
      },
    };
  }

  if (pathname === '/api/trial/verify-otp' && upperMethod === 'POST') {
    snapshot.owner.otpVerifiedForTrial = true;
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 200, data: { ok: true, snapshot } };
  }

  if (pathname === '/api/hub/backup' && upperMethod === 'POST') {
    snapshot.owner.lastBackupAt = new Date(nowMs).toISOString();
    saveDemoSnapshot(storage, activeKey, snapshot);
    return {
      status: 200,
      data: {
        snapshot,
        backupBundle: {
          exportedAt: snapshot.owner.lastBackupAt,
          mode: 'LOCAL_DEMO_SIMULATION',
          owner: snapshot.owner,
          branches: snapshot.branches,
          accounts: snapshot.accounts,
          approvals: snapshot.approvals,
        },
      },
    };
  }

  if (pathname === '/api/sync/op' && upperMethod === 'POST') {
    const mod = String(body.module ?? 'pos');
    const audit = createAuditLogEntry({
      module: mod as 'hub' | 'pos' | 'flow' | 'hris',
      actor: String((body.payload as Record<string, unknown>)?.actor ?? snapshot.owner.name),
      role: 'owner',
      action: String(body.action ?? 'sync'),
      target: String((body.payload as Record<string, unknown>)?.target ?? 'Simulasi Lokal'),
      unitName: String((body.payload as Record<string, unknown>)?.unitName ?? 'Outlet Simulasi Utama'),
    });
    if (audit) snapshot.auditLogs.unshift(audit);
    saveDemoSnapshot(storage, activeKey, snapshot);
    return { status: 200, data: { ok: true, duplicate: false, snapshot } };
  }

  if (pathname === '/api/midtrans/checkout' && upperMethod === 'POST') {
    const planId = (String(body.planId || 'pro_bundle') as PlanId) || 'pro_bundle';
    const billingCycle = body.billingCycle === 'annual' ? 'annual' : 'monthly';
    const plan = snapshot.pricingPlans.find((p) => p.id === planId) ?? snapshot.pricingPlans[0];
    const grossAmount = billingCycle === 'annual' ? plan.annualPriceIdr : plan.monthlyPriceIdr;
    const orderId = `DEMO-ORD-${String(nowMs).slice(-6)}`;
    return {
      status: 200,
      data: {
        orderId,
        snapToken: `demo-snap-${String(nowMs).slice(-4)}`,
        order: { grossAmount },
      },
    };
  }

  if (pathname === '/api/midtrans/status' && upperMethod === 'GET') {
    return { status: 200, data: { status: 'settlement', snapshot } };
  }

  return { status: 200, data: { ok: true, snapshot } };
}
