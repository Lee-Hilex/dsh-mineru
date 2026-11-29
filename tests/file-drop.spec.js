import { describe, it, expect, beforeAll } from 'vitest';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientPath = path.join(here, '..', 'lib', 'client.js');

let mod;
let moduleDef;

function makeDocument() {
  const handlers = new Map();
  const doc = {
    documentElement: {},
    body: { appendChild() {} },
    addEventListener(type, fn) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      handlers.get(type)?.delete(fn);
    },
    createElement() {
      return { style: {}, setAttribute() {}, remove() {}, textContent: '' };
    },
    querySelectorAll() { return []; },
  };
  return { doc, handlers };
}

function installGlobals() {
  const { doc, handlers } = makeDocument();
  globalThis.document = doc;
  globalThis.window = {
    __ModuleLoader__: { load(def) { moduleDef = def; } },
    dispatchEvent() { return true; },
  };
  globalThis.Event = class { constructor(type) { this.type = type; } };
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  return handlers;
}

function makeCtx(snapshot) {
  const drafts = [];
  const ctx = {
    locale: undefined,
    slots: { inject() {}, register() {}, registerFactory() {} },
    effect(fn) { return fn(); },
    get(name) {
      if (name === 'conversation') {
        return { input: { for() { return { setDraft(text) { drafts.push(text); } }; } } };
      }
      return undefined;
    },
    sessions: {
      list: { getSnapshot() { return snapshot; } },
      scope(id) { return { id }; },
    },
  };
  return { ctx, drafts };
}

function fileEvent(files) {
  const ev = {
    dataTransfer: { types: ['Files'], files, dropEffect: '' },
    preventDefault() { this._prevented = true; },
    stopPropagation() { this._stopped = true; },
  };
  return ev;
}

const f = (name, size = 1024) => ({ name, size });

async function settle() {
  await new Promise((r) => setTimeout(r, 10));
}

beforeAll(async () => {
  installGlobals();
  await import(pathToFileURL(clientPath).href);
  const mockRequire = (id) => {
    if (id === 'react') {
      return {
        useState() {}, useEffect() {}, useCallback() {}, useRef() {}, createElement() {},
      };
    }
    if (id === 'react/jsx-runtime') return { jsx() {}, jsxs() {}, Fragment: {} };
    throw new Error('unexpected require: ' + id);
  };
  mod = moduleDef.factory(mockRequire);
});

function mount(snapshot) {
  const handlers = installGlobals();
  const { ctx, drafts } = makeCtx(snapshot);
  mod.apply(ctx);
  const get = (type) => [...handlers.get(type)][0];
  return { drafts, get };
}

const mainSnapshot = {
  ids: ['s1'],
  byId: { s1: { retainedBy: { mainView: 1 } } },
  phase: 'ready',
};

it('uploads a dropped document and fills the draft when a main-view session exists', async () => {
  const fetchCalls = [];
  globalThis.fetch = async (url) => {
    fetchCalls.push(url);
    return { ok: true, status: 200, async json() { return { ok: true, path: '/workspace/a.pdf' }; } };
  };
  const { drafts, get } = mount(mainSnapshot);
  const ev = fileEvent([f('a.pdf')]);
  get('drop')(ev);
  await settle();

  expect(ev._prevented).toBe(true);
  expect(fetchCalls).toHaveLength(1);
  expect(fetchCalls[0]).toContain('sessionId=s1');
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toContain('/workspace/a.pdf');
});

it('does not upload when no session carries a mainView retention', async () => {
  const fetchCalls = [];
  globalThis.fetch = async (url) => {
    fetchCalls.push(url);
    return { ok: true, async json() { return { ok: true }; } };
  };
  const snapshot = {
    ids: ['s1'],
    byId: { s1: { retainedBy: {} } },
    phase: 'ready',
  };
  const { drafts, get } = mount(snapshot);
  const ev = fileEvent([f('a.pdf')]);
  get('drop')(ev);
  await settle();

  expect(fetchCalls).toHaveLength(0);
  expect(drafts).toHaveLength(0);
});

it('lets an image drop pass through to the native channel without interception', async () => {
  const fetchCalls = [];
  globalThis.fetch = async (url) => {
    fetchCalls.push(url);
    return { ok: true, async json() { return { ok: true }; } };
  };
  const { drafts, get } = mount(mainSnapshot);
  const dropEv = fileEvent([f('pic.png')]);
  get('drop')(dropEv);
  const overEv = fileEvent([f('pic.png')]);
  get('dragover')(overEv);
  await settle();

  expect(dropEv._prevented).toBeUndefined();
  expect(overEv._prevented).toBeUndefined();
  expect(fetchCalls).toHaveLength(0);
  expect(drafts).toHaveLength(0);
});

it('routes only the document when a drop mixes a document with an image', async () => {
  const fetchCalls = [];
  globalThis.fetch = async (url) => {
    fetchCalls.push(url);
    return { ok: true, status: 200, async json() { return { ok: true, path: '/workspace/a.pdf' }; } };
  };
  const { get } = mount(mainSnapshot);
  const ev = fileEvent([f('a.pdf'), f('pic.png')]);
  get('drop')(ev);
  await settle();

  expect(ev._prevented).toBe(true);
  expect(fetchCalls).toHaveLength(1);
  expect(fetchCalls[0]).toContain('name=a.pdf');
});
