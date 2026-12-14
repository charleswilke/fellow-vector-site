import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fictionalExample } from './example.mjs';
import { openStore } from './store.mjs';
import { QrCode } from './vendor/qrcodegen.mjs';

const LOCAL_HOST = '127.0.0.1';
const JOIN_DURATION = 75 * 60 * 1000;
const MAX_BODY_BYTES = 48 * 1024;
const envFile = new URL('./.env.local', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(fileURLToPath(envFile));

const port = Number(process.env.LAB_PORT ?? 3210);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('LAB_PORT must be a port between 1 and 65535.');
}
const lanHost = process.env.LAB_LAN_IP || null;
if (lanHost) {
  const privateIp = isIPv4(lanHost) && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(lanHost);
  const interfaces = Object.values(networkInterfaces()).flat();
  if (!privateIp || !interfaces.some(address => address.address === lanHost)) {
    throw new Error('LAB_LAN_IP must be a private IPv4 address assigned to this computer.');
  }
}

const joinUrl = `http://${lanHost ?? LOCAL_HOST}:${port}/join`;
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
  ['/join', 'join.html'],
  ['/common.js', 'common.js'],
  ['/join.js', 'join.js'],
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
const files = new Map([
  ...attendeeFiles,
  ['/facilitator', 'facilitator.html'],
  ['/projector', 'projector.html'],
  ['/sign-in.js', 'sign-in.js'],
  ['/facilitator.js', 'facilitator.js'],
  ['/projector.js', 'projector.js'],
].map(([route, file]) => [route, {
  type: types[file.split('.').at(-1)],
  content: readFileSync(new URL(`./views/${file}`, import.meta.url)),
}]));
const signIn = readFileSync(new URL('./views/sign-in.html', import.meta.url), 'utf8');
const lanFiles = new Set(attendeeFiles.map(([route]) => route));

let store;
let invitation;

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
  return invitation?.expiresAt > Date.now() ? invitation : null;
}

function openSubmissions() {
  const code = String(randomInt(10_000_000, 100_000_000));
  invitation = {
    code,
    expiresAt: Date.now() + JOIN_DURATION,
    url: joinUrl,
    qr: lanHost ? qrSvg(`${joinUrl}#${code}`) : null,
  };
}

function qrSvg(url) {
  const qr = QrCode.encodeText(url, QrCode.Ecc.MEDIUM);
  const margin = 4;
  const size = qr.size + 2 * margin;
  let modules = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) modules += `M${x + margin},${y + margin}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${modules}"/></svg>`;
}

function inviteDetails() {
  const invite = activeInvitation();
  if (!invite) return null;
  return {
    code: invite.code,
    expiresAt: invite.expiresAt,
    url: invite.url,
    qrUrl: invite.qr ? `/api/projector/qr?v=${invite.expiresAt}` : null,
  };
}

