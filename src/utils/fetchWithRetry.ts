export interface FetchRetryOptions {
  retries?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  isOnline?: () => boolean;
}

const RETRYABLE_STATUSES = new Set([502, 503, 504]);

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultIsOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  options: FetchRetryOptions = {},
): Promise<Response> {
  const retries = options.retries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 300;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const isOnline = options.isOnline ?? defaultIsOnline;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetchImpl(input, init);
      if (RETRYABLE_STATUSES.has(response.status) && attempt < retries && isOnline()) {
        await sleepImpl(baseDelayMs * 2 ** attempt);
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort || attempt >= retries || !isOnline()) {
        throw err;
      }
      await sleepImpl(baseDelayMs * 2 ** attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gagal terhubung ke server.');
}
