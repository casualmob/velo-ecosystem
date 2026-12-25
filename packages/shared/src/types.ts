export type VeloModuleId = 'pos' | 'flow' | 'hris' | 'ess';
export type AuditModuleId = 'hub' | 'pos' | 'flow' | 'hris';
export type WarehouseCategory = 'fnb' | 'retail' | 'bengkel';
export type OtpDeliveryChannel = 'email' | 'whatsapp' | 'sms';

export type UserRole =
  | 'owner'
  | 'pos_admin'
  | 'pos_kasir'
  | 'flow_admin'
  | 'flow_finance'
  | 'flow_pengawas'
  | 'flow_crew'
  | 'hris_admin'
  | 'ess_karyawan';

export type PlanId = 'basic' | 'flow_addon' | 'hris_addon' | 'pro_bundle';

export interface PricingPlan {
  id: PlanId;
  name: string;
  tagline: string;
  modules: VeloModuleId[];
  monthlyPriceIdr: number;
  annualPriceIdr: number;
  policy: string;
  features: string[];
}

export interface VeloAppInfo {
  id: VeloModuleId;
  name: string;
  legacyName: string;
  platforms: string;
  summary: string;
  roles: string[];
  highlights: string[];
  accentHex: string;
}

export interface UserAccountRecord {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: UserRole;
  appModule: VeloModuleId | 'hub';
  assignedUnitId: string;
  assignedUnitName: string;
  active: boolean;
  pinCode?: string;
  avatarUrl?: string;
  lastActiveAt: string;
}

export interface BranchUnitRecord {
  id: string;
  name: string;
  type: 'branch' | 'warehouse';
  category: WarehouseCategory;
  address: string;
  activeDevices: number;
  syncStatus: 'online' | 'queued' | 'offline';
  lastSyncAt: string;
}

export interface ApprovalBatchItem {
  id: string;
  title: string;
  unitName: string;
  category: WarehouseCategory;
  module: 'pos' | 'flow' | 'hris';
  submittedBy: string;
  submittedAt: string;
  amountIdr: number;
  itemCount: number;
  status: 'pending' | 'approved' | 'rejected';
  notes?: string;
}

export interface LicensePayload {
  licenseKey: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  businessName?: string;
  isNewUser?: boolean;
  isDemo?: boolean;
  planId: PlanId;
  modules: VeloModuleId[];
  isTrial: boolean;
  issuedAt: string;
  expiresAt: string;
  revoked?: boolean;
  signature: string;
}

export interface OfflineSyncOp {
  opId: string;
  sequence: number;
  module: VeloModuleId | 'hub';
  action: string;
  payload: Record<string, unknown>;
  attempts: number;
  createdAt: string;
  status: 'queued' | 'synced' | 'failed';
}

export interface AuditLogEntry {
  id: string;
  module: AuditModuleId;
  actor: string;
  role: UserRole;
  action: string;
  target: string;
  timestamp: string;
  unitName: string;
}

export interface MidtransOrderRecord {
  orderId: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  planId: PlanId;
  billingCycle: 'monthly' | 'annual';
  grossAmount: number;
  status: 'settlement' | 'pending' | 'expire' | 'cancel';
  snapToken: string;
  redirectUrl: string;
  createdAt: string;
  settledAt?: string;
}

export interface EmailLogRecord {
  id: string;
  recipient: string;
  subject: string;
  template: 'trial_welcome' | 'paid_license' | 'license_extended' | 'license_revoked';
  licenseKey: string;
  status: 'sent' | 'simulated';
  sentAt: string;
}

export interface HubNotificationItem {
  id: string;
  title: string;
  message: string;
  targetNav:
    | 'dashboard'
    | 'branches'
    | 'approvals'
    | 'accounts'
    | 'audit'
    | 'analytics'
    | 'subscription';
  targetItemId?: string;
  read: boolean;
  createdAt: string;
}

export interface StorePaymentConfig {
  activeMethod: 'midtrans_own' | 'qris_static';
  midtransMerchantId: string;
  midtransClientKey: string;
  midtransServerKeyMasked: string;
  midtransEnvironment: 'sandbox' | 'production';
  qrisMerchantName: string;
  qrisNmid: string;
  qrisImageDataUrl: string;
  updatedAt: string;
}

