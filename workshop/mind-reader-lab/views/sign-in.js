import { api, basePath, byId, message } from './common.js';

const form = byId('sign-in');
const button = form.querySelector('button');
const error = byId('sign-in-error');

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const code = form.elements.namedItem('code').value.trim();
  button.disabled = true;
  message(error);
  try {
    await api(`/api/sign-in${location.pathname.slice(basePath.length)}`, { body: { code } });
    location.reload();
  } catch (problem) {
    message(error, problem.message);
    button.disabled = false;
  }
});
