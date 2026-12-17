import { api, byId, message, poll } from './common.js';
import { questionControls } from './questions.js';

const renderQuestions = questionControls(act);
const picker = byId('picker');
const remote = location.pathname === '/remote';
const base = remote ? '/api/remote' : '/api/facilitator';
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const queue = byId('queue');
const preview = byId('preview');
let state;
let selectedId;
let examplesOnly = false;
let busy = false;
let connected = false;
let revision = 0;

byId('laptop-tools').hidden = byId('reset').hidden = byId('remove').hidden = remote;

function controls() {
  const disabled = busy || !connected;
  for (const button of document.querySelectorAll('button:not(#dismiss):not(#close-picker), #review')) {
    button.disabled = disabled;
  }
  if (disabled) return;
  const { screen, lanEnabled, invitation } = state;
  byId('pair').disabled = !lanEnabled;
  byId('join').disabled = !invitation;
  byId('ask').disabled = byId('launch').disabled = !invitation;
  byId('results').disabled = !state.rounds.length;
  byId('previous').disabled = screen.page === 0;
  byId('next').disabled = screen.page === screen.pageCount - 1;
  byId('show').disabled = !selectedId || screen.id === selectedId;
  byId('show').textContent = selectedId && screen.id === selectedId ? 'On screen' : 'Show example';
}

function renderLaptop() {
  const { invitation, paired, pairingExpires, lanEnabled } = state;
  byId('invite-details').hidden = !invitation;
  if (invitation) {
    const link = byId('join-link');
    link.href = `${invitation.url}#${invitation.code}`;
    link.textContent = invitation.url;
    byId('join-code').textContent = invitation.code;
  }
  byId('phone-status').textContent = !lanEnabled
    ? 'This computer only. Set LAB_LAN_IP in .env.local and restart to enable the phone and audience QR codes.'
    : paired ? 'Phone paired' : 'Pair privately before sharing the projector window.';
  byId('revoke').hidden = !paired && !pairingExpires;
  byId('revoke').textContent = paired ? 'Disconnect phone' : 'Cancel pairing';
  byId('pairing').hidden = !pairingExpires;
  const qr = byId('pair-qr');
  const src = `/api/facilitator/pair-qr?v=${pairingExpires}`;
  if (!pairingExpires) qr.removeAttribute('src');
  else if (qr.getAttribute('src') !== src) qr.src = src;
}

function renderScreen() {
  const { screen, invitation, reviewFirst } = state;
  const { mode, id, hasObservation, revealed, page, pageCount } = screen;
  const labels = {
    results: screen.roundId === state.liveId ? 'Live results' : 'Previous results',
    blank: 'Blank', wall: 'Observation wall', join: 'Join screen',
    example: `#${id} · ${screen.taskLabel}`,
  };
  byId('projector-status').textContent = labels[mode];
  for (const button of document.querySelectorAll('.modes button')) {
    button.setAttribute('aria-pressed', (button.id === 'clear' ? 'blank' : button.id) === mode);
  }
  byId('example-tools').hidden = mode !== 'example' || (!hasObservation && pageCount === 1);
  byId('reveal').hidden = !hasObservation;
  byId('reveal').textContent = revealed ? 'Hide observation' : 'Reveal observation';
  byId('pages').hidden = !(pageCount > 1);
  byId('page').textContent = pageCount ? `${page + 1} / ${pageCount}` : '';
  byId('session-status').textContent = invitation ? `Open until ${time.format(invitation.expiresAt)}` : 'Submissions closed';
  byId('toggle-submissions').textContent = invitation ? 'Close submissions' : 'Open submissions';
  byId('review').checked = reviewFirst;
}

