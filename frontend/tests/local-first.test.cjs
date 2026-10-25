const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(relative, mocks = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', relative), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => { if (name in mocks) return mocks[name]; throw new Error('Unexpected import: ' + name); }, module, module.exports);
  return module.exports;
}
const { matchOutfit, localAdvice } = load('src/local-stylist.ts');
const item = (id, category, tags = [], extra = {}) => ({ id, category, tags, color: 'navy', needs_bottom: category === 'tops', image_path: 'data:image/jpeg;base64,abc', created_at: '', ...extra });

test('local matching requires a complete outfit and handles tunics', () => {
  assert.throws(() => matchOutfit([item('t', 'tops'), item('s', 'shoes')], 'casual'), /top and bottom/);
  assert.throws(() => matchOutfit([item('d', 'dresses', [], { needs_bottom: true })], 'casual'), /top and bottom/);
  assert.deepEqual(matchOutfit([item('d', 'dresses')], 'casual').chosen.map(i => i.id), ['d']);
  assert.deepEqual(matchOutfit([item('d', 'dresses', [], { needs_bottom: true }), item('b', 'bottoms')], 'casual').chosen.map(i => i.id), ['d', 'b']);
});
test('occasion labels change selection instead of just the rationale', () => {
  const items = [item('gym', 'tops', ['sport']), item('work', 'tops', ['office']), item('b', 'bottoms')];
  assert.equal(matchOutfit(items, 'office').chosen[0].id, 'work');
  assert.equal(matchOutfit(items, 'sport').chosen[0].id, 'gym');
});
test('recent looks are avoided when equally suitable alternatives exist', () => {
  const items = [item('a', 'tops'), item('b', 'tops'), item('c', 'bottoms')];
  assert.equal(matchOutfit(items, 'casual', '', [['a', 'c']]).chosen[0].id, 'b');
});
test('local advice states its limitations', () => {
  assert.match(localAdvice('color advice', []), /cannot assess/);
});
test('web secrets never persist and legacy credentials are removed', async () => {
  const legacy = new Map([['key', 'old-secret']]);
  const asyncStorage = { getItem: async k => legacy.get(k) || null, setItem: async (k,v) => legacy.set(k,v), removeItem: async k => legacy.delete(k) };
  const base = load('src/utils/storage/storage-base.ts');
  const mocks = { '@react-native-async-storage/async-storage': { default: asyncStorage }, './storage-base': base };
  const { storage } = load('src/utils/storage/index.web.ts', mocks);
  assert.equal(await storage.secureGet('key', null), null);
  assert.equal(legacy.has('key'), false);
  assert.equal(await storage.secureSet('key', 'new-secret'), true);
  assert.equal(await storage.secureGet('key', null), 'new-secret');
  assert.equal(legacy.has('key'), false);
  const reload = load('src/utils/storage/index.web.ts', mocks);
  assert.equal(await reload.storage.secureGet('key', null), null);
});
test('manual add, outfit generation, chat and style guide need no network', async () => {
  const wardrobe = [item('t', 'tops'), item('b', 'bottoms')];
  let networkCalls = 0;
  const oldFetch = global.fetch;
  global.fetch = async () => { networkCalls++; throw new Error('Network forbidden'); };
  const db = { listWardrobe: async () => wardrobe, listOutfits: async () => [], addOutfit: async o => ({ ...o, id: 'look', created_at: '' }), addWardrobe: async i => i, addChat: async c => c };
  const { api } = load('src/api.ts', { './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { secureGet: async () => null, setItem: async () => true } }, './utils/local-db': { localDb: db, saveImage: async b => 'data:image/jpeg;base64,' + b } });
  try {
    const added = await api.addWardrobe('abc', { category: 'tops', color: 'blue', tags: [], needs_bottom: true });
    assert.equal(added.category, 'tops');
    const outfit = await api.generateOutfit('office');
    assert.equal(outfit.items.length, 2);
    assert.equal(outfit.trend, false);
    assert.equal((await api.getTrends()).source, 'local');
    assert.match((await api.chat('office')).message.ai_text, /rule-based/);
    await assert.rejects(api.chat('photo', 'abc'), /cannot interpret/);
    assert.equal(networkCalls, 0);
  } finally { global.fetch = oldFetch; }
});

test('try-on preserves hydrated pieces and sends all six garments', async () => {
  const pieces = ['tops', 'bottoms', 'shoes', 'outerwear', 'accessories', 'accessories'].map((c, i) => item(String(i), c));
  const stored = { id: 'look', item_ids: pieces.map(i => i.id), flatlay_path: '', tryon_path: '', saved: false };
  const oldFetch = global.fetch;
  global.fetch = async (_url, options) => {
    assert.equal(JSON.parse(options.body).items.length, 6);
    return { ok: true, json: async () => ({ tryon_b64: 'render' }) };
  };
  const { api } = load('src/api.ts', { './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { secureGet: async () => 'test-key' } }, './utils/local-db': { localDb: { getOutfit: async () => stored, getItem: async id => pieces.find(i => i.id === id), updateOutfitTryon: async () => {} }, saveImage: async () => 'render-path' } });
  try {
    const result = await api.tryOn('look');
    assert.equal(result.items.length, 6);
    assert.equal(result.tryon_path, 'render-path');
  } finally { global.fetch = oldFetch; }
});

test('cleanup and clothing classification work without reading an AI key', async () => {
  const oldFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push(url);
    assert.equal(JSON.parse(options.body).api_key, undefined);
    if (url.endsWith('/cleanup')) assert.equal(JSON.parse(options.body).model, calls.length === 1 ? 'isnet-general-use' : 'birefnet-general-lite');
    return { ok: true, json: async () => url.endsWith('/cleanup') ? { image_b64: 'clean-png' } : { category: 'outerwear', color: 'teal', tags: ['jacket'], needs_review: false } };
  };
  const { api } = load('src/api.ts', { './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { secureGet: async () => { throw new Error('Must not read key'); } } }, './utils/local-db': {} });
  try {
    assert.equal(await api.cleanProductPhoto('raw'), 'clean-png');
    assert.equal((await api.classifyPhoto('clean-png')).category, 'outerwear');
    assert.equal(await api.cleanProductPhoto('original', 'birefnet-general-lite'), 'clean-png');
    assert.equal(calls.length, 3);
  } finally { global.fetch = oldFetch; }
});

test('online tagging cannot replace an already reviewed cleanup preview', async () => {
  const oldFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ image_b64: 'different-image', category: 'tops', color: 'blue', tags: [] }) });
  let saved;
  const { api } = load('src/api.ts', { './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { secureGet: async () => 'test-key' } }, './utils/local-db': { localDb: { addWardrobe: async i => i }, saveImage: async image => { saved = image; return 'saved'; } } });
  try {
    await api.addWardrobe('reviewed-clean-png', undefined, false, true);
    assert.equal(saved, 'reviewed-clean-png');
  } finally { global.fetch = oldFetch; }
});
