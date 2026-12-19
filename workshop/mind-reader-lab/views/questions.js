import { byId, message } from './common.js';

const picker = byId('picker');
const preset = byId('preset');
const custom = byId('custom');
let pickerLiveId;
let previousRounds;
let state;

export function questionControls(act) {
  function previewQuestion() {
    const question = state.questions[preset.value];
    byId('question-preview').hidden = !question;
    custom.hidden = custom.disabled = Boolean(question);
    message(byId('picker-error'));
    if (!question) return;
    byId('next-prompt').textContent = question.prompt;
    byId('pick-type').textContent = question.multiple ? 'Choose all that apply' : 'Choose one';
    byId('next-options').replaceChildren(...question.choices.map(text => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
  }

  byId('ask').addEventListener('click', () => {
    pickerLiveId = state.liveId;
    const { questions, rounds } = state;
    preset.replaceChildren(...questions.map(({ label }, index) => new Option(`${index + 1} · ${label}`, index)));
    preset.add(new Option('Write my own', 'custom'));
    const last = questions.findIndex(item => rounds[0]?.excerpts
      ? item.label === 'Locksmith demo' : item.prompt === rounds[0]?.prompt);
    preset.selectedIndex = (last + 1) % questions.length;
    previewQuestion();
    picker.showModal();
    picker.querySelector('.preview-body').scrollTop = 0;
  });

  byId('close-picker').addEventListener('click', () => picker.close());
  preset.addEventListener('change', previewQuestion);
  byId('question-form').addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(event.target);
    const details = { previousId: pickerLiveId };
    if (preset.value === 'custom') {
      details.question = {
        prompt: data.get('prompt').trim(),
        choices: data.get('options').split('\n').map(text => text.trim()).filter(Boolean),
        multiple: data.has('multiple'),
      };
    } else {
      details.preset = Number(preset.value);
    }
    void act('launch', undefined, details);
  });
  byId('end').addEventListener('click', () => act('end', state.liveId));
  byId('results').addEventListener('click', () => act('results', state.liveId ?? state.rounds[0].id));

  return function renderQuestions(next) {
    state = next;
    const { liveId, rounds, invitation } = state;
    const live = rounds.find(round => round.id === liveId);
    byId('live').closest('.poll-panel').hidden = state.screen.mode === 'demo' && state.demo.vote === 'live';
    byId('live').hidden = !live;
    byId('ask').textContent = live ? 'Next question' : 'Launch a question';
    byId('end').hidden = !live;
    if (live) {
      byId('live-count').textContent = `${invitation?.paused ? 'Paused' : '● Live'} · ${live.total} response${live.total === 1 ? '' : 's'}`;
      byId('live-prompt').textContent = live.prompt;
    }
    byId('launch-hint').textContent = live
      ? 'Launching ends the current question and shows the next one on phones and the projector.'
      : 'This will appear on every joined phone and the projector.';
    if (picker.open && (!invitation || liveId !== pickerLiveId)) picker.close();
    const past = rounds.filter(item => item.id !== liveId);
    byId('history').hidden = !past.length;
    const signature = past.map(item => item.id).join(',');
    if (previousRounds === signature) return;
    previousRounds = signature;
    byId('past').replaceChildren(...past.map(item => {
      const button = document.createElement('button');
      button.textContent = `Show · ${item.prompt} (${item.total})`;
      button.addEventListener('click', () => act('results', item.id));
      return button;
    }));
  };
}
