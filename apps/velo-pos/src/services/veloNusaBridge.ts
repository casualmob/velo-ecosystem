import type { Transaction } from '../types/pos';

const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
const FIREBASE_API_KEY =
  viteEnv?.VITE_FIREBASE_API_KEY || 'AIzaSyA95M2DUnzXS3n7P4bwM4Eh8I0Is-vHF6A';
const FIREBASE_PROJECT_ID = viteEnv?.VITE_FIREBASE_PROJECT_ID || 'velo-erp-80274';
const MIDTRANS_GATEWAY_URL =
  viteEnv?.VITE_MIDTRANS_GATEWAY_URL ||
  'https://velo.veloerpsystem.workers.dev';

let cachedAuth: { idToken: string; uid: string; email?: string; expiresAt: number } | null = null;

function normalizeFirebasePassword(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (trimmed.length >= 6) return trimmed;
  return `${trimmed || '1234'}#velo`;
}

async function lookupHubAccountInFirestore(
  identifier: string,
  idToken?: string
): Promise<{
  email?: string;
  username?: string;
  fullName?: string;
  assignedUnitId?: string;
  assignedUnitName?: string;
  role?: string;
  active?: boolean;
} | null> {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const fieldPath = clean.includes('@') ? 'email' : 'username';
  try {
    let token = idToken;
    if (!token) {
      const anon = await ensureVeloRestAuth();
      token = anon?.idToken;
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'hub_accounts' }],
            where: {
              fieldFilter: {
                field: { fieldPath },
                op: 'EQUAL',
                value: { stringValue: clean },
              },
            },
            limit: 1,
          },
        }),
      }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      document?: { fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> };
    }>;
    const fields = rows.find((r) => r.document?.fields)?.document?.fields;
    if (!fields) return null;
    return {
      email: fields.email?.stringValue,
      username: fields.username?.stringValue,
      fullName: fields.fullName?.stringValue,
      assignedUnitId: fields.assignedUnitId?.stringValue,
      assignedUnitName: fields.assignedUnitName?.stringValue,
      role: fields.role?.stringValue,
      active: fields.active?.booleanValue,
    };
  } catch {
    return null;
  }
}

export async function signInCashierWithFirebase(
  emailOrUsername: string,
  password: string
): Promise<{
  ok: boolean;
  uid?: string;
  email?: string;
  fullName?: string;
  branchId?: string;
  branchName?: string;
  role?: string;
  error?: string;
}> {
  try {
    const trimmedInput = emailOrUsername.trim();
    const hubMetaPre = await lookupHubAccountInFirestore(trimmedInput);
    if (hubMetaPre && hubMetaPre.active === false) {
      return { ok: false, error: 'Akun ini dinonaktifkan oleh Owner di Velo Hub.' };
    }
    const email =
      hubMetaPre?.email ||
      (trimmedInput.includes('@') ? trimmedInput.toLowerCase() : `${trimmedInput.toLowerCase()}@kopinusantara.id`);
    const normalizedPass = normalizeFirebasePassword(password);

    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: normalizedPass, returnSecureToken: true }),
      }
    );
    const data = (await res.json()) as {
      idToken?: string;
      localId?: string;
      email?: string;
      expiresIn?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.idToken || !data.localId) {
      return { ok: false, error: data.error?.message || 'Email atau password salah.' };
    }
    cachedAuth = {
      idToken: data.idToken,
      uid: data.localId,
      email: data.email || email,
      expiresAt: Date.now() + (Number(data.expiresIn || 3600) - 120) * 1000,
    };
    const hubMeta = hubMetaPre || (await lookupHubAccountInFirestore(data.email || email, data.idToken));
    if (hubMeta && hubMeta.active === false) {
      return { ok: false, error: 'Akun ini dinonaktifkan oleh Owner di Velo Hub.' };
    }
    return {
      ok: true,
      uid: data.localId,
      email: data.email || email,
      fullName: hubMeta?.fullName,
      branchId: hubMeta?.assignedUnitId,
      branchName: hubMeta?.assignedUnitName,
      role: hubMeta?.role,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal login Firebase.' };
  }
}

export async function registerCashierWithFirebase(params: {
  email: string;
  password: string;
  cashierName: string;
  branchName: string;
}): Promise<{ ok: boolean; uid?: string; error?: string }> {
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: params.email,
          password: params.password,
          returnSecureToken: true,
        }),
      }
    );
    const data = (await res.json()) as {
      idToken?: string;
      localId?: string;
      expiresIn?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.idToken || !data.localId) {
      return { ok: false, error: data.error?.message || 'Gagal mendaftar kasir.' };
    }
    cachedAuth = {
      idToken: data.idToken,
      uid: data.localId,
      email: params.email,
      expiresAt: Date.now() + (Number(data.expiresIn || 3600) - 120) * 1000,
    };

    await firestoreCreateDoc(
      'employees',
      data.localId,
      {
        id: data.localId,
        nik: `KSR-${data.localId.slice(0, 6).toUpperCase()}`,
        name: params.cashierName,
        name_lower: params.cashierName.toLowerCase().trim(),
        company_id: 'PT_VELO_UTAMA',
        division: 'MART',
        mess_block: params.branchName,
        room_no: 'KASIR',
        role: 'CASHIER',
        app_access: ['NUSAPOS_MART'],
        active: true,
      },
      data.idToken
    );

    return { ok: true, uid: data.localId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal daftar kasir.' };
  }
}

