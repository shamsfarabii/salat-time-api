import express from 'express';
import {
  deleteJamaatReminder,
  deleteJamaatTime,
  getAllJamaatTimes,
  listActiveReminders,
  listJamaatTimes,
  listRemindersByJamaatTime,
  setJamaatTime,
  updateJamaatReminder,
  updateJamaatTime,
  upsertJamaatReminder,
  upsertJamaatTime,
} from '../db/index.js';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Turn errors thrown by a handler into JSON responses. Anything that is not an
 * HttpError or a database failure comes from input validation, so it is a 400.
 *
 * @param {import('express').RequestHandler} handler
 * @returns {import('express').RequestHandler}
 */
function withJsonErrors(handler) {
  return (request, response) => {
    try {
      handler(request, response);
    } catch (error) {
      const isDatabaseError = String(error.code).startsWith('SQLITE');
      const status = error.status ?? (isDatabaseError ? 500 : 400);
      response.status(status).json({ error: error.message });
    }
  };
}

const isBlank = (value) => value === undefined || value === null || String(value).trim() === '';

/**
 * @param {unknown} value
 * @returns {number | null} Null when missing or not an integer
 */
function parseInteger(value) {
  const parsed = Number(value);
  return isBlank(value) || !Number.isInteger(parsed) ? null : parsed;
}

/**
 * @param {unknown} value
 * @returns {boolean | undefined} Undefined when missing or not recognised
 */
function parseBoolean(value) {
  if ([true, 1, '1', 'true'].includes(value)) {
    return true;
  }

  return [false, 0, '0', 'false'].includes(value) ? false : undefined;
}

/** Parse a field that must be present. */
function requireInteger(value, errorMessage) {
  const parsed = parseInteger(value);
  if (parsed === null) {
    throw new HttpError(400, errorMessage);
  }

  return parsed;
}

/** Parse a field that may be left out, but must be an integer when given. */
function optionalInteger(value, errorMessage) {
  return value === undefined ? undefined : requireInteger(value, errorMessage);
}

function requireFound(result, errorMessage) {
  if (!result) {
    throw new HttpError(404, errorMessage);
  }

  return result;
}

/**
 * @param {import('express').Express} app
 */
export function mountJamaatRoutes(app) {
  const router = express.Router();
  registerJamaatTimeRoutes(router);
  registerJamaatReminderRoutes(router);
  app.use(router);
}

function registerJamaatTimeRoutes(router) {
  const parseId = (request) => requireInteger(request.params.id, 'Invalid jamaat time id');

  router.get('/jamaat-times/setup', withJsonErrors((_request, response) => {
    response.json({ prayers: getAllJamaatTimes() });
  }));

  router.post('/jamaat-times/set', withJsonErrors((request, response) => {
    const { prayer, time } = request.body ?? {};

    if (isBlank(prayer)) {
      throw new HttpError(400, 'prayer is required');
    }

    if (isBlank(time)) {
      throw new HttpError(400, 'time is required');
    }

    response.json(setJamaatTime(String(prayer).trim(), String(time).trim()));
  }));

  router.get('/jamaat-times', withJsonErrors((_request, response) => {
    response.json({ jamaat_times: listJamaatTimes() });
  }));

  router.post('/jamaat-times', withJsonErrors((request, response) => {
    const body = request.body ?? {};
    const jamaatTime = upsertJamaatTime({
      prayer: body.prayer,
      hours: requireInteger(body.hours, 'hours and minutes are required'),
      minutes: requireInteger(body.minutes, 'hours and minutes are required'),
      enabled: parseBoolean(body.enabled),
    });

    response.status(201).json(jamaatTime);
  }));

  router.put('/jamaat-times/:id', withJsonErrors((request, response) => {
    const body = request.body ?? {};
    const jamaatTime = updateJamaatTime(parseId(request), {
      hours: optionalInteger(body.hours, 'hours and minutes must be integers'),
      minutes: optionalInteger(body.minutes, 'hours and minutes must be integers'),
      enabled: parseBoolean(body.enabled),
    });

    response.json(requireFound(jamaatTime, 'Jamaat time not found'));
  }));

  router.delete('/jamaat-times/:id', withJsonErrors((request, response) => {
    requireFound(deleteJamaatTime(parseId(request)), 'Jamaat time not found');
    response.sendStatus(204);
  }));
}

function registerJamaatReminderRoutes(router) {
  const parseId = (request) => requireInteger(request.params.id, 'Invalid reminder id');

  router.get('/jamaat-reminders', withJsonErrors((request, response) => {
    const jamaatTimeId = parseInteger(request.query.jamaat_time_id);
    const reminders =
      jamaatTimeId === null ? listActiveReminders() : listRemindersByJamaatTime(jamaatTimeId);

    response.json({ reminders });
  }));

  router.post('/jamaat-reminders', withJsonErrors((request, response) => {
    const body = request.body ?? {};
    const reminder = upsertJamaatReminder({
      jamaatTimeId: requireInteger(body.jamaat_time_id, 'jamaat_time_id is required'),
      minutesBefore: requireInteger(body.minutes_before, 'minutes_before is required'),
      audioFile: body.audio_file,
      enabled: parseBoolean(body.enabled),
    });

    response.status(201).json(reminder);
  }));

  router.put('/jamaat-reminders/:id', withJsonErrors((request, response) => {
    const body = request.body ?? {};
    const reminder = updateJamaatReminder(parseId(request), {
      minutesBefore: optionalInteger(body.minutes_before, 'minutes_before must be an integer'),
      audioFile: body.audio_file,
      enabled: parseBoolean(body.enabled),
    });

    response.json(requireFound(reminder, 'Reminder not found'));
  }));

  router.delete('/jamaat-reminders/:id', withJsonErrors((request, response) => {
    requireFound(deleteJamaatReminder(parseId(request)), 'Reminder not found');
    response.sendStatus(204);
  }));
}
