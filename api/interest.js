import { GOOGLE_FORM_ACTION, GOOGLE_FORM_FIELDS } from '../src/data/clay-form.js';

function result(status) {
  return Response.json({ confirmed: status === 200 }, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return result(415);
  }
  if (Number(request.headers.get('content-length')) > 8192) return result(413);

  const data = await request.json().catch(() => null);
  if (!data || data.website || typeof data.name !== 'string' ||
      typeof data.email !== 'string' || typeof data.make !== 'string') return result(400);

  const name = data.name.trim();
  const email = data.email.trim();
  const make = data.make.trim();
  if (!name || name.length > 120 || make.length > 1000 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return result(400);

  try {
    const response = await fetch(GOOGLE_FORM_ACTION + '?hl=en', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        [GOOGLE_FORM_FIELDS.name]: name,
        [GOOGLE_FORM_FIELDS.email]: email,
        [GOOGLE_FORM_FIELDS.make]: make,
      }),
    });

    // A validation page can also be HTTP 200. Require the default English
    // acknowledgement in the rendered page, never a string in a script.
    const html = response.ok ? await response.text() : '';
    const page = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    if (!/>\s*Your response has been recorded\.\s*</i.test(page) || /<form\b/i.test(page)) {
      console.error('Clay signup missing Google Forms confirmation', response.status);
      return result(502);
    }
    return result(200);
  } catch {
    console.error('Clay signup could not reach Google Forms');
    return result(502);
  }
}