async function ensureVeloRestAuth(): Promise<{ idToken: string; uid: string } | null> {
  if (cachedAuth && Date.now() < cachedAuth.expiresAt) {
    return { idToken: cachedAuth.idToken, uid: cachedAuth.uid };
  }
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnSecureToken: true }),
      }
    );
    const data = (await res.json()) as {
      idToken?: string;
      localId?: string;
      expiresIn?: string;
    };
    if (!res.ok || !data.idToken || !data.localId) return null;
    cachedAuth = {
      idToken: data.idToken,
      uid: data.localId,
      expiresAt: Date.now() + (Number(data.expiresIn || 3600) - 120) * 1000,
    };
    return { idToken: cachedAuth.idToken, uid: cachedAuth.uid };
  } catch {
    return null;
  }
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => toFirestoreValue(v)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function firestoreCreateDoc(
  collection: string,
  docId: string,
  data: Record<string, unknown>,
  idToken: string
): Promise<void> {
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${collection}?documentId=${encodeURIComponent(docId)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ fields }),
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.warn(`[VELO NusaPOS Bridge] Gagal tulis ${collection}/${docId}:`, res.status, errText);
  }
}

export interface VeloPosHubControls {
  moduleEnabled: boolean;
  qrisGatewayEnabled: boolean;
  qrisManualEnabled: boolean;
  cashEnabled: boolean;
}

export async function fetchVeloPosHubControls(): Promise<VeloPosHubControls> {
  const fallback: VeloPosHubControls = {
    moduleEnabled: true,
    qrisGatewayEnabled: true,
    qrisManualEnabled: true,
    cashEnabled: true,
  };
  try {
    const auth = await ensureVeloRestAuth();
    if (!auth) return fallback;
    const [modRes, payRes] = await Promise.all([
      fetch(
        `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/modules/velopos`,
        { headers: { Authorization: `Bearer ${auth.idToken}` } }
      ),
      fetch(
        `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/payment_settings/default`,
        { headers: { Authorization: `Bearer ${auth.idToken}` } }
      ),
    ]);
    const modJson = modRes.ok ? ((await modRes.json()) as { fields?: Record<string, Record<string, unknown>> }) : {};
    const payJson = payRes.ok ? ((await payRes.json()) as { fields?: Record<string, Record<string, unknown>> }) : {};
    const modEnabled = modJson.fields?.enabled ? Boolean(fromFirestoreValue(modJson.fields.enabled)) : true;
    const methods = (fromFirestoreValue(payJson.fields?.payment_methods) as Record<string, { enabled?: boolean }> | null) || {};
    return {
      moduleEnabled: modEnabled,
      qrisGatewayEnabled: methods.qris_gateway?.enabled !== false,
      qrisManualEnabled: methods.qris_manual?.enabled !== false,
      cashEnabled: methods.cash?.enabled !== false,
    };
  } catch {
    return fallback;
  }
}

export async function createNusaPosMidtransQris(tx: {
  client_uuid: string;
  items: Array<{ sku: string; name: string; qty: number; unit_price: number }>;
  customer_name?: string;
}): Promise<{
  ok: boolean;
  order_id: string;
  qr_image_url: string;
  gross_amount: number;
  error?: string;
}> {
  const base = MIDTRANS_GATEWAY_URL.replace(/\/+$/, '');
  const res = await fetch(`${base}/api/midtrans/qris`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_uuid: tx.client_uuid,
      unit_type: 'MART',
      items: tx.items,
      voucher_amount: 0,
      cash_amount: 0,
      customer_name: tx.customer_name || 'Pelanggan NusaPOS',
    }),
  });
  return res.json();
}

export async function checkNusaPosMidtransStatus(orderId: string): Promise<string> {
  const base = MIDTRANS_GATEWAY_URL.replace(/\/+$/, '');
  const res = await fetch(`${base}/api/midtrans/status/${encodeURIComponent(orderId)}`);
  const data = (await res.json()) as { transaction_status?: string };
  return data.transaction_status || 'pending';
}

export interface FirebaseBranchTransaction {
  id: string;
  branch: string;
  cashier: string;
  method: string;
  total: number;
  status: string;
  createdAt: string;
}

function fromFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('mapValue' in val) {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> })?.fields || {};
    const obj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = fromFirestoreValue(v);
    }
    return obj;
  }
  if ('arrayValue' in val) {
    const values = (val.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
    return values.map((v) => fromFirestoreValue(v));
  }
  return null;
}

/**
 * Fetches MART transactions across all branches directly from VELO Firebase Firestore.
 */
