import { api, byId, message, poll } from './common.js';
import { standbyScene } from './standby.js';

const showLandscape = standbyScene(byId('landscape'));
const access = byId('access');
const room = byId('room');
const reaction = byId('reaction');
const choices = byId('choices');
const vote = byId('vote');
const form = byId('join-form');
const pairFields = byId('pair-fields');
const status = byId('session-status');
const voteError = byId('vote-error');
const prompt = byId('prompt');
const error = byId('submit-error');
const wordField = access.elements.namedItem('word');
function readTicket() {
  const token = location.hash.slice(1);
  if (token) history.replaceState(null, '', location.pathname);
  return token;
}
window.addEventListener('hashchange', () => {
  ticket = readTicket();
  void refresh();
});
let ticket = readTicket();
let admissionError = '';
let paused = false;
let checkAfter = 0;
let admitting = false;
let question = null;
let draftQuestion = null;
let saved = null;
let sending = false;
let revision = 0;

function selected() {
  return [...choices.querySelectorAll('input:checked')].map(input => Number(input.value));
}

function syncButtons() {
  const disabled = sending || paused;
  choices.disabled = byId('submission-fields').disabled = disabled;
  vote.disabled = disabled || !selected().length;
  for (const button of room.querySelectorAll('#extras button, #edit-vote')) button.disabled = disabled;
}

function updateStandby() {
  const waiting = !room.hidden && reaction.hidden && form.hidden;
  room.closest('.join-shell').classList.toggle('waiting', waiting);
  showLandscape(waiting);
}

function ballot(editing = false) {
  reaction.hidden = !question || Boolean(saved && !editing);
  byId('voted').hidden = !question || !reaction.hidden;
  byId('instructions').textContent = reaction.hidden ? '' :
    question.multiple ? 'Pick anything that applies.' : 'Choose one answer.';
  byId('follow-up').hidden = Boolean(question && !reaction.hidden);
  message(voteError);
  vote.textContent = question?.excerpts
    ? (saved ? 'Update my vote' : 'Cast my vote')
    : (saved ? 'Update my reaction' : 'Share my reaction');
  byId('voted').querySelector('[role="status"]').textContent = question?.excerpts && saved
    ? `✓ Voted for ${question.choices[saved[0]]}` : '✓ Reaction received';
  syncButtons();
  updateStandby();
}

function renderQuestion(next, picks) {
  question = next;
  saved = picks;
  prompt.textContent = next?.prompt ?? 'You’re in.';
  byId('follow-up').textContent = next?.followUp ?? 'Share with the room';
  message(byId('feedback'));
  choices.replaceChildren();
  next?.choices.forEach((text, index) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = next.multiple ? 'checkbox' : 'radio';
    input.name = 'choice';
    input.value = index;
    input.checked = picks?.includes(index) ?? false;
    label.append(input);
    if (next.excerpts) {
      const copy = document.createElement('span');
      const heading = document.createElement('strong');
      heading.textContent = text;
      copy.append(heading, next.excerpts[index]);
      label.append(copy);
    } else {
      label.append(text);
    }
    choices.append(label);
  });
  ballot();
  // A new question never silently redirects a half-written note to a different poll.
  if (!form.hidden) {
    message(byId('draft-source'), 'Draft for ' + (draftQuestion?.prompt ?? 'the workshop wall'));
  }
  prompt.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

