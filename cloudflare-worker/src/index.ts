import {
  TRIAL_DURATION_DAYS,
  VELO_PRICING_PLANS,
} from '../../packages/shared/src/pricing.ts';
import {
  generateLicenseKeyString,
  signLicensePayload,
} from '../../packages/shared/src/license.ts';
import type {
  LicensePayload,
  MidtransOrderRecord,
  OfflineSyncOp,
  PlanId,
} from '../../packages/shared/src/types.ts';

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export interface Env {
  VELO_LICENSE_SECRET?: string;
  MIDTRANS_SERVER_KEY?: string;
  MIDTRANS_IS_PRODUCTION?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_API_KEY?: string;
  VELO_KV?: KVNamespaceLike;
}

interface WorkerState {
  licenses: LicensePayload[];
  orders: MidtransOrderRecord[];
  processedOps: Record<string, string>;
}

const memoryState: WorkerState = { licenses: [], orders: [], processedOps: {} };

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

async function loadState(env: Env): Promise<WorkerState> {
  if (!env.VELO_KV) return memoryState;
  const raw = await env.VELO_KV.get('velo_worker_state');
  return raw ? (JSON.parse(raw) as WorkerState) : { licenses: [], orders: [], processedOps: {} };
}

async function saveState(env: Env, state: WorkerState): Promise<void> {
  if (!env.VELO_KV) {
    memoryState.licenses = state.licenses;
    memoryState.orders = state.orders;
    memoryState.processedOps = state.processedOps;
    return;
  }
  await env.VELO_KV.put('velo_worker_state', JSON.stringify(state));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    const secret = env.VELO_LICENSE_SECRET || 'velo-sandbox-hmac-secret-key-2026-eightstudio';

    if (url.pathname === '/' || url.pathname === '/api/system/integrations') {
      return json({
        ok: true,
        service: 'Velo Ecosystem Cloudflare Worker',
        midtransConfigured: Boolean(env.MIDTRANS_SERVER_KEY),
        midtransEnvironment: env.MIDTRANS_IS_PRODUCTION === 'true' ? 'production' : 'sandbox',
        firebaseConfigured: Boolean(env.FIREBASE_PROJECT_ID && env.FIREBASE_API_KEY),
      });
    }

    if (url.pathname === '/api/trial/request' && request.method === 'POST') {
      const body = (await request.json()) as { ownerEmail?: string; ownerName?: string; businessName?: string };
      if (!body.ownerEmail) return json({ error: 'ownerEmail wajib diisi' }, 400);
      const now = new Date();
      const exp = new Date(now.getTime() + TRIAL_DURATION_DAYS * 86400 * 1000);
      const license = await signLicensePayload(
        {
          licenseKey: generateLicenseKeyString('pro_bundle', true),
          ownerId: `owner-${Date.now()}`,
          ownerName: body.ownerName || 'Owner',
          ownerEmail: body.ownerEmail,
          businessName: body.businessName || 'Usaha Velo',
          planId: 'pro_bundle',
          modules: ['pos', 'flow', 'hris', 'ess'],
          isTrial: true,
          issuedAt: now.toISOString(),
          expiresAt: exp.toISOString(),
        },
        secret,
      );
      const state = await loadState(env);
      state.licenses.unshift(license);
      await saveState(env, state);
      return json({ ok: true, license });
    }

    if (url.pathname === '/api/midtrans/checkout' && request.method === 'POST') {
      const body = (await request.json()) as {
        ownerEmail: string;
        businessName: string;
        planId: PlanId;
        billingCycle: 'monthly' | 'annual';
      };
      const plan = VELO_PRICING_PLANS.find((p) => p.id === body.planId);
      if (!plan || plan.id === 'basic') return json({ error: 'Pilih paket berbayar' }, 400);
      const amountIdr = body.billingCycle === 'annual' ? plan.annualPriceIdr : plan.monthlyPriceIdr;
      const orderId = `VELO-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      if (!env.MIDTRANS_SERVER_KEY) return json({ error: 'MIDTRANS_SERVER_KEY belum diatur' }, 500);
      const isProd = env.MIDTRANS_IS_PRODUCTION === 'true';
      const snapBase = isProd
        ? 'https://app.midtrans.com/snap/v1/transactions'
        : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
      const snapRes = await fetch(snapBase, {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + btoa(`${env.MIDTRANS_SERVER_KEY}:`),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          transaction_details: { order_id: orderId, gross_amount: amountIdr },
          customer_details: { first_name: body.businessName, email: body.ownerEmail },
        }),
      });
      if (!snapRes.ok) return json({ error: await snapRes.text() }, 502);
      const snapData = (await snapRes.json()) as { token: string; redirect_url: string };
      return json({ ok: true, orderId, snapToken: snapData.token, redirectUrl: snapData.redirect_url });
    }

    if (url.pathname === '/api/sync/op' && request.method === 'POST') {
      const op = (await request.json()) as OfflineSyncOp;
      if (!op?.opId) return json({ error: 'opId wajib' }, 400);
      const state = await loadState(env);
      if (state.processedOps[op.opId]) return json({ ok: true, duplicate: true });
      state.processedOps[op.opId] = new Date().toISOString();
      await saveState(env, state);

      let firestoreSynced = false;
      if (env.FIREBASE_PROJECT_ID && env.FIREBASE_API_KEY) {
        const fsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          env.FIREBASE_PROJECT_ID,
        )}/databases/(default)/documents/processed_ops/${encodeURIComponent(op.opId)}?key=${encodeURIComponent(
          env.FIREBASE_API_KEY,
        )}`;
        const fsRes = await fetch(fsUrl, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: {
              opId: { stringValue: op.opId },
              module: { stringValue: op.module },
              action: { stringValue: op.action },
              processedAt: { stringValue: state.processedOps[op.opId] },
            },
          }),
        });
        firestoreSynced = fsRes.ok;
      }

      return json({ ok: true, duplicate: false, firestoreSynced });
    }

    return json({ error: 'Not Found' }, 404);
  },
};
