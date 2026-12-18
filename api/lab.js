import { createHmac, timingSafeEqual } from 'node:crypto';
import { createLab, readJson, RequestError, respond } from '../workshop/mind-reader-lab/app.mjs';
import { database } from '../workshop/mind-reader-lab/postgres.mjs';

let db;

function staffRole(role, code) {
  if (!code || code.length < 24) throw new Error('Missing staff key');
  function sign(expires) {
    return createHmac('sha256', code).update(role + ':' + expires).digest('base64url');
  }
  return {
    code,
    issue() {
      const expires = Date.now() + 8 * 60 * 60 * 1000;
      return expires + '.' + sign(expires);
    },
    verify(token) {
      const match = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(token);
      return Boolean(match && Number(match[1]) > Date.now() &&
        timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(match[1]))));
    },
  };
}

// Delay sending cookies and success responses until the database has committed.
function bufferedResponse() {
  const headers = {};
  let status, body;
  return {
    setHeader(name, value) { headers[name] = value; },
    writeHead(code, values) { status = code; Object.assign(headers, values); },
    end(value) { body = value; },
    send(response) { response.writeHead(status, headers); response.end(body); },
  };
}

export default async function handler(req, res) {
  try {
    const production = process.env.VERCEL_ENV === 'production';
    const host = req.headers.host;
    const allowed = production ? ['fellowvector.com', 'www.fellowvector.com']
      : [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL];
    if (!host || !allowed.includes(host)) throw new RequestError(403, 'Open the workshop at its official address.');
    const origin = 'https://' + host;
    if (production && host !== 'fellowvector.com') {
      res.setHeader('Location', 'https://fellowvector.com' + req.url.split('?')[0]);
      return respond(res, 308, '');
    }
    const route = req.query.route;
    if (typeof route !== 'string' || !/^[a-zA-Z0-9./_-]+$/.test(route) || route.includes('..')) {
      throw new RequestError(404, 'Page not found.');
    }
    const path = route === 'join-page' ? '/lab' : ['api/join', 'api/admit'].includes(route) ? '/lab/' + route : '/' + route;
    const { method, headers } = req;
    if (method === 'POST' && headers.origin !== origin) throw new RequestError(403, 'Open the lab directly to continue.');
    if (method !== 'POST' && method !== 'GET') throw new RequestError(405, 'Method not allowed.');
    const request = { method, headers, url: path };
    if (method === 'POST') request.body = await readJson(req);
    const roles = {
      facilitator: staffRole('facilitator', process.env.LAB_FACILITATOR_KEY),
      projector: staffRole('projector', process.env.LAB_PROJECTOR_KEY),
    };
    const remote = path === '/remote' || path.startsWith('/api/remote');
    const settings = { roles, hosted: true, publicOrigin: origin, joinUrl: origin + '/lab', pairUrl: origin + '/lab/pair' };
    if ((!path.startsWith('/api/') && !path.startsWith('/lab/api/') && path !== '/remote') || path.startsWith('/api/sign-in/')) {
      return await createLab(settings).handle(request, res, host, remote);
    }

    db ??= database(process.env.LAB_DATABASE_URL, process.env.VERCEL_ENV ?? 'development');
    const response = bufferedResponse();
    const mode = path === '/lab/api/join' ? (method === 'GET' ? 'read' : 'submit') : 'control';
    let rejected;
    await db.transaction(mode, async (store, state) => {
      const lab = createLab({ ...settings, store, state });
      try {
        await lab.handle(request, response, host, remote);
      } catch (error) {
        // A wrong word must still count toward the room's attempt limit.
        if (path !== '/lab/api/admit' || !(error instanceof RequestError)) throw error;
        rejected = error;
      }
      return lab.snapshot();
    });
    if (rejected) throw rejected;
    response.send(res);
  } catch (error) {
    if (error instanceof RequestError) return respond(res, error.status, { error: error.message });
    if (error instanceof SyntaxError) return respond(res, 400, { error: 'Send valid JSON.' });
    console.error('Lab request failed', error.name, error.code);
    respond(res, 503, { error: 'The workshop could not connect. Please try again.' });
  }
}