async function refresh(word) {
  if (sending || admitting) return;
  const before = ++revision;
  try {
    if (ticket || word) {
      admitting = true;
      access.querySelector('button').disabled = true;
      try {
        await api('/lab/api/admit', { body: ticket ? { ticket } : { word } });
        admissionError = 'Allow cookies in this browser to join.';
      } catch (problem) {
        if (!problem.status) throw problem;
        admissionError = problem.message;
      } finally {
        admitting = false;
        access.querySelector('button').disabled = false;
      }
      ticket = '';
    }
    const data = await api('/lab/api/join');
    if (before !== revision) return;
    checkAfter = data.open ? 0 : Date.now() + 10000;
    const entering = room.hidden;
    access.hidden = data.joined || !data.open || data.locked;
    byId('learn').hidden = data.open;
    room.hidden = !data.joined;
    if (!data.joined) {
      if (!entering) closeEditor();
      if (access.hidden) {
        admissionError = '';
        wordField.value = '';
      }
      byId('stage').textContent = !data.open ? '● Offline' : data.locked ? '● Room locked' : '● On air';
      prompt.textContent = !data.open ? 'No workshop is in session.' : data.locked ? 'Joining is on hold.' : 'Join the conversation';
      byId('instructions').textContent = !data.open ? 'This page will update when the next workshop opens.'
        : data.locked ? 'Ask the facilitator to let you in.' : 'Scan the QR on screen or ask for the workshop word.';
      message(status, admissionError);
      return;
    }
    admissionError = '';
    wordField.value = '';
    paused = data.paused;
    const stage = paused ? 'Paused' : data.question ? 'Live  /  ' + data.question.label : 'Connected';
    if (byId('stage').textContent !== stage) byId('stage').textContent = stage;
    message(status, paused ? 'Submissions paused. Stay here to continue.' : '');
    syncButtons();
    if (entering || question?.id !== data.question?.id) {
      renderQuestion(data.question, data.picks);
    } else if (JSON.stringify(saved) !== JSON.stringify(data.picks)) {
      // A response in a second tab or a timed-out request may already have been counted.
      saved = data.picks;
      for (const input of choices.querySelectorAll('input')) input.checked = saved?.includes(Number(input.value)) ?? false;
      ballot();
    }
  } catch {
    if (before !== revision) return;
    if (!room.hidden) byId('stage').textContent = 'Reconnecting';
    message(status, 'Reconnecting to the lab… Keep this page open.');
  }
}

access.addEventListener('submit', event => {
  event.preventDefault();
  void refresh(wordField.value);
});

function busy(value) {
  sending = value;
  revision++;
  syncButtons();
}

choices.addEventListener('change', syncButtons);
byId('edit-vote').addEventListener('click', () => ballot(true));
reaction.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending || paused || !question) return;
  const picks = selected();
  busy(true);
  try {
    await api('/lab/api/join', { body: { kind: 'reaction', roundId: question.id, picks } });
    saved = picks;
    ballot();
    window.scrollTo(0, 0);
  } catch (problem) {
    message(voteError, problem.message);
    voteError.scrollIntoView({ block: 'nearest' });
    if (problem.status === 409) queueMicrotask(refresh);
  } finally {
    busy(false);
  }
});

function edit(pair) {
  draftQuestion = question;
  byId('extras').hidden = true;
  form.hidden = false;
  updateStandby();
  message(error);
  message(byId('feedback'));
  message(byId('draft-source'));
  pairFields.disabled = pairFields.hidden = !pair;
  form.elements.namedItem('observation').required = byId('optional').hidden = !pair;
  byId('note-label').textContent = pair ? 'What changed?' : question?.followUp ?? 'What did you notice?';
  byId('editor-title').textContent = pair ? 'Share an example' : 'Add a note';
  form.querySelector('[type=submit]').textContent = pair ? 'Share example' : 'Share note';
  form.scrollIntoView({ block: 'start' });
}
function closeEditor() {
  form.hidden = true;
  form.reset();
  byId('extras').hidden = false;
  draftQuestion = null;
  updateStandby();
}
byId('note').addEventListener('click', () => edit(false));
byId('pair').addEventListener('click', () => edit(true));
byId('cancel').addEventListener('click', closeEditor);

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending || paused) return;
  const data = Object.fromEntries(new FormData(form));
  data.kind = pairFields.hidden ? 'note' : 'pair';
  data.roundId = draftQuestion?.id ?? null;
  if (data.kind === 'pair' && !data.taskLabel.trim()) data.taskLabel = 'Shared example';
  data.consent = form.elements.namedItem('consent').checked;
  busy(true);
  message(error);
  try {
    await api('/lab/api/join', { body: data });
    closeEditor();
    message(byId('feedback'), data.kind === 'note' ? '✓ Note received' : '✓ Example received for review');
    window.scrollTo(0, 0);
  } catch (problem) {
    message(error, problem.message);
  } finally {
    busy(false);
  }
});

poll(() => {
  if (!document.hidden && Date.now() >= checkAfter) return refresh();
}, 1600);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refresh();
});