export async function fetchAllMartTransactionsFromFirestore(): Promise<FirebaseBranchTransaction[]> {
  const auth = await ensureVeloRestAuth();
  if (!auth) return [];

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.idToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'pos_transactions' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'unit_type' },
              op: 'EQUAL',
              value: { stringValue: 'MART' },
            },
          },
          limit: 300,
        },
      }),
    }
  );

  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{
    document?: { name: string; fields?: Record<string, Record<string, unknown>> };
  }>;

  const list: FirebaseBranchTransaction[] = [];
  for (const row of rows) {
    const fields = row.document?.fields;
    if (!fields) continue;
    const extra = (fromFirestoreValue(fields.extra_meta) as Record<string, unknown> | null) || {};
    list.push({
      id: String(extra.uniqueCode || fromFirestoreValue(fields.client_uuid) || ''),
      branch: String(extra.branch || fromFirestoreValue(fields.branch_id) || 'Pusat'),
      cashier: String(extra.customer || 'Kasir'),
      method: String(fromFirestoreValue(fields.payment_method) || 'CASH'),
      total: Number(fromFirestoreValue(fields.total) || 0),
      status: String(fromFirestoreValue(fields.status) || 'COMPLETED'),
      createdAt: String(fromFirestoreValue(fields.created_at) || ''),
    });
  }

  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function syncPendingNusaTransactionsToFirestore(
  getAllFn: () => Promise<Transaction[]>
): Promise<number> {
  const rows = await getAllFn().catch(() => [] as Transaction[]);
  const sortedNewestFirst = [...rows].sort((a, b) =>
    (b.date || '').localeCompare(a.date || '')
  );
  let count = 0;
  for (const tx of sortedNewestFirst.slice(0, 100)) {
    if (!syncedIds.has(tx.idempotencyKey || tx.id)) {
      await syncNusaPosTransactionToVelo(tx);
      count += 1;
    }
  }
  return count;
}

const syncedIds = new Set<string>();

export async function syncNusaPosTransactionToVelo(tx: Transaction): Promise<void> {
  try {
    const clientUuid = tx.idempotencyKey || tx.id || crypto.randomUUID();
    if (syncedIds.has(clientUuid)) return;
    syncedIds.add(clientUuid);

    const auth = await ensureVeloRestAuth();
    if (!auth) {
      syncedIds.delete(clientUuid);
      return;
    }

    const createdAt = tx.date || new Date().toISOString();
    const actorName = tx.cashier || 'Kasir NusaPOS';

    await firestoreCreateDoc(
      'pos_transactions',
      clientUuid,
      {
        client_uuid: clientUuid,
        unit_type: 'MART',
        company_id: 'PT_VELO_UTAMA',
        branch_id: tx.branch_id || tx.storeId || 'MART_01',
        shift_id: tx.shiftId || `SHIFT_${createdAt.slice(0, 10)}`,
        cashier_id: auth.uid,
        device_type: 'PC_EXE',
        items: (tx.items || []).map((it) => ({
          sku: it.productId,
          name: it.name,
          qty: Number(it.qty || 1),
          unit_price: Number(it.price || 0),
          subtotal: Number(it.price || 0) * Number(it.qty || 1),
        })),
        subtotal: Number(tx.subtotal || 0),
        total: Number(tx.total || 0),
        payment_method: (tx.method || 'cash').toUpperCase(),
        voucher_amount: 0,
        cash_amount: tx.method === 'cash' ? Number(tx.total || 0) : 0,
        midtrans_amount: tx.method === 'qris' ? Number(tx.total || 0) : 0,
        status: tx.status === 'cancelled' ? 'CANCELLED' : 'COMPLETED',
        created_at: createdAt,
        synced_at: new Date().toISOString(),
        extra_meta: {
          uniqueCode: tx.id,
          branch: tx.branch,
          customer: tx.customer,
        },
      },
      auth.idToken
    );

    const logId = `${createdAt.replace(/[:.]/g, '-')}_${clientUuid.slice(0, 8)}`;
    await firestoreCreateDoc(
      'audit_logs',
      logId,
      {
        log_id: logId,
        timestamp: createdAt,
        actor_id: auth.uid,
        actor_name: actorName,
        actor_name_lower: actorName.toLowerCase().trim(),
        actor_role: 'CASHIER',
        company_id: 'PT_VELO_UTAMA',
        division: 'MART',
        app_source: 'NUSAPOS_MART',
        action: tx.status === 'cancelled' ? 'CANCEL_ORDER' : 'CREATE',
        target_collection: 'pos_transactions',
        target_id: clientUuid,
        search_keywords: [
          actorName.toLowerCase().trim(),
          (tx.id || '').toLowerCase(),
          (tx.branch || '').toLowerCase(),
          'mart',
          'nusapos',
        ].filter(Boolean),
        before_val: null,
        after_val: {
          txId: tx.id,
          total: Number(tx.total || 0),
          method: tx.method,
          branch: tx.branch,
        },
        reason: `NusaPOS checkout (${tx.branch || 'Mart'})`,
        device_type: 'PC_EXE',
        client_uuid: clientUuid,
      },
      auth.idToken
    );
  } catch (err) {
    console.warn('[VELO NusaPOS Bridge] Sync tertunda:', err);
  }
}
