const assert = require('node:assert/strict');
const path = require('node:path');
const createLoader = require('./lib/ets-loader.cjs');
const calls = [], logs = [];
const storage = new Map();
const pendingShares = [];
let supported, persisted, persist, activate, openError;
const fileShare = {
  OperationMode: { READ_MODE: 1, WRITE_MODE: 2 },
  async checkPersistentPermission(p) { calls.push(['check', p]); return [persisted(p[0].operationMode)]; },
  async persistPermission(p) { calls.push(['persist', p]); return persist(p[0].operationMode); },
  async activatePermission(p) { calls.push(['activate', p]); return activate(p[0].operationMode); },
};
const load = createLoader({
  '@kit.AbilityKit': { UIAbility: class { context = { config: { colorMode: -1 } }; } },
  '@kit.ArkUI': {},
  '@kit.ShareKit': { systemShare: {
    getSharedData: () => new Promise(resolve => { pendingShares.push(resolve); }),
  } },
  '@kit.CoreFileKit': { fileShare, fileIo: {
    OpenMode: { READ_ONLY: 1 },
    openSync(uri, mode) { calls.push(['open', uri, mode]); if (openError) throw openError; return { fd: 7 }; },
    statSync: () => ({ size: 0, mtime: 0 }), readSync: () => 0, closeSync() {},
  } },
  '@kit.PerformanceAnalysisKit': { hilog: { info: (...v) => logs.push(v), warn: (...v) => logs.push(v) } },
  '@kit.ArkTS': { util: { TextDecoder: { create: () => ({ decodeToString: () => '' }) } } },
}, { canIUse: () => supported, AppStorage: { setOrCreate: (key, value) => storage.set(key, value) } });
const root = path.join(__dirname, '../../entry/src/main/ets');
const { ExternalFileAccess } = load(`${root}/infrastructure/file/ExternalFileAccess`);
const { ExternalUriFileSource } = load(`${root}/infrastructure/file/ExternalUriFileSource`);
const { default: EntryAbility } = load(`${root}/entryability/EntryAbility`);
const uri = 'file://docs/private-name.md';
const source = { kind: 'external', uri, displayName: 'private-name.md' };
function reset() {
  supported = true; persisted = () => false; persist = () => {}; activate = () => {};
  openError = undefined; calls.length = 0; logs.length = 0;
}
function error(code) { return Object.assign(Error(uri), { code }); }

async function verifyFileIntake() {
  const ability = new EntryAbility();
  const viewData = 'ohos.want.action.viewData';
  const sendData = 'ohos.want.action.sendData';
  const queued = () => storage.get('pendingOpenUri');
  const shared = 'file://sender/report%2Emd?grant=1#preview';
  const html = 'file://sender/report.html';

  ability.onCreate({ action: viewData, uri, type: 'general.markdown' });
  assert.equal(queued(), uri);
  const chooserLaunch = new EntryAbility();
  chooserLaunch.onCreate({ action: '', uri: shared });
  assert.equal(queued(), shared, 'the system FileOpen chooser can omit the action');
  chooserLaunch.onNewWant({ uri });
  assert.equal(queued(), uri, 'the chooser can omit the action on a warm launch too');
  ability.onNewWant({ action: sendData, uri: shared });
  assert.equal(queued(), shared, 'preserve the granted URI after checking its decoded suffix');

  ability.onNewWant({ action: sendData, uri: 'https://example.com/report.md' });
  ability.onNewWant({ action: sendData, uri: 'file://sender/report.pdf', type: 'application/pdf' });
  assert.equal(queued(), shared);

  ability.onNewWant({ action: sendData });
  pendingShares.shift()({ getRecords: () => [{ uri: html, utd: 'general.html' }] });
  await Promise.resolve();
  assert.equal(queued(), html);

  ability.onNewWant({ action: sendData });
  ability.onNewWant({ action: viewData, uri });
  pendingShares.shift()({ getRecords: () => [{ uri: html, utd: 'general.html' }] });
  await Promise.resolve();
  assert.equal(queued(), uri, 'an older share must not replace a newer open request');
}

(async () => {
  reset(); supported = false;
  assert.equal(await ExternalFileAccess.prepare(uri), false); assert.equal(calls.length, 0);

  reset(); assert.equal(await ExternalFileAccess.prepare(uri), true);
  assert.deepEqual(calls.map(v => v[0]), ['check', 'persist', 'activate']);
  assert.equal(calls[1][1][0].uri, uri); assert.equal(calls[1][1][0].operationMode, 3);

  reset(); persisted = () => true;
  assert.equal(await ExternalFileAccess.prepare(uri), true);
  assert.deepEqual(calls.map(v => v[0]), ['check', 'activate']);

  reset(); persist = mode => { if (mode === 3) throw error(13900001); };
  assert.equal(await ExternalFileAccess.prepare(uri), true);
  assert.equal(calls.at(-1)[1][0].operationMode, 1);

  reset(); persist = () => { throw error(201); };
  assert.equal(await ExternalFileAccess.prepare(uri), false);
  assert.equal(calls.filter(v => v[0] === 'activate').length, 0);
  assert.ok(!JSON.stringify(logs).includes('private-name'));

  reset(); persisted = () => true; activate = () => { throw error(13900001); };
  assert.equal(await ExternalFileAccess.prepare(uri), false);

  reset(); persist = () => { throw error(201); };
  const adapter = new ExternalUriFileSource();
  assert.equal((await adapter.read(source)).content, '');
  assert.equal(calls.at(-1)[0], 'open'); // Temporary grant remains usable without approval.

  reset(); persisted = () => true;
  await adapter.read(source);
  assert.ok(calls.findIndex(v => v[0] === 'activate') < calls.findIndex(v => v[0] === 'open'));
  assert.equal(await adapter.canPersistAccess(source), true);

  reset(); persist = () => { throw error(13900001); }; openError = error(13900001);
  await assert.rejects(adapter.read(source), { code: 13900001 });
  assert.equal((await adapter.write(source, 'keep original', { size: 0, contentHash: '' })).reason, 'permission');
  assert.ok(calls.filter(v => v[0] === 'open').every(v => v[1] === uri && v[2] === 1));
  assert.equal(await adapter.canPersistAccess(source), false);
  await verifyFileIntake();
  console.log('9 external access scenarios passed (grant, restart, read-only, denial, revocation, temporary fallback, write blocking)');
  console.log('File intake passed (cold open, warm share, Share Kit, unsupported URI, latest request)');
})().catch(e => { console.error(e); process.exitCode = 1; });
