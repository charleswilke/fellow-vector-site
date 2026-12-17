import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openStore } from './store.mjs';
import { comparison } from './presentation.mjs';

function tempFolder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mind-reader-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('existing rehearsal entries stay private after migration', t => {
  const path = join(tempFolder(t), 'old.sqlite');
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE entries (id INTEGER PRIMARY KEY, taskLabel TEXT, bareOutput TEXT,
      richOutput TEXT, observation TEXT, createdAt TEXT);
    INSERT INTO entries VALUES (1, 'task', 'a', 'b', 'private', '2026-01-01');
  `);
  old.close();
  const store = openStore(path);
  assert.equal(store.entry(1).observation, 'private');
  assert.deepEqual(store.wall(), []);
});

test('paging preserves the full text, including unbroken words', () => {
  const richOutput = '🚲'.repeat(1200) + '\n' + 'Long text. '.repeat(70);
  const screen = comparison({ bareOutput: 'Brief', richOutput, observation: 'private' });
  let text = '';
  assert.ok(screen.pageCount > 1);
  for (screen.page = 0; screen.page < screen.pageCount; screen.page++) {
    const page = screen.project();
    assert.equal(page.bareOutput, screen.page ? '' : 'Brief');
    assert.equal(page.observation, '');
    text += page.richOutput;
  }
  assert.equal(text.replace(/\s/g, ''), richOutput.replace(/\s/g, ''));
});

async function startLab(t) {
  // Exercise the real HTTP routes without using .env.local or the rehearsal database.
  const dir = tempFolder(t);
  for (const file of ['example.mjs', 'questions.mjs', 'server.mjs', 'presentation.mjs', 'store.mjs', 'views', 'vendor']) {
    cpSync(new URL(file, import.meta.url), join(dir, file), { recursive: true });
  }
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: dir,
    env: { ...process.env, LAB_PORT: String(port), LAB_LAN_IP: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
  });

  const origin = `http://127.0.0.1:${port}`;
  const cookies = {};
  async function request(path, { body, role, code, status = 200 } = {}) {
    const headers = { origin, 'Content-Type': 'application/json' };
    if (role && cookies[role]) headers.cookie = cookies[role];
    if (code) headers['X-Lab-Code'] = code;
    const response = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    });
    const cookie = response.headers.get('set-cookie');
    if (cookie) cookies[role ?? path.split('/').at(-1)] = cookie.split(';')[0];
    const data = await response.json();
    assert.equal(response.status, status, `${path} returned ${response.status} (${data.error || 'success'})`);
    return data;
  }
  for await (const line of createInterface({ input: child.stdout })) {
    const match = line.match(/^(Facilitator|Projector).*Access key: (\S+)/);
    if (!match) continue;
    await request('sign-in/' + match[1].toLowerCase(), { body: { code: match[2] } });
    if (cookies.projector && cookies.facilitator) return request;
  }
  assert.fail('Lab did not start');
}

test('live wall, review, private preview, reveal and reset', { timeout: 15000 }, async t => {
  const request = await startLab(t);
  const project = () => request('projector', { role: 'projector' });
  const controls = () => request('facilitator', { role: 'facilitator' });
  const act = (action, id, status) => request('facilitator', { role: 'facilitator', body: { action, id }, status });
  await request('facilitator', { status: 401 });
  await request('facilitator', { role: 'projector', body: { action: 'open' }, status: 401 });
  await request('facilitator/pair-qr', { role: 'projector', status: 401 });
  await request('remote', { status: 404 });
  await act('pair', null, 409);
  assert.equal((await project()).mode, 'blank');
  await act('open');
  const { invitation, mode } = await project();
  assert.equal(mode, 'join');
  const submit = (fields, status = 201) => request('join', {
    body: { code: invitation.code, consent: true, kind: 'note', ...fields }, status,
  });
  await submit({ observation: 'test', consent: false }, 400);
  await submit({ observation: 'x'.repeat(181) }, 400);
  await submit({ observation: ' ' }, 400);
  await submit({ kind: 'pair', observation: 'test' }, 400);
  await submit({ observation: 'Clearer' });
  await act('wall');
  const [{ id: note }] = (await controls()).entries;
  assert.deepEqual((await project()).wall, [{ id: note, observation: 'Clearer' }]);
  await act('show', note, 404);
  await act('review');
  await submit({ kind: 'pair', observation: 'Held', taskLabel: 'Task', bareOutput: 'A', richOutput: 'B' });
  const [{ id }] = (await controls()).entries;
  await request('facilitator/entry/' + id, { role: 'facilitator' });
  assert.equal((await project()).wall.length, 1);
  assert.equal((await project()).entry, null);
  await act('publish', id);
  assert.deepEqual((await project()).wall[0], { id, observation: 'Held' });
  await act('hide', id);
  await act('show', id);
  await act('auto');
  await submit({ observation: 'More detail' });
  const shown = await project();
  assert.equal(shown.entry.richOutput, 'B');
  assert.equal(shown.entry.observation, '');
  assert.deepEqual(shown.wall, []);
  await act('reveal', note, 409);
  await act('reveal', id);
  assert.equal((await project()).entry.observation, 'Held');
  await act('conceal', id);
  assert.equal((await project()).entry.observation, '');
  await act('wall');
  assert.equal((await project()).wall.length, 2);
  await act('clear');
  assert.equal((await project()).invitation, null);
  assert.equal((await request('join')).open, true);
  await act('close');
  await submit({ observation: 'Late' }, 409);
  await act('reset');
  assert.deepEqual((await controls()).entries, []);
  assert.equal((await project()).mode, 'blank');
});

