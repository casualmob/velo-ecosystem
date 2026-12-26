import {
  activateOrResumeDemoSession,
  getActiveDemoUserKey,
  processDemoHubRequest,
} from './demoLocalStore';
import { fetchWithRetry } from './fetchWithRetry';
import { VELO_PRICING_PLANS } from '../../packages/shared/src/pricing';

function parseBody(body?: BodyInit | null): Record<string, unknown> {
  if (typeof body !== 'string' || !body.trim()) return {};
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function isStandaloneAppRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.location.protocol === 'file:' || window.location.protocol === 'capacitor:') {
    return true;
  }
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
    veloDesktop?: { isDesktopExe?: boolean };
  };
  return Boolean(win.Capacitor?.isNativePlatform?.() || win.veloDesktop?.isDesktopExe);
}

function buildStandaloneFallbackResponse(urlStr: string, method: string, body?: BodyInit | null): Response | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;

  if (urlStr.startsWith('/api/subs/dashboard')) {
    return new Response(
      JSON.stringify({
        licenses: [],
        orders: [],
        emailLogs: [],
        pricingPlans: VELO_PRICING_PLANS,
        paymentConfig: {
          activeMethod: 'midtrans_own',
          midtransMerchantId: 'G990128300',
          midtransClientKey: 'SB-Mid-client-VeloSubsWorker',
          midtransServerKeyMasked: 'SB-Mid-server-••••••••',
          midtransEnvironment: 'sandbox',
          qrisMerchantName: 'Velo Ecosystem',
          qrisNmid: 'ID2026009182736',
          qrisImageDataUrl: '',
          updatedAt: new Date().toISOString(),
        },
        metrics: {
          totalRevenueIdr: 0,
          activeTrials: 0,
          activePaid: 0,
          conversionRatePct: 0,
          revokedCount: 0,
          monthlySeries: [],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }

  if (
    urlStr.startsWith('/api/hub/') ||
    urlStr.startsWith('/api/sync/') ||
    urlStr.startsWith('/api/midtrans/') ||
    urlStr.startsWith('/api/trial/')
  ) {
    if (!getActiveDemoUserKey(window.localStorage)) {
      activateOrResumeDemoSession(window.localStorage, 'offline-device@velo.app');
    }
    const result = processDemoHubRequest(
      window.localStorage,
      urlStr,
      method,
      parseBody(body),
    );
    return new Response(JSON.stringify(result.data), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return null;
}

export async function veloFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const method = (init?.method ?? 'GET').toUpperCase();

  if (typeof window !== 'undefined' && window.localStorage) {
    const activeDemo = getActiveDemoUserKey(window.localStorage);
    if (
      activeDemo &&
      (urlStr.startsWith('/api/hub/') ||
        urlStr.startsWith('/api/sync/') ||
        urlStr.startsWith('/api/midtrans/') ||
        urlStr.startsWith('/api/trial/'))
    ) {
      const parsedBody = parseBody(init?.body);
      const result = processDemoHubRequest(
        window.localStorage,
        urlStr,
        method,
        parsedBody,
      );
      if (
        result.status < 400 &&
        urlStr.startsWith('/api/hub/accounts') &&
        (method === 'POST' || method === 'PATCH' || method === 'PUT')
      ) {
        const snap = result.data as { accounts?: Array<Record<string, unknown>> } | undefined;
        const accIdMatch = urlStr.match(/^\/api\/hub\/accounts\/([^/?]+)/);
        const targetAcc = accIdMatch
          ? snap?.accounts?.find((a) => String(a.id) === decodeURIComponent(accIdMatch[1]))
          : snap?.accounts?.[0];
        if (targetAcc) {
          void fetch('/api/hub/sync-firebase-account', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(targetAcc),
          }).catch(() => {});
        }
      }
      return new Response(JSON.stringify(result.data), {
        status: result.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const isLocalHttpServer =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const standalone = isStandaloneAppRuntime();
  const workerBase = isLocalHttpServer
    ? ''
    : ((import.meta.env.VITE_CLOUDFLARE_WORKER_URL as string | undefined)?.trim().replace(/\/$/, '') ?? '');

  // In standalone APK / EXE, /api/hub/state & /api/subs/dashboard use local offline state directly
  // unless an explicit remote backend is available for sync/trial/midtrans.
  if (standalone && (urlStr.startsWith('/api/hub/') || urlStr.startsWith('/api/subs/dashboard'))) {
    const fallback = buildStandaloneFallbackResponse(urlStr, method, init?.body);
    if (fallback) return fallback;
  }

  const targetUrl =
    workerBase && typeof input === 'string' && input.startsWith('/api/')
      ? `${workerBase}${input}`
      : input;

  try {
    const res = await fetchWithRetry(targetUrl, init);
    const contentType = res.headers.get('content-type') || '';
    if (urlStr.startsWith('/api/') && contentType.includes('text/html')) {
      const fallback = buildStandaloneFallbackResponse(urlStr, method, init?.body);
      if (fallback) return fallback;
    }
    return res;
  } catch (err) {
    if (standalone || urlStr.startsWith('/api/')) {
      const fallback = buildStandaloneFallbackResponse(urlStr, method, init?.body);
      if (fallback) return fallback;
    }
    throw err;
  }
}
