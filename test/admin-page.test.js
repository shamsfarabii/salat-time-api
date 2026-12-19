import { projectRoot } from './helpers/env.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../src/api/app.js';
import { closeDb, getDb, getJamaatTimeByPrayer, setJamaatTime } from '../src/db/index.js';

/** Just enough DOM for public/jamaat/app.js, which runs here against the real API. */
class FakeElement {
  constructor(tag) {
    Object.assign(this, { tag, children: [], dataset: {}, listeners: {}, value: '', textContent: '', disabled: false });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  addEventListener(type, listener) { this.listeners[type] = listener; }
  dispatch(type) { this.listeners[type]({ preventDefault() {} }); }
  focus() { FakeElement.focused = this; }
  find(tag) {
    for (const child of this.children) {
      const match = child.tag === tag ? child : child.find(tag);
      if (match) return match;
    }
    return null;
  }
}

const html = fs.readFileSync(path.join(projectRoot, 'public/jamaat/index.html'), 'utf8');
const elements = Object.fromEntries(
  [...html.matchAll(/<(\w+)[^>]*\sid="([^"]+)"/g)].map(([, tag, id]) => [id, new FakeElement(tag)]));
const { 'status-bar': status, 'prayer-list': list, refresh, 'save-all': saveAll } = elements;

const realFetch = globalThis.fetch;
let server;
let online = true;

async function settled() {
  const deadline = Date.now() + 5000;
  do {
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(Date.now() < deadline, `still busy: ${status.textContent}`);
  } while (status.dataset.state === 'loading' || saveAll.disabled || refresh.disabled);
}
const card = (prayer) => list.children.find((item) => item.find('span').textContent === prayer);
const input = (prayer) => card(prayer).find('input');

before(async () => {
  server = await new Promise((resolve) => {
    const instance = createApp().listen(0, '127.0.0.1', () => resolve(instance));
  });
  globalThis.document = {
    getElementById: (id) => elements[id] ?? null,
    createElement: (tag) => new FakeElement(tag),
  };
  globalThis.fetch = (url, init) =>
    online
      ? realFetch(`http://127.0.0.1:${server.address().port}${url}`, init)
      : Promise.reject(new Error('Network down'));
  setJamaatTime('fajr', '5:55AM');
  await import('../public/jamaat/app.js');
  await settled();
});
after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
  closeDb();
});
beforeEach(async () => {
  online = true;
  getDb().exec('DELETE FROM jamaat_times');
  setJamaatTime('fajr', '5:55AM');
  refresh.dispatch('click');
  await settled();
});

describe('jamaat admin page', () => {
  it('shows all prayers with saved times filled in', () => {
    assert.equal(status.dataset.state, 'ok');
    assert.equal(list.children.length, 5);
    assert.equal(input('fajr').value, '5:55 AM');
    assert.equal(card('fajr').dataset.set, 'true');
    assert.match(card('fajr').find('div').children[1].textContent, /5:55 AM/);
    assert.equal(input('isha').value, '');
  });

  it('saves one prayer', async () => {
    input('isha').value = '8:15 PM';
    card('isha').find('form').dispatch('submit');
    await settled();
    assert.equal(getJamaatTimeByPrayer('isha').hours, 20);
    assert.equal(input('isha').value, '8:15 PM');
  });

  it('asks for a time when the field is empty and shows server errors', async () => {
    card('asr').find('form').dispatch('submit');
    assert.match(status.textContent, /Enter a time for asr/);
    assert.equal(FakeElement.focused, input('asr'));
    input('asr').value = '99:00';
    card('asr').find('form').dispatch('submit');
    await settled();
    assert.equal(status.dataset.state, 'error');
    assert.match(status.textContent, /Invalid 24-hour time/);
  });

  it('saves all filled rows', async () => {
    input('zuhr').value = '13:15';
    saveAll.dispatch('click');
    await settled();
    assert.equal(status.textContent, 'Saved 2 prayer time(s).');
    assert.equal(getJamaatTimeByPrayer('zuhr').hours, 13);
  });

  it('names the rows that failed and keeps what was typed', async () => {
    input('zuhr').value = 'lunch';
    saveAll.dispatch('click');
    await settled();
    assert.match(status.textContent, /Saved 1, but not: zuhr/);
    assert.equal(input('zuhr').value, 'lunch');
  });

  it('reports a lost connection', async () => {
    online = false;
    refresh.dispatch('click');
    await settled();
    assert.deepEqual([status.textContent, status.dataset.state], ['Network down', 'error']);
  });
});
