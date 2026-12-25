import type { LicensePayload, PlanId, PricingPlan, UserRole, VeloAppInfo, VeloModuleId } from './types';

export const TRIAL_DURATION_DAYS = 14;

export const VELO_PRICING_PLANS: PricingPlan[] = [
  {
    id: 'basic',
    name: 'Paket BASIC',
    tagline: 'Untuk kasir harian & toko rintisan',
    modules: ['pos'],
    monthlyPriceIdr: 0,
    annualPriceIdr: 0,
    policy: 'Gratis selamanya tanpa batas transaksi',
    features: [
      'Velo POS Offline-First (SQLite + LAN Sync)',
      'Multi-role kasir & admin dari 1 layar',
      'Cetak struk thermal & barcode 58mm/80mm',
      'Backup lokal otomatis ke PC Owner',
    ],
  },
  {
    id: 'flow_addon',
    name: 'Add-on Velo Flow',
    tagline: 'Untuk operasional multi-gudang & FnB',
    modules: ['pos', 'flow'],
    monthlyPriceIdr: 49_000,
    annualPriceIdr: 490_000,
    policy: 'Multi-warehouse + Resep BOM + 4 Role',
    features: [
      'Semua fitur Paket BASIC',
      'Gudang custom: FnB (Resep BOM), Retail, Bengkel',
      '4 role ketat: Crew, Pengawas, Admin, Finance',
      'Approval batch opname, piutang & retur',
    ],
  },
  {
    id: 'hris_addon',
    name: 'Add-on Velo HRIS + ESS',
    tagline: 'Untuk manajemen shift & absensi tim',
    modules: ['pos', 'hris', 'ess'],
    monthlyPriceIdr: 39_000,
    annualPriceIdr: 390_000,
    policy: 'HRIS Desktop + Absensi HP ESS',
    features: [
      'Semua fitur Paket BASIC',
      'Database karyawan, jadwal shift & payroll',
      'Absensi HP Face Recognition & GPS (Velo ESS)',
      'Privasi ESS terpisah dari Audit Log Owner',
    ],
  },
  {
    id: 'pro_bundle',
    name: 'Velo PRO Bundle',
    tagline: 'Untuk bisnis multi-cabang skala penuh',
    modules: ['pos', 'flow', 'hris', 'ess'],
    monthlyPriceIdr: 75_000,
    annualPriceIdr: 750_000,
    policy: 'Semua modul lengkap; default Trial 14 Hari',
    features: [
      'Seluruh 4 modul (POS, Flow, HRIS, ESS)',
      'Sinkronisasi BOM otomatis saat checkout POS',
      'Export laporan PDF & Excel (.xlsx) terpadu',
      'Prioritas dukungan & lisensi multi-perangkat',
    ],
  },
];

export const VELO_APP_INFO: Record<VeloModuleId, VeloAppInfo> = {
  pos: {
    id: 'pos',
    name: 'Velo POS',
    legacyName: 'ex-NusaPOS',
    platforms: 'Windows .exe & Android .apk',
    summary:
      'Aplikasi kasir Offline-First berbasis SQLite lokal dan Wi-Fi LAN Sync. Mendukung multi-role dalam 1 layar serta cetak struk & label barcode 58mm/80mm.',
    roles: ['pos_admin', 'pos_kasir'],
    highlights: [
      'Gratis selamanya pada Paket BASIC tanpa batas transaksi',
      'Antrean sinkronisasi idempoten anti double-deduct',
      'Terhubung otomatis ke resep BOM Velo Flow',
    ],
    accentHex: '#2563EB',
  },
  flow: {
    id: 'flow',
    name: 'Velo Flow',
    legacyName: 'ex-OdoFlow',
    platforms: 'Windows .exe & Android .apk',
    summary:
      'Warehouse Management System (WMS) multi-gudang custom untuk kategori FnB (resep BOM), Retail, dan Bengkel dengan pemisahan wewenang 4 role ketat.',
    roles: ['flow_crew', 'flow_pengawas', 'flow_admin', 'flow_finance'],
    highlights: [
      'Pemecahan resep BOM otomatis setiap checkout POS',
      'Alur opname oleh Crew & approval oleh Pengawas',
      'Kontrol piutang pelanggan & tagihan/retur vendor',
    ],
    accentHex: '#EA580C',
  },
  hris: {
    id: 'hris',
    name: 'Velo HRIS',
    legacyName: 'ex-Velo App (build:hr)',
    platforms: 'Khusus Desktop Windows .exe',
    summary:
      'Pusat administrasi SDM desktop untuk database karyawan, penjadwalan shift kasir & gudang, rekap kehadiran bulanan, hingga perhitungan payroll.',
    roles: ['hris_admin'],
    highlights: [
      'Sinkron jadwal shift dengan unit cabang & gudang',
      'Rekap otomatis keterlambatan & lembur ke payroll',
      'Ekspor slip gaji & laporan rekap bulanan',
    ],
    accentHex: '#059669',
  },
  ess: {
    id: 'ess',
    name: 'Velo ESS',
    legacyName: 'ex-Velo App (build:ess)',
    platforms: 'Khusus HP Android .apk',
    summary:
      'Aplikasi absensi mandiri karyawan berbasis pengenalan wajah (@vladmandic/face-api) dan validasi radius GPS (Leaflet). Aktivitas ESS dikecualikan dari Audit Log Owner Hub.',
    roles: ['ess_karyawan'],
    highlights: [
      'Validasi biometrik wajah & geofence lokasi cabang',
      'Pengajuan izin/cuti & lihat jadwal shift langsung',
      'Privasi terjaga: tidak tercatat ke Audit Log Hub',
    ],
    accentHex: '#7C3AED',
  },
};

