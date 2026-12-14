import { api, byId, message, poll } from './common.js';

const queue = byId('queue');
const error = byId('facilitator-error');
const toggle = byId('toggle-submissions');
const reset = byId('reset-session');
const seed = byId('seed-example');
const clear = byId('clear-projector');
const show = byId('show-example');
const remove = byId('remove-example');

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

let state = { entries: [], displayedId: null, invitation: null };
let selectedId = null;
let preview = null;
let connected = false;
let busy = false;
let revision = 0;

function renderControls() {
  toggle.disabled = reset.disabled = seed.disabled = !connected || busy;
  clear.disabled = !connected || busy || state.displayedId === null;
  show.disabled = !connected || busy || !preview || preview.id === state.displayedId;
  remove.disabled = !connected || busy || !preview;
  toggle.textContent = state.invitation ? 'Close submissions' : 'Open submissions';
}

function renderState() {
  const { entries, displayedId, invitation, lanEnabled } = state;
  const session = invitation
    ? `Open until ${time.format(invitation.expiresAt)}${lanEnabled ? '' : ' · This computer only'}`
    : 'Closed';
  byId('session-status').textContent = session;

  byId('invite-details').hidden = !invitation;
  if (invitation) {
    const link = byId('join-link');
    link.href = `${invitation.url}#${invitation.code}`;
    link.textContent = invitation.url;
    byId('join-code').textContent = invitation.code;
  }
  const displayedEntry = entries.find(entry => entry.id === displayedId);
  byId('projector-status').textContent = displayedEntry
    ? `Showing ${displayedEntry.taskLabel}`
    : 'Nothing is on the projector.';

  byId('queue-count').textContent = String(entries.length);
  message(byId('queue-empty'), entries.length ? '' : 'No examples yet.');

  // Keep existing buttons in place while polling so keyboard focus stays where it was.
  const buttons = new Map([...queue.children].map(item => [Number(item.dataset.id), item]));
  entries.forEach((entry, index) => {
    let item = buttons.get(entry.id);
    if (item) {
      buttons.delete(entry.id);
    } else {
      item = document.createElement('li');
      item.dataset.id = entry.id;
      const button = document.createElement('button');
      button.type = 'button';
      const label = document.createElement('span');
      label.textContent = entry.taskLabel;
      const detail = document.createElement('small');
      button.append(label, detail);
      button.addEventListener('click', () => void selectEntry(entry.id));
      item.append(button);
    }
    const button = item.firstElementChild;
    button.setAttribute('aria-pressed', String(entry.id === selectedId));
    const timestamp = time.format(new Date(entry.createdAt));
    button.lastElementChild.textContent = entry.id === displayedId ? `${timestamp} · On projector` : timestamp;
    if (queue.children[index] !== item) queue.insertBefore(item, queue.children[index] ?? null);
  });
  for (const item of buttons.values()) item.remove();

  if (selectedId !== null && !entries.some(entry => entry.id === selectedId)) {
    selectedId = null;
    preview = null;
    renderPreview();
  }
  renderControls();
}

function renderPreview() {
  byId('preview-content').hidden = !preview;
  message(byId('preview-empty'), preview ? '' : selectedId ? 'Loading example…' : 'Select an example from the queue to review it.');
  byId('task-label').textContent = preview?.taskLabel ?? '';
  byId('bare-output').textContent = preview?.bareOutput ?? '';
  byId('rich-output').textContent = preview?.richOutput ?? '';
  byId('observation').textContent = preview?.observation ?? '';
  byId('observation-panel').hidden = !preview?.observation;
  renderControls();
}

async function refresh() {
  const before = revision;
  try {
    const next = await api('/api/facilitator');
    if (before !== revision) return;
    if (!connected) message(error);
    connected = true;
    state = next;
    renderState();
  } catch (problem) {
    if (before !== revision) return;
    if (problem.status === 401) {
      location.reload();
      return;
    }
    connected = false;
    message(error, problem.message);
    renderControls();
  }
}

async function selectEntry(id) {
  selectedId = id;
  preview = null;
  for (const item of queue.children) {
    item.firstElementChild.setAttribute('aria-pressed', String(Number(item.dataset.id) === id));
  }
  renderPreview();
  try {
    const entry = await api(`/api/facilitator/entry/${id}`);
    if (selectedId !== id) return;
    preview = entry;
    renderPreview();
  } catch (problem) {
    if (selectedId !== id) return;
    selectedId = null;
    renderPreview();
    renderState();
    message(error, problem.message);
  }
}

async function act(action, feedback, id) {
  if (busy) return;
  busy = true;
  revision++;
  renderControls();
  message(error);
  byId('facilitator-feedback').textContent = '';
  try {
    const result = await api('/api/facilitator', { body: { action, id } });
    await refresh();
    if (result.id) await selectEntry(result.id);
    byId('facilitator-feedback').textContent = feedback;
  } catch (problem) {
    if (problem.status === 401) {
      location.reload();
      return;
    }
    message(error, problem.message);
  } finally {
    busy = false;
    renderControls();
  }
}

toggle.addEventListener('click', () => {
  if (state.invitation) void act('close', 'Submissions closed.');
  else void act('open', 'Submissions opened.');
});
seed.addEventListener('click', () => void act('seed', 'Fictional example loaded for review.'));
clear.addEventListener('click', () => void act('clear', 'Example cleared from the projector.'));
show.addEventListener('click', () => void act('show', 'Example sent to the projector.', preview.id));
remove.addEventListener('click', () => {
  if (confirm('Remove this example from the session?')) void act('remove', 'Example removed.', preview.id);
});
reset.addEventListener('click', () => {
  if (confirm('Delete every example, clear the projector, and close submissions?')) {
    void act('reset', 'Session data cleared.');
  }
});

poll(async () => {
  if (!busy) await refresh();
});
