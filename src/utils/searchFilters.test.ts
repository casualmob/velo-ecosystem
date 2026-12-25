import assert from 'node:assert/strict';
import test from 'node:test';
import { VELO_PRICING_PLANS } from '../../packages/shared/src/pricing';
import type {
  AnalyticsReportRow,
  ApprovalBatchItem,
  AuditLogEntry,
  BranchUnitRecord,
  EmailLogRecord,
  LicensePayload,
  MidtransOrderRecord,
  UserAccountRecord,
} from '../../packages/shared/src/types';
import {
  filterHubAccounts,
  filterHubApprovals,
  filterHubAuditLogs,
  filterHubBranches,
  filterHubReportRows,
  filterPricingPlans,
  filterSubsEmails,
  filterSubsLicenses,
  filterSubsMonthlySeries,
  filterSubsOrders,
  matchesSearchQuery,
} from './searchFilters';

test('matchesSearchQuery handles empty queries, multi-word cross-field tokens, and case insensitivity', () => {
  assert.equal(matchesSearchQuery('', ['Cabang Kemang']), true);
  assert.equal(matchesSearchQuery('   ', ['Cabang Kemang']), true);
  assert.equal(matchesSearchQuery('kemang fnb', ['Cabang Kemang', 'fnb', 'Jakarta']), true);
  assert.equal(matchesSearchQuery('KEMANG BANDUNG', ['Cabang Kemang', 'fnb']), false);
});

test('Velo Hub filters search across approvals, branches, accounts, audit logs, and analytics rows', () => {
  const approvals: ApprovalBatchItem[] = [
    {
      id: 'apr-1',
      title: 'Opname Kopi',
      unitName: 'Gudang Pusat',
      category: 'fnb',
      module: 'flow',
      submittedBy: 'fajar_crew',
      submittedAt: '2026-12-24 09:00',
      amountIdr: 1000000,
      itemCount: 5,
      status: 'pending',
    },
    {
      id: 'apr-2',
      title: 'Shift Kasir',
      unitName: 'Cabang Kemang',
      category: 'fnb',
      module: 'hris',
      submittedBy: 'dewi_hris',
      submittedAt: '2026-12-24 10:00',
      amountIdr: 500000,
      itemCount: 2,
      status: 'approved',
    },
  ];
  assert.equal(filterHubApprovals(approvals, 'all', 'kemang').length, 1);
  assert.equal(filterHubApprovals(approvals, 'pending', 'kemang').length, 0);

  const branches: BranchUnitRecord[] = [
    {
      id: 'b1',
      name: 'Cabang Kemang',
      type: 'branch',
      category: 'fnb',
      address: 'Jl. Kemang Raya',
      activeDevices: 3,
      syncStatus: 'online',
      lastSyncAt: '2026-12-24T00:00:00Z',
    },
    {
      id: 'b2',
      name: 'Gudang Sparepart',
      type: 'warehouse',
      category: 'bengkel',
      address: 'Jl. Bekasi',
      activeDevices: 2,
      syncStatus: 'online',
      lastSyncAt: '2026-12-24T00:00:00Z',
    },
  ];
  assert.equal(filterHubBranches(branches, 'bengkel gudang').length, 1);

  const accounts: UserAccountRecord[] = [
    {
      id: 'u1',
      username: 'siti_kasir',
      fullName: 'Siti Rahmawati',
      email: 'siti@kopi.id',
      role: 'pos_kasir',
      appModule: 'pos',
      assignedUnitId: 'b1',
      assignedUnitName: 'Cabang Kemang',
      active: true,
      lastActiveAt: '2026-12-24T00:00:00Z',
    },
  ];
  assert.equal(filterHubAccounts(accounts, 'siti kemang').length, 1);
  assert.equal(filterHubAccounts(accounts, 'nonaktif').length, 0);

  const logs: AuditLogEntry[] = [
    {
      id: 'l1',
      module: 'flow',
      actor: 'raka_pengawas',
      role: 'flow_pengawas',
      action: 'Approve Opname',
      target: 'BATCH-991',
      timestamp: '2026-12-24T00:00:00Z',
      unitName: 'Gudang Pusat',
    },
  ];
  assert.equal(filterHubAuditLogs(logs, 'BATCH-991').length, 1);

  const rows: AnalyticsReportRow[] = [
    {
      id: 'r1',
      date: '2026-12-24',
      unitName: 'Cabang Dago',
      category: 'retail',
      transactions: 40,
      posRevenueIdr: 4200000,
      bomCostIdr: 1800000,
      paymentMethod: 'QRIS Statis',
    },
  ];
  assert.equal(filterHubReportRows(rows, 'dago qris').length, 1);
  assert.equal(filterHubReportRows(rows, 'mandiri').length, 0);
});

test('Velo Subs filters search across licenses, orders, emails, plans, and monthly series', () => {
  const licenses: LicensePayload[] = [
    {
      licenseKey: 'VELO-PRO-1234',
      ownerId: 'o1',
      ownerName: 'Sari Dewi',
      ownerEmail: 'sari@warung.id',
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: false,
      issuedAt: '2026-12-01T00:00:00Z',
      expiresAt: '2027-12-01T00:00:00Z',
      signature: 'sig',
    },
  ];
  assert.equal(filterSubsLicenses(licenses, VELO_PRICING_PLANS, 'PRO Bundle').length, 1);
  assert.equal(filterSubsLicenses(licenses, VELO_PRICING_PLANS, 'sari@warung').length, 1);

  const orders: MidtransOrderRecord[] = [
    {
      orderId: 'ORD-7788',
      ownerId: 'o2',
      ownerName: 'Hendro Wijaya',
      ownerEmail: 'hendro@bengkel.id',
      planId: 'flow_addon',
      billingCycle: 'monthly',
      grossAmount: 49000,
      status: 'settlement',
      snapToken: 'tok',
      redirectUrl: 'https://example.com',
      createdAt: '2026-12-20T00:00:00Z',
    },
  ];
  assert.equal(filterSubsOrders(orders, VELO_PRICING_PLANS, 'hendro').length, 1);
  assert.equal(filterSubsOrders(orders, VELO_PRICING_PLANS, 'Velo Flow').length, 1);

  const emails: EmailLogRecord[] = [
    {
      id: 'e1',
      recipient: 'budi@kopi.id',
      subject: '[Velo Subs OTP] Kode Verifikasi',
      template: 'trial_welcome',
      licenseKey: 'VELO-TRIAL-1',
      status: 'sent',
      sentAt: '2026-12-24T00:00:00Z',
    },
  ];
  assert.equal(filterSubsEmails(emails, 'OTP budi').length, 1);

  assert.equal(filterPricingPlans(VELO_PRICING_PLANS, 'hris').length, 2);

  const series = [
    { month: 'Jul', trials: 10, paid: 5, revenueMillions: 2.1 },
    { month: 'Des', trials: 25, paid: 14, revenueMillions: 6.4 },
  ];
  assert.equal(filterSubsMonthlySeries(series, 'des').length, 1);
});
