import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LICENSE_SECRET,
  generateLicenseKeyString,
  signLicensePayload,
} from '../packages/shared/src/license.ts';
import {
  getPlanById,
  TRIAL_DURATION_DAYS,
  VELO_PRICING_PLANS,
} from '../packages/shared/src/pricing.ts';
import { createAuditLogEntry } from '../packages/shared/src/syncQueue.ts';
import type {
  AnalyticsReportRow,
  ApprovalBatchItem,
  AuditLogEntry,
  BranchUnitRecord,
  EmailLogRecord,
  EssAttendanceRecord,
  FlowLedgerRecord,
  HrisEmployeeRecord,
  HubNotificationItem,
  HubStateSnapshot,
  LicensePayload,
  MidtransOrderRecord,
  ModuleOpsState,
  OfflineSyncOp,
  OtpDeliveryChannel,
  PlanId,
  PosCatalogItem,
  PosSaleRecord,
  PricingPlan,
  StorePaymentConfig,
  SubsDashboardData,
  UserAccountRecord,
  WarehouseCategory,
  WarehouseMaterialItem,
} from '../packages/shared/src/types.ts';

export interface PendingOtpRecord {
  email: string;
  code: string;
  expiresAt: string;
  channel?: OtpDeliveryChannel;
  destination?: string;
  purpose?: string;
}

export interface PendingCaptchaRecord {
  id: string;
  code: string;
  expiresAt: string;
}

export interface OwnerCredentialRecord {
  ownerId: string;
  email: string;
  name: string;
  businessName: string;
  phone: string;
  businessCategory: WarehouseCategory;
  passwordHash: string;
}

export interface DeveloperAccountRecord {
  email: string;
  name: string;
  phone: string;
  passcodeHash: string;
}

export interface VeloDatabaseState {
  owner: HubStateSnapshot['owner'];
  ownerCredentials: Record<string, OwnerCredentialRecord>;
  developerAccount: DeveloperAccountRecord;
  pricingPlans: PricingPlan[];
  storePayment: StorePaymentConfig;
  subsPayment: StorePaymentConfig;
  notifications: HubNotificationItem[];
  branches: BranchUnitRecord[];
  accounts: UserAccountRecord[];
  approvals: ApprovalBatchItem[];
  auditLogs: AuditLogEntry[];
  analytics: HubStateSnapshot['analytics'];
  licenses: LicensePayload[];
  orders: MidtransOrderRecord[];
  emailLogs: EmailLogRecord[];
  pendingOtps: Record<string, PendingOtpRecord>;
  pendingCaptchas: Record<string, PendingCaptchaRecord>;
  verifiedRegTokens: Record<string, { email: string; channel: OtpDeliveryChannel; expiresAt: string }>;
  processedOps: Record<string, { processedAt: string; action: string; module: string }>;
  moduleOps: ModuleOpsState;
}

export function createDefaultModuleOpsState(): ModuleOpsState {
  const now = new Date().toISOString();
  const materials: WarehouseMaterialItem[] = [
    { id: 'mat-kopi', sku: 'RAW-KOP-01', name: 'Biji Kopi Arabica House', category: 'fnb', warehouseId: 'br-pusat', unit: 'gram', stock: 3500, minStock: 500, unitCostIdr: 220, updatedAt: now },
    { id: 'mat-susu', sku: 'RAW-SUS-02', name: 'Susu UHT Full Cream', category: 'fnb', warehouseId: 'br-pusat', unit: 'ml', stock: 9000, minStock: 1500, unitCostIdr: 22, updatedAt: now },
    { id: 'mat-aren', sku: 'RAW-ARN-03', name: 'Sirup Gula Aren Organik', category: 'fnb', warehouseId: 'br-pusat', unit: 'ml', stock: 2400, minStock: 400, unitCostIdr: 45, updatedAt: now },
    { id: 'mat-oli', sku: 'BKL-OLI-01', name: 'Oli Mesin Sintetik 1L', category: 'bengkel', warehouseId: 'br-bengkel', unit: 'botol', stock: 18, minStock: 5, unitCostIdr: 48000, updatedAt: now },
    { id: 'mat-busi', sku: 'BKL-BUS-02', name: 'Busi Iridium Spark', category: 'bengkel', warehouseId: 'br-bengkel', unit: 'pcs', stock: 24, minStock: 6, unitCostIdr: 32000, updatedAt: now },
    { id: 'mat-air', sku: 'RTL-AIR-01', name: 'Air Mineral 600ml (Dus)', category: 'retail', warehouseId: 'br-retail', unit: 'pcs', stock: 60, minStock: 12, unitCostIdr: 2800, updatedAt: now },
  ];

  const products: PosCatalogItem[] = [
    {
      id: 'prd-kopsus',
      barcode: '8991001001',
      name: 'Es Kopi Susu Gula Aren',
      category: 'fnb',
      branchId: 'br-pusat',
      warehouseId: 'br-pusat',
      priceIdr: 22000,
      costPriceIdr: 7200,
      stock: null,
      bomRecipe: [
        { materialId: 'mat-kopi', qtyPerUnit: 18 },
        { materialId: 'mat-susu', qtyPerUnit: 120 },
        { materialId: 'mat-aren', qtyPerUnit: 25 },
      ],
    },
    {
      id: 'prd-americano',
      barcode: '8991001002',
      name: 'Iced Americano',
      category: 'fnb',
      branchId: 'br-pusat',
      warehouseId: 'br-pusat',
      priceIdr: 18000,
      costPriceIdr: 4400,
      stock: null,
      bomRecipe: [{ materialId: 'mat-kopi', qtyPerUnit: 20 }],
    },
    {
      id: 'prd-oli',
      barcode: '8992001001',
      name: 'Ganti Oli Mesin 1L',
      category: 'bengkel',
      branchId: 'br-bengkel',
      warehouseId: 'br-bengkel',
      priceIdr: 75000,
      costPriceIdr: 48000,
      stock: 18,
      bomRecipe: [{ materialId: 'mat-oli', qtyPerUnit: 1 }],
    },
    {
      id: 'prd-busi',
      barcode: '8992001002',
      name: 'Busi Iridium + Pasang',
      category: 'bengkel',
      branchId: 'br-bengkel',
      warehouseId: 'br-bengkel',
      priceIdr: 55000,
      costPriceIdr: 32000,
      stock: 24,
      bomRecipe: [{ materialId: 'mat-busi', qtyPerUnit: 1 }],
    },
    {
      id: 'prd-air',
      barcode: '8993001001',
      name: 'Air Mineral 600ml',
      category: 'retail',
      branchId: 'br-retail',
      warehouseId: 'br-retail',
      priceIdr: 5000,
      costPriceIdr: 2800,
      stock: 60,
      bomRecipe: [{ materialId: 'mat-air', qtyPerUnit: 1 }],
    },
  ];

  const employees: HrisEmployeeRecord[] = [
    { id: 'emp-1', fullName: 'Rina Wijaya', username: 'kasir_pusat', role: 'pos_kasir', branchName: 'Cabang Kemang', shiftLabel: 'Pagi (08:00-16:00)', baseSalaryIdr: 3200000, presentDays: 22, active: true },
    { id: 'emp-2', fullName: 'Andi Pratama', username: 'crew_gudang', role: 'flow_crew', branchName: 'Gudang Pusat FnB', shiftLabel: 'Pagi (07:30-15:30)', baseSalaryIdr: 3400000, presentDays: 23, active: true },
    { id: 'emp-3', fullName: 'Siti Rahma', username: 'pengawas_fnb', role: 'flow_pengawas', branchName: 'Gudang Pusat FnB', shiftLabel: 'Full (09:00-17:00)', baseSalaryIdr: 4500000, presentDays: 24, active: true },
    { id: 'emp-4', fullName: 'Dewi Lestari', username: 'finance_velo', role: 'flow_finance', branchName: 'Gudang Pusat FnB', shiftLabel: 'Office (09:00-17:00)', baseSalaryIdr: 4800000, presentDays: 24, active: true },
  ];

  return {
    products,
    materials,
    sales: [],
    flowLedger: [],
    employees,
    attendances: [],
  };
}