function matches(value, secret) {
  if (typeof value !== 'string') return false;
  const supplied = Buffer.from(value);
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function hasRole(request, role) {
  const name = `mind_reader_${role}=`;
  const cookies = (request.headers.cookie ?? '').split(';').map(cookie => cookie.trim());
  const token = cookies.find(cookie => cookie.startsWith(name))?.slice(name.length);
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

function submit(data) {
  const invite = activeInvitation();
  if (!invite) throw new RequestError(409, 'Submissions are closed.');
  if (!matches(data.code, invite.code)) throw new RequestError(403, 'Enter the current join code.');
  if (data.consent !== true) {
    throw new RequestError(400, 'Confirm that your example can be discussed and shown.');
  }

  store.add({
    taskLabel: field(data, 'taskLabel', 'the task label', 100),
    bareOutput: field(data, 'bareOutput', 'the bare-bones output', 3200),
    richOutput: field(data, 'richOutput', 'the context-rich output', 3200),
    observation: field(data, 'observation', 'your observation', 600, false),
  });
}

function validId(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(400, 'Choose an example.');
  return id;
}

function facilitatorAction({ action, id }) {
  switch (action) {
    case 'open':
      if (!activeInvitation()) openSubmissions();
      break;
    case 'close':
      invitation = null;
      break;
    case 'seed':
      return { id: store.add(fictionalExample) };
    case 'show':
      if (!store.show(validId(id))) throw new RequestError(404, 'This example is no longer in the queue.');
      break;
    case 'clear':
      store.show(null);
      break;
    case 'remove':
      if (!store.remove(validId(id))) throw new RequestError(404, 'This example is no longer in the queue.');
      break;
    case 'reset':
      store.reset();
      invitation = null;
      break;
    default:
      throw new RequestError(400, 'Choose a facilitator action.');
  }
  return { ok: true };
}

async function handle(request, response, host, attendeeOnly) {
  const authority = new URL(`http://${host}:${port}`).host;
  if (request.headers.host !== authority) throw new RequestError(403, 'Use the lab’s local address.');
  const path = request.url.split('?')[0];
  const { method } = request;
  if (method === 'POST' && request.headers.origin !== `http://${authority}`) {
    throw new RequestError(403, 'Open the lab directly to continue.');
  }

  if (method === 'GET' && path === '/api/join') {
    return respond(response, 200, { open: Boolean(activeInvitation()) });
  }
  if (method === 'POST' && path === '/api/join') {
    submit(await readJson(request));
    return respond(response, 201, { ok: true });
  }

  if (method === 'GET' && path === '/') {
    response.setHeader('Location', attendeeOnly ? '/join' : '/facilitator');
    return respond(response, 302, '');
  }
  if (method === 'GET' && files.has(path) && (!attendeeOnly || lanFiles.has(path))) {
    const role = path.slice(1);
    if (Object.hasOwn(roles, role) && !hasRole(request, role)) {
      const title = role === 'facilitator' ? 'Facilitator' : 'Projector';
      return respond(response, 200, signIn.replaceAll('{{view}}', title), 'text/html');
    }
    const file = files.get(path);
    return respond(response, 200, file.content, file.type);
  }
  if (attendeeOnly) throw new RequestError(404, 'Page not found.');

  const role = path.match(/^\/api\/sign-in\/(facilitator|projector)$/)?.[1];
  if (method === 'POST' && role) {
    const { code } = await readJson(request);
    if (!matches(code, roles[role].code)) throw new RequestError(401, 'That access key does not match this view.');
    response.setHeader('Set-Cookie', `mind_reader_${role}=${roles[role].token}; HttpOnly; SameSite=Strict; Path=/`);
    return respond(response, 200, { ok: true });
  }

  if (path === '/api/facilitator') {
    requireRole(request, 'facilitator');
    if (method === 'GET') {
      return respond(response, 200, {
        entries: store.list(),
        displayedId: store.displayedId(),
        invitation: inviteDetails(),
        lanEnabled: Boolean(lanHost),
      });
    }
    if (method === 'POST') return respond(response, 200, facilitatorAction(await readJson(request)));
  }
  const id = path.match(/^\/api\/facilitator\/entry\/(\d+)$/)?.[1];
  if (id && method === 'GET') {
    requireRole(request, 'facilitator');
    const entry = store.entry(validId(Number(id)));
    if (!entry) throw new RequestError(404, 'This example is no longer in the queue.');
    return respond(response, 200, entry);
  }
  if (method === 'GET' && (path === '/api/projector' || path === '/api/projector/qr')) {
    requireRole(request, 'projector');
    const entry = store.projected();
    if (path.endsWith('/qr')) {
      const qr = activeInvitation()?.qr;
      if (!qr) throw new RequestError(404, 'The invitation is unavailable.');
      return respond(response, 200, qr, 'image/svg+xml');
    }
    return respond(response, 200, { entry, invitation: inviteDetails() });
  }
  throw new RequestError(404, 'Page not found.');
}

async function listen(host, attendeeOnly = false) {
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
    if (!store) return respond(response, 503, { error: 'The lab is starting.' });

    handle(request, response, host, attendeeOnly).catch(error => {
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
  server.listen(port, host);
  await once(server, 'listening');
  return server;
}

const localServer = await listen(LOCAL_HOST);
let lanServer;
try {
  if (lanHost) lanServer = await listen(lanHost, true);
  const dataDir = new URL('./.local/', import.meta.url);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  store = openStore(fileURLToPath(new URL('lab.sqlite', dataDir)));
} catch (error) {
  localServer.close();
  lanServer?.close();
  throw error;
}

const localUrl = `http://${LOCAL_HOST}:${port}`;
console.log(`Mind Reader Lab · ${lanHost ? 'local network attendee access available' : 'loopback rehearsal'}`);
console.log(`Join         ${joinUrl}`);
console.log(`Facilitator  ${localUrl}/facilitator   Access key: ${roles.facilitator.code}`);
console.log(`Projector    ${localUrl}/projector     Access key: ${roles.projector.code}`);
