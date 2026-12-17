import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fictionalExample } from './example.mjs';
import { questions, customQuestion, validResponse } from './questions.mjs';
import { comparison } from './presentation.mjs';
import { Room } from './room.mjs';
import { openStore } from './store.mjs';
import { QrCode } from './vendor/qrcodegen.mjs';

const LOCAL_HOST = '127.0.0.1';
const MAX_BODY_BYTES = 48 * 1024;
const envFile = new URL('./.env.local', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(fileURLToPath(envFile));

const port = Number(process.env.LAB_PORT ?? 3210);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('LAB_PORT must be a port between 1 and 65535.');
}
function privateAddress() {
  const configured = process.env.LAB_LAN_IP;
  if (!configured && !process.argv.includes('--wifi')) return null;
  const addresses = Object.values(networkInterfaces()).flat()
    .map(item => item.address)
    .filter(ip => isIPv4(ip) && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip));
  if (configured && addresses.includes(configured)) return configured;
  if (!configured && addresses.length === 1) return addresses[0];
  throw new Error(`Set LAB_LAN_IP to this computer’s private Wi-Fi address. Available addresses: ${addresses.join(', ') || 'none'}.`);
}

const lanHost = privateAddress();

// Optional TLS proxy target. Only the /lab attendee surface can reach this listener.
const publicOrigin = process.env.LAB_PUBLIC_ORIGIN;
const publicPort = Number(process.env.LAB_PUBLIC_PORT ?? 3211);
if (publicOrigin && (new URL(publicOrigin).origin !== publicOrigin || !publicOrigin.startsWith('https://') ||
    !Number.isInteger(publicPort) || publicPort < 1 || publicPort > 65535 || publicPort === port)) {
  throw new Error('Use an HTTPS origin without a path and a separate LAB_PUBLIC_PORT.');
}
const joinUrl = `${publicOrigin || `http://${lanHost ?? LOCAL_HOST}:${port}`}/lab`;
const roles = Object.fromEntries(['facilitator', 'projector'].map(role => [role, {
  code: randomBytes(12).toString('base64url'),
  token: randomBytes(32).toString('base64url'),
}]));
const types = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  woff2: 'font/woff2',
};
const attendeeFiles = [
  ['/lab', 'join.html'],
  ['/common.js', 'common.js'],
  ['/join.js', 'join.js'],
  ['/join.css', 'join.css'],
  ['/button-sparks.js', 'button-sparks.js'],
  ['/lab.css', 'lab.css'],
  ['/assets/answer-limit-ink.webp', 'assets/answer-limit-ink.webp'],
  ['/assets/black-notebook-cover.webp', 'assets/black-notebook-cover.webp'],
  ['/assets/embossed-privacy-tape.webp', 'assets/embossed-privacy-tape.webp'],
  ['/assets/embossed-privacy-tape-compact.webp', 'assets/embossed-privacy-tape-compact.webp'],
  ['/assets/fellow-vector-wordmark.svg', 'assets/fellow-vector-wordmark.svg'],
  ['/assets/header-faceplate.webp', 'assets/header-faceplate.webp'],
  ['/assets/join-code-sticker.webp', 'assets/join-code-sticker.webp'],
  ['/assets/optional-ink.webp', 'assets/optional-ink.webp'],
  ['/assets/signal.webp', 'assets/signal.webp'],
  ['/fonts/barlow-condensed-extrabold-italic-latin.woff2', 'fonts/barlow-condensed-extrabold-italic-latin.woff2'],
  ['/fonts/courier-prime-latin.woff2', 'fonts/courier-prime-latin.woff2'],
  ['/fonts/ibm-plex-sans-condensed-latin.woff2', 'fonts/ibm-plex-sans-condensed-latin.woff2'],
  ['/fonts/permanent-marker-latin.woff2', 'fonts/permanent-marker-latin.woff2'],
  ['/fonts/share-tech-mono-latin.woff2', 'fonts/share-tech-mono-latin.woff2'],
  ['/fonts/vt323-latin.woff2', 'fonts/vt323-latin.woff2'],
];
const remoteFiles = [
  ['/remote', 'facilitator.html'],
  ['/controls.css', 'controls.css'],
  ['/remote.js', 'remote.js'],
  ['/questions.js', 'questions.js'],
  ['/facilitator.js', 'facilitator.js'],
];
const files = new Map([
  ...remoteFiles,
  ...attendeeFiles,
  ['/facilitator', 'facilitator.html'],
  ['/projector', 'projector.html'],
  ['/projector.css', 'projector.css'],
  ['/sign-in.js', 'sign-in.js'],
  ['/projector.js', 'projector.js'],
].map(([route, file]) => [route, {
  type: types[file.split('.').at(-1)],
  content: readFileSync(new URL(`./views/${file}`, import.meta.url)),
}]));
const signIn = readFileSync(new URL('./views/sign-in.html', import.meta.url), 'utf8');
const pairPage = readFileSync(new URL('./views/remote.html', import.meta.url));
const audienceFiles = new Set(attendeeFiles.map(([route]) => route));
const lanFiles = new Set([...attendeeFiles, ...remoteFiles].map(([route]) => route));

