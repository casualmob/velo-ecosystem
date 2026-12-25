import { getActiveDemoUserKey, processDemoHubRequest } from './demoLocalStore';
import { fetchWithRetry } from './fetchWithRetry';

function parseBody(body?: BodyInit | null): Record<string, unknown> {
  if (typeof body !== 'string' || !body.trim()) return {};
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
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
      const result = processDemoHubRequest(
        window.localStorage,
        urlStr,
        method,
        parseBody(init?.body),
      );
      return new Response(JSON.stringify(result.data), {
        status: result.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  const workerBase = (import.meta.env.VITE_CLOUDFLARE_WORKER_URL as string | undefined)?.trim().replace(/\/$/, '') ?? '';
  if (workerBase && typeof input === 'string' && input.startsWith('/api/')) {
    return fetchWithRetry(`${workerBase}${input}`, init);
  }

  return fetchWithRetry(input, init);
}