export interface AnalyticsReportRow {
  id: string;
  date: string;
  unitName: string;
  category: WarehouseCategory;
  transactions: number;
  posRevenueIdr: number;
  bomCostIdr: number;
  paymentMethod: string;
}

export interface SubsDashboardData {
  developerProfile?: {
    name: string;
    email: string;
    phone: string;
  };
  licenses: LicensePayload[];
  orders: MidtransOrderRecord[];
  emailLogs: EmailLogRecord[];
  pricingPlans: PricingPlan[];
  paymentConfig: StorePaymentConfig;
  metrics: {
    totalRevenueIdr: number;
    activeTrials: number;
    activePaid: number;
    conversionRatePct: number;
    revokedCount: number;
    monthlySeries: Array<{
      month: string;
      trials: number;
      paid: number;
      revenueMillions: number;
    }>;
  };
}

export type SubsActionType =
  | 'revoke'
  | 'restore'
  | 'extend_7d'
  | 'issue_manual'
  | 'resend_email';

export interface HubStateSnapshot {
  owner: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    businessName: string;
    businessCategory?: WarehouseCategory;
    loggedInWithGoogle: boolean;
    otpVerifiedForTrial: boolean;
    backupPath: string;
    lastBackupAt: string;
  };
  license: LicensePayload;
  pricingPlans: PricingPlan[];
  storePayment: StorePaymentConfig;
  subsPayment?: Omit<StorePaymentConfig, 'midtransServerKeyMasked'>;
  notifications: HubNotificationItem[];
  branches: BranchUnitRecord[];
  accounts: UserAccountRecord[];
  approvals: ApprovalBatchItem[];
  auditLogs: AuditLogEntry[];
  analytics: {
    dailySales: Array<{ label: string; posRevenue: number; flowStockValue: number }>;
    reportRows: AnalyticsReportRow[];
  };
  isDemo?: boolean;
  demoStartedAt?: string;
  demoExpiresAt?: string;
  demoDaysRemaining?: number;
}

export interface BomIngredient {
  materialId: string;
  qtyPerUnit: number;
}

export interface PosCatalogItem {
  id: string;
  barcode: string;
  name: string;
  category: WarehouseCategory;
  branchId: string;
  warehouseId: string;
  priceIdr: number;
  costPriceIdr: number;
  stock: number | null; // null when FnB BOM calculates availability from materials
  bomRecipe?: BomIngredient[];
}

export interface WarehouseMaterialItem {
  id: string;
  sku: string;
  name: string;
  category: WarehouseCategory;
  warehouseId: string;
  unit: string;
  stock: number;
  minStock: number;
  unitCostIdr: number;
  updatedAt: string;
}

export interface PosSaleRecord {
  id: string;
  opId: string;
  branchId: string;
  branchName: string;
  cashier: string;
  paymentMethod: 'Tunai' | 'QRIS' | 'Transfer' | 'EDC';
  totalIdr: number;
  items: Array<{
    productId: string;
    name: string;
    qty: number;
    priceIdr: number;
  }>;
  status: 'completed' | 'cancel_requested' | 'cancelled';
  createdAt: string;
}

export interface FlowLedgerRecord {
  id: string;
  opId: string;
  warehouseId: string;
  type: 'opname' | 'restock' | 'retur' | 'piutang_bayar' | 'bom_deduct';
  title: string;
  actor: string;
  role: UserRole;
  deltaLabel: string;
  amountIdr: number;
  status: 'recorded' | 'pending_approval' | 'settled';
  createdAt: string;
}

export interface HrisEmployeeRecord {
  id: string;
  fullName: string;
  username: string;
  role: UserRole;
  branchName: string;
  shiftLabel: string;
  baseSalaryIdr: number;
  presentDays: number;
  active: boolean;
}

export interface EssAttendanceRecord {
  id: string;
  opId: string;
  employeeId: string;
  employeeName: string;
  branchName: string;
  type: 'clock_in' | 'clock_out';
  faceVerified: boolean;
  gpsLabel: string;
  timestamp: string;
}

export interface ModuleOpsState {
  products: PosCatalogItem[];
  materials: WarehouseMaterialItem[];
  sales: PosSaleRecord[];
  flowLedger: FlowLedgerRecord[];
  employees: HrisEmployeeRecord[];
  attendances: EssAttendanceRecord[];
}