test('one audience code follows multiple questions and keeps votes private', { timeout: 15000 }, async t => {
  const request = await startLab(t);
  const act = (action, options = {}, status) =>
    request('facilitator', { role: 'facilitator', body: { action, ...options }, status });
  const display = () => request('projector', { role: 'projector' });
  const state = () => request('facilitator', { role: 'facilitator' });
  const first = { preset: 0, previousId: null };
  await act('launch', first, 409);
  await act('open');
  const { code } = (await display()).invitation;
  const join = role => request('join', { role, code });
  const vote = (role, roundId, picks, status = 201) =>
    request('join', { role, body: { code, kind: 'reaction', roundId, picks }, status });
  assert.equal((await join('alice')).question, null);
  await request('facilitator', { role: 'alice', body: { action: 'launch', ...first }, status: 401 });
  await act('launch', first);
  await act('launch', first, 409);
  assert.deepEqual(await request('join', { code: 'wrong' }), { open: true, joined: false });
  const { question } = await join('bob');
  const id = question.id;
  assert.equal(question.multiple, false);
  assert.equal((await join('alice')).question.id, id);
  await vote('anonymous', id, [1], 403);
  await vote('alice', id, [0, 1], 400);
  await vote('alice', id, ['1'], 400);
  await vote('alice', id, [], 400);
  await vote('alice', id, [0]);
  await vote('alice', id, [1]);
  assert.equal((await join('bob')).picks, null);
  assert.deepEqual((await join('alice')).picks, [1]);
  await vote('bob', id, [2]);
  const { results } = await display();
  assert.equal(results.total, 2);
  assert.deepEqual(results.counts, [0, 1, 1, 0, 0]);
  assert.equal(results.live, true);
  assert.equal(results.voter, undefined);
  assert.equal((await join('bob')).question.counts, undefined);
  assert.deepEqual((await state()).entries, []);

  await act('launch', { previousId: id, preset: 2 });
  const next = (await join('alice')).question;
  assert.notEqual(next.id, id);
  assert.equal(next.multiple, true);
  assert.equal((await display()).invitation.code, code);
  assert.equal((await display()).results.total, 0);
  await vote('alice', id, [0], 409);
  await vote('alice', next.id, [0, 0], 400);
  await vote('alice', next.id, [0, 99], 400);
  await vote('alice', next.id, [0, 2]);
  await vote('bob', next.id, [0, 3]);
  assert.deepEqual((await display()).results.counts.slice(0, 4), [2, 0, 1, 1]);
  await act('review');
  const body = { code, kind: 'note', consent: true, observation: 'Draft', roundId: id };
  await request('join', { body, status: 201 });
  const [draft] = (await state()).entries;
  await act('publish', { id: draft.id });
  assert.deepEqual((await display()).wall, []);
  await act('results', { id });
  assert.equal((await display()).wall[0].observation, 'Draft');
  assert.equal((await display()).results.live, false);
  assert.equal((await join('alice')).question.id, next.id);
  await act('end', { id }, 409);
  await act('end', { id: next.id });
  assert.equal((await join('alice')).question, null);
  await vote('bob', next.id, [1], 409);

  const questionData = { prompt: 'Which one?', choices: ['A', 'B'], multiple: false };
  await act('launch', { previousId: null, question: { ...questionData, choices: ['A', 'a '] } }, 400);
  await act('launch', { previousId: null, question: questionData });
  assert.equal((await join('bob')).question.prompt, 'Which one?');
  await act('close');
  assert.equal((await display()).results.live, false);
  await act('open');
  assert.equal((await state()).liveId, null);
  await act('reset');
  assert.deepEqual((await state()).rounds, []);
  assert.deepEqual((await state()).entries, []);
});
