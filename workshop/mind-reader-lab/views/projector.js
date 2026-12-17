import { api, byId, message, poll } from './common.js';

const header = byId('projection-header');
const title = byId('projection-title');
const pair = byId('projected-pair');
const wall = byId('wall');
const invite = byId('invitation');
const qr = byId('join-qr');
const url = byId('projector-join-url');
const code = byId('projector-join-code');
const status = byId('projector-message');

let revision = 0;
let lastRender;
let wallPage = 0;
let rotateAt = 0;
let latestId;

function renderInvitation(invitation, presenting, count) {
  invite.hidden = !invitation || (presenting && !invitation.qrUrl);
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
  byId('join-count').textContent = count;
  qr.hidden = !invitation.qrUrl;
  if (invitation.qrUrl && qr.getAttribute('src') !== invitation.qrUrl) {
    qr.src = invitation.qrUrl;
  }
}

// Fit each note independently. Keep the two answers at the same reading size.
function fitText() {
  const groups = [...wall.querySelectorAll('p')].map(note => [note]);
  if (!pair.hidden) groups.push([...pair.querySelectorAll('.answer-text')]);
  if (!byId('revealed').hidden) groups.push([byId('projected-note')]);
  for (const group of groups) {
    for (const text of group) text.style.removeProperty('font-size');
    let size = parseFloat(getComputedStyle(group[0]).fontSize);
    while (size > 12 && group.some(text => text.scrollHeight > text.clientHeight + 1)) {
      size -= 1;
      for (const text of group) text.style.fontSize = `${size}px`;
    }
  }
}

function renderWall(notes, open) {
  wall.replaceChildren();
  if (!notes.length) {
    const empty = document.createElement('div');
    empty.className = 'wall-empty';
    empty.textContent = open ? 'Share an observation to start the conversation.' : 'No observations on the wall yet.';
    wall.append(empty);
    return;
  }
  for (const { id, observation } of notes.slice(wallPage * 4, wallPage * 4 + 4)) {
    const paper = document.createElement('article');
    const number = document.createElement('span');
    const note = document.createElement('p');
    number.textContent = `#${id}`;
    note.textContent = observation;
    paper.append(number, note);
    wall.append(paper);
  }
}

function render(data) {
  const { mode, entry, wall: notes, invitation, count } = data;
  const pages = Math.ceil(notes.length / 4);
  const now = Date.now();
  if (notes[0]?.id !== latestId || wallPage >= pages) {
    latestId = notes[0]?.id;
    wallPage = 0;
    rotateAt = now + 12000;
  } else if (pages > 1 && now >= rotateAt) {
    wallPage = (wallPage + 1) % pages;
    rotateAt = now + 12000;
  }
  const next = JSON.stringify([mode, entry, notes, invitation, mode === 'example' ? null : count, wallPage]);
  if (next === lastRender) return;
  lastRender = next;

  const presenting = mode === 'wall' || mode === 'example';
  const total = `${count} contribution${count === 1 ? '' : 's'}`;
  title.hidden = !presenting;
  pair.hidden = !entry;
  wall.hidden = mode !== 'wall';
  byId('revealed').hidden = !entry?.observation;
  header.classList.toggle('presenting', presenting);
  renderInvitation(invitation, presenting, total);
  byId('projector-task').textContent = entry?.taskLabel ?? 'What changed when you added context?';
  byId('screen-detail').textContent = entry
    ? (entry.pageCount > 1 ? `Page ${entry.page + 1} / ${entry.pageCount}` : '')
    : `${invitation ? '● LIVE' : 'Submissions closed'} · ${total}${pages > 1 ? ` · Wall ${wallPage + 1} / ${pages}` : ''}`;
  byId('projected-bare').textContent = entry ? entry.bareOutput || '—' : '';
  byId('projected-rich').textContent = entry ? entry.richOutput || '—' : '';
  byId('projected-note').textContent = entry?.observation ?? '';
  if (!wall.hidden) renderWall(notes, Boolean(invitation));
  else wall.replaceChildren();
  fitText();
  document.fonts.ready.then(fitText);
}

function disconnect(text) {
  revision++;
  render({ mode: 'blank', wall: [], count: 0 });
  message(status, text);
}

window.addEventListener('resize', fitText);
window.addEventListener('offline', () => disconnect('Projector disconnected. Reconnecting…'));
window.addEventListener('pagehide', () => disconnect(''));

poll(async () => {
  const before = revision;
  try {
    const data = await api('/api/projector', { timeout: 1800 });
    if (before !== revision) return;
    message(status);
    render(data);
  } catch (problem) {
    if (before !== revision) return;
    disconnect('Projector disconnected. Reconnecting…');
    if (problem.status === 401) location.reload();
  }
}, 1000);
