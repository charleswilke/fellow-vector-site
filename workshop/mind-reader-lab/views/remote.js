import { api, byId } from './common.js';

const code = location.hash.slice(1);
if (code) {
  history.replaceState(null, '', location.pathname);
  const status = byId('pair-status');
  status.textContent = 'Pairing with the lab…';
  try {
    await api('/api/remote/pair', { body: { code } });
    location.replace('/remote');
  } catch (error) {
    status.textContent = error.message;
  }
}
