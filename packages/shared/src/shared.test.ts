import assert from 'node:assert/strict';
import test from 'node:test';
import { hasModuleAccess, signLicensePayload, verifyLicensePayload } from './license';
import {
  getAllowedModulesForLicense,
  getEffectivePlanId,
  hasModuleAccessWithPlans,
  isRoleAllowedForLicense,
  paginateItems,
  TRIAL_DURATION_DAYS,
  VELO_PRICING_PLANS,
} from './pricing';
import { createAuditLogEntry, FifoOfflineSyncQueue, filterAuditLogs } from './syncQueue';
import type { LicensePayload, PricingPlan } from './types';

test('pricing & safe downgrade falls back to basic when trial expires without erasing POS access', () => {
  assert.equal(TRIAL_DURATION_DAYS, 14);
  const now = Date.parse('2026-12-25T00:00:00.000Z');
  const activeTrial: LicensePayload = {
    licenseKey: 'VELO-TRIAL-TEST-1001',
    ownerId: 'owner-1',
    ownerName: 'Budi Santoso',
    ownerEmail: 'owner@kopinusantara.id',
    planId: 'pro_bundle',
    modules: ['pos', 'flow', 'hris', 'ess'],
    isTrial: true,
    issuedAt: '2026-12-15T00:00:00.000Z',
    expiresAt: '2026-12-29T00:00:00.000Z',
    signature: 'sig',
  };
  assert.equal(getEffectivePlanId(activeTrial, now), 'pro_bundle');
  assert.equal(hasModuleAccess(activeTrial, 'flow', now), true);

  const expiredTrial: LicensePayload = {
    ...activeTrial,
    expiresAt: '2026-12-20T00:00:00.000Z',
  };
  assert.equal(getEffectivePlanId(expiredTrial, now), 'basic');
  assert.equal(hasModuleAccess(expiredTrial, 'pos', now), true);
  assert.equal(hasModuleAccess(expiredTrial, 'flow', now), false);
  assert.equal(hasModuleAccess(expiredTrial, 'hris', now), false);
});

test('HMAC-SHA256 license signing verifies valid payloads and rejects tampered payloads', async () => {
  const signed = await signLicensePayload({
    licenseKey: 'VELO-PRO-ABCD-4728',
    ownerId: 'owner-1',
    ownerName: 'Budi Santoso',
    ownerEmail: 'owner@kopinusantara.id',
    planId: 'pro_bundle',
    modules: ['pos', 'flow', 'hris', 'ess'],
    isTrial: false,
    issuedAt: '2026-12-01T00:00:00.000Z',
    expiresAt: '2027-12-01T00:00:00.000Z',
    revoked: false,
  });

  assert.equal(await verifyLicensePayload(signed), true);

  const tampered: LicensePayload = {
    ...signed,
    planId: 'flow_addon',
  };
  assert.equal(await verifyLicensePayload(tampered), false);
});

test('FifoOfflineSyncQueue flushes operations strictly in serial FIFO order and excludes ESS from audit logs', async () => {
  const queue = new FifoOfflineSyncQueue();
  queue.enqueue('pos', 'checkout', { total: 45000 }, 'op-1');
  queue.enqueue('flow', 'opname_submit', { sku: 'KOPI-ARABICA', qty: 12 }, 'op-2');
  queue.enqueue('flow', 'approve_batch', { batchId: 'b-10' }, 'op-3');

  const dispatchedOrder: string[] = [];
  const processedOps = new Set<string>(['op-1']);

  const summary = await queue.flush(async (op) => {
    dispatchedOrder.push(op.opId);
    if (processedOps.has(op.opId)) {
      return { ok: true, duplicate: true };
    }
    processedOps.add(op.opId);
    return { ok: true, duplicate: false };
  });

  assert.deepEqual(dispatchedOrder, ['op-1', 'op-2', 'op-3']);
  assert.equal(summary.processed, 3);
  assert.equal(summary.duplicates, 1);
  assert.equal(summary.remaining, 0);

  const essAudit = createAuditLogEntry({
    module: 'ess',
    actor: 'andi_kasir',
    role: 'ess_karyawan',
    action: 'clock_in',
    target: 'Cabang Kemang',
    unitName: 'Cabang Kemang',
  });
  assert.equal(essAudit, null);

  const posAudit = createAuditLogEntry({
    module: 'pos',
    actor: 'siti_kasir',
    role: 'pos_kasir',
    action: 'checkout',
    target: 'TRX-881',
    unitName: 'Cabang Kemang',
  });
  assert.ok(posAudit !== null);

  const filtered = filterAuditLogs([
    { ...posAudit, module: 'pos' },
    { ...posAudit, id: 'aud-ess', module: 'ess' },
  ]);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].module, 'pos');
});