let store;
let invitation;
let lastWord;
let live = null;
let pairing;
let phone;
let screen = { mode: 'blank' };
let reviewFirst = false;

function activePhone() {
  return phone?.expiresAt > Date.now();
}

function pairPhone(response, code) {
  if (!pairing || Date.now() >= pairing.expiresAt || !matches(code, pairing.code)) {
    throw new RequestError(401, 'This pairing link is invalid or expired. Scan a new private QR.');
  }
  pairing = null;
  phone = { token: randomBytes(32).toString('base64url'), expiresAt: Date.now() + 2 * 60 * 60 * 1000 };
  response.setHeader('Set-Cookie', `mind_reader_remote=${phone.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200`);
  return respond(response, 200, { ok: true });
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function respond(response, status, body, type = 'application/json') {
  const contentType = type === 'application/json' || type.startsWith('text/')
    ? `${type}; charset=utf-8`
    : type;
  response.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  response.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function activeInvitation() {
  if (invitation && Date.now() >= invitation.expiresAt) {
    invitation = null;
    live = null;
  }
  return invitation;
}

function audienceTicket() {
  const ticket = activeInvitation()?.currentTicket();
  if (!ticket || !(lanHost || publicOrigin)) return null;
  ticket.svg ??= qrSvg(`${joinUrl}#${ticket.token}`, { ticket: true });
  return ticket;
}

// The audience ticket uses rounded ink dots. Keep the three finder patterns
// solid and the same four-module quiet zone as the plain pairing QR.
function ticketInk(qr) {
  const far = qr.size - 7;
  let ink = '';
  for (const [x, y] of [[0, 0], [far, 0], [0, far]]) {
    ink += `<g transform="translate(${x} ${y})">
      <rect width="7" height="7" rx=".35"/>
      <rect x="1" y="1" width="5" height="5" rx=".23" fill="#f3e5c1"/>
      <rect x="2" y="2" width="3" height="3" rx=".2"/>
    </g>`;
  }
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if ((x < 7 && (y < 7 || y >= far)) || (x >= far && y < 7)) continue;
      if (qr.getModule(x, y)) ink += `<rect x="${x}.025" y="${y}.025" width=".95" height=".95" rx=".2"/>`;
    }
  }
  return `<g fill="#302116">${ink}</g>`;
}

