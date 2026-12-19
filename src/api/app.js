import { fileURLToPath } from 'node:url';
import express from 'express';
import { mountJamaatRoutes } from './jamaat-routes.js';
import { parseSalahTimesRequest } from './salah-times-request.js';
import { buildSalahTimesResponse } from './salah-times-response.js';

const jamaatPublicDir = fileURLToPath(new URL('../../public/jamaat', import.meta.url));

/**
 * The main app: salah times API, jamaat API and the admin page at /jamaat.
 *
 * @returns {import('express').Express}
 */
export function createApp() {
  const app = express();

  app.use(allowCrossOrigin);
  app.use(express.json());

  app.get('/health', (_request, response) => {
    response.json({ status: 'ok' });
  });
  app.get('/salah-times', (request, response) => sendSalahTimes(request.query, response));
  app.post('/salah-times', (request, response) => sendSalahTimes(request.body ?? {}, response));

  mountJamaatRoutes(app);
  app.use('/jamaat', express.static(jamaatPublicDir));
  app.use(sendNotFound);
  app.use(sendError);

  return app;
}

/**
 * The standalone jamaat admin app, with the admin page at the root.
 *
 * @returns {import('express').Express}
 */
export function createJamaatAdminApp() {
  const app = express();

  app.use(express.json());

  app.get('/health', (_request, response) => {
    response.json({ status: 'ok', service: 'jamaat-admin' });
  });

  mountJamaatRoutes(app);
  app.use(express.static(jamaatPublicDir));
  app.use(sendNotFound);
  app.use(sendError);

  return app;
}

function allowCrossOrigin(request, response, next) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (request.method === 'OPTIONS') {
    response.sendStatus(204);
    return;
  }

  next();
}

function sendSalahTimes(input, response) {
  const parsed = parseSalahTimesRequest(input);
  if (!parsed.ok) {
    response.status(400).json({ error: parsed.error });
    return;
  }

  response.json(buildSalahTimesResponse(parsed.value));
}

function sendNotFound(_request, response) {
  response.status(404).json({ error: 'Not found' });
}

/** Express recognises error handlers by their four parameters. */
function sendError(error, _request, response, next) {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error.type === 'entity.parse.failed') {
    response.status(400).json({ error: 'Request body must be valid JSON' });
    return;
  }

  const status = error.status ?? 500;
  if (status >= 500) {
    console.error('Request failed:', error);
  }

  response.status(status).json({
    error: status >= 500 ? 'Internal server error' : error.message,
  });
}
