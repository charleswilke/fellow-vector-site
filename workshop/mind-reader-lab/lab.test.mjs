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
import { createLab } from './app.mjs';
import { Room } from './room.mjs';
import { openStore } from './store.mjs';
import { comparison } from './presentation.mjs';
import run from './bakery-trials.json' with { type: 'json' };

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

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  probe.close();
  await once(probe, 'close');
  return port;
}

async function startLab(t, proxyPort) {
  // Exercise the real HTTP routes without using .env.local or the rehearsal database.
  const dir = tempFolder(t);
  for (const file of ['app.mjs', 'locksmith.mjs', 'bakery-trials.json', 'example.mjs', 'questions.mjs', 'server.mjs', 'room.mjs', 'presentation.mjs', 'store.mjs', 'views', 'vendor']) {
    cpSync(new URL(file, import.meta.url), join(dir, file), { recursive: true });
  }
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: dir,
    env: { ...process.env, LAB_PORT: String(port), LAB_LAN_IP: '',
      LAB_PUBLIC_ORIGIN: proxyPort ? 'https://fellowvector.com' : '', LAB_PUBLIC_PORT: String(proxyPort) },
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
  async function request(path, { body, role, status = 200 } = {}) {
    const headers = { origin, 'Content-Type': 'application/json' };
    if (role && cookies[role]) headers.cookie = cookies[role];
    const prefix = path === 'join' || path === 'admit' ? '/lab/api/' : '/api/';
    const response = await fetch(origin + prefix + path, {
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

test('locksmith demo keeps the reveal private and projects the recorded trial results', async t => {
  const request = await startLab(t);
  const project = () => request('projector', { role: 'projector' });
  const state = () => request('facilitator', { role: 'facilitator' });
  const move = (move, step, status) => request('facilitator', {
    role: 'facilitator', body: { action: 'demo', move, step }, status,
  });
  const act = action => request('facilitator', { role: 'facilitator', body: { action } });
  const trial = id => run.trials.find(item => item.id === id);
  await request('facilitator', { role: 'projector', body: { action: 'demo', move: 'start', step: null }, status: 401 });
  await move('start', null);
  assert.equal((await project()).slide.cards[0].text, run.prompt);
  await move('back', 0, 400);
  await move('next', 0);
  assert.equal((await project()).slide.cards[0].mark, run.story);
  await move('next', 1);
  assert.equal((await project()).slide.statement, 'Context matters.');
  await move('next', 2);
  const blind = await project();
  assert.deepEqual(blind.slide.cards.map(card => card.label), ['Version A', 'Version B']);
  assert.doesNotMatch(JSON.stringify(blind), /bakery|cue|tally|mark|trial/i);
  assert.ok(trial(17).copy.endsWith(blind.slide.cards[0].text));
  assert.ok(trial(20).copy.endsWith(blind.slide.cards[1].text));
  await move('next', 3);
  await move('next', 3, 409); // A second controller cannot accidentally skip the pause.
  const covered = await project();
  assert.equal(covered.slide.cards[0].text, [run.prompt, run.story, run.examples].join('\n\n'));
  assert.equal(covered.slide.cards[1].hidden, true);
  assert.doesNotMatch(JSON.stringify(covered), /bakery|vermont/i);
  assert.equal((await state()).demo.next, 'Reveal bakery');
  await act('clear');
  await move('next', 4, 409);
  assert.equal((await project()).slide, undefined);
  await move('resume', 4);
  assert.deepEqual(await project(), covered);
  await move('next', 4);
  assert.equal((await project()).slide.cards[1].text, run.aside);
  await move('back', 5);
  assert.deepEqual(await project(), covered);
  await move('next', 4);
  await move('next', 5);
  const { cards } = (await project()).slide;
  assert.deepEqual(cards.map(card => card.text), blind.slide.cards.map(card => card.text));
  assert.equal(cards[1].mark, 'my neighbors');
  await move('next', 6);
  assert.deepEqual((await project()).slide.tally, [
    { label: 'Without the bakery', count: 1, total: 10 },
    { label: 'With the bakery', count: 9, total: 10 },
  ]);
  await move('next', 7);
  const quote = (await project()).slide.cards;
  assert.ok(trial(10).copy.includes(quote[0].text));
  assert.equal(quote[1].text, trial(10).comment);
  await move('next', 8);
  assert.equal((await project()).slide.statement, 'Would you have noticed?');
  await move('next', 9, 400);
  await move('finish', 9);
  assert.equal((await project()).mode, 'blank');
  assert.equal((await state()).demo, null);
  assert.deepEqual((await state()).entries, []);
});

test('the rainstorm ballot compares the two full intros and keeps its own result after the bakery vote', async t => {
  const request = await startLab(t);
  const project = async () => (await request('projector', { role: 'projector' })).slide;
  const state = () => request('facilitator', { role: 'facilitator' });
  const act = (action, data = {}, status) =>
    request('facilitator', { role: 'facilitator', body: { action, ...data }, status });
  const move = (step, direction = 'next', status) => act('demo', { step, move: direction }, status);
  const launch = step => act('launch', { step, preset: 'demo', previousId: null });
  const join = () => request('join', { role: 'guest' });
  const vote = (roundId, pick, status = 201) => request('join', {
    role: 'guest', body: { kind: 'reaction', roundId, picks: [pick] }, status,
  });
  await act('open');
  await request('admit', { role: 'guest', body: { word: (await state()).invitation.word } });
  await move(null, 'start');
  const bare = (await project()).cards[1].text;
  await move(0);
  const rich = (await project()).cards[1].text;
  assert.equal((await state()).demo.vote, 'available');
  await launch(1);
  const { question } = await join();
  assert.deepEqual(question.choices, ['A · Bare-bones', 'B · Rainstorm']);
  assert.deepEqual(question.excerpts, [bare, rich]);
  assert.equal(question.multiple, false);
  await vote(question.id, 0);
  await vote(question.id, 1);
  const live = await project();
  assert.deepEqual(live.cards.map(card => card.text), [bare, rich]);
  assert.deepEqual(live.cards.map(card => card.label), question.choices);
  await move(1, 'next', 409);
  await act('end', { id: question.id });
  const result = await project();
  assert.deepEqual(result.cards.map(card => card.label), ['A · Bare-bones · 0 votes', 'B · Rainstorm · 1 vote']);
  await move(1);
  assert.equal((await project()).statement, 'Context matters.');
  await move(2);
  assert.equal((await state()).demo.vote, 'available');
  await launch(3);
  const endings = await join();
  assert.equal(endings.picks, null);
  await vote(question.id, 0, 409);
  await vote(endings.question.id, 0);
  await act('end', { id: endings.question.id });
  assert.deepEqual((await state()).rounds.map(round => round.counts), [[1, 0], [0, 1]]);
  await move(3, 'back');
  await move(2, 'back');
  assert.deepEqual(await project(), result);
  await act('close');
  assert.equal((await state()).demo.vote, 'available');
  assert.equal((await project()).cards[0].mark, run.story);
});

test('A/B ballots keep both endings on screen and close before either prompt appears', async t => {
  const request = await startLab(t);
  const project = () => request('projector', { role: 'projector' });
  const state = () => request('facilitator', { role: 'facilitator' });
  const act = (action, data = {}, status) =>
    request('facilitator', { role: 'facilitator', body: { action, ...data }, status });
  const launch = (previousId = null, status) => act('launch', { preset: 'demo', step: 3, previousId }, status);
  const next = (step, status) => act('demo', { move: 'next', step }, status);
  await act('open');
  const { word } = (await state()).invitation;
  await request('admit', { role: 'alice', body: { word } });
  await launch(null, 409);
  await act('demo', { move: 'start', step: null });
  for (let i = 0; i < 3; i++) await next(i);
  const blind = (await project()).slide.cards;
  await act('pause');
  await launch(null, 409);
  await act('resume');
  await launch();
  const { liveId: id, demo } = await state();
  assert.equal(demo.vote, 'live');
  await launch(id, 409);
  const join = role => request('join', { role });
  const vote = (role, picks, status = 201) =>
    request('join', { role, body: { kind: 'reaction', roundId: id, picks }, status });
  const { question } = await join('alice');
  assert.deepEqual(question.choices, ['Version A', 'Version B']);
  assert.deepEqual(question.excerpts, blind.map(card => card.text));
  assert.equal(question.multiple, false);
  assert.doesNotMatch(JSON.stringify(question), /bakery|vermont|rainstorm|downpour|trial|counts/i);
  await vote('alice', [0, 1], 400);
  await vote('alice', [0]);
  await vote('alice', [1]);
  await request('admit', { role: 'bob', body: { word } });
  assert.deepEqual((await join('bob')).question, question);
  await vote('bob', [1]);
  assert.equal((await state()).rounds[0].total, 2);
  await next(3, 409);
  await act('results', { id }, 409);
  await act('clear');
  await act('demo', { move: 'resume', step: 3 });
  const live = await project();
  assert.equal(live.results, null);
  assert.deepEqual(live.slide.cards, blind);
  assert.doesNotMatch(JSON.stringify(live.slide), /bakery|counts|[0-9]+ votes/i);
  await act('end', { id });
  await vote('alice', [0], 409);
  assert.equal((await join('alice')).question, null);
  const closed = await project();
  assert.deepEqual(closed.slide.cards.map(card => card.label), ['Version A · 0 votes', 'Version B · 2 votes']);
  assert.deepEqual(closed.slide.cards.map(card => card.text), question.excerpts);
  assert.doesNotMatch(JSON.stringify(closed.slide), /bakery|downpour/i);
  await next(3);
  assert.equal((await project()).slide.cards[1].hidden, true);
  await act('demo', { move: 'back', step: 4 });
  assert.equal((await state()).demo.vote, 'closed');
  assert.deepEqual((await project()).slide, closed.slide);
  await act('demo', { move: 'finish', step: 3 });
  await act('demo', { move: 'start', step: null });
  for (let i = 0; i < 3; i++) await next(i);
  assert.equal((await state()).demo.vote, 'available');
  await launch();
  await act('demo', { move: 'finish', step: 3 });
  assert.equal((await join('bob')).question, null);
  assert.equal((await state()).rounds.length, 2);
});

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
  const { mode } = await project();
  await request('admit', { role: 'guest', body: { word: (await controls()).invitation.word } });
  assert.equal(mode, 'join');
  const submit = (fields, status = 201) => request('join', {
    role: 'guest', body: { consent: true, kind: 'note', ...fields }, status,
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

test('one browser pass follows multiple questions and keeps votes private', { timeout: 15000 }, async t => {
  const request = await startLab(t);
  const act = (action, options = {}, status) =>
    request('facilitator', { role: 'facilitator', body: { action, ...options }, status });
  const display = () => request('projector', { role: 'projector' });
  const state = () => request('facilitator', { role: 'facilitator' });
  const first = { preset: 0, previousId: null };
  await act('launch', first, 409);
  await act('open');
  const { word } = (await state()).invitation;
  for (const role of ['alice', 'bob']) await request('admit', { role, body: { word } });
  const join = role => request('join', { role });
  const vote = (role, roundId, picks, status = 201) =>
    request('join', { role, body: { kind: 'reaction', roundId, picks }, status });
  assert.equal((await join('alice')).question, null);
  await request('facilitator', { role: 'alice', body: { action: 'launch', ...first }, status: 401 });
  await act('launch', first);
  await act('launch', first, 409);
  assert.deepEqual(await request('join'), { open: true, locked: false, joined: false });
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
  assert.equal((await display()).invitation.connected, 2);
  assert.equal((await display()).results.total, 0);
  await vote('alice', id, [0], 409);
  await vote('alice', next.id, [0, 0], 400);
  await vote('alice', next.id, [0, 99], 400);
  await vote('alice', next.id, [0, 2]);
  await vote('bob', next.id, [0, 3]);
  assert.deepEqual((await display()).results.counts.slice(0, 4), [2, 0, 1, 1]);
  await act('review');
  const body = { kind: 'note', consent: true, observation: 'Draft', roundId: id };
  await request('join', { role: 'alice', body, status: 201 });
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

test('rotation allows scans in flight, limits word guesses and ages out idle tabs', () => {
  const room = new Room();
  const { token, expiresAt } = room.currentTicket();
  assert.notEqual(room.currentTicket(expiresAt).token, token);
  assert.equal(room.acceptsTicket(token, expiresAt + 1000), true);
  assert.equal(room.acceptsTicket(token, expiresAt + 20000), false);
  for (let i = 0; i < 5; i++) assert.equal(room.checkWord('wrong', 0), false);
  assert.equal(room.checkWord(room.word, 55000), 'limited');
  assert.equal(room.checkWord(room.word, 60000), true);
  const pass = room.admit();
  assert.equal(room.connected(Date.now() + 30000), 0);
  assert.equal(room.present(pass), true);
  assert.equal(room.connected(), 1);
});

test('locking blocks newcomers, pausing blocks submissions and ending revokes passes', async t => {
  const request = await startLab(t);
  const act = action => request('facilitator', { role: 'facilitator', body: { action } });
  const invite = async (role = 'facilitator') => (await request(role, { role })).invitation;
  const note = status => request('join', { role: 'guest', status,
    body: { kind: 'note', observation: 'Hello', consent: true } });
  await act('open');
  const { link, word } = await invite();
  const ticket = new URL(link).hash.slice(1);
  assert.equal((await invite('projector')).word, null);
  assert.equal((await invite('projector')).link, undefined);
  await act('showWord');
  assert.equal((await invite('projector')).word, word);
  await act('hideWord');
  assert.equal((await invite('projector')).word, null);
  await request('admit', { role: 'guest', body: { ticket } });
  await request('admit', { role: 'guest', body: { ticket } });
  assert.equal((await invite()).connected, 1);
  await act('lock');
  assert.equal((await invite()).url, null);
  await request('admit', { body: { ticket }, status: 403 });
  await request('admit', { body: { word }, status: 403 });
  await note(201);
  await act('pause');
  await note(409);
  await act('unlock');
  assert.notEqual((await invite()).word, word);
  await request('admit', { body: { ticket }, status: 403 });
  await request('admit', { body: { word: (await invite()).word.toLowerCase() }, role: 'late' });
  assert.equal((await request('join', { role: 'late' })).paused, true);
  await act('resume');
  await note(201);
  await act('close');
  await note(409);
  await act('open');
  await note(403);
  assert.equal((await invite()).connected, 0);
});

test('optional HTTPS proxy serves only the attendee routes', async t => {
  const port = await freePort();
  const request = await startLab(t, port);
  const target = 'http://127.0.0.1:' + port;
  const origin = 'https://fellowvector.com';
  await request('facilitator', { role: 'facilitator', body: { action: 'open' } });
  const { invitation } = await request('facilitator', { role: 'facilitator' });
  assert.equal(invitation.url, origin + '/lab');
  for (const path of ['/lab', '/lab/', '/lab/join.js', '/lab/api/join']) {
    assert.equal((await fetch(target + path)).status, 200);
  }
  for (const path of ['/', '/api/facilitator', '/lab/api/remote', '/lab/remote', '/lab/projector', '/lab/facilitator.js']) {
    assert.equal((await fetch(target + path)).status, 404);
  }
  const admit = from => fetch(target + '/lab/api/admit', {
    method: 'POST', headers: { origin: from, 'Content-Type': 'application/json' },
    body: JSON.stringify({ word: invitation.word }),
  });
  assert.equal((await admit(target)).status, 403);
  const response = await admit(origin);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Path=\/lab; Secure/);
});

test('hosted controls survive separate requests and reset to private review', async () => {
  const origin = 'https://fellowvector.com';
  const store = { ...openStore(':memory:'), connected: () => 0, pruneGuests() {} };
  const roles = { facilitator: { verify: token => token === 'staff' }, projector: { verify: token => token === 'display' } };
  let state;
  async function request(action, role = 'facilitator', details = {}) {
    const lab = createLab({ publicOrigin: origin, hosted: true, roles, store, state,
      joinUrl: origin + '/lab', pairUrl: origin + '/lab/pair' });
    const host = new URL(origin).host;
    const headers = { origin, host, 'content-type': 'application/json',
      cookie: role === 'remote' ? 'mind_reader_remote=paired' : 'mind_reader_facilitator=staff; mind_reader_projector=display' };
    const req = { url: '/api/' + role, headers, method: action ? 'POST' : 'GET',
      body: action ? { action, ...details } : undefined };
    let result;
    await lab.handle(req, {
      writeHead(status) { assert.equal(status, 200); },
      end(body) { result = JSON.parse(body); },
    }, host, role === 'remote');
    state = JSON.parse(JSON.stringify(lab.snapshot()));
    return result;
  }
  assert.equal((await request()).reviewFirst, true);
  await request('open');
  const { invitation } = await request();
  assert.equal(invitation.link.split('#')[0], origin + '/lab');
  assert.equal((await request()).invitation.link, invitation.link);
  const display = await request(null, 'projector');
  assert.equal(display.invitation.word, null);
  assert.match(display.invitation.qrUrl, /^\/lab\/api\/projector\/qr/);
  await request('demo', 'facilitator', { move: 'start', step: null });
  assert.equal((await request(null, 'projector')).slide.cards[0].text, run.prompt);
  await request('launch', 'facilitator', { preset: 1, previousId: null });
  const poll = (await request()).liveId;
  assert.equal((await request(null, 'projector')).mode, 'results');
  await assert.rejects(request('demo', 'remote', { move: 'resume', step: 0 }), { status: 401 });
  state.phone = { token: 'paired', expiresAt: Date.now() + 60_000 };
  assert.equal((await request(null, 'remote')).demo.step, 0);
  await request('demo', 'remote', { move: 'resume', step: 0 });
  await request('demo', 'remote', { move: 'next', step: 0 });
  assert.equal((await request(null, 'projector')).slide.cards[0].mark, run.story);
  await request('demo', 'facilitator', { move: 'finish', step: 1 });
  assert.equal((await request(null, 'projector')).mode, 'join');
  assert.equal((await request()).liveId, poll);
  await request('auto');
  const { id } = await request('seed');
  await request('show', 'facilitator', { id });
  assert.ok((await request(null, 'projector')).entry.bareOutput);
  await request('demo', 'facilitator', { move: 'start', step: null });
  for (let step = 0; step < 3; step++) await request('demo', 'remote', { move: 'next', step });
  await request('launch', 'remote', { preset: 'demo', previousId: poll, step: 3 });
  const vote = await request();
  assert.notEqual(vote.liveId, poll);
  assert.equal(vote.demo.vote, 'live');
  assert.match((await request(null, 'projector')).slide.detail, /Vote on your phone/);
  await request('end', 'remote', { id: vote.liveId });
  assert.equal((await request()).demo.vote, 'closed');
  assert.match((await request(null, 'projector')).slide.detail, /No votes received/);
  await request('reset');
  assert.equal((await request()).demo, null);
  assert.equal((await request(null, 'projector')).mode, 'blank');
  assert.equal((await request()).reviewFirst, true);
  assert.equal((await request()).invitation, null);
});

test('hosted word attempts stay limited across requests without blocking QR scans', () => {
  const room = new Room();
  const { token } = room.currentTicket();
  for (let i = 0; i < 5; i++) room.checkWord('wrong', i, true);
  const next = Room.restore(JSON.parse(JSON.stringify(room.snapshot())));
  assert.equal(next.checkWord(next.word, 65000, true), 'limited');
  assert.equal(next.acceptsTicket(token), true);
});