function qrSvg(url, { ticket = false } = {}) {
  const qr = QrCode.encodeText(url, QrCode.Ecc.MEDIUM);
  const margin = 4;
  const size = qr.size + 2 * margin;
  if (ticket) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">
      <rect width="100%" height="100%" fill="#f3e5c1"/>
      <g transform="translate(${margin} ${margin})">${ticketInk(qr)}</g>
    </svg>`;
  }
  let modules = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) modules += `M${x + margin},${y + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${modules}"/></svg>`;
}

function inviteDetails(staff = false) {
  const invite = activeInvitation();
  if (!invite) return null;
  const ticket = audienceTicket();
  const showing = !invite.locked && invite.showUntil > Date.now();
  return {
    expiresAt: invite.expiresAt,
    locked: invite.locked,
    paused: invite.paused,
    connected: invite.connected(),
    showing,
    word: !invite.locked && (staff || showing) ? invite.word : null,
    url: invite.locked ? null : joinUrl,
    link: staff && !invite.locked ? `${joinUrl}#${invite.currentTicket().token}` : undefined,
    qrUrl: ticket ? `/api/projector/qr?v=${ticket.expiresAt}` : null,
  };
}

function matches(value, secret) {
  if (typeof value !== 'string') return false;
  const supplied = Buffer.from(value);
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function cookie(request, key) {
  const name = `mind_reader_${key}=`;
  const cookies = (request.headers.cookie ?? '').split(';').map(cookie => cookie.trim());
  return cookies.find(cookie => cookie.startsWith(name))?.slice(name.length);
}

function hasRole(request, role) {
  const token = cookie(request, role);
  if (role === 'remote') return activePhone() && matches(token, phone.token);
  return matches(token, roles[role].token);
}

function requireRole(request, role) {
  if (!hasRole(request, role)) throw new RequestError(401, 'Sign in for this view.');
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Send a JSON request.');
  }
  if (Number(request.headers['content-length']) > MAX_BODY_BYTES) {
    throw new RequestError(413, 'This submission is too large.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new RequestError(413, 'This submission is too large.');
    chunks.push(chunk);
  }

  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    throw new RequestError(400, 'Send valid JSON.');
  }
  throw new RequestError(400, 'Send a JSON object.');
}

function field(data, key, label, limit, required = true) {
  const raw = data[key] ?? (required ? null : '');
  if (typeof raw !== 'string' || (required && !raw.trim())) {
    throw new RequestError(400, `Enter ${label}.`);
  }
  if (raw.length > limit) {
    throw new RequestError(400, `Keep ${label} to ${limit.toLocaleString('en-US')} characters or fewer.`);
  }
  return raw.trim();
}

// A cookie lets a browser revise its vote. Only a per-question digest reaches SQLite.
function voterId(token, roundId) {
  return createHash('sha256').update(`${roundId}:${token}`).digest('hex');
}

function admit(request, response, data, secure) {
  const invite = activeInvitation();
  if (!invite) throw new RequestError(409, 'No workshop is in session.');
  if (invite.present(cookie(request, 'guest'))) return;
  if (invite.locked) throw new RequestError(403, 'The room is locked.');
  if (data.ticket !== undefined) {
    if (!invite.acceptsTicket(data.ticket)) throw new RequestError(403, 'Scan the current ticket or enter the workshop word.');
  } else {
    const valid = invite.checkWord(data.word);
    if (valid === 'limited') throw new RequestError(429, 'Try again in a minute or scan the ticket.');
    if (!valid) throw new RequestError(403, 'Check the workshop word and try again.');
  }
  const remaining = Math.ceil((invite.expiresAt - Date.now()) / 1000);
  const flags = secure ? 'Path=/lab; Secure' : 'Path=/lab';
  response.setHeader('Set-Cookie', `mind_reader_guest=${invite.admit()}; HttpOnly; SameSite=Strict; ${flags}; Max-Age=${remaining}`);
}

function joinState(request) {
  const invite = activeInvitation();
  const token = cookie(request, 'guest');
  if (!invite?.present(token)) {
    return { open: Boolean(invite), locked: Boolean(invite?.locked), joined: false };
  }
  return {
    open: true, joined: true, paused: invite.paused, question: live,
    picks: live ? store.picks(live.id, voterId(token, live.id)) : null,
  };
}

function submit(data, request) {
  const invite = activeInvitation();
  if (!invite) throw new RequestError(409, 'The workshop has ended.');
  const token = cookie(request, 'guest');
  if (!invite.present(token)) throw new RequestError(403, 'Join the room to participate.');
  if (invite.paused) throw new RequestError(409, 'Submissions are paused.');
  if (data.kind === 'reaction') {
    if (!live || data.roundId !== live.id) throw new RequestError(409, 'This question has ended.');
    if (!validResponse(live, data.picks)) throw new RequestError(400, 'Choose a valid response.');
    store.vote(live.id, voterId(token, live.id), data.picks);
    return;
  }
  if (data.roundId != null && !invite.rounds.has(data.roundId)) {
    throw new RequestError(409, 'This draft belongs to another session.');
  }
  if (data.consent !== true) {
    throw new RequestError(400, 'Confirm that your example can be discussed and shown.');
  }

  const noteOnly = data.kind === 'note';
  const observation = field(data, 'observation', 'your observation', 180, noteOnly);
  store.add(noteOnly ? { observation, taskLabel: '', bareOutput: '', richOutput: '' } : {
    taskLabel: field(data, 'taskLabel', 'the task label', 100),
    bareOutput: field(data, 'bareOutput', 'the bare-bones output', 3200),
    richOutput: field(data, 'richOutput', 'the context-rich output', 3200),
    observation,
  }, !reviewFirst, data.roundId ?? null);
}

function validId(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, 'Choose an example.');
  return id;
}