function renderQueue() {
  const { entries, screen } = state;
  byId('queue-count').textContent = entries.length;
  byId('wall-count').textContent = `${entries.filter(item => item.onWall).length} on wall`;
  const comparisons = entries.filter(item => item.hasPair);
  const visible = examplesOnly ? comparisons : entries;
  byId('all').setAttribute('aria-pressed', !examplesOnly);
  byId('examples').setAttribute('aria-pressed', examplesOnly);
  byId('examples').textContent = `Examples (${comparisons.length})`;
  const empty = examplesOnly ? 'No comparisons yet.' : 'No contributions yet.';
  message(byId('queue-empty'), visible.length ? '' : empty);
  // Reuse rows so a poll never interrupts a tap or moves keyboard focus.
  const rows = new Map([...queue.children].map(row => [Number(row.dataset.id), row]));
  visible.forEach(({ id, observation, taskLabel, hasPair, onWall, createdAt, roundId }, index) => {
    let row = rows.get(id);
    if (!row) {
      row = document.createElement('li');
      row.dataset.id = id;
      const text = document.createElement('p');
      text.textContent = observation;
      text.hidden = !observation;
      const title = document.createElement('h3');
      title.textContent = taskLabel;
      title.hidden = !hasPair;
      const actions = document.createElement('div');
      actions.className = 'actions';
      const inspect = document.createElement('button');
      inspect.textContent = hasPair ? 'Preview' : 'Details';
      inspect.hidden = !hasPair && remote;
      inspect.addEventListener('click', () => openPreview(id));
      const moderate = document.createElement('button');
      moderate.hidden = !observation;
      moderate.addEventListener('click', () => act(moderate.dataset.action, id));
      actions.append(inspect, moderate);
      row.append(document.createElement('small'), title, text, actions);
    }
    rows.delete(id);
    const showing = screen.id === id;
    row.classList.toggle('showing', showing);
    const round = state.rounds.find(item => item.id === roundId);
    row.firstElementChild.textContent = `#${id} · ${time.format(new Date(createdAt))}${round ? ' · ' + round.label : ''}${showing ? ' · On screen' : ''}`;
    const moderate = row.lastElementChild.lastElementChild;
    moderate.dataset.action = onWall ? 'hide' : 'publish';
    moderate.textContent = onWall ? 'Hide from wall' : 'Post to wall';
    if (queue.children[index] !== row) queue.insertBefore(row, queue.children[index] ?? null);
  });
  for (const row of rows.values()) row.remove();
  if (selectedId && !entries.some(entry => entry.id === selectedId)) {
    selectedId = null;
    preview.close();
  }
}

function report(problem) {
  if (problem.status === 401) return location.reload();
  message(byId(picker.open ? 'picker-error' : preview.open ? 'preview-error' : 'facilitator-error'), problem.message);
}

async function refresh() {
  const before = revision;
  try {
    const next = await api(base);
    if (before !== revision) return;
    if (!connected) message(byId('facilitator-error'));
    connected = true;
    state = next;
    renderScreen();
    renderQuestions(state);
    renderQueue();
    if (!remote) renderLaptop();
  } catch (problem) {
    if (before !== revision) return;
    connected = false;
    report(problem);
  }
  controls();
}

async function openPreview(id) {
  selectedId = id;
  try {
    const entry = await api(`${base}/entry/${id}`);
    if (selectedId !== id) return;
    byId('task-label').textContent = `#${id} · ${entry.taskLabel || 'Observation'}`;
    byId('bare-output').textContent = entry.bareOutput;
    byId('rich-output').textContent = entry.richOutput;
    byId('observation').textContent = entry.observation;
    byId('observation-panel').hidden = !entry.observation;
    byId('show').hidden = byId('preview-pair').hidden = !entry.bareOutput;
    message(byId('preview-error'));
    controls();
    preview.showModal();
    preview.querySelector('.preview-body').scrollTop = 0;
  } catch (problem) {
    if (selectedId === id) report(problem);
  }
}

async function act(action, id, details = {}) {
  if (busy || !connected) return;
  busy = true;
  revision++;
  controls();
  message(byId('facilitator-error'));
  message(byId('preview-error'));
  try {
    const result = await api(base, { body: { action, id, ...details } });
    if (preview.open) preview.close();
    if (action === 'launch') {
      picker.close();
      byId('question-form').reset();
    }
    await refresh();
    if (result.id) await openPreview(result.id);
    if (['show', 'launch', 'results'].includes(action)) window.scrollTo(0, 0);
  } catch (problem) {
    report(problem);
    byId('review').checked = state.reviewFirst;
  } finally {
    busy = false;
    controls();
  }
}

for (const action of ['join', 'wall', 'clear', 'pair', 'revoke', 'seed']) {
  byId(action).addEventListener('click', () => act(action));
}
for (const filter of ['all', 'examples']) {
  byId(filter).addEventListener('click', () => {
    examplesOnly = filter === 'examples';
    renderQueue();
  });
}
byId('review').addEventListener('change', event => act(event.target.checked ? 'review' : 'auto'));
byId('toggle-submissions').addEventListener('click', () => act(state.invitation ? 'close' : 'open'));
byId('reveal').addEventListener('click', () => act(state.screen.revealed ? 'conceal' : 'reveal', state.screen.id));
byId('previous').addEventListener('click', () => act('page', state.screen.id, { page: state.screen.page - 1 }));
byId('next').addEventListener('click', () => act('page', state.screen.id, { page: state.screen.page + 1 }));
byId('dismiss').addEventListener('click', () => preview.close());
preview.addEventListener('close', () => { selectedId = null; });
byId('show').addEventListener('click', () => act('show', selectedId));
byId('remove').addEventListener('click', () => {
  if (confirm('Remove this contribution from the session?')) act('remove', selectedId);
});
byId('reset').addEventListener('click', () => {
  if (confirm('Delete all reactions, questions and contributions, blank the projector, close submissions and disconnect the phone?')) act('reset');
});

poll(() => { if (!busy) return refresh(); }, 1600);
