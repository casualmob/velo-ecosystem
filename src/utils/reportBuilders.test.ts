import assert from 'node:assert/strict';
import test from 'node:test';
import { VELO_PRICING_PLANS } from '../../packages/shared/src/pricing';
import type {
  HubStateSnapshot,
  LicensePayload,
  MidtransOrderRecord,
} from '../../packages/shared/src/types';
import {
  buildHubSummaryReport,
  buildVeloSubsLicenseReport,
} from './reportBuilders';

test('buildVeloSubsLicenseReport outputs all 7 required fields and distinct color styling for Tipe & Pengguna Baru/Lama', () => {
  const licenses: LicensePayload[] = [
    {
      licenseKey: 'VELO-PRO-WARUNG-9104',
      ownerId: 'o1',
      ownerName: 'Sari Dewi',
      ownerEmail: 'sari@warungnusantara.id',
      businessName: 'Warung Nusantara',
      isNewUser: false,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: false,
      issuedAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2027-12-01T00:00:00.000Z',
      revoked: false,
      signature: 'sig',
    },
    {
      licenseKey: 'VELO-TRIAL-MART-7740',
      ownerId: 'o2',
      ownerName: 'Dimas Pratama',
      ownerEmail: 'dimas@minimarketsegar.id',
      businessName: 'Minimarket Segar',
      isNewUser: true,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: true,
      issuedAt: '2026-12-21T00:00:00.000Z',
      expiresAt: '2027-01-04T00:00:00.000Z',
      revoked: false,
      signature: 'sig',
    },
    {
      licenseKey: 'VELO-DEMO-ABCDEF-14D',
      ownerId: 'demo-local',
      ownerName: 'Rani Simulasi',
      ownerEmail: 'rani@demo.local',
      businessName: 'Kedai Simulasi (Demo)',
      isNewUser: true,
      isDemo: true,
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: true,
      issuedAt: '2026-12-24T00:00:00.000Z',
      expiresAt: '2027-01-07T00:00:00.000Z',
      revoked: false,
      signature: 'sig',
    },
  ];
  const orders: MidtransOrderRecord[] = [
    {
      orderId: 'ORD-1',
      ownerId: 'o1',
      ownerEmail: 'sari@warungnusantara.id',
      ownerName: 'Sari Dewi',
      planId: 'pro_bundle',
      billingCycle: 'annual',
      grossAmount: 750000,
      status: 'settlement',
      snapToken: 't',
      redirectUrl: 'https://example.com',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const report = buildVeloSubsLicenseReport(
    licenses,
    VELO_PRICING_PLANS,
    orders,
    Date.parse('2026-12-25T00:00:00.000Z'),
  );

  assert.deepEqual(report.headers.slice(0, 7), [
    'Email',
    'Nama',
    'Unit Usaha',
    'Paket',
    'Tipe',
    'Status',
    'Pengguna Baru / Lama',
  ]);
  assert.equal(report.rows.length, 3);
  assert.equal(report.rows[0][0], 'sari@warungnusantara.id');
  assert.equal(report.rows[0][1], 'Sari Dewi');
  assert.equal(report.rows[0][2], 'Warung Nusantara');
  assert.equal(report.rows[0][3], 'Velo PRO Bundle');
  assert.equal(report.rows[0][4], 'Berbayar');
  assert.equal(report.rows[0][5], 'Aktif');
  assert.equal(report.rows[0][6], 'Pengguna Lama');

  assert.equal(report.rows[1][4], 'Trial 14 Hari');
  assert.equal(report.rows[1][6], 'Pengguna Baru');
  assert.equal(report.rows[2][4], 'Demo Lokal (14H)');

  // Verify distinct cell fill colors for Tipe (col 4) and Pengguna Baru/Lama (col 6)
  assert.notEqual(report.cellStyles['0:4'].fillHex, report.cellStyles['1:4'].fillHex);
  assert.notEqual(report.cellStyles['1:4'].fillHex, report.cellStyles['2:4'].fillHex);
  assert.notEqual(report.cellStyles['0:6'].fillHex, report.cellStyles['1:6'].fillHex);
});

test('buildHubSummaryReport accurately aggregates all branches and filters per specific branch', () => {
  const snapshot: HubStateSnapshot = {
    owner: {
      id: 'owner-budi',
      name: 'Budi Santoso',
      email: 'budi@kopinusantara.id',
      businessName: 'Kopi Nusantara Group',
      loggedInWithGoogle: true,
      otpVerifiedForTrial: true,
      backupPath: 'backup.json',
      lastBackupAt: '2026-12-24T00:00:00Z',
    },
    license: {
      licenseKey: 'VELO-PRO-1',
      ownerId: 'owner-budi',
      ownerName: 'Budi Santoso',
      ownerEmail: 'budi@kopinusantara.id',
      planId: 'pro_bundle',
      modules: ['pos', 'flow', 'hris', 'ess'],
      isTrial: false,
      issuedAt: '2026-12-01T00:00:00Z',
      expiresAt: '2027-12-01T00:00:00Z',
      signature: 'sig',
    },
    pricingPlans: VELO_PRICING_PLANS,
    storePayment: {
      activeMethod: 'qris_static',
      midtransMerchantId: 'M1',
      midtransClientKey: 'C1',
      midtransServerKeyMasked: 'S1',
      midtransEnvironment: 'sandbox',
      qrisMerchantName: 'Kopi Nusantara',
      qrisNmid: 'ID1',
      qrisImageDataUrl: '',
      updatedAt: '2026-12-24T00:00:00Z',
    },
    notifications: [],
    branches: [
      {
        id: 'b1',
        name: 'Cabang Kemang',
        type: 'branch',
        category: 'fnb',
        address: 'Jakarta',
        activeDevices: 3,
        syncStatus: 'online',
        lastSyncAt: '2026-12-24T00:00:00Z',
      },
      {
        id: 'b2',
        name: 'Cabang Dago Bandung',
        type: 'branch',
        category: 'retail',
        address: 'Bandung',
        activeDevices: 2,
        syncStatus: 'online',
        lastSyncAt: '2026-12-24T00:00:00Z',
      },
    ],
    accounts: [],
    approvals: [
      {
        id: 'a1',
        title: 'Retur',
        unitName: 'Cabang Kemang',
        category: 'fnb',
        module: 'flow',
        submittedBy: 'maya',
        submittedAt: '2026-12-24',
        amountIdr: 500000,
        itemCount: 3,
        status: 'pending',
      },
      {
        id: 'a2',
        title: 'Shift',
        unitName: 'Cabang Dago Bandung',
        category: 'retail',
        module: 'hris',
        submittedBy: 'dewi',
        submittedAt: '2026-12-24',
        amountIdr: 700000,
        itemCount: 2,
        status: 'approved',
      },
    ],
    auditLogs: [],
    analytics: {
      dailySales: [],
      reportRows: [
        {
          id: 'r1',
          date: '2026-12-24',
          unitName: 'Cabang Kemang',
          category: 'fnb',
          transactions: 100,
          posRevenueIdr: 8000000,
          bomCostIdr: 3000000,
          paymentMethod: 'QRIS Statis',
        },
        {
          id: 'r2',
          date: '2026-12-24',
          unitName: 'Cabang Dago Bandung',
          category: 'retail',
          transactions: 50,
          posRevenueIdr: 4000000,
          bomCostIdr: 2000000,
          paymentMethod: 'Midtrans Toko',
        },
      ],
    },
  };

  const allReport = buildHubSummaryReport(snapshot, 'ALL');
  assert.equal(allReport.kpis.totalRevenueIdr, 12000000);
  assert.equal(allReport.kpis.totalBomCostIdr, 5000000);
  assert.equal(allReport.kpis.grossProfitIdr, 7000000);
  assert.equal(allReport.kpis.totalTransactions, 150);
  assert.equal(allReport.kpis.unitCount, 2);
  assert.equal(allReport.rows.length, 2);
  assert.equal(allReport.tableRows.length, 3); // 2 rows + TOTAL row

  const kemangReport = buildHubSummaryReport(snapshot, 'Cabang Kemang');
  assert.equal(kemangReport.kpis.totalRevenueIdr, 8000000);
  assert.equal(kemangReport.kpis.totalBomCostIdr, 3000000);
  assert.equal(kemangReport.kpis.grossProfitIdr, 5000000);
  assert.equal(kemangReport.kpis.totalTransactions, 100);
  assert.equal(kemangReport.kpis.unitCount, 1);
  assert.equal(kemangReport.kpis.approvalPending, 1);
  assert.equal(kemangReport.kpis.approvalApproved, 0);
  assert.equal(kemangReport.rows.length, 1);
});
