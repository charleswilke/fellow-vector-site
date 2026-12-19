import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fictionalExample } from './example.mjs';
import { locksmith } from './locksmith.mjs';
import { questions, customQuestion, validResponse } from './questions.mjs';
import { comparison } from './presentation.mjs';
import { Room } from './room.mjs';
import { QrCode } from './vendor/qrcodegen.mjs';

const MAX_BODY_BYTES = 48 * 1024;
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
  ['/standby.js', 'standby.js'],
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

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function respond(response, status, body, type = 'application/json') {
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

export async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new RequestError(415, 'Send a JSON request.');
  }
  if (Number(request.headers['content-length']) > MAX_BODY_BYTES) {
    throw new RequestError(413, 'This submission is too large.');
  }
  // Vercel can supply a parsed body while the local HTTP server supplies a stream.
  if (request.body !== undefined) {
    const body = request.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || Buffer.isBuffer(body)) {
      throw new RequestError(400, 'Send a JSON object.');
    }
    if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) throw new RequestError(413, 'This submission is too large.');
    return body;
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

// One instance per local server, or per transaction on Vercel.
export function createLab({ store, roles, joinUrl, pairUrl, publicOrigin, hosted = false, state = {} }) {
  let { lastWord, live = null, pairing, phone, screen = { mode: 'blank' }, reviewFirst = hosted } = state;
  let invitation = state.invitation ? Room.restore(state.invitation) : null;
  let demoStep = state.demoStep ?? null;
  // Older hosted sessions only had the vote on the two endings.
  let demoRoundIds = state.demoRoundIds ?? (state.demoRoundId ? { endings: state.demoRoundId } : {});
  const prefix = hosted ? '/lab' : '';
  const cookieFlags = hosted ? 'Path=/lab; Secure' : 'Path=/';

  function snapshot() {
    return { lastWord, live, pairing, phone, screen, demoStep, demoRoundIds, reviewFirst, invitation: invitation?.snapshot() };
  }

  function activePhone() {
    return phone?.expiresAt > Date.now();
  }

  function pairPhone(response, code) {
    if (!pairing || Date.now() >= pairing.expiresAt || !matches(code, pairing.code)) {
      throw new RequestError(401, 'This pairing link is invalid or expired. Scan a new private QR.');
    }
    pairing = null;
    phone = { token: randomBytes(32).toString('base64url'), expiresAt: Date.now() + 2 * 60 * 60 * 1000 };
    response.setHeader('Set-Cookie', `mind_reader_remote=${phone.token}; HttpOnly; SameSite=Strict; ${cookieFlags}; Max-Age=7200`);
    return respond(response, 200, { ok: true });
  }

  function activeInvitation() {
    if (invitation && Date.now() >= invitation.expiresAt) {
      invitation = null;
      live = null;
      demoRoundIds = {};
    }
    return invitation;
  }

  function audienceTicket() {
    const ticket = activeInvitation()?.currentTicket();
    if (!ticket || !(pairUrl || publicOrigin)) return null;
    return ticket;
  }

  async function inviteDetails(staff = false) {
    const invite = activeInvitation();
    if (!invite) return null;
    const ticket = audienceTicket();
    const showing = !invite.locked && invite.showUntil > Date.now();
    return {
      expiresAt: invite.expiresAt,
      locked: invite.locked,
      paused: invite.paused,
      connected: hosted ? await store.connected(invite.id) : invite.connected(),
      showing,
      word: !invite.locked && (staff || showing) ? invite.word : null,
      url: invite.locked ? null : joinUrl,
      link: staff && !invite.locked ? `${joinUrl}#${invite.currentTicket().token}` : undefined,
      qrUrl: ticket ? `${prefix}/api/projector/qr?v=${ticket.expiresAt}` : null,
    };
  }

  function hasRole(request, role) {
    const token = cookie(request, role);
    if (role === 'remote') return activePhone() && matches(token, phone.token);
    return hosted ? roles[role].verify(token) : matches(token, roles[role].token);
  }

  function requireRole(request, role) {
    if (!hasRole(request, role)) throw new RequestError(401, 'Sign in for this view.');
  }

  async function present(invite, token) {
    if (!invite || !token) return false;
    return hosted ? store.present(invite.id, token) : invite.present(token);
  }

  async function admit(request, response, data, secure) {
    const invite = activeInvitation();
    if (!invite) throw new RequestError(409, 'No workshop is in session.');
    if (await present(invite, cookie(request, 'guest'))) return;
    if (invite.locked) throw new RequestError(403, 'The room is locked.');
    if (data.ticket !== undefined) {
      if (!invite.acceptsTicket(data.ticket)) throw new RequestError(403, 'Scan the current ticket or enter the workshop word.');
    } else {
      const valid = invite.checkWord(data.word, Date.now(), hosted);
      if (valid === 'limited') throw new RequestError(429, hosted
        ? 'Scan the ticket or ask the facilitator to show the workshop word again.'
        : 'Try again in a minute or scan the ticket.');
      if (!valid) throw new RequestError(403, 'Check the workshop word and try again.');
    }
    const remaining = Math.ceil((invite.expiresAt - Date.now()) / 1000);
    const flags = secure ? 'Path=/lab; Secure' : 'Path=/lab';
    const pass = invite.admit();
    if (hosted) await store.register(invite.id, pass);
    response.setHeader('Set-Cookie', `mind_reader_guest=${pass}; HttpOnly; SameSite=Strict; ${flags}; Max-Age=${remaining}`);
  }

  async function joinState(request) {
    const invite = activeInvitation();
    const token = cookie(request, 'guest');
    if (!await present(invite, token)) {
      return { open: Boolean(invite), locked: Boolean(invite?.locked), joined: false };
    }
    return {
      open: true, joined: true, paused: invite.paused, question: live,
      picks: live ? await store.picks(live.id, voterId(token, live.id)) : null,
    };
  }

  async function submit(data, request) {
    const invite = activeInvitation();
    if (!invite) throw new RequestError(409, 'The workshop has ended.');
    const token = cookie(request, 'guest');
    if (!await present(invite, token)) throw new RequestError(403, 'Join the room to participate.');
    if (invite.paused) throw new RequestError(409, 'Submissions are paused.');
    if (data.kind === 'reaction') {
      if (!live || data.roundId !== live.id) throw new RequestError(409, 'This question has ended.');
      if (!validResponse(live, data.picks)) throw new RequestError(400, 'Choose a valid response.');
      await store.vote(live.id, voterId(token, live.id), data.picks);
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
    await store.add(noteOnly ? { observation, taskLabel: '', bareOutput: '', richOutput: '' } : {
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

  function demoVote() {
    const question = locksmith[demoStep]?.vote;
    if (!question) return;
    const id = demoRoundIds[question.key];
    if (!id) return 'available';
    return live?.id === id ? 'live' : 'closed';
  }

  function demoControls() {
    if (demoStep === null) return null;
    const item = locksmith[demoStep];
    const vote = demoVote();
    const cue = vote === 'live' ? item.votingCue : vote === 'closed' ? item.closedCue : item.cue;
    return { step: demoStep, total: locksmith.length, name: item.name, vote, cue, next: item.next ?? 'Next' };
  }

  async function demoSlide() {
    const { slide, vote } = locksmith[demoStep];
    const id = vote && demoRoundIds[vote.key];
    if (!id) return slide;
    // Use the same copy as the phones. Only fetch totals after voting closes.
    const open = live?.id === id;
    const round = open ? live : await store.results(id);
    return {
      title: round.prompt,
      detail: open
        ? (invitation.paused ? 'Voting paused' : 'Vote on your phone · Choose A or B')
        : (round.total ? 'Room vote · Voting closed' : 'Voting closed · No votes received'),
      cards: round.choices.map((label, i) => ({
        label: open ? label : `${label} · ${round.counts[i]} vote${round.counts[i] === 1 ? '' : 's'}`,
        text: round.excerpts[i],
      })),
    };
  }

  async function facilitatorAction({ action, id, page, question, preset, previousId, move, step }, remote) {
    const phoneActions = ['open', 'close', 'lock', 'unlock', 'pause', 'resume', 'showWord', 'hideWord', 'review', 'auto', 'publish', 'hide', 'show', 'page', 'reveal', 'conceal', 'join', 'wall', 'clear', 'launch', 'end', 'results', 'demo'];
    if (remote && !phoneActions.includes(action)) {
      throw new RequestError(403, 'Use the laptop for this action.');
    }
    switch (action) {
      case 'demo': {
        activeInvitation();
        if (step !== demoStep || (screen.mode !== 'demo' && !['start', 'resume'].includes(move))) {
          throw new RequestError(409, 'The demo changed. Check the current step.');
        }
        if (move === 'finish') {
          if (demoVote() === 'live') live = null;
          demoRoundIds = {};
          demoStep = null;
          screen = { mode: activeInvitation() ? 'join' : 'blank' };
          break;
        }
        if (demoVote() === 'live' && move !== 'resume') {
          throw new RequestError(409, 'Close the A/B vote before changing steps.');
        }
        if (move === 'start' && demoStep === null) demoStep = 0;
        else if (move === 'next' && demoStep < locksmith.length - 1) demoStep++;
        else if (move === 'back' && demoStep > 0) demoStep--;
        else if (move !== 'resume' || demoStep === null) throw new RequestError(400, 'Choose an available demo step.');
        screen = { mode: 'demo' };
        break;
      }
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
          if (hosted) room.failures = [];
          if (screen.mode === 'blank') screen = { mode: 'join' };
        }
        if (action === 'hideWord') room.showUntil = 0;
        break;
      }
      case 'launch': {
        const invite = activeInvitation();
        if (!invite || invite.paused) throw new RequestError(409, 'Open the room and resume submissions first.');
        if (previousId !== (live?.id ?? null)) throw new RequestError(409, 'The live question changed. Please try again.');
        const voting = preset === 'demo';
        if (voting && (screen.mode !== 'demo' || step !== demoStep || demoVote() !== 'available')) {
          throw new RequestError(409, 'The A/B vote is unavailable at this step.');
        }
        const next = voting ? locksmith[demoStep].vote
          : Number.isInteger(preset) ? questions[preset] : customQuestion(question ?? {});
        if (!next) throw new RequestError(400, 'Enter a question and 2–8 different choices of up to 38 characters each.');
        const roundId = await store.launch(next);
        invite.rounds.add(roundId);
        live = { ...next, id: roundId };
        if (voting) demoRoundIds[next.key] = roundId;
        else screen = { mode: 'results', roundId };
        break;
      }
      case 'end':
        if (!live || live.id !== id) throw new RequestError(409, 'The live question changed.');
        live = null;
        break;
      case 'results':
        if (demoVote() === 'live' && id === live.id) {
          throw new RequestError(409, 'Close the A/B vote before showing results.');
        }
        if (!await store.results(validId(id))) throw new RequestError(404, 'Question not found.');
        screen = { mode: 'results', roundId: id };
        break;
      case 'close':
        live = null;
        demoRoundIds = {};
        invitation = null;
        if (screen.mode === 'join') screen = { mode: 'blank' };
        break;
      case 'pair': {
        if (!pairUrl) throw new RequestError(409, 'Start the lab on private Wi-Fi first.');
        const code = randomBytes(24).toString('base64url');
        pairing = {
          code, expiresAt: Date.now() + 120_000,
        };
        break;
      }
      case 'revoke':
        pairing = phone = null;
        break;
      case 'seed':
        return { id: await store.add(fictionalExample, !reviewFirst) };
      case 'review':
      case 'auto':
        reviewFirst = action === 'review';
        break;
      case 'publish':
      case 'hide':
        if (!await store.moderate(validId(id), action === 'publish')) {
          throw new RequestError(404, 'This observation is unavailable.');
        }
        if (action === 'hide' && screen.id === id) screen.revealed = false;
        break;
      case 'show': {
        const entry = await store.entry(validId(id));
        if (!entry?.bareOutput) throw new RequestError(404, 'This comparison is unavailable.');
        const { project, ...details } = comparison(entry);
        screen = details;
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
        if (!await store.remove(validId(id))) throw new RequestError(404, 'This example is no longer in the queue.');
        if (screen.id === id) screen = { mode: 'blank' };
        break;
      case 'reset':
        await store.reset();
        demoRoundIds = {};
        demoStep = null;
        live = null;
        screen = { mode: 'blank' };
        pairing = phone = null;
        reviewFirst = hosted;
        invitation = null;
        break;
      default:
        throw new RequestError(400, 'Choose a facilitator action.');
    }
    if (hosted && ['open', 'close'].includes(action)) await store.pruneGuests(invitation?.id);
    return { ok: true };
  }

  function currentScreen() {
    if (screen.mode === 'join' && !activeInvitation()) screen = { mode: 'blank' };
    return screen;
  }

  async function controls(request, response, path, remote, data) {
    requireRole(request, remote ? 'remote' : 'facilitator');
    if (data) return respond(response, 200, await facilitatorAction(data, remote));
    if (path === '/api/facilitator/pair-qr') {
      if (!(pairing?.expiresAt > Date.now())) throw new RequestError(404, 'Pairing expired.');
      return respond(response, 200, qrSvg(`${pairUrl}#${pairing.code}`), 'image/svg+xml');
    }
    const id = path.match(/\/entry\/(\d+)$/)?.[1];
    if (id) {
      const entry = await store.entry(validId(Number(id)));
      if (!entry) throw new RequestError(404, 'This contribution is no longer in the queue.');
      return respond(response, 200, entry);
    }
    return respond(response, 200, {
      entries: await store.list(), screen: currentScreen(), invitation: await inviteDetails(true), reviewFirst,
      demo: demoControls(),
      questions, liveId: live?.id ?? null, rounds: await store.rounds(),
      lanEnabled: Boolean(pairUrl),
      paired: activePhone(),
      pairingExpires: !remote && pairing?.expiresAt > Date.now() ? pairing.expiresAt : null,
    });
  }

  async function handle(request, response, authority, lan, external) {
    if (request.headers.host !== authority) throw new RequestError(403, 'Use the lab’s local address.');
    const path = request.url.split('?')[0];
    const { method } = request;
    if (method === 'POST' && request.headers.origin !== (external || hosted ? publicOrigin : `http://${authority}`)) {
      throw new RequestError(403, 'Open the lab directly to continue.');
    }

    if (method === 'GET' && (path === '/lab' || path.startsWith('/lab/'))) {
      const asset = path === '/lab/' || path === '/lab' ? '/lab' : path.slice('/lab'.length);
      if (asset === '/api/join') return respond(response, 200, await joinState(request));
      if (audienceFiles.has(asset)) {
        const file = files.get(asset);
        return respond(response, 200, file.content, file.type);
      }
    }
    if (method === 'POST' && path === '/lab/api/admit') {
      await admit(request, response, await readJson(request), external || hosted);
      return respond(response, 200, { ok: true });
    }
    if (method === 'POST' && path === '/lab/api/join') {
      await submit(await readJson(request), request);
      return respond(response, 201, { ok: true });
    }

    if (external) throw new RequestError(404, 'Page not found.');

    if (!hosted && method === 'GET' && (path === '/' || path === '/join')) {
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
        return respond(response, 200, signIn.replaceAll('{{view}}', title).replace('{{source}}', hosted ? 'from your private lab keys file' : 'printed when you started the lab'), 'text/html');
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
      response.setHeader('Set-Cookie', `mind_reader_${role}=${hosted ? roles[role].issue() : roles[role].token}; HttpOnly; SameSite=Strict; ${cookieFlags}`);
      return respond(response, 200, { ok: true });
    }

    if (method === 'GET' && (path === '/api/projector' || path === '/api/projector/qr')) {
      requireRole(request, 'projector');
      if (path.endsWith('/qr')) {
        const ticket = audienceTicket();
        if (!ticket) throw new RequestError(404, 'The invitation is unavailable.');
        return respond(response, 200, qrSvg(`${joinUrl}#${ticket.token}`, { ticket: true }), 'image/svg+xml');
      }
      const { mode, roundId } = currentScreen();
      const invite = await inviteDetails();
      return respond(response, 200, {
        mode,
        slide: mode === 'demo' ? await demoSlide() : undefined,
        entry: mode === 'example' ? Object.assign(comparison(await store.entry(screen.id)), screen).project() : null,
        wall: mode === 'wall' || mode === 'results' ? await store.wall(roundId) : [],
        results: mode === 'results' ? { ...await store.results(roundId), live: roundId === live?.id, paused: Boolean(invite?.paused) } : null,
        count: mode === 'blank' ? 0 : await store.count(),
        invitation: mode === 'blank' ? null : invite,
      });
    }
    throw new RequestError(404, 'Page not found.');
  }

  return { handle, snapshot };
}