export function hashSecretScrypt(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecretScrypt(secret: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(secret, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

const DATA_DIR = path.resolve(process.cwd(), '.velo-data');
const DATA_FILE = path.join(DATA_DIR, 'db_v2.json');

export function createDefaultSubsPaymentConfig(): StorePaymentConfig {
  return {
    activeMethod: 'midtrans_own',
    midtransMerchantId: 'G990128300',
    midtransClientKey: 'SB-Mid-client-VeloSubsWorker',
    midtransServerKeyMasked: 'SB-Mid-server-••••••••subs',
    midtransEnvironment: 'sandbox',
    qrisMerchantName: 'PT Velo Digital Indonesia',
    qrisNmid: 'ID2026009182736',
    qrisImageDataUrl: '',
    updatedAt: new Date().toISOString(),
  };
}

export function inferBusinessNameFromLicense(
  ownerName: string,
  ownerEmail: string,
  fallbackOwnerBusiness = 'Kopi Nusantara Group',
): string {
  const email = ownerEmail.toLowerCase();
  if (email.includes('kopinusantara')) return fallbackOwnerBusiness;
  if (email.includes('warungnusantara')) return 'Warung Nusantara';
  if (email.includes('bengkelmaju')) return 'Bengkel Maju Jaya';
  if (email.includes('rotihangat')) return 'Roti Hangat Bakery';
  if (email.includes('minimarketsegar')) return 'Minimarket Segar';
  if (email.includes('cafesenja')) return 'Cafe Senja';
  if (email.includes('salonanggun')) return 'Salon Anggun';
  const domain = email.split('@')[1]?.split('.')[0] ?? '';
  if (domain && !['gmail', 'yahoo', 'outlook', 'hotmail', 'velo'].includes(domain)) {
    return domain
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return ownerName ? `Usaha ${ownerName}` : 'Unit Usaha UMKM';
}

async function createInitialSeedState(): Promise<VeloDatabaseState> {
  const now = new Date();
  const isoNow = now.toISOString();
  const plus14d = new Date(now.getTime() + TRIAL_DURATION_DAYS * 86400_000).toISOString();
  const plus30d = new Date(now.getTime() + 30 * 86400_000).toISOString();
  const plus365d = new Date(now.getTime() + 365 * 86400_000).toISOString();
  const minus2d = new Date(now.getTime() - 2 * 86400_000).toISOString();

  // Owner begins on BASIC until OTP verification via Velo Subs activates 14-day Trial
  const ownerBasicLicense = await signLicensePayload(
    {
      licenseKey: 'VELO-BASIC-KOPI88-1001',
      ownerId: 'owner-budi',
      ownerName: 'Budi Santoso',
      ownerEmail: 'budi@kopinusantara.id',
      businessName: 'Kopi Nusantara Group',
      isNewUser: false,
      planId: 'basic',
      modules: ['pos'],
      isTrial: false,
      issuedAt: minus2d,
      expiresAt: plus365d,
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const paidLicense1 = await signLicensePayload(
    {
      licenseKey: 'VELO-PRO-WARUNG9-9104',
      ownerId: 'owner-sari',
      ownerName: 'Sari Dewi',
      ownerEmail: 'sari@warungnusantara.id',
      businessName: 'Warung Nusantara',
      isNewUser: false,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: false,
      issuedAt: '2026-12-01T08:00:00.000Z',
      expiresAt: plus365d,
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const paidLicense2 = await signLicensePayload(
    {
      licenseKey: 'VELO-FLOW-BENGKEL-3382',
      ownerId: 'owner-hendro',
      ownerName: 'Hendro Wijaya',
      ownerEmail: 'hendro@bengkelmaju.co.id',
      businessName: 'Bengkel Maju Jaya',
      isNewUser: false,
      planId: 'flow_addon',
      modules: ['pos', 'flow'],
      isTrial: false,
      issuedAt: '2026-12-10T09:15:00.000Z',
      expiresAt: plus30d,
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const paidLicense3 = await signLicensePayload(
    {
      licenseKey: 'VELO-HRIS-BAKERY-5521',
      ownerId: 'owner-rina',
      ownerName: 'Rina Marlina',
      ownerEmail: 'rina@rotihangat.id',
      businessName: 'Roti Hangat Bakery',
      isNewUser: false,
      planId: 'hris_addon',
      modules: ['pos', 'hris', 'ess'],
      isTrial: false,
      issuedAt: '2026-12-14T11:30:00.000Z',
      expiresAt: plus30d,
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const trialLicense2 = await signLicensePayload(
    {
      licenseKey: 'VELO-TRIAL-MART12-7740',
      ownerId: 'owner-dimas',
      ownerName: 'Dimas Pratama',
      ownerEmail: 'dimas@minimarketsegar.id',
      businessName: 'Minimarket Segar',
      isNewUser: true,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: true,
      issuedAt: '2026-12-21T14:20:00.000Z',
      expiresAt: plus14d,
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const trialLicense3 = await signLicensePayload(
    {
      licenseKey: 'VELO-TRIAL-CAFE21-6120',
      ownerId: 'owner-taro',
      ownerName: 'Taro Kusnadi',
      ownerEmail: 'taro@cafesenja.id',
      businessName: 'Cafe Senja',
      isNewUser: true,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: true,
      issuedAt: '2026-12-22T10:15:00.000Z',
      expiresAt: plus14d,
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const paidLicense4 = await signLicensePayload(
    {
      licenseKey: 'VELO-PRO-SALON7-2491',
      ownerId: 'owner-nina',
      ownerName: 'Nina Kartika',
      ownerEmail: 'nina@salonanggun.id',
      businessName: 'Salon Anggun',
      isNewUser: false,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: false,
      issuedAt: '2026-12-18T13:00:00.000Z',
      expiresAt: plus365d,
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const reportRows: AnalyticsReportRow[] = [
    { id: 'rep-1', date: '2026-12-24', unitName: 'Cabang Kemang', category: 'fnb', transactions: 142, posRevenueIdr: 8420000, bomCostIdr: 3120000, paymentMethod: 'QRIS Statis' },
    { id: 'rep-2', date: '2026-12-24', unitName: 'Cabang Dago Bandung', category: 'retail', transactions: 98, posRevenueIdr: 6150000, bomCostIdr: 2450000, paymentMethod: 'Midtrans Toko' },
    { id: 'rep-3', date: '2026-12-23', unitName: 'Cabang Kemang', category: 'fnb', transactions: 131, posRevenueIdr: 7850000, bomCostIdr: 2890000, paymentMethod: 'QRIS Statis' },
    { id: 'rep-4', date: '2026-12-23', unitName: 'Gudang Sparepart Utama', category: 'bengkel', transactions: 44, posRevenueIdr: 9240000, bomCostIdr: 5100000, paymentMethod: 'Tunai / Transfer' },
    { id: 'rep-5', date: '2026-12-22', unitName: 'Cabang Dago Bandung', category: 'retail', transactions: 89, posRevenueIdr: 5490000, bomCostIdr: 2180000, paymentMethod: 'Midtrans Toko' },
    { id: 'rep-6', date: '2026-12-21', unitName: 'Cabang Kemang', category: 'fnb', transactions: 156, posRevenueIdr: 9680000, bomCostIdr: 3540000, paymentMethod: 'QRIS Statis' },
    { id: 'rep-7', date: '2026-12-20', unitName: 'Gudang Pusat FnB', category: 'fnb', transactions: 28, posRevenueIdr: 4320000, bomCostIdr: 1940000, paymentMethod: 'Transfer B2B' },
  ];

  return {
    owner: {
      id: 'owner-budi',
      name: 'Budi Santoso',
      email: 'budi@kopinusantara.id',
      phone: '081280001001',
      businessName: 'Kopi Nusantara Group',
      businessCategory: 'fnb',
      loggedInWithGoogle: false,
      otpVerifiedForTrial: false,
      backupPath: 'Documents\\VeloBackups\\velo-hub-2026-12-24.json',
      lastBackupAt: isoNow,
    },
    ownerCredentials: {
      'budi@kopinusantara.id': {
        ownerId: 'owner-budi',
        email: 'budi@kopinusantara.id',
        name: 'Budi Santoso',
        businessName: 'Kopi Nusantara Group',
        phone: '081280001001',
        businessCategory: 'fnb',
        passwordHash: hashSecretScrypt('KopiNusantara2026'),
      },
      'sari@warungnusantara.id': {
        ownerId: 'owner-sari',
        email: 'sari@warungnusantara.id',
        name: 'Sari Dewi',
        businessName: 'Warung Nusantara',
        phone: '081380002002',
        businessCategory: 'fnb',
        passwordHash: hashSecretScrypt('Warung2026'),
      },
    },
    developerAccount: {
      email: 'dev@velo-ecosystem.id',
      name: 'Developer Admin',
      phone: '081190002026',
      passcodeHash: hashSecretScrypt('VELO-DEV-2026'),
    },
    pricingPlans: [...VELO_PRICING_PLANS],
    storePayment: {
      activeMethod: 'qris_static',
      midtransMerchantId: 'G881239401',
      midtransClientKey: 'SB-Mid-client-OwnerKopiNusantara',
      midtransServerKeyMasked: 'SB-Mid-server-••••••••92a1',
      midtransEnvironment: 'sandbox',
      qrisMerchantName: 'Kopi Nusantara Kemang',
      qrisNmid: 'ID1020039481726',
      qrisImageDataUrl: '',
      updatedAt: isoNow,
    },
    subsPayment: createDefaultSubsPaymentConfig(),
    notifications: [
      {
        id: 'not-1',
        title: 'Opname Bahan Baku Kopi & Susu',
        message: 'Gudang Pusat FnB menunggu approval Owner (Rp 4.250.000)',
        targetNav: 'approvals',
        targetItemId: 'app-101',
        read: false,
        createdAt: isoNow,
      },
      {
        id: 'not-2',
        title: 'Approval Retur Supplier Kemasan',
        message: 'Cabang Kemang mengajukan retur cup 16oz (Rp 1.890.000)',
        targetNav: 'approvals',
        targetItemId: 'app-102',
        read: false,
        createdAt: isoNow,
      },
      {
        id: 'not-3',
        title: 'Verifikasi OTP Trial 14 Hari Tersedia',
        message: 'Buka modul Flow, HRIS, & ESS dengan verifikasi OTP email Google Anda.',
        targetNav: 'subscription',
        read: false,
        createdAt: minus2d,
      },
    ],
    branches: [
      {
        id: 'unit-kemang',
        name: 'Cabang Kemang',
        type: 'branch',
        category: 'fnb',
        address: 'Jl. Kemang Raya No. 45, Jakarta Selatan',
        activeDevices: 3,
        syncStatus: 'online',
        lastSyncAt: isoNow,
      },
      {
        id: 'unit-gudang-pusat',
        name: 'Gudang Pusat FnB',
        type: 'warehouse',
        category: 'fnb',
        address: 'Jl. TB Simatupang Kav. 12, Jakarta Selatan',
        activeDevices: 4,
        syncStatus: 'online',
        lastSyncAt: isoNow,
      },
      {
        id: 'unit-bandung',
        name: 'Cabang Dago Bandung',
        type: 'branch',
        category: 'retail',
        address: 'Jl. Ir. H. Juanda No. 88, Bandung',
        activeDevices: 2,
        syncStatus: 'queued',
        lastSyncAt: minus2d,
      },
      {
        id: 'unit-bengkel',
        name: 'Gudang Sparepart Utama',
        type: 'warehouse',
        category: 'bengkel',
        address: 'Jl. Raya Bekasi Km. 18, Jakarta Timur',
        activeDevices: 2,
        syncStatus: 'online',
        lastSyncAt: isoNow,
      },
      {
        id: 'unit-surabaya',
        name: 'Cabang Tunjungan Surabaya',
        type: 'branch',
        category: 'fnb',
        address: 'Jl. Tunjungan No. 19, Surabaya',
        activeDevices: 2,
        syncStatus: 'online',
        lastSyncAt: isoNow,
      },
      {
        id: 'unit-medan',
        name: 'Gudang Regional Sumatera',
        type: 'warehouse',
        category: 'retail',
        address: 'Jl. Gatot Subroto No. 102, Medan',
        activeDevices: 1,
        syncStatus: 'online',
        lastSyncAt: minus2d,
      },
    ],
    accounts: [
      {
        id: 'acc-1',
        username: 'siti_kasir',
        fullName: 'Siti Rahmawati',
        email: 'siti@kopinusantara.id',
        role: 'pos_kasir',
        appModule: 'pos',
        assignedUnitId: 'unit-kemang',
        assignedUnitName: 'Cabang Kemang',
        active: true,
        pinCode: '1122',
        lastActiveAt: isoNow,
      },
      {
        id: 'acc-2',
        username: 'andi_admin_pos',
        fullName: 'Andi Wijaya',
        email: 'andi@kopinusantara.id',
        role: 'pos_admin',
        appModule: 'pos',
        assignedUnitId: 'unit-kemang',
        assignedUnitName: 'Cabang Kemang',
        active: true,
        pinCode: '3344',
        lastActiveAt: isoNow,
      },
      {
        id: 'acc-3',
        username: 'raka_pengawas',
        fullName: 'Raka Pratama',
        email: 'raka@kopinusantara.id',
        role: 'flow_pengawas',
        appModule: 'flow',
        assignedUnitId: 'unit-gudang-pusat',
        assignedUnitName: 'Gudang Pusat FnB',
        active: true,
        lastActiveAt: isoNow,
      },
      {
        id: 'acc-4',
        username: 'fajar_crew',
        fullName: 'Fajar Nugroho',
        email: 'fajar@kopinusantara.id',
        role: 'flow_crew',
        appModule: 'flow',
        assignedUnitId: 'unit-gudang-pusat',
        assignedUnitName: 'Gudang Pusat FnB',
        active: true,
        lastActiveAt: isoNow,
      },
      {
        id: 'acc-5',
        username: 'maya_finance',
        fullName: 'Maya Kusuma',
        email: 'maya@kopinusantara.id',
        role: 'flow_finance',
        appModule: 'flow',
        assignedUnitId: 'unit-bandung',
        assignedUnitName: 'Cabang Dago Bandung',
        active: true,
        lastActiveAt: isoNow,
      },
      {
        id: 'acc-6',
        username: 'dewi_hris',
        fullName: 'Dewi Lestari',
        email: 'dewi@kopinusantara.id',
        role: 'hris_admin',
        appModule: 'hris',
        assignedUnitId: 'unit-kemang',
        assignedUnitName: 'Cabang Kemang',
        active: true,
        lastActiveAt: isoNow,
      },
      {
        id: 'acc-7',
        username: 'bagas_ess',
        fullName: 'Bagas Saputra',
        email: 'bagas@kopinusantara.id',
        role: 'ess_karyawan',
        appModule: 'ess',
        assignedUnitId: 'unit-kemang',
        assignedUnitName: 'Cabang Kemang',
        active: true,
        lastActiveAt: isoNow,
      },
      {
        id: 'acc-8',
        username: 'lina_kasir_bdg',
        fullName: 'Lina Permata',
        email: 'lina@kopinusantara.id',
        role: 'pos_kasir',
        appModule: 'pos',
        assignedUnitId: 'unit-bandung',
        assignedUnitName: 'Cabang Dago Bandung',
        active: true,
        pinCode: '5566',
        lastActiveAt: minus2d,
      },
    ],
    approvals: [
      {
        id: 'app-101',
        title: 'Opname Bahan Baku Kopi & Susu',
        unitName: 'Gudang Pusat FnB',
        category: 'fnb',
        module: 'flow',
        submittedBy: 'fajar_crew',
        submittedAt: '2026-12-24 09:15',
        amountIdr: 4_250_000,
        itemCount: 18,
        status: 'pending',
        notes: 'Selisih stok susu UHT 4 karton setelah batch roasting',
      },
      {
        id: 'app-102',
        title: 'Approval Retur Supplier Kemasan',
        unitName: 'Cabang Kemang',
        category: 'fnb',
        module: 'flow',
        submittedBy: 'maya_finance',
        submittedAt: '2026-12-24 10:40',
        amountIdr: 1_890_000,
        itemCount: 6,
        status: 'pending',
        notes: 'Cup 16oz cacat cetak 2 dus',
      },
      {
        id: 'app-103',
        title: 'Penyesuaian Shift & Lembur Desember',
        unitName: 'Cabang Dago Bandung',
        category: 'retail',
        module: 'hris',
        submittedBy: 'dewi_hris',
        submittedAt: '2026-12-24 11:05',
        amountIdr: 2_650_000,
        itemCount: 9,
        status: 'pending',
        notes: 'Lembur akhir pekan libur nasional',
      },
      {
        id: 'app-104',
        title: 'Restock Sirup Hazelnut & Matcha',
        unitName: 'Cabang Tunjungan Surabaya',
        category: 'fnb',
        module: 'flow',
        submittedBy: 'fajar_crew',
        submittedAt: '2026-12-24 08:30',
        amountIdr: 3_120_000,
        itemCount: 12,
        status: 'pending',
        notes: 'Stok pengaman libur akhir tahun',
      },
      {
        id: 'app-105',
        title: 'Rekonsiliasi Kasir Shift Pagi',
        unitName: 'Cabang Kemang',
        category: 'fnb',
        module: 'pos',
        submittedBy: 'andi_admin_pos',
        submittedAt: '2026-12-23 16:20',
        amountIdr: 8_420_000,
        itemCount: 142,
        status: 'approved',
        notes: 'QRIS statis dan tunai cocok 100%',
      },
      {
        id: 'app-106',
        title: 'Transfer Stok Sparepart Rem',
        unitName: 'Gudang Sparepart Utama',
        category: 'bengkel',
        module: 'flow',
        submittedBy: 'raka_pengawas',
        submittedAt: '2026-12-23 14:10',
        amountIdr: 5_100_000,
        itemCount: 24,
        status: 'approved',
      },
      {
        id: 'app-107',
        title: 'Penutupan Kasir Shift Malam',
        unitName: 'Cabang Dago Bandung',
        category: 'retail',
        module: 'pos',
        submittedBy: 'lina_kasir_bdg',
        submittedAt: '2026-12-22 22:00',
        amountIdr: 4_780_000,
        itemCount: 74,
        status: 'approved',
      },
    ],
    auditLogs: [
      createAuditLogEntry({
        id: 'aud-1',
        module: 'pos',
        actor: 'siti_kasir',
        role: 'pos_kasir',
        action: 'Checkout POS #TRX-20261224-018',
        target: 'Rp 185.000 (3 item)',
        unitName: 'Cabang Kemang',
        timestamp: '2026-12-24T09:42:00.000Z',
      })!,
      createAuditLogEntry({
        id: 'aud-2',
        module: 'flow',
        actor: 'raka_pengawas',
        role: 'flow_pengawas',
        action: 'Verifikasi Resep BOM Espresso 1L',
        target: 'Potong 180gr biji arabika',
        unitName: 'Gudang Pusat FnB',
        timestamp: '2026-12-24T09:20:00.000Z',
      })!,
      createAuditLogEntry({
        id: 'aud-3',
        module: 'hub',
        actor: 'Budi Santoso',
        role: 'owner',
        action: 'Provisioning Akun Baru',
        target: 'fajar_crew (flow_crew)',
        unitName: 'Gudang Pusat FnB',
        timestamp: '2026-12-24T08:50:00.000Z',
      })!,
      createAuditLogEntry({
        id: 'aud-4',
        module: 'hris',
        actor: 'dewi_hris',
        role: 'hris_admin',
        action: 'Publikasi Jadwal Shift Januari',
        target: '12 Karyawan Cabang Kemang',
        unitName: 'Cabang Kemang',
        timestamp: '2026-12-23T17:15:00.000Z',
      })!,
      createAuditLogEntry({
        id: 'aud-5',
        module: 'pos',
        actor: 'andi_admin_pos',
        role: 'pos_admin',
        action: 'Update Harga Menu Matcha Latte',
        target: 'Rp 30.000 -> Rp 32.000',
        unitName: 'Cabang Kemang',
        timestamp: '2026-12-23T13:10:00.000Z',
      })!,
      createAuditLogEntry({
        id: 'aud-6',
        module: 'flow',
        actor: 'maya_finance',
        role: 'flow_finance',
        action: 'Catat Pelunasan Piutang B2B',
        target: 'INV-B2B-044 (Rp 3.400.000)',
        unitName: 'Cabang Dago Bandung',
        timestamp: '2026-12-22T15:35:00.000Z',
      })!,
    ],
    analytics: {
      dailySales: [
        { label: 'Sen', posRevenue: 6_450_000, flowStockValue: 4_120_000 },
        { label: 'Sel', posRevenue: 7_200_000, flowStockValue: 4_850_000 },
        { label: 'Rab', posRevenue: 8_950_000, flowStockValue: 5_340_000 },
        { label: 'Kam', posRevenue: 7_820_000, flowStockValue: 4_610_000 },
        { label: 'Jum', posRevenue: 10_400_000, flowStockValue: 6_290_000 },
        { label: 'Sab', posRevenue: 12_150_000, flowStockValue: 7_180_000 },
      ],
      reportRows,
    },
    licenses: [
      ownerBasicLicense,
      paidLicense1,
      paidLicense2,
      paidLicense3,
      trialLicense2,
      trialLicense3,
      paidLicense4,
    ],
    orders: [
      {
        orderId: 'VELO-ORD-20261201-9104',
        ownerId: 'owner-sari',
        ownerEmail: 'sari@warungnusantara.id',
        ownerName: 'Sari Dewi',
        planId: 'pro_bundle',
        billingCycle: 'annual',
        grossAmount: 750_000,
        status: 'settlement',
        snapToken: 'snap-sandbox-9104',
        redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap-sandbox-9104',
        createdAt: '2026-12-01T07:55:00.000Z',
        settledAt: '2026-12-01T08:00:00.000Z',
      },
      {
        orderId: 'VELO-ORD-20261210-3382',
        ownerId: 'owner-hendro',
        ownerEmail: 'hendro@bengkelmaju.co.id',
        ownerName: 'Hendro Wijaya',
        planId: 'flow_addon',
        billingCycle: 'monthly',
        grossAmount: 49_000,
        status: 'settlement',
        snapToken: 'snap-sandbox-3382',
        redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap-sandbox-3382',
        createdAt: '2026-12-10T09:10:00.000Z',
        settledAt: '2026-12-10T09:15:00.000Z',
      },
      {
        orderId: 'VELO-ORD-20261214-5521',
        ownerId: 'owner-rina',
        ownerEmail: 'rina@rotihangat.id',
        ownerName: 'Rina Marlina',
        planId: 'hris_addon',
        billingCycle: 'annual',
        grossAmount: 390_000,
        status: 'settlement',
        snapToken: 'snap-sandbox-5521',
        redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap-sandbox-5521',
        createdAt: '2026-12-14T11:25:00.000Z',
        settledAt: '2026-12-14T11:30:00.000Z',
      },
      {
        orderId: 'VELO-ORD-20261218-2491',
        ownerId: 'owner-nina',
        ownerEmail: 'nina@salonanggun.id',
        ownerName: 'Nina Kartika',
        planId: 'pro_bundle',
        billingCycle: 'annual',
        grossAmount: 750_000,
        status: 'settlement',
        snapToken: 'snap-sandbox-2491',
        redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap-sandbox-2491',
        createdAt: '2026-12-18T12:55:00.000Z',
        settledAt: '2026-12-18T13:00:00.000Z',
      },
      {
        orderId: 'VELO-ORD-20261224-8820',
        ownerId: 'owner-budi',
        ownerEmail: 'budi@kopinusantara.id',
        ownerName: 'Budi Santoso',
        planId: 'pro_bundle',
        billingCycle: 'monthly',
        grossAmount: 75_000,
        status: 'pending',
        snapToken: 'snap-sandbox-8820',
        redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap-sandbox-8820',
        createdAt: isoNow,
      },
    ],
    emailLogs: [
      {
        id: 'eml-1',
        recipient: 'sari@warungnusantara.id',
        subject: 'Lisensi Tahunan Velo PRO Bundle Aktif',
        template: 'paid_license',
        licenseKey: paidLicense1.licenseKey,
        status: 'sent',
        sentAt: '2026-12-01T08:01:00.000Z',
      },
      {
        id: 'eml-2',
        recipient: 'hendro@bengkelmaju.co.id',
        subject: 'Lisensi Bulanan Add-on Velo Flow Aktif',
        template: 'paid_license',
        licenseKey: paidLicense2.licenseKey,
        status: 'sent',
        sentAt: '2026-12-10T09:16:00.000Z',
      },
      {
        id: 'eml-3',
        recipient: 'rina@rotihangat.id',
        subject: 'Lisensi Tahunan Add-on Velo HRIS + ESS Aktif',
        template: 'paid_license',
        licenseKey: paidLicense3.licenseKey,
        status: 'sent',
        sentAt: '2026-12-14T11:31:00.000Z',
      },
      {
        id: 'eml-4',
        recipient: 'dimas@minimarketsegar.id',
        subject: 'Aktivasi Trial 14 Hari Velo PRO Bundle Berhasil',
        template: 'trial_welcome',
        licenseKey: trialLicense2.licenseKey,
        status: 'sent',
        sentAt: '2026-12-21T14:21:00.000Z',
      },
      {
        id: 'eml-5',
        recipient: 'nina@salonanggun.id',
        subject: 'Lisensi Tahunan Velo PRO Bundle Aktif',
        template: 'paid_license',
        licenseKey: paidLicense4.licenseKey,
        status: 'sent',
        sentAt: '2026-12-18T13:02:00.000Z',
      },
    ],
    pendingOtps: {},
    pendingCaptchas: {},
    verifiedRegTokens: {},
    processedOps: {},
    moduleOps: createDefaultModuleOpsState(),
  };
}

let cachedState: VeloDatabaseState | null = null;

function normalizeLoadedState(state: VeloDatabaseState): VeloDatabaseState {
  if (!state.subsPayment) {
    state.subsPayment = createDefaultSubsPaymentConfig();
  }
  if (!state.moduleOps) {
    state.moduleOps = createDefaultModuleOpsState();
  }
  if (!state.pendingCaptchas) {
    state.pendingCaptchas = {};
  }
  if (!state.verifiedRegTokens) {
    state.verifiedRegTokens = {};
  }
  if (!state.developerAccount) {
    state.developerAccount = {
      email: 'dev@velo-ecosystem.id',
      name: 'Developer Admin',
      phone: '081190002026',
      passcodeHash: hashSecretScrypt('VELO-DEV-2026'),
    };
  }
  if (!state.developerAccount.phone) {
    state.developerAccount.phone = '081190002026';
  }
  if (!state.ownerCredentials) {
    state.ownerCredentials = {
      'budi@kopinusantara.id': {
        ownerId: 'owner-budi',
        email: 'budi@kopinusantara.id',
        name: 'Budi Santoso',
        businessName: 'Kopi Nusantara Group',
        phone: '081280001001',
        businessCategory: 'fnb',
        passwordHash: hashSecretScrypt('KopiNusantara2026'),
      },
    };
  }
  if (
    state.ownerCredentials['budi@kopinusantara.id'] &&
    !state.ownerCredentials['budi@kopinusantara.id'].phone
  ) {
    state.ownerCredentials['budi@kopinusantara.id'].phone = '081280001001';
  }
  if (!state.owner.phone) {
    state.owner.phone =
      state.ownerCredentials[state.owner.email?.toLowerCase() ?? '']?.phone ?? '081280001001';
  }
  const settledEmails = new Set(
    (state.orders ?? [])
      .filter((o) => o.status === 'settlement')
      .map((o) => o.ownerEmail.toLowerCase()),
  );
  state.licenses = (state.licenses ?? []).map((lic) => {
    const emailLower = lic.ownerEmail.toLowerCase();
    return {
      ...lic,
      businessName:
        lic.businessName ||
        inferBusinessNameFromLicense(
          lic.ownerName,
          lic.ownerEmail,
          state.owner?.businessName || 'Kopi Nusantara Group',
        ),
      isNewUser:
        typeof lic.isNewUser === 'boolean'
          ? lic.isNewUser
          : lic.isTrial && !settledEmails.has(emailLower),
    };
  });
  return state;
}

export async function getDbState(): Promise<VeloDatabaseState> {
  if (cachedState) {
    return cachedState;
  }
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      cachedState = normalizeLoadedState(JSON.parse(raw) as VeloDatabaseState);
      return cachedState;
    }
  } catch {
    // Fall back to fresh seed
  }
  cachedState = await createInitialSeedState();
  persistDbState(cachedState);
  return cachedState;
}

export function persistDbState(state: VeloDatabaseState): void {
  cachedState = state;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Ignore non-writable FS
  }
}

export function buildHubSnapshot(state: VeloDatabaseState): HubStateSnapshot {
  const ownerLicense =
    state.licenses.find(
      (l) => !l.isDemo && l.ownerEmail.toLowerCase() === state.owner.email.toLowerCase(),
    ) ??
    state.licenses.find((l) => !l.isDemo) ??
    state.licenses[0];

  const { midtransServerKeyMasked: _omit, ...publicSubsPayment } =
    state.subsPayment ?? createDefaultSubsPaymentConfig();

  return {
    owner: state.owner,
    license: ownerLicense,
    pricingPlans: state.pricingPlans,
    storePayment: state.storePayment,
    subsPayment: publicSubsPayment,
    notifications: state.notifications,
    branches: state.branches,
    accounts: state.accounts,
    approvals: state.approvals,
    auditLogs: state.auditLogs.filter((entry) => (entry.module as string) !== 'ess'),
    analytics: state.analytics,
  };
}

export function buildSubsDashboard(state: VeloDatabaseState): SubsDashboardData {
  const settledOrders = state.orders.filter((o) => o.status === 'settlement');
  const totalRevenueIdr = settledOrders.reduce((sum, o) => sum + o.grossAmount, 0);
  const activeTrials = state.licenses.filter((l) => l.isTrial && !l.revoked).length;
  const activePaid = state.licenses.filter((l) => !l.isTrial && !l.revoked && l.planId !== 'basic').length;
  const revokedCount = state.licenses.filter((l) => Boolean(l.revoked)).length;
  const totalPool = activeTrials + activePaid || 1;
  const conversionRatePct = Math.round((activePaid / totalPool) * 100);

  return {
    developerProfile: {
      name: state.developerAccount.name,
      email: state.developerAccount.email,
      phone: state.developerAccount.phone,
    },
    licenses: state.licenses,
    orders: state.orders,
    emailLogs: state.emailLogs,
    pricingPlans: state.pricingPlans,
    paymentConfig: state.subsPayment ?? createDefaultSubsPaymentConfig(),
    metrics: {
      totalRevenueIdr,
      activeTrials,
      activePaid,
      conversionRatePct,
      revokedCount,
      monthlySeries: [
        { month: 'Jul', trials: 18, paid: 7, revenueMillions: 1.45 },
        { month: 'Agu', trials: 24, paid: 11, revenueMillions: 2.18 },
        { month: 'Sep', trials: 29, paid: 15, revenueMillions: 2.84 },
        { month: 'Okt', trials: 26, paid: 18, revenueMillions: 3.42 },
        { month: 'Nov', trials: 34, paid: 22, revenueMillions: 4.15 },
        {
          month: 'Des',
          trials: 32 + activeTrials,
          paid: 24 + activePaid,
          revenueMillions: Number(((4_200_000 + totalRevenueIdr) / 1_000_000).toFixed(2)),
        },
      ],
    },
  };
}

export async function issueLicenseRecord(
  state: VeloDatabaseState,
  params: {
    ownerId: string;
    ownerName: string;
    ownerEmail: string;
    businessName?: string;
    isNewUser?: boolean;
    planId: PlanId;
    isTrial: boolean;
    durationDays: number;
    template: EmailLogRecord['template'];
    subject: string;
  },
): Promise<LicensePayload> {
  const plan = getPlanById(params.planId, state.pricingPlans);
  const now = new Date();
  const expires = new Date(now.getTime() + params.durationDays * 86400_000);
  const existingIdx = state.licenses.findIndex(
    (l) => !l.isDemo && l.ownerEmail.toLowerCase() === params.ownerEmail.toLowerCase(),
  );
  const existingLicense = existingIdx >= 0 ? state.licenses[existingIdx] : undefined;
  const resolvedBusiness =
    params.businessName?.trim() ||
    existingLicense?.businessName ||
    inferBusinessNameFromLicense(
      params.ownerName,
      params.ownerEmail,
      state.owner?.businessName || 'Kopi Nusantara Group',
    );
  const resolvedIsNewUser =
    typeof params.isNewUser === 'boolean'
      ? params.isNewUser
      : existingLicense
        ? false
        : true;

  const signed = await signLicensePayload(
    {
      licenseKey: generateLicenseKeyString(params.planId, params.isTrial),
      ownerId: params.ownerId,
      ownerName: params.ownerName,
      ownerEmail: params.ownerEmail,
      businessName: resolvedBusiness,
      isNewUser: resolvedIsNewUser,
      isDemo: false,
      planId: params.planId,
      modules: plan.modules,
      isTrial: params.isTrial,
      issuedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      revoked: false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  if (existingIdx >= 0) {
    state.licenses[existingIdx] = signed;
  } else {
    state.licenses.unshift(signed);
  }

  state.emailLogs.unshift({
    id: `eml-${Date.now()}`,
    recipient: params.ownerEmail,
    subject: params.subject,
    template: params.template,
    licenseKey: signed.licenseKey,
    status: 'sent',
    sentAt: now.toISOString(),
  });

  return signed;
}

export async function upsertDemoLicenseRecord(
  state: VeloDatabaseState,
  params: {
    ownerEmail: string;
    ownerName: string;
    businessName?: string;
    startedAt: string;
    expiresAt: string;
  },
): Promise<{ license: LicensePayload; created: boolean }> {
  const cleanEmail = params.ownerEmail.trim().toLowerCase() || 'demo-lokal@velo.sim';
  const cleanName = params.ownerName.trim() || 'Owner Simulasi';
  const cleanBiz = params.businessName?.trim() || 'Kedai Simulasi Nusantara (Demo)';

  const existingIdx = state.licenses.findIndex(
    (l) => Boolean(l.isDemo) && l.ownerEmail.toLowerCase() === cleanEmail,
  );

  const keyHash = crypto
    .createHash('sha256')
    .update(cleanEmail)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();

  const signed = await signLicensePayload(
    {
      licenseKey:
        existingIdx >= 0 ? state.licenses[existingIdx].licenseKey : `VELO-DEMO-${keyHash}-14D`,
      ownerId: `demo-${cleanEmail.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'local'}`,
      ownerName: cleanName,
      ownerEmail: cleanEmail,
      businessName: cleanBiz,
      isNewUser: true,
      isDemo: true,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: true,
      issuedAt: params.startedAt,
      expiresAt: params.expiresAt,
      revoked: existingIdx >= 0 ? Boolean(state.licenses[existingIdx].revoked) : false,
    },
    DEFAULT_LICENSE_SECRET,
  );

  const created = existingIdx < 0;
  if (existingIdx >= 0) {
    state.licenses[existingIdx] = signed;
  } else {
    state.licenses.unshift(signed);
    state.emailLogs.unshift({
      id: `eml-demo-${Date.now()}`,
      recipient: cleanEmail,
      subject: '[Velo Subs] Aktivasi Akun Demo Lokal 14 Hari (Semua Modul Terbuka)',
      template: 'trial_welcome',
      licenseKey: signed.licenseKey,
      status: 'sent',
      sentAt: new Date().toISOString(),
    });
  }

  return { license: signed, created };
}

export function applySyncOpToState(state: VeloDatabaseState, op: OfflineSyncOp): { duplicate: boolean } {
  if (state.processedOps[op.opId]) {
    return { duplicate: true };
  }

  const now = new Date().toISOString();
  state.processedOps[op.opId] = {
    processedAt: now,
    action: op.action,
    module: op.module,
  };

  if (!state.moduleOps) {
    state.moduleOps = createDefaultModuleOpsState();
  }

  const unitName = String(op.payload.unitName ?? 'Cabang Kemang');
  const actor = String(op.payload.actor ?? 'Operator');
  const role = (op.payload.role as AuditLogEntry['role']) ?? 'pos_admin';
  const branch = state.branches.find((b) => b.name === unitName);
  if (branch) {
    branch.syncStatus = 'online';
    branch.lastSyncAt = now;
  }

  // 1. VELO POS -> VELO FLOW (BOM & Stock Deduction, Atomic + Idempotent)
  if (op.module === 'pos' && op.action === 'checkout') {
    const items = Array.isArray(op.payload.items)
      ? (op.payload.items as Array<{ productId: string; name: string; qty: number; priceIdr: number }>)
      : [];
    const totalIdr = Number(op.payload.totalIdr ?? 0);
    const sale: PosSaleRecord = {
      id: `TRX-${Date.now().toString().slice(-6)}`,
      opId: op.opId,
      branchId: String(op.payload.branchId ?? 'br-pusat'),
      branchName: unitName,
      cashier: actor,
      paymentMethod: (op.payload.paymentMethod as PosSaleRecord['paymentMethod']) ?? 'Tunai',
      totalIdr,
      items,
      status: 'completed',
      createdAt: now,
    };
    state.moduleOps.sales.unshift(sale);

    for (const item of items) {
      const prod = state.moduleOps.products.find((p) => p.id === item.productId);
      if (!prod) continue;
      if (typeof prod.stock === 'number') {
        prod.stock = Math.max(0, prod.stock - item.qty);
      }
      if (prod.bomRecipe && prod.bomRecipe.length > 0) {
        for (const ing of prod.bomRecipe) {
          const mat = state.moduleOps.materials.find((m) => m.id === ing.materialId);
          if (mat) {
            const deductQty = ing.qtyPerUnit * item.qty;
            mat.stock = Math.max(0, mat.stock - deductQty);
            mat.updatedAt = now;
            if (mat.stock <= mat.minStock) {
              state.notifications.unshift({
                id: `notif-${Date.now()}-${mat.id}`,
                title: `Stok Menipis: ${mat.name}`,
                message: `Sisa ${mat.stock} ${mat.unit} (batas min ${mat.minStock} ${mat.unit}).`,
                targetNav: 'dashboard',
                read: false,
                createdAt: now,
              });
            }
          }
        }
      }
    }

    const ledger: FlowLedgerRecord = {
      id: `FLW-${Date.now().toString().slice(-6)}`,
      opId: op.opId,
      warehouseId: String(op.payload.warehouseId ?? 'br-pusat'),
      type: 'bom_deduct',
      title: `Potong Stok Otomatis dari ${sale.id}`,
      actor,
      role,
      deltaLabel: `${items.length} menu terjual`,
      amountIdr: totalIdr,
      status: 'recorded',
      createdAt: now,
    };
    state.moduleOps.flowLedger.unshift(ledger);
  }

  // 2. VELO POS -> OWNER HUB APPROVAL (Cancel Request)
  if (op.module === 'pos' && op.action === 'cancel_request') {
    const saleId = String(op.payload.saleId ?? '');
    const sale = state.moduleOps.sales.find((s) => s.id === saleId);
    if (sale) sale.status = 'cancel_requested';
    state.approvals.unshift({
      id: `apr-${Date.now()}`,
      title: `Batal Transaksi ${saleId}`,
      unitName,
      category: 'fnb',
      module: 'pos',
      submittedBy: actor,
      submittedAt: now,
      amountIdr: sale?.totalIdr ?? 0,
      itemCount: sale?.items.length ?? 1,
      status: 'pending',
    });
  }

  // 3. VELO FLOW (Opname / Restock / Retur / Piutang)
  if (op.module === 'flow') {
    const materialId = String(op.payload.materialId ?? '');
    const delta = Number(op.payload.delta ?? 0);
    const mat = state.moduleOps.materials.find((m) => m.id === materialId);
    if (mat && delta !== 0 && op.action !== 'retur') {
      mat.stock = Math.max(0, mat.stock + delta);
      mat.updatedAt = now;
      const linkedProd = state.moduleOps.products.find(
        (p) => typeof p.stock === 'number' && p.bomRecipe?.some((b) => b.materialId === mat.id),
      );
      if (linkedProd) linkedProd.stock = mat.stock;
    }

    const flowRec: FlowLedgerRecord = {
      id: `FLW-${Date.now().toString().slice(-6)}`,
      opId: op.opId,
      warehouseId: mat?.warehouseId ?? String(op.payload.warehouseId ?? 'br-pusat'),
      type: (op.action as FlowLedgerRecord['type']) || 'opname',
      title: String(op.payload.title ?? `${op.action} ${mat?.name ?? ''}`),
      actor,
      role,
      deltaLabel: String(op.payload.deltaLabel ?? `${delta >= 0 ? '+' : ''}${delta}`),
      amountIdr: Number(op.payload.amountIdr ?? 0),
      status: op.action === 'opname' && role === 'flow_crew' ? 'pending_approval' : 'recorded',
      createdAt: now,
    };
    state.moduleOps.flowLedger.unshift(flowRec);
  }

  // 4. VELO HRIS (Shift Update)
  if (op.module === 'hris' && op.action === 'update_shift') {
    const empId = String(op.payload.employeeId ?? '');
    const emp = state.moduleOps.employees.find((e) => e.id === empId);
    if (emp) {
      emp.shiftLabel = String(op.payload.shiftLabel ?? emp.shiftLabel);
    }
  }

  // 5. VELO ESS (Clock In / Out — automatically excluded from Owner Audit Log)
  if (op.module === 'ess' && (op.action === 'clock_in' || op.action === 'clock_out')) {
    const empId = String(op.payload.employeeId ?? 'emp-1');
    const emp = state.moduleOps.employees.find((e) => e.id === empId);
    const att: EssAttendanceRecord = {
      id: `ATT-${Date.now().toString().slice(-6)}`,
      opId: op.opId,
      employeeId: empId,
      employeeName: emp?.fullName ?? actor,
      branchName: emp?.branchName ?? unitName,
      type: op.action,
      faceVerified: Boolean(op.payload.faceVerified ?? true),
      gpsLabel: String(op.payload.gpsLabel ?? '-6.2615, 106.8106 (Dalam Radius 25m)'),
      timestamp: now,
    };
    state.moduleOps.attendances.unshift(att);
    if (op.action === 'clock_in' && emp) {
      emp.presentDays += 1;
    }
  }

  const audit = createAuditLogEntry({
    module: op.module,
    actor,
    role,
    action: `${op.action} (${op.module.toUpperCase()})`,
    target: String(op.payload.target ?? op.opId),
    unitName,
  });
  if (audit) {
    state.auditLogs.unshift(audit);
  }

  return { duplicate: false };
}
