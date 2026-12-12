import assert from 'node:assert/strict';
import test from 'node:test';
import { POST } from '../api/interest.js';

const valid = { name: '  Example  ', email: 'test@example.com', make: 'A zine & a film' };
const submit = (data = valid) => POST(new Request('http://localhost/api/interest', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
}));

test('forwards only the three Google Form fields and waits for acknowledgement', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async () =>
    new Response('<div class="confirmation">Your response has been recorded.</div>'));
  const response = await submit({ ...valid, extra: 'ignored' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { confirmed: true });
  assert.equal(upstream.mock.callCount(), 1);
  const [url, options] = upstream.mock.calls[0].arguments;
  assert.match(url, /\/formResponse\?hl=en$/);
  assert.equal(options.method, 'POST');
  assert.deepEqual(Object.fromEntries(options.body), {
    'entry.632491406': 'Example',
    'entry.618515727': valid.email,
    'entry.1362773275': valid.make,
  });
});

test('rejects invalid and trapped submissions before forwarding', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response(''));
  for (const input of [
    { name: '  ' }, { name: 'x'.repeat(121) }, { email: 'bad' }, { make: null },
    { make: 'x'.repeat(1001) }, { website: 'bot' },
  ]) {
    const response = await submit({ ...valid, ...input });
    assert.equal(response.status, 400);
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test('never confirms an error, an unexpected page, or an unavailable upstream', async t => {
  t.mock.method(console, 'error', () => {});
  for (const reply of [
    new Response('<form><p>Your response has been recorded.</p></form>'),
    new Response('<script>const message = ">Your response has been recorded.<"</script>'),
    new Response('This form is closed.'),
    new Response('<p>Your response has been recorded.</p>', { status: 503 }),
    null,
  ]) {
    const upstream = t.mock.method(globalThis, 'fetch', async () => {
      if (!reply) throw new Error('timeout');
      return reply;
    });
    const response = await submit();
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { confirmed: false });
    upstream.mock.restore();
  }
});
