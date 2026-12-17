import { api, byId, message, poll } from './common.js';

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
const codeField = access.elements.namedItem('code');
let code = /^[0-9]{8}$/.test(location.hash.slice(1)) ? location.hash.slice(1) : '';
let question = null;
let draftQuestion = null;
let saved = null;
let sending = false;
let revision = 0;

function selected() {
  return [...choices.querySelectorAll('input:checked')].map(input => Number(input.value));
}

function syncButtons() {
  choices.disabled = byId('submission-fields').disabled = sending;
  vote.disabled = sending || !selected().length;
  for (const button of room.querySelectorAll('#extras button, #edit-vote')) button.disabled = sending;
}

function ballot(editing = false) {
  reaction.hidden = !question || Boolean(saved && !editing);
  byId('voted').hidden = !question || !reaction.hidden;
  byId('instructions').textContent = reaction.hidden ? '' :
    question.multiple ? 'Pick anything that applies.' : 'Choose one answer.';
  byId('follow-up').hidden = Boolean(question && !reaction.hidden);
  message(voteError);
  vote.textContent = saved ? 'Update my reaction' : 'Share my reaction';
  syncButtons();
}

function renderQuestion(next, picks) {
  question = next;
  saved = picks;
  byId('stage').textContent = next ? '● Live  /  ' + next.label : '● Connected';
  prompt.textContent = next?.prompt ?? 'You’re in.';
  byId('follow-up').textContent = next?.followUp ?? 'Want to share something with the room?';
  message(byId('feedback'));
  choices.replaceChildren();
  next?.choices.forEach((text, index) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = next.multiple ? 'checkbox' : 'radio';
    input.name = 'choice';
    input.value = index;
    input.checked = picks?.includes(index) ?? false;
    label.append(input, text);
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

async function refresh() {
  if (sending) return;
  const before = ++revision;
  try {
    const data = await api('/api/join', { headers: { 'X-Lab-Code': code } });
    if (before !== revision) return;
    const entering = room.hidden;
    access.hidden = data.joined || !data.open;
    room.hidden = !data.joined;
    if (!data.joined) {
      byId('stage').textContent = 'Mind Reader Lab';
      prompt.textContent = data.open ? 'Join the conversation' : 'Submissions closed';
      byId('instructions').textContent = data.open ? 'Enter the code on the big screen.' : 'Wait for the facilitator to open the lab.';
      message(status, data.open && code ? 'Check the current join code.' : '');
      return;
    }
    message(status);
    if (entering || question?.id !== data.question?.id) {
      renderQuestion(data.question, data.picks);
    } else if (JSON.stringify(saved) !== JSON.stringify(data.picks)) {
      // A response in a second tab or a timed-out request may already have been counted.
      saved = data.picks;
      for (const input of choices.querySelectorAll('input')) input.checked = saved?.includes(Number(input.value)) ?? false;
      ballot();
    }
  } catch {
    if (before === revision) message(status, 'Reconnecting to the lab… Keep this page open.');
  }
}

access.addEventListener('submit', event => {
  event.preventDefault();
  if (codeField.value !== code) closeEditor();
  code = codeField.value;
  history.replaceState(null, '', '#' + code);
  void refresh();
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
  if (sending || !question) return;
  const picks = selected();
  busy(true);
  try {
    await api('/api/join', { body: { code, kind: 'reaction', roundId: question.id, picks } });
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
}
byId('note').addEventListener('click', () => edit(false));
byId('pair').addEventListener('click', () => edit(true));
byId('cancel').addEventListener('click', closeEditor);

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending) return;
  const data = Object.fromEntries(new FormData(form));
  data.code = code;
  data.kind = pairFields.hidden ? 'note' : 'pair';
  data.roundId = draftQuestion?.id ?? null;
  if (data.kind === 'pair' && !data.taskLabel.trim()) data.taskLabel = 'Shared example';
  data.consent = form.elements.namedItem('consent').checked;
  busy(true);
  message(error);
  try {
    await api('/api/join', { body: data });
    closeEditor();
    message(byId('feedback'), data.kind === 'note' ? '✓ Note received' : '✓ Example received for review');
    window.scrollTo(0, 0);
  } catch (problem) {
    message(error, problem.message);
  } finally {
    busy(false);
  }
});

poll(refresh, 1600);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refresh();
});