export function getPlanById(
  planId: PlanId | string,
  plans: PricingPlan[] = VELO_PRICING_PLANS,
): PricingPlan {
  return plans.find((p) => p.id === planId) ?? plans[0] ?? VELO_PRICING_PLANS[0];
}

export function getEffectivePlanId(
  license: Pick<LicensePayload, 'planId' | 'isTrial' | 'expiresAt' | 'revoked'> | null | undefined,
  nowMs: number = Date.now(),
): PlanId {
  if (!license || license.revoked) {
    return 'basic';
  }
  const expiresMs = Date.parse(license.expiresAt);
  if (Number.isNaN(expiresMs) || nowMs > expiresMs) {
    return 'basic';
  }
  return license.planId;
}

export const VALID_EMPLOYEE_ROLES: UserRole[] = [
  'pos_kasir',
  'pos_admin',
  'flow_crew',
  'flow_pengawas',
  'flow_admin',
  'flow_finance',
  'hris_admin',
  'ess_karyawan',
];

export function getModuleForRole(role: UserRole | string): VeloModuleId | 'hub' {
  if (role.startsWith('pos_')) return 'pos';
  if (role.startsWith('flow_')) return 'flow';
  if (role.startsWith('hris_')) return 'hris';
  if (role.startsWith('ess_')) return 'ess';
  if (role === 'owner') return 'hub';
  return 'pos';
}

export function getAllowedModulesForLicense(
  license: LicensePayload | null | undefined,
  plans: PricingPlan[] = VELO_PRICING_PLANS,
  nowMs: number = Date.now(),
): VeloModuleId[] {
  const allModules: VeloModuleId[] = ['pos', 'flow', 'hris', 'ess'];
  return allModules.filter((mod) => hasModuleAccessWithPlans(license, mod, plans, nowMs));
}

export function isRoleAllowedForLicense(
  license: LicensePayload | null | undefined,
  role: UserRole | string,
  plans: PricingPlan[] = VELO_PRICING_PLANS,
  nowMs: number = Date.now(),
): boolean {
  if (!VALID_EMPLOYEE_ROLES.includes(role as UserRole)) {
    return false;
  }
  const mod = getModuleForRole(role);
  if (mod === 'hub') {
    return false;
  }
  return hasModuleAccessWithPlans(license, mod, plans, nowMs);
}

export function hasModuleAccessWithPlans(
  license: LicensePayload | null | undefined,
  moduleId: VeloModuleId,
  plans: PricingPlan[] = VELO_PRICING_PLANS,
  nowMs: number = Date.now(),
): boolean {
  if (moduleId === 'pos') {
    return true;
  }
  const effectivePlanId = getEffectivePlanId(license, nowMs);
  const plan = getPlanById(effectivePlanId, plans);
  return plan.modules.includes(moduleId);
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number,
): { items: T[]; currentPage: number; totalPages: number; totalItems: number } {
  const safeSize = Math.max(1, pageSize);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    currentPage,
    totalPages,
    totalItems,
  };
}

export function formatIdr(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}
