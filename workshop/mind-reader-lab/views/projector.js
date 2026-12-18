import { api, byId, message, poll } from './common.js';
import { standbyScene } from './standby.js';

const showLandscape = standbyScene(byId('projector-landscape'));
const header = byId('projection-header');
const title = byId('projection-title');
const pair = byId('projected-pair');
const wall = byId('wall');
const chart = byId('chart');
const demo = byId('demo');
const invite = byId('invitation');
const qr = byId('join-qr');
const url = byId('projector-join-url');
const word = byId('workshop-word');
const status = byId('projector-message');

let revision = 0;
let lastRender;
let lastSlide;
let wallPage = 0;
let rotateAt = 0;
let latestId;

function renderInvitation(invitation, presenting) {
  invite.hidden = !invitation || (presenting && invitation.locked);
  showLandscape(!invite.hidden && !presenting);
  qr.hidden = !invitation?.qrUrl;
  if (qr.hidden) qr.removeAttribute('src');
  else if (qr.getAttribute('src') !== invitation.qrUrl) qr.src = invitation.qrUrl;
  url.hidden = !invitation?.url;
  if (url.hidden) url.removeAttribute('href');
  else url.href = invitation.url;
  url.textContent = invitation?.url?.split('://')[1] ?? '';
  word.parentElement.hidden = !invitation?.word;
  word.textContent = invitation?.word ?? '';
  byId('scan-hint').hidden = qr.hidden || Boolean(invitation?.word);
  byId('invite-heading').textContent = invitation?.locked ? 'Room locked' : 'Join the conversation';
  byId('join-count').textContent = invitation
    ? `${invitation.connected} connected${invitation.paused ? ' · Submissions paused' : ''}` : '';
}

// Notes fit independently. Choices and paired answers each share a reading size.
function fitText() {
  const groups = [...wall.querySelectorAll('p')].map(note => [note]);
  if (!chart.hidden) groups.push([...chart.querySelectorAll('span')]);
  if (!pair.hidden) groups.push([...pair.querySelectorAll('.answer-text')]);
  const excerpts = [...demo.querySelectorAll('.excerpt')];
  if (excerpts.length) groups.push(excerpts);
  if (!byId('revealed').hidden) groups.push([byId('projected-note')]);
  for (const group of groups) {
    for (const text of group) text.style.removeProperty('font-size');
    let size = parseFloat(getComputedStyle(group[0]).fontSize);
    while (size > 12 && group.some(text => text.tagName === 'SPAN'
      ? text.clientHeight > text.parentElement.clientHeight
      : text.scrollHeight > text.clientHeight + 1)) {
      size -= 1;
      for (const text of group) text.style.fontSize = `${size}px`;
    }
  }
}

function renderDemo(slide) {
  // Room counts and ticket rotations should never replay the tally animation.
  const key = JSON.stringify(slide);
  if (lastSlide === key) return;
  lastSlide = key;
  demo.hidden = !slide;
  demo.replaceChildren();
  if (!slide) return;
  if (slide.statement) {
    const statement = document.createElement('h2');
    statement.textContent = slide.statement;
    demo.append(statement);
  } else if (slide.tally) {
    for (const { label, count, total } of slide.tally) {
      const row = document.createElement('div');
      row.className = 'trial-row';
      const heading = document.createElement('h2');
      heading.textContent = label;
      const track = document.createElement('div');
      track.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < total; i++) {
        const cell = document.createElement('span');
        if (i < count) {
          cell.className = 'hit';
          cell.style.animationDelay = `${i * 100}ms`;
        }
        track.append(cell);
      }
      const value = document.createElement('strong');
      value.textContent = `${count}/${total}`;
      row.append(heading, track, value);
      demo.append(row);
    }
    const caption = document.createElement('p');
    caption.textContent = slide.caption;
    demo.append(caption);
  } else {
    const cards = document.createElement('div');
    cards.className = 'pair';
    for (const { label, text, mark, hidden } of slide.cards) {
      const card = document.createElement('article');
      const heading = document.createElement('h2');
      heading.textContent = label;
      const copy = document.createElement('p');
      copy.className = hidden ? 'covered' : 'excerpt';
      if (mark) {
        const highlight = document.createElement('mark');
        highlight.textContent = mark;
        if (text !== mark) highlight.className = 'phrase';
        const [before, after] = text.split(mark);
        copy.append(before, highlight, after);
      } else {
        copy.textContent = hidden ? '?' : text;
      }
      card.append(heading, copy);
      cards.append(card);
    }
    demo.append(cards);
  }
}

