import { api, byId, message, poll } from './common.js';

const form = byId('join-form');
const fields = byId('submission-fields');
const access = byId('join-access');
const receipt = byId('receipt');
const status = byId('session-status');
const error = byId('submit-error');
const codeField = form.elements.namedItem('code');
const inviteCode = location.hash.slice(1);
if (/^[0-9]{8}$/.test(inviteCode)) codeField.value = inviteCode;

let open = false;
let sending = false;
const pairFields = byId('pair-fields');
const observation = form.elements.namedItem('observation');
function selectKind(pair) {
  pairFields.disabled = pairFields.hidden = !pair;
  observation.required = byId('optional').hidden = !pair;
  byId('note').setAttribute('aria-pressed', !pair);
  byId('pair').setAttribute('aria-pressed', pair);
  form.querySelector('[type=submit]').textContent = pair ? 'Share comparison' : 'Share observation';
}
byId('note').addEventListener('click', () => selectKind(false));
byId('pair').addEventListener('click', () => selectKind(true));
selectKind(false);

function syncFields() {
  const disabled = !open || sending || form.hidden;
  fields.disabled = disabled;
  codeField.disabled = disabled;
  access.hidden = form.hidden;
}

function setAvailability(isOpen, notice) {
  open = isOpen;
  syncFields();
  message(status, notice);
}

poll(async () => {
  try {
    const result = await api('/api/join');
    setAvailability(result.open, result.open ? '' : 'Submissions are closed. Wait for the facilitator to open them.');
  } catch {
    setAvailability(false, 'The lab is unreachable. Check your connection.');
  }
}, 5000);

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!open || sending || form.hidden) return;

  const data = Object.fromEntries(new FormData(form));
  data.kind = pairFields.hidden ? 'note' : 'pair';
  data.consent = form.elements.namedItem('consent').checked;
  sending = true;
  syncFields();
  message(error);

  try {
    await api('/api/join', { body: data });
    form.reset();
    codeField.value = data.code;
    form.hidden = true;
    receipt.hidden = false;
    receipt.querySelector('h2').focus();
  } catch (problem) {
    if (problem.status === 409) {
      setAvailability(false, 'Submissions are closed. Wait for the facilitator to open them.');
    } else {
      message(error, problem.message);
    }
  } finally {
    sending = false;
    syncFields();
  }
});

byId('submit-another').addEventListener('click', () => {
  receipt.hidden = true;
  form.hidden = false;
  syncFields();
  if (open) (pairFields.hidden ? observation : form.elements.namedItem('taskLabel')).focus();
});
