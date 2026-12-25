import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activateOrResumeDemoSession,
  DEMO_DURATION_MS,
  exitDemoSession,
  getDemoQuotaStatus,
  processDemoHubRequest,
  resetDemoSimulationData,
  type StorageLike,
} from './demoLocalStore';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

test('demo session grants full module access locally with editable simulation data and enforces strict 14-day limit per user', () => {
  const storage = new MemoryStorage();
  const day0 = Date.parse('2026-12-01T00:00:00.000Z');

  // 1. Activate demo for user A -> all 4 modules unlocked, 14 days left
  const started = activateOrResumeDemoSession(storage, 'rani@umkm.id', 'Rani UMKM', day0);
  assert.equal(started.ok, true);
  if (!started.ok) return;
  assert.equal(started.snapshot.isDemo, true);
  assert.deepEqual(started.snapshot.license.modules, ['pos', 'flow', 'hris', 'ess']);
  assert.equal(started.snapshot.demoDaysRemaining, 14);
  const initialBranchCount = started.snapshot.branches.length;

  // 2. Edit simulation data locally (add branch & rename owner)
  const addBranchRes = processDemoHubRequest(
    storage,
    '/api/hub/branches',
    'POST',
    { name: 'Cabang Baru Simulasi', type: 'branch', category: 'retail', address: 'Surabaya' },
    day0 + 3600_000,
  );
  assert.equal(addBranchRes.status, 201);
  const updatedSnap = addBranchRes.data as { branches: Array<{ name: string }> };
  assert.equal(updatedSnap.branches.length, initialBranchCount + 1);
  assert.equal(updatedSnap.branches[initialBranchCount].name, 'Cabang Baru Simulasi');

  // 3. Logout & re-enter at day 10 -> changes persisted, only 4 days remaining (clock did NOT reset!)
  exitDemoSession(storage);
  const day10 = day0 + 10 * 86_400_000;
  const resumed = activateOrResumeDemoSession(storage, 'rani@umkm.id', undefined, day10);
  assert.equal(resumed.ok, true);
  if (!resumed.ok) return;
  assert.equal(resumed.snapshot.demoDaysRemaining, 4);
  assert.equal(resumed.snapshot.branches.length, initialBranchCount + 1);

  // Reset simulation data keeps original 14-day clock (still 4 days remaining!)
  const resetSnap = resetDemoSimulationData(storage, 'rani@umkm.id', day10);
  assert.ok(resetSnap);
  assert.equal(resetSnap.branches.length, initialBranchCount);
  assert.equal(resetSnap.demoDaysRemaining, 4);

  // 4. Test PUT branch update, bulk approval decision, and notifications read locally
  const putBranchRes = processDemoHubRequest(
    storage,
    `/api/hub/branches/${resumed.snapshot.branches[0].id}`,
    'PUT',
    { name: 'Outlet Simulasi Diedit' },
    day10 + 1000,
  );
  assert.equal(putBranchRes.status, 200);
  assert.equal(
    (putBranchRes.data as { branches: Array<{ name: string }> }).branches[0].name,
    'Outlet Simulasi Diedit',
  );

  const bulkRes = processDemoHubRequest(
    storage,
    '/api/hub/approvals/bulk-decision',
    'POST',
    { ids: ['demo-app-1'], decision: 'approved' },
    day10 + 2000,
  );
  assert.equal(bulkRes.status, 200);
  assert.equal(
    (bulkRes.data as { approvals: Array<{ status: string }> }).approvals[0].status,
    'approved',
  );

  const readNotifRes = processDemoHubRequest(
    storage,
    '/api/hub/notifications/read',
    'POST',
    { markAll: true },
    day10 + 3000,
  );
  assert.equal(readNotifRes.status, 200);
  assert.equal(
    (readNotifRes.data as { notifications: Array<{ read: boolean }> }).notifications.every(
      (n) => n.read,
    ),
    true,
  );

  // 5. At day 14+ -> user A's demo is strictly expired, while another user B still has 14 days
  const expiredRes = activateOrResumeDemoSession(storage, 'rani@umkm.id', undefined, day0 + DEMO_DURATION_MS + 1000);
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) {
    assert.equal(expiredRes.expired, true);
  }
  assert.equal(getDemoQuotaStatus(storage, 'budi2@lain.id', day0 + DEMO_DURATION_MS + 1000).daysRemaining, 14);

  // 6. Anti-fraud: downgraded/basic snapshot cannot add flow/hris/ess roles locally
  const basicStorage = new MemoryStorage();
  const basicStart = activateOrResumeDemoSession(basicStorage, 'basic@umkm.id', 'Basic Owner', day0);
  assert.equal(basicStart.ok, true);
  if (!basicStart.ok) return;
  const rawSnaps = JSON.parse(basicStorage.getItem('velo_demo_snapshots_v1') || '{}');
  rawSnaps['basic@umkm.id'].license.planId = 'basic';
  rawSnaps['basic@umkm.id'].license.modules = ['pos'];
  basicStorage.setItem('velo_demo_snapshots_v1', JSON.stringify(rawSnaps));

  const blockedFlow = processDemoHubRequest(
    basicStorage,
    '/api/hub/accounts',
    'POST',
    { fullName: 'Cheat User', username: 'cheat_flow', role: 'flow_crew', appModule: 'pos' },
    day0 + 5000,
  );
  assert.equal(blockedFlow.status, 403);

  const allowedPos = processDemoHubRequest(
    basicStorage,
    '/api/hub/accounts',
    'POST',
    { fullName: 'Kasir Valid', username: 'kasir_valid', role: 'pos_kasir' },
    day0 + 6000,
  );
  assert.equal(allowedPos.status, 201);
});