test('paginateItems slices cleanly and hasModuleAccessWithPlans supports custom Velo Subs bundles', () => {
  const page1 = paginateItems([1, 2, 3, 4, 5, 6, 7], 1, 3);
  assert.deepEqual(page1.items, [1, 2, 3]);
  assert.equal(page1.totalPages, 3);
  assert.equal(page1.currentPage, 1);

  const page3 = paginateItems([1, 2, 3, 4, 5, 6, 7], 99, 3);
  assert.deepEqual(page3.items, [7]);
  assert.equal(page3.currentPage, 3);

  const customPlans: PricingPlan[] = [
    ...VELO_PRICING_PLANS.filter((p) => p.id !== 'flow_addon'),
    {
      id: 'flow_addon',
      name: 'Custom Flow+HRIS',
      tagline: 'Custom',
      modules: ['pos', 'flow', 'hris'],
      monthlyPriceIdr: 55000,
      annualPriceIdr: 550000,
      policy: 'Custom',
      features: [],
    },
  ];
  const lic: LicensePayload = {
    licenseKey: 'VELO-FLOW-1234',
    ownerId: 'o-1',
    ownerName: 'Owner',
    ownerEmail: 'o@test.id',
    planId: 'flow_addon',
    modules: ['pos', 'flow', 'hris'],
    isTrial: false,
    issuedAt: '2026-12-01T00:00:00.000Z',
    expiresAt: '2027-12-01T00:00:00.000Z',
    signature: 'sig',
  };
  assert.equal(hasModuleAccessWithPlans(lic, 'hris', customPlans, Date.parse('2026-12-25T00:00:00.000Z')), true);
});

test('package-scoped RBAC strictly restricts Basic accounts to POS Kasir and POS Admin only', () => {
  const now = Date.parse('2026-12-25T00:00:00.000Z');
  const basicLic: LicensePayload = {
    licenseKey: 'VELO-BASIC-TEST-001',
    ownerId: 'owner-basic',
    ownerName: 'Rina Basic',
    ownerEmail: 'rina@basic.id',
    planId: 'basic',
    modules: ['pos'],
    isTrial: false,
    issuedAt: '2026-12-01T00:00:00.000Z',
    expiresAt: '2027-12-01T00:00:00.000Z',
    signature: 'sig',
  };

  assert.deepEqual(getAllowedModulesForLicense(basicLic, VELO_PRICING_PLANS, now), ['pos']);
  assert.equal(isRoleAllowedForLicense(basicLic, 'pos_kasir', VELO_PRICING_PLANS, now), true);
  assert.equal(isRoleAllowedForLicense(basicLic, 'pos_admin', VELO_PRICING_PLANS, now), true);
  assert.equal(isRoleAllowedForLicense(basicLic, 'flow_crew', VELO_PRICING_PLANS, now), false);
  assert.equal(isRoleAllowedForLicense(basicLic, 'flow_pengawas', VELO_PRICING_PLANS, now), false);
  assert.equal(isRoleAllowedForLicense(basicLic, 'hris_admin', VELO_PRICING_PLANS, now), false);
  assert.equal(isRoleAllowedForLicense(basicLic, 'ess_karyawan', VELO_PRICING_PLANS, now), false);
  assert.equal(isRoleAllowedForLicense(basicLic, 'unknown_role', VELO_PRICING_PLANS, now), false);

  const flowLic: LicensePayload = {
    ...basicLic,
    planId: 'flow_addon',
    modules: ['pos', 'flow'],
  };
  assert.deepEqual(getAllowedModulesForLicense(flowLic, VELO_PRICING_PLANS, now), ['pos', 'flow']);
  assert.equal(isRoleAllowedForLicense(flowLic, 'flow_crew', VELO_PRICING_PLANS, now), true);
  assert.equal(isRoleAllowedForLicense(flowLic, 'hris_admin', VELO_PRICING_PLANS, now), false);
  assert.equal(isRoleAllowedForLicense(flowLic, 'ess_karyawan', VELO_PRICING_PLANS, now), false);

  const proLic: LicensePayload = {
    ...basicLic,
    planId: 'pro_bundle',
    modules: ['pos', 'flow', 'hris', 'ess'],
  };
  assert.deepEqual(getAllowedModulesForLicense(proLic, VELO_PRICING_PLANS, now), [
    'pos',
    'flow',
    'hris',
    'ess',
  ]);
  assert.equal(isRoleAllowedForLicense(proLic, 'hris_admin', VELO_PRICING_PLANS, now), true);
  assert.equal(isRoleAllowedForLicense(proLic, 'ess_karyawan', VELO_PRICING_PLANS, now), true);
});