function renderChart(results) {
  chart.hidden = !results;
  if (!results) {
    chart.replaceChildren();
    delete chart.dataset.id;
    return;
  }
  const { id, choices, counts, total } = results;
  if (chart.dataset.id !== String(id)) {
    chart.dataset.id = id;
    chart.replaceChildren(...choices.map(choice => {
      const row = document.createElement('div');
      const label = document.createElement('span');
      label.textContent = choice;
      const track = document.createElement('div');
      track.append(document.createElement('div'));
      row.append(label, track, document.createElement('strong'));
      return row;
    }));
  }
  counts.forEach((count, index) => {
    const row = chart.children[index];
    const percent = total ? Math.round(100 * count / total) : 0;
    row.children[1].firstElementChild.style.width = `${percent}%`;
    row.lastElementChild.textContent = `${percent}%`;
  });
}

function renderWall(notes, open, pageSize) {
  wall.replaceChildren();
  if (!notes.length) {
    const empty = document.createElement('div');
    empty.className = 'wall-empty';
    empty.textContent = open ? 'Share an observation to start the conversation.' : 'No observations on the wall yet.';
    wall.append(empty);
    return;
  }
  for (const { id, observation } of notes.slice(wallPage * pageSize, (wallPage + 1) * pageSize)) {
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
  const { mode, entry, wall: notes, invitation, count, results, slide } = data;
  const pageSize = results ? 2 : 4;
  const pages = Math.ceil(notes.length / pageSize);
  const now = Date.now();
  if (notes[0]?.id !== latestId || wallPage >= pages) {
    latestId = notes[0]?.id;
    wallPage = 0;
    rotateAt = now + 12000;
  } else if (pages > 1 && now >= rotateAt) {
    wallPage = (wallPage + 1) % pages;
    rotateAt = now + 12000;
  }
  const next = JSON.stringify([mode, entry, notes, results, slide, invitation, mode === 'example' ? null : count, wallPage]);
  if (next === lastRender) return;
  lastRender = next;

  const presenting = mode === 'wall' || mode === 'example' || mode === 'results' || mode === 'demo';
  const total = `${count} contribution${count === 1 ? '' : 's'}`;
  title.hidden = !presenting;
  pair.hidden = !entry;
  wall.hidden = mode !== 'wall' && !(results && notes.length);
  renderChart(results);
  renderDemo(slide);
  byId('revealed').hidden = !entry?.observation;
  header.classList.toggle('presenting', presenting);
  renderInvitation(invitation, presenting);
  byId('projector-task').textContent = slide ? slide.title ?? '' : entry?.taskLabel ?? results?.prompt ?? 'What did you notice?';
  byId('screen-detail').textContent = entry
    ? (entry.pageCount > 1 ? `Page ${entry.page + 1} / ${entry.pageCount}` : '')
    : `${invitation?.paused ? 'Paused' : invitation ? '● LIVE' : 'Room closed'} · ${total}${pages > 1 ? ` · Wall ${wallPage + 1} / ${pages}` : ''}`;
  if (slide) byId('screen-detail').textContent = slide.detail ?? '';
  if (results) {
    const state = !results.live ? 'Final results' : results.paused ? 'Paused' : '● LIVE';
    const type = results.multiple ? 'Multiple choices allowed' : 'One choice';
    byId('screen-detail').textContent =
      `${state} · ${results.total} response${results.total === 1 ? '' : 's'} · ${type}`;
  }
  byId('projected-bare').textContent = entry ? entry.bareOutput || '—' : '';
  byId('projected-rich').textContent = entry ? entry.richOutput || '—' : '';
  byId('projected-note').textContent = entry?.observation ?? '';
  if (!wall.hidden) renderWall(notes, Boolean(invitation && !invitation.paused), pageSize);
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
