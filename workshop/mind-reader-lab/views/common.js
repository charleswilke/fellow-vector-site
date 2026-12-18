export const basePath = location.pathname.startsWith('/lab/') ? '/lab' : '';
export const byId = id => document.getElementById(id);

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { body, timeout = 4500, headers } = {}) {
  const options = { cache: 'no-store', headers, signal: AbortSignal.timeout(timeout) };
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path.startsWith('/api/') ? basePath + path : path, options);
  } catch {
    throw new ApiError(0, 'Could not connect to the lab. Check your connection and try again.');
  }
  const data = await response.json();
  if (!response.ok) throw new ApiError(response.status, data.error);
  return data;
}

export function message(element, text = '') {
  if (element.textContent !== text) element.textContent = text;
  element.hidden = !text;
}

export function poll(update, interval = 2500) {
  let waiting = false;
  async function tick() {
    if (waiting) return;
    waiting = true;
    try {
      await update();
    } finally {
      waiting = false;
    }
  }
  void tick();
  setInterval(tick, interval);
}