function facilitatorAction({ action, id, page, question, preset, previousId }, remote) {
  const phoneActions = ['open', 'close', 'lock', 'unlock', 'pause', 'resume', 'showWord', 'hideWord', 'review', 'auto', 'publish', 'hide', 'show', 'page', 'reveal', 'conceal', 'join', 'wall', 'clear', 'launch', 'end', 'results'];
  if (remote && !phoneActions.includes(action)) {
    throw new RequestError(403, 'Use the laptop for this action.');
  }
  switch (action) {
    case 'open':
      if (!activeInvitation()) {
        invitation = new Room(lastWord);
        lastWord = invitation.word;
        if (screen.mode === 'blank') screen = { mode: 'join' };
      }
      break;
    case 'lock':
    case 'unlock':
    case 'pause':
    case 'resume':
    case 'showWord':
    case 'hideWord': {
      const room = activeInvitation();
      if (!room) throw new RequestError(409, 'Open the room first.');
      if (action === 'lock') room.lock();
      if (action === 'unlock' && room.locked) {
        room.unlock();
        lastWord = room.word;
      }
      if (action === 'pause' || action === 'resume') room.paused = action === 'pause';
      if (action === 'showWord' && !room.locked) {
        room.showUntil = Date.now() + 30_000;
        if (screen.mode === 'blank') screen = { mode: 'join' };
      }
      if (action === 'hideWord') room.showUntil = 0;
      break;
    }
    case 'launch': {
      const invite = activeInvitation();
      if (!invite || invite.paused) throw new RequestError(409, 'Open the room and resume submissions first.');
      if (previousId !== (live?.id ?? null)) throw new RequestError(409, 'The live question changed. Please try again.');
      const next = Number.isInteger(preset) ? questions[preset] : customQuestion(question ?? {});
      if (!next) throw new RequestError(400, 'Enter a question and 2–8 different choices of up to 38 characters each.');
      const roundId = store.launch(next);
      invite.rounds.add(roundId);
      live = { ...next, id: roundId };
      screen = { mode: 'results', roundId };
      break;
    }
    case 'end':
      if (!live || live.id !== id) throw new RequestError(409, 'The live question changed.');
      live = null;
      break;
    case 'results':
      if (!store.results(validId(id))) throw new RequestError(404, 'Question not found.');
      screen = { mode: 'results', roundId: id };
      break;
    case 'close':
      live = null;
      invitation = null;
      if (screen.mode === 'join') screen = { mode: 'blank' };
      break;
    case 'pair': {
      if (!lanHost) throw new RequestError(409, 'Start the lab on private Wi-Fi first.');
      const code = randomBytes(24).toString('base64url');
      pairing = {
        code, expiresAt: Date.now() + 120_000,
        qr: qrSvg(`http://${lanHost}:${port}/pair#${code}`),
      };
      break;
    }
    case 'revoke':
      pairing = phone = null;
      break;
    case 'seed':
      return { id: store.add(fictionalExample, !reviewFirst) };
    case 'review':
    case 'auto':
      reviewFirst = action === 'review';
      break;
    case 'publish':
    case 'hide':
      if (!store.moderate(validId(id), action === 'publish')) {
        throw new RequestError(404, 'This observation is unavailable.');
      }
      if (action === 'hide' && screen.id === id) screen.revealed = false;
      break;
    case 'show': {
      const entry = store.entry(validId(id));
      if (!entry?.bareOutput) throw new RequestError(404, 'This comparison is unavailable.');
      screen = comparison(entry);
      break;
    }
    case 'reveal':
    case 'conceal':
    case 'page':
      if (screen.mode !== 'example' || screen.id !== validId(id)) {
        throw new RequestError(409, 'The example on screen has changed.');
      }
      if (action === 'page') {
        if (!Number.isInteger(page) || page < 0 || page >= screen.pageCount) {
          throw new RequestError(400, 'Choose an available page.');
        }
        screen.page = page;
      } else {
        screen.revealed = action === 'reveal' && screen.hasObservation;
      }
      break;
    case 'join':
      if (!activeInvitation()) throw new RequestError(409, 'Open the room first.');
      screen = { mode: 'join' };
      break;
    case 'wall':
      screen = { mode: 'wall' };
      break;
    case 'clear':
      screen = { mode: 'blank' };
      break;
    case 'remove':
      if (!store.remove(validId(id))) throw new RequestError(404, 'This example is no longer in the queue.');
      if (screen.id === id) screen = { mode: 'blank' };
      break;
    case 'reset':
      store.reset();
      live = null;
      screen = { mode: 'blank' };
      pairing = phone = null;
      reviewFirst = false;
      invitation = null;
      break;
    default:
      throw new RequestError(400, 'Choose a facilitator action.');
  }
  return { ok: true };
}

