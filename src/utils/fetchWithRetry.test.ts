import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchWithRetry } from './fetchWithRetry';

test('fetchWithRetry recovers after transient TypeError Failed to fetch', async () => {
  let calls = 0;
  const delays: number[] = [];
  const res = await fetchWithRetry(
    '/api/hub/state',
    undefined,
    {
      retries: 3,
      baseDelayMs: 50,
      sleepImpl: async (ms) => {
        delays.push(ms);
      },
      isOnline: () => true,
      fetchImpl: async () => {
        calls += 1;
        if (calls < 3) {
          throw new TypeError('Failed to fetch');
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    },
  );

  assert.equal(calls, 3);
  assert.deepEqual(delays, [50, 100]);
  assert.equal(res.status, 200);
});

test('fetchWithRetry retries 503 responses and stops when offline', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      fetchWithRetry('/api/hub/state', undefined, {
        retries: 3,
        baseDelayMs: 10,
        sleepImpl: async () => {},
        isOnline: () => false,
        fetchImpl: async () => {
          calls += 1;
          throw new TypeError('Failed to fetch');
        },
      }),
    /Failed to fetch/,
  );
  assert.equal(calls, 1);

  let statusCalls = 0;
  const okRes = await fetchWithRetry('/api/subs/dashboard', undefined, {
    retries: 2,
    baseDelayMs: 10,
    sleepImpl: async () => {},
    isOnline: () => true,
    fetchImpl: async () => {
      statusCalls += 1;
      if (statusCalls === 1) {
        return new Response('Bad Gateway', { status: 502 });
      }
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(statusCalls, 2);
  assert.equal(okRes.status, 200);
});
