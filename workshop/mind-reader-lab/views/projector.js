import { api, byId, message, poll } from './common.js';

const header = byId('projection-header');
const title = byId('projection-title');
const pair = byId('projected-pair');
const invite = byId('invitation');
const qr = byId('join-qr');
const url = byId('projector-join-url');
const code = byId('projector-join-code');
const status = byId('projector-message');

let lastEntry = '';
let revision = 0;

function render(entry, invitation) {
  const nextEntry = JSON.stringify(entry);
  if (nextEntry !== lastEntry) {
    byId('projector-task').textContent = entry?.taskLabel ?? '';
    byId('projected-bare').textContent = entry?.bareOutput ?? '';
    byId('projected-rich').textContent = entry?.richOutput ?? '';
    lastEntry = nextEntry;
    window.scrollTo(0, 0);
  }

  title.hidden = pair.hidden = !entry;
  header.classList.toggle('presenting', Boolean(entry));
  // A loopback invitation is only usable on this computer.
  invite.hidden = !invitation || (Boolean(entry) && !invitation.qrUrl);
  if (!invitation) {
    qr.hidden = true;
    qr.removeAttribute('src');
    url.removeAttribute('href');
    url.textContent = code.textContent = '';
    return;
  }

  url.href = `${invitation.url}#${invitation.code}`;
  url.textContent = invitation.url;
  code.textContent = invitation.code;
  qr.hidden = !invitation.qrUrl;
  if (invitation.qrUrl && qr.getAttribute('src') !== invitation.qrUrl) {
    qr.setAttribute('src', invitation.qrUrl);
  }
}

function disconnect(text) {
  revision++;
  render(null, null);
  message(status, text);
}

window.addEventListener('offline', () => disconnect('Projector disconnected. Reconnecting…'));
window.addEventListener('pagehide', () => disconnect(''));

poll(async () => {
  const before = revision;
  try {
    const { entry, invitation } = await api('/api/projector', { timeout: 1800 });
    if (before !== revision || !navigator.onLine) return;
    render(entry, invitation);
    message(status);
  } catch (problem) {
    if (before !== revision) return;
    disconnect('Projector disconnected. Reconnecting…');
    if (problem.status === 401) location.reload();
  }
});