function currentScreen() {
  if (screen.mode === 'join' && !activeInvitation()) screen = { mode: 'blank' };
  return screen;
}

function controls(request, response, path, remote, data) {
  requireRole(request, remote ? 'remote' : 'facilitator');
  if (data) return respond(response, 200, facilitatorAction(data, remote));
  if (path === '/api/facilitator/pair-qr') {
    if (!(pairing?.expiresAt > Date.now())) throw new RequestError(404, 'Pairing expired.');
    return respond(response, 200, pairing.qr, 'image/svg+xml');
  }
  const id = path.match(/\/entry\/(\d+)$/)?.[1];
  if (id) {
    const entry = store.entry(validId(Number(id)));
    if (!entry) throw new RequestError(404, 'This contribution is no longer in the queue.');
    return respond(response, 200, entry);
  }
  return respond(response, 200, {
    entries: store.list(), screen: currentScreen(), invitation: inviteDetails(true), reviewFirst,
    questions, liveId: live?.id ?? null, rounds: store.rounds(),
    lanEnabled: Boolean(lanHost),
    paired: activePhone(),
    pairingExpires: !remote && pairing?.expiresAt > Date.now() ? pairing.expiresAt : null,
  });
}

async function handle(request, response, authority, lan, external) {
  if (request.headers.host !== authority) throw new RequestError(403, 'Use the lab’s local address.');
  const path = request.url.split('?')[0];
  const { method } = request;
  if (method === 'POST' && request.headers.origin !== (external ? publicOrigin : `http://${authority}`)) {
    throw new RequestError(403, 'Open the lab directly to continue.');
  }

  if (method === 'GET' && (path === '/lab' || path.startsWith('/lab/'))) {
    const asset = path === '/lab/' || path === '/lab' ? '/lab' : path.slice('/lab'.length);
    if (asset === '/api/join') return respond(response, 200, joinState(request));
    if (audienceFiles.has(asset)) {
      const file = files.get(asset);
      return respond(response, 200, file.content, file.type);
    }
  }
  if (method === 'POST' && path === '/lab/api/admit') {
    admit(request, response, await readJson(request), external);
    return respond(response, 200, { ok: true });
  }
  if (method === 'POST' && path === '/lab/api/join') {
    submit(await readJson(request), request);
    return respond(response, 201, { ok: true });
  }

  if (external) throw new RequestError(404, 'Page not found.');

  if (method === 'GET' && (path === '/' || path === '/join')) {
    response.setHeader('Location', lan || path === '/join' ? '/lab' : '/facilitator');
    return respond(response, 302, '');
  }
  if (method === 'GET' && (path === '/pair' || (path === '/remote' && !hasRole(request, 'remote')))) {
    return respond(response, 200, pairPage, 'text/html');
  }
  if (method === 'GET' && files.has(path) && (!lan || lanFiles.has(path))) {
    const role = path.slice(1);
    if (Object.hasOwn(roles, role) && !hasRole(request, role)) {
      const title = role === 'facilitator' ? 'Facilitator' : 'Projector';
      return respond(response, 200, signIn.replaceAll('{{view}}', title), 'text/html');
    }
    const file = files.get(path);
    return respond(response, 200, file.content, file.type);
  }
  if (lan && path === '/api/remote/pair' && method === 'POST') {
    return pairPhone(response, (await readJson(request)).code);
  }
  const base = lan ? '/api/remote' : '/api/facilitator';
  if (method === 'POST' && path === base) {
    return controls(request, response, path, lan, await readJson(request));
  }
  const entryRequest = path.startsWith(base) && /^\/entry\/\d+$/.test(path.slice(base.length));
  const privateQr = !lan && path === '/api/facilitator/pair-qr';
  if (method === 'GET' && (path === base || entryRequest || privateQr)) {
    return controls(request, response, path, lan);
  }
  if (lan) throw new RequestError(404, 'Page not found.');

  const role = path.match(/^\/api\/sign-in\/(facilitator|projector)$/)?.[1];
  if (method === 'POST' && role) {
    const { code } = await readJson(request);
    if (!matches(code, roles[role].code)) throw new RequestError(401, 'That access key does not match this view.');
    response.setHeader('Set-Cookie', `mind_reader_${role}=${roles[role].token}; HttpOnly; SameSite=Strict; Path=/`);
    return respond(response, 200, { ok: true });
  }

  if (method === 'GET' && (path === '/api/projector' || path === '/api/projector/qr')) {
    requireRole(request, 'projector');
    if (path.endsWith('/qr')) {
      const qr = audienceTicket()?.svg;
      if (!qr) throw new RequestError(404, 'The invitation is unavailable.');
      return respond(response, 200, qr, 'image/svg+xml');
    }
    const { mode, roundId } = currentScreen();
    const invite = inviteDetails();
    return respond(response, 200, {
      mode,
      entry: mode === 'example' ? screen.project() : null,
      wall: mode === 'wall' || mode === 'results' ? store.wall(roundId) : [],
      results: mode === 'results' ? { ...store.results(roundId), live: roundId === live?.id, paused: Boolean(invite?.paused) } : null,
      count: mode === 'blank' ? 0 : store.count(),
      invitation: mode === 'blank' ? null : invite,
    });
  }
  throw new RequestError(404, 'Page not found.');
}

