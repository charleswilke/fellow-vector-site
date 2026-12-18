import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createLab, RequestError, respond } from './app.mjs';
import { openStore } from './store.mjs';

let lab;
const LOCAL_HOST = '127.0.0.1';
const envFile = new URL('./.env.local', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(fileURLToPath(envFile));

const port = Number(process.env.LAB_PORT ?? 3210);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('LAB_PORT must be a port between 1 and 65535.');
}
function privateAddress() {
  const configured = process.env.LAB_LAN_IP;
  if (!configured && !process.argv.includes('--wifi')) return null;
  const addresses = Object.values(networkInterfaces()).flat()
    .map(item => item.address)
    .filter(ip => isIPv4(ip) && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(ip));
  if (configured && addresses.includes(configured)) return configured;
  if (!configured && addresses.length === 1) return addresses[0];
  throw new Error(`Set LAB_LAN_IP to this computer’s private Wi-Fi address. Available addresses: ${addresses.join(', ') || 'none'}.`);
}

const lanHost = privateAddress();

// Optional TLS proxy target. Only the /lab attendee surface can reach this listener.
const publicOrigin = process.env.LAB_PUBLIC_ORIGIN;
const publicPort = Number(process.env.LAB_PUBLIC_PORT ?? 3211);
if (publicOrigin && (new URL(publicOrigin).origin !== publicOrigin || !publicOrigin.startsWith('https://') ||
    !Number.isInteger(publicPort) || publicPort < 1 || publicPort > 65535 || publicPort === port)) {
  throw new Error('Use an HTTPS origin without a path and a separate LAB_PUBLIC_PORT.');
}
const joinUrl = `${publicOrigin || `http://${lanHost ?? LOCAL_HOST}:${port}`}/lab`;
const roles = Object.fromEntries(['facilitator', 'projector'].map(role => [role, {
  code: randomBytes(12).toString('base64url'),
  token: randomBytes(32).toString('base64url'),
}]));
async function listen(host, lan = false, external = false) {
  const targetPort = external ? publicPort : port;
  const authority = new URL(`http://${host}:${targetPort}`).host;
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (request, response) => {
    if (!lab) return respond(response, 503, { error: 'The lab is starting.' });

    lab.handle(request, response, authority, lan, external).catch(error => {
      if (response.destroyed) return;
      if (error instanceof RequestError) {
        if (!request.complete) response.setHeader('Connection', 'close');
        respond(response, error.status, { error: error.message });
      } else {
        console.error('The lab could not complete a request.');
        respond(response, 500, { error: 'The lab could not complete the request.' });
      }
    });
  });
  server.listen(targetPort, host);
  await once(server, 'listening');
  return server;
}

const localServer = await listen(LOCAL_HOST);
let lanServer, publicServer;
try {
  if (publicOrigin) publicServer = await listen(LOCAL_HOST, false, true);
  if (lanHost) lanServer = await listen(lanHost, true);
  const dataDir = new URL('./.local/', import.meta.url);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const store = openStore(fileURLToPath(new URL('lab.sqlite', dataDir)));
  const pairUrl = lanHost ? `http://${lanHost}:${port}/pair` : null;
  lab = createLab({ store, roles, joinUrl, pairUrl, publicOrigin });
} catch (error) {
  localServer.close();
  lanServer?.close();
  publicServer?.close();
  throw error;
}

const localUrl = `http://${LOCAL_HOST}:${port}`;
console.log(`Mind Reader Lab · ${lanHost ? 'private network · pair a phone in Facilitator' : 'loopback rehearsal · use --wifi to pair a phone'}`);
console.log(`Join         ${joinUrl}`);
console.log(`Facilitator  ${localUrl}/facilitator   Access key: ${roles.facilitator.code}`);
console.log(`Projector    ${localUrl}/projector     Access key: ${roles.projector.code}`);