async function listen(host, lan = false, external = false) {
  const targetPort = external ? publicPort : port;
  const authority = new URL(`http://${host}:${targetPort}`).host;
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
    if (!store) return respond(response, 503, { error: 'The lab is starting.' });

    handle(request, response, authority, lan, external).catch(error => {
      if (response.destroyed) return;
      if (error instanceof RequestError) {
        if (!request.complete) response.setHeader('Connection', 'close');
        respond(response, error.status, { error: error.message });
      } else {
        console.error('The lab could not complete a request.');
        respond(response, 500, { error: 'The lab could not complete the request.' });
      }
    });
  });
  server.listen(targetPort, host);
  await once(server, 'listening');
  return server;
}

const localServer = await listen(LOCAL_HOST);
let lanServer, publicServer;
try {
  if (publicOrigin) publicServer = await listen(LOCAL_HOST, false, true);
  if (lanHost) lanServer = await listen(lanHost, true);
  const dataDir = new URL('./.local/', import.meta.url);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  store = openStore(fileURLToPath(new URL('lab.sqlite', dataDir)));
} catch (error) {
  localServer.close();
  lanServer?.close();
  publicServer?.close();
  throw error;
}

const localUrl = `http://${LOCAL_HOST}:${port}`;
console.log(`Mind Reader Lab · ${lanHost ? 'private network · pair a phone in Facilitator' : 'loopback rehearsal · use --wifi to pair a phone'}`);
console.log(`Join         ${joinUrl}`);
console.log(`Facilitator  ${localUrl}/facilitator   Access key: ${roles.facilitator.code}`);
console.log(`Projector    ${localUrl}/projector     Access key: ${roles.projector.code}`);
