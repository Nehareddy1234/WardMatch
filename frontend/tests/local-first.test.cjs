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
const styleLooks = load('src/style-looks.ts');
const rules = load('src/outfit-rules.ts', { './style-looks': styleLooks });
const noTools = { './outfit-rules': rules, './device-photos': { devicePhotos: null, serviceless: false }, './photo-prompts': load('src/photo-prompts.ts') };
const { matchOutfit, localAdvice, improveOutfit } = load('src/local-stylist.ts', { './outfit-rules': rules, './style-looks': load('src/style-looks.ts') });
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
  const { api } = load('src/api.ts', { ...noTools, './wear': load('src/wear.ts'), './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { secureGet: async () => null, setItem: async () => true } }, './utils/local-db': { localDb: db, saveImage: async b => 'data:image/jpeg;base64,' + b } });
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
  const { api } = load('src/api.ts', { ...noTools, './wear': load('src/wear.ts'), './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { secureGet: async () => 'test-key' } }, './utils/local-db': { localDb: { getOutfit: async () => stored, getItem: async id => pieces.find(i => i.id === id), updateOutfitTryon: async () => {} }, saveImage: async () => 'render-path' } });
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
    if (url.endsWith('/cleanup')) assert.equal(JSON.parse(options.body).model, calls.length === 1 ? 'birefnet-general-lite' : 'isnet-general-use');
    return { ok: true, json: async () => url.endsWith('/cleanup') ? { image_b64: 'clean-png' } : { category: 'outerwear', color: 'teal', tags: ['jacket'], needs_review: false } };
  };
  const { api } = load('src/api.ts', { ...noTools, './wear': load('src/wear.ts'), './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { getItem: async (_, d) => d, secureGet: async () => { throw new Error('Must not read key'); } } }, './utils/local-db': {} });
  try {
    assert.equal(await api.cleanProductPhoto('raw'), 'clean-png');
    assert.equal((await api.classifyPhoto('clean-png')).category, 'outerwear');
    assert.equal(await api.cleanProductPhoto('original', 'isnet-general-use'), 'clean-png');
    assert.equal(calls.length, 3);
  } finally { global.fetch = oldFetch; }
});

test('online tagging cannot replace an already reviewed cleanup preview', async () => {
  const oldFetch = global.fetch;
  global.fetch = async () => ({ ok: true, json: async () => ({ image_b64: 'different-image', category: 'tops', color: 'blue', tags: [] }) });
  let saved;
  const { api } = load('src/api.ts', { ...noTools, './wear': load('src/wear.ts'), './local-stylist': { matchOutfit, localAdvice }, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { secureGet: async () => 'test-key' } }, './utils/local-db': { localDb: { addWardrobe: async i => i }, saveImage: async image => { saved = image; return 'saved'; } } });
  try {
    await api.addWardrobe('reviewed-clean-png', undefined, false, true);
    assert.equal(saved, 'reviewed-clean-png');
  } finally { global.fetch = oldFetch; }
});

test('improvement tips prefer owned swaps and flag gaps', () => {
  const gym = item('gym', 'tops', ['sport']), work = item('work', 'tops', ['office']), b = item('b', 'bottoms', ['office']), sh = item('sh', 'shoes');
  const tips = improveOutfit([gym, b], [gym, work, b, sh], 'office');
  assert.ok(tips.some(t => t.kind === 'swap' && t.itemId === 'work'));
  assert.ok(tips.some(t => t.kind === 'add' && t.itemId === 'sh'));
  assert.ok(tips.some(t => t.kind === 'add' && !t.itemId && /accessor|belt/i.test(t.text)));
  const loud = [item('r', 'tops', [], { color: 'red' }), item('g', 'bottoms', [], { color: 'green' }), item('y', 'shoes', [], { color: 'yellow' })];
  assert.ok(improveOutfit(loud, loud, 'casual').some(t => t.kind === 'color'));
});

test('weather, held pieces and shown looks steer matching', () => {
  const items = [item('t1', 'tops'), item('t2', 'tops'), item('b1', 'bottoms'), item('b2', 'bottoms', ['shorts']), item('coat', 'outerwear'), item('d', 'dresses')];
  const ids = options => matchOutfit(items, 'casual', '', [], options).chosen.map(i => i.id);
  assert.ok(ids({ weather: 'cold' }).includes('coat'));
  assert.ok(!ids({ weather: 'cold', keep: ['t1'] }).includes('b2'));
  assert.ok(!ids({ weather: 'hot' }).includes('coat'));
  assert.ok(ids({ keep: ['coat'] }).includes('coat'));
  assert.ok(ids({ keep: ['t2', 'b2'] }).includes('t2') && ids({ keep: ['t2', 'b2'] }).includes('b2'));
  assert.throws(() => ids({ keep: ['t1', 'd'] }), /holding/);
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push(ids({ seen }));
  assert.equal(new Set(seen.map(s => s.join())).size, 5, 'every combination appears before any repeats');
});
test('outfits follow styling formulas and colour pairings', () => {
  const { lookScore, findFormula, colorFamily } = load('src/style-looks.ts');
  const p = (category, color, ...tags) => ({ category, color, tags });
  assert.ok(lookScore([p('tops', 'white', 't-shirt'), p('bottoms', 'blue', 'jeans')]) > lookScore([p('tops', 'red', 't-shirt'), p('bottoms', 'green', 'trousers')]) + 3);
  assert.equal(findFormula([p('tops', 'cream', 'sweater'), p('bottoms', 'brown', 'skirt')]).name, 'Knit and skirt');
  assert.equal(findFormula([p('tops', 'pink', 'embroidered Indian kurti'), p('bottoms', 'white', 'palazzo pants')]).name, 'Kurti and palazzo');
  assert.equal(colorFamily(p('tops', 'navy blue')), 'navy');
  assert.ok(lookScore([p('tops', 'white', 'floral print'), p('bottoms', 'beige', 'striped')]) < lookScore([p('tops', 'white', 'floral print'), p('bottoms', 'beige')]));

  const closet = [item('red', 'tops', ['blouse'], { color: 'red' }), item('cream', 'tops', ['sweater'], { color: 'cream' }), item('skirt', 'bottoms', ['skirt'], { color: 'brown' }),
    item('green', 'bottoms', ['trousers'], { color: 'green' }), item('orange', 'accessories', ['handbag'], { color: 'orange' }), item('boots', 'shoes', ['boots'], { color: 'brown' })];
  const look = matchOutfit(closet, 'casual');
  assert.deepEqual(look.chosen.slice(0, 3).map(i => i.id), ['cream', 'skirt', 'boots']);
  assert.match(look.rationale, /Knit and skirt/);
  const clash = matchOutfit([closet[0], closet[3]], 'casual');
  assert.match(clash.rationale, /closest match/, 'a weak look is not sold as a good one');
});
test('a full-length dress reaches the lower legs', () => {
  const { placeGarment } = load('src/mannequin-fit.ts');
  const p = placeGarment(item('d', 'dresses'), { ratio: 0.7, axis: 0.5, body: 0.9, bodice: 0.42, waist: 0.88, waist_axis: 0.5 });
  assert.ok(p.top + p.height > 1500);
});
test('wear counts use distinct past days, and cost per wear needs both numbers', () => {
  const { wearCounts, costPerWear, nextDays, dayKey } = load('src/wear.ts');
  const outfits = [{ item_ids: ['a', 'b'], dates: ['2026-01-01', '2026-01-09'] }, { item_ids: ['a'], dates: ['2026-01-01', '2026-01-02'] }, { item_ids: ['a'] }];
  assert.deepEqual(wearCounts(outfits, '2026-01-05'), { a: 2, b: 1 });
  assert.equal(costPerWear(1000, 3), 333.33);
  assert.equal(costPerWear(1000, 0), null);
  assert.deepEqual(nextDays(3, new Date(2026, 11, 30, 23, 30)).map(dayKey), ['2026-12-30', '2026-12-31', '2027-01-01']);
});
test('garments sit on the right part of the mannequin', () => {
  const { placeGarment, BODY } = load('src/mannequin-fit.ts');
  const fit = { ratio: 0.9, axis: 0.5, body: 0.75, waist: 0.9, waist_axis: 0.5 };
  const top = placeGarment(item('t', 'tops'), fit), trousers = placeGarment(item('b', 'bottoms'), { ...fit, ratio: 0.4 }), shoes = placeGarment(item('s', 'shoes'), { ...fit, ratio: 1.6 });
  assert.equal(Math.round(top.left + top.width / 2), BODY.center);
  assert.ok(top.top + top.height > trousers.top, 'no gap between top and trousers');
  assert.ok(top.z > trousers.z);
  assert.ok(trousers.top + trousers.height > 1750 && trousers.top + trousers.height < BODY.floor);
  assert.equal(Math.round(shoes.top + shoes.height), BODY.floor);
  assert.ok(placeGarment(item('h', 'accessories', ['hat']), fit).top < 50);
});
test('tucked hems stop at the waist and sleeves stay inside a layer', () => {
  const { visibleBox, BODY } = load('src/mannequin-fit.ts');
  const wide = { id: 't', left: 100, top: 332, width: 1000, height: 700, z: 3 };
  assert.deepEqual(visibleBox(wide, { tucked: false, layered: false }), { left: 100, top: 332, width: 1000, height: 700 });
  const box = visibleBox(wide, { tucked: true, layered: true });
  assert.ok(box.top + box.height < BODY.waist + 60 && box.width < 450);
});
test('shop photos are shown without replacing the real one', () => {
  const { shownPhoto } = load('src/mannequin-fit.ts');
  assert.equal(shownPhoto({ image_path: 'real', cutout_path: 'cut', cutout_fit: { ironed: false } }), 'real');
  assert.equal(shownPhoto({ image_path: 'real', cutout_path: 'shop', cutout_fit: { ironed: true } }), 'shop');
  assert.equal(shownPhoto({ image_path: 'real', cutout_path: null, cutout_fit: null }), 'real');
});
test('photos are handled on the device when there is no photo service', async () => {
  const jobs = [], realFetch = global.fetch;
  const make = serviceless => load('src/api.ts', { './outfit-rules': rules, './wear': load('src/wear.ts'), './local-stylist': {}, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './utils/storage': { storage: { getItem: async (_, d) => d } }, './utils/local-db': {},
    './photo-prompts': load('src/photo-prompts.ts'),
    './device-photos': { serviceless, devicePhotos: async (job, input) => { jobs.push([job, input]); return { image_b64: 'made-' + job, category: 'tops' }; } } }).api;
  try {
    global.fetch = async () => { throw new Error('Must not be tried'); };
    assert.equal(await make(true).cleanProductPhoto('p'), 'made-clean');
    global.fetch = async () => { throw new TypeError('Failed to fetch'); };
    assert.equal(await make(false).reshapePhoto('p', 'ghost', undefined, { category: 'bottoms', tags: ['skirt'] }), 'made-redraw');
    assert.match(jobs[1][1].prompt, /Iron this skirt/);
    // A running service that reports a problem is believed, not bypassed.
    global.fetch = async () => ({ ok: false, status: 422, text: async () => '{"detail":"No garment found"}' });
    await assert.rejects(make(false).cleanProductPhoto('p'), /No garment found/);
    assert.equal(jobs.length, 2);
  } finally { global.fetch = realFetch; }
});
test('waiting pieces get their shop photo later and stop at the daily limit', async () => {
  const kept = new Map(), closet = new Map(['a', 'b', 'c'].map(id => [id, item(id, 'tops')])), sent = [];
  let limit = 1;
  const { api } = load('src/api.ts', { './outfit-rules': rules, './wear': load('src/wear.ts'), './local-stylist': {}, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './photo-prompts': load('src/photo-prompts.ts'),
    './utils/storage': { storage: { getItem: async (k, d) => kept.has(k) ? kept.get(k) : d, setItem: async (k, v) => { kept.set(k, v); return true; }, removeItem: async k => { kept.delete(k); return true; } } },
    './utils/local-db': { saveImage: async b => 'data:' + b, localDb: { listWardrobe: async () => [...closet.values()], getItem: async id => closet.get(id), updateWardrobe: async (id, f) => { closet.set(id, { ...closet.get(id), ...f }); } } },
    './device-photos': { serviceless: true, devicePhotos: async (job, input) => {
      if (job === 'redraw') { if (sent.length >= limit) throw new Error("Today's free AI redraw limit is used up. Try again in about 2 h 5 min."); sent.push(input); }
      return { image_b64: 'x', fit: { bodice: 1 } };
    } } });
  const finish = asked => api.finishShopPhotos(asked, () => {});
  assert.equal(await finish(false), '', 'nothing is sent that was not waiting');
  assert.equal(sent.length, 0);
  await api.awaitShopPhoto('a'); await api.awaitShopPhoto('b');
  assert.match(await finish(false), /limit/);
  assert.deepEqual((await api.plainPieces()).map(i => i.id), ['b', 'c']);
  limit = 9;
  await finish(false);
  assert.equal(sent.length, 1, 'waits until the limit resets');
  kept.set('hf_token', 'hf_test'); kept.delete('shop_photo_retry_at');
  await finish(false);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].token, 'hf_test');
  await api.dropShopPhoto(closet.get('a'));
  assert.deepEqual((await api.plainPieces()).map(i => i.id), ['c'], 'a piece switched back on purpose is left alone');
  await finish(true);
  assert.equal(sent.length, 3);
});
test('a connected photo service is used for shop photos, and only Cloudflare addresses are accepted', async () => {
  const kept = new Map(), sent = [], asked = [], real = globalThis.fetch;
  const { api, readServiceLink } = load('src/api.ts', { './outfit-rules': rules, './wear': load('src/wear.ts'), './local-stylist': {}, 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {}, './photo-prompts': load('src/photo-prompts.ts'), './utils/local-db': {},
    './utils/storage': { storage: { getItem: async (k, d) => kept.has(k) ? kept.get(k) : d, setItem: async (k, v) => { kept.set(k, v); return true; }, removeItem: async k => { kept.delete(k); return true; } } },
    './device-photos': { serviceless: false, devicePhotos: async (job, input) => { sent.push(input); return { image_b64: 'x' }; } } });
  const link = (url, code = 'abcdefghijklmnopqrstuvwx') => 'https://a.b/ai-photos#photos=' + Buffer.from(JSON.stringify({ url, code })).toString('base64url');
  const good = 'https://wardmatch-photos.example.workers.dev';
  assert.equal(readServiceLink(link(good)).url, good);
  for (const bad of ['https://evil.example', 'https://a.b.workers.dev.evil.example', 'http://a.b.workers.dev', good + '/x']) assert.equal(readServiceLink(link(bad)), null, bad);
  try {
    let ok = false;
    globalThis.fetch = async (url, o) => { asked.push([String(url), o.headers.Authorization]); return { ok }; };
    await assert.rejects(api.connectPhotos(link(good)), /did not accept/);
    assert.equal(await api.photoAccount(), null);
    ok = true; await api.connectPhotos(link(good));
    assert.deepEqual(asked[1], [good, 'Bearer abcdefghijklmnopqrstuvwx']);
    assert.equal(await api.photoAccount(), 'cloudflare');
    await api.reshapePhoto('x', 'ghost');
    assert.equal(sent[0].service.url, good);
    assert.doesNotMatch(sent[0].prompt, /mannequin|worn|person|skin/, 'the small model draws whatever is named');
    assert.equal(asked.length, 2, 'the PC service is not asked');
    await api.disconnectPhotos();
    assert.equal(await api.photoAccount(), null);
  } finally { globalThis.fetch = real; }
});
test('a top always gets bottoms, a dress may go with or without', () => {
  const closet = [item('t', 'tops', ['t-shirt']), item('d', 'dresses', ['slip dress']), item('g', 'dresses', ['gown']), item('b1', 'bottoms', ['jeans']), item('b2', 'bottoms', ['skirt'])];
  const seen = [];
  for (let i = 0; i < 40; i++) seen.push(matchOutfit(closet, 'casual', '', [], { seen }).chosen.map(i => i.id));
  const bottoms = look => look.some(id => id[0] === 'b');
  assert.ok(seen.filter(l => l.includes('t')).every(bottoms));
  const dress = seen.filter(l => l.includes('d'));
  assert.ok(dress.some(bottoms) && dress.some(l => !bottoms(l)), 'both ways are offered');
  assert.ok(!bottoms(dress[0]), 'on its own first');
  assert.ok(seen.filter(l => l.includes('g')).every(l => !bottoms(l)), 'not under a gown');
  assert.deepEqual(matchOutfit(closet, 'casual', '', [], { keep: ['d', 'b1'] }).chosen.map(i => i.id), ['d', 'b1']);
});
test('mix and match never leaves a top without bottoms', () => {
  const { stepLook, completeLook, lacksBottoms } = rules;
  const [t, d, k, b1, b2] = [item('t', 'tops'), item('d', 'dresses'), item('k', 'dresses', [], { needs_bottom: true }), item('b1', 'bottoms'), item('b2', 'bottoms')];
  const closet = [t, d, k, b1, b2], worn = look => Object.values(look).filter(Boolean).map(i => i.id).sort();
  let look = stepLook({ dresses: d }, closet, 'tops', 1);
  assert.ok(look.tops && look.bottoms && !look.dresses);
  for (let i = 0; i < 5; i++) { look = stepLook(look, closet, 'bottoms', 1); assert.ok(look.bottoms); }
  assert.deepEqual(worn(stepLook({ tops: t, bottoms: b1 }, closet, 'dresses', 1)), ['d']);
  assert.deepEqual(worn(stepLook({ dresses: d }, closet, 'bottoms', 1)), ['b1', 'd']);
  assert.deepEqual(worn(stepLook({ dresses: d, bottoms: b2 }, closet, 'bottoms', 1)), ['d'], 'a dress can lose its bottoms');
  assert.ok(stepLook({ dresses: d }, closet, 'dresses', 1).bottoms, 'a kurti gets bottoms');
  assert.ok(completeLook({ tops: t }, closet).bottoms);
  assert.ok(lacksBottoms([t]) && !lacksBottoms([t, b1]) && !lacksBottoms([d]));
});
test('button-up shirts work as a top or as an open layer', () => {
  const { isButtonUp, setButtonUp, asWorn, stepLook, toLook } = rules;
  for (const tag of ['shirt', 'denim shirt', 'button up shirt', 'short sleeve button-up shirt', 'flannel shirt']) assert.ok(isButtonUp(item('x', 'tops', [tag])), tag);
  assert.ok(isButtonUp(item('x', 'tops', ['blouse', 'button-up'])));
  for (const tag of ['t-shirt', 'tee shirt', 'polo shirt', 'sweatshirt', 'kurti', 'blouse']) assert.ok(!isButtonUp(item('x', 'tops', [tag])), tag);
  assert.ok(!isButtonUp(item('x', 'dresses', ['shirt dress'])));
  for (const tags of [['shirt', 'casual'], ['blouse']]) for (const on of [true, false]) assert.equal(isButtonUp(item('x', 'tops', setButtonUp(tags, on))), on);

  const s = item('s', 'tops', ['denim shirt'], { color: 'blue' }), t = item('t', 'tops', ['t-shirt'], { color: 'white' }), b = item('b', 'bottoms', ['trousers'], { color: 'black' }), d = item('d', 'dresses', ['slip dress']);
  assert.deepEqual(asWorn([s, b]).map(i => i.category), ['tops', 'bottoms']);
  assert.deepEqual(asWorn([s, t, b]).map(i => i.category), ['outerwear', 'tops', 'bottoms']);
  assert.deepEqual(asWorn([d, s]).map(i => i.category), ['dresses', 'outerwear']);
  assert.equal(asWorn([item('o', 'outerwear', ['shirt']), b])[0].category, 'tops', 'also when filed as a layer');

  const seen = [];
  for (let i = 0; i < 12; i++) seen.push(matchOutfit([s, t, b, d], 'casual', '', [], { seen: seen.map(l => l.map(i => i.id)) }).chosen);
  const ids = seen.map(l => l.map(i => i.id).join());
  assert.ok(ids.includes('s,b') && ids.includes('t,b,s') && ids.includes('d,s'), ids.join(' '));
  assert.ok(seen.flat().every(i => i.category === { s: 'tops', t: 'tops', b: 'bottoms', d: 'dresses' }[i.id]), 'the saved pieces keep their own type');
  assert.ok(seen.every(l => new Set(l).size === l.length));
  assert.ok(!matchOutfit([s, t, b], 'casual', '', [], { weather: 'hot', keep: ['t'] }).chosen.includes(s));
  assert.deepEqual(matchOutfit([s, t, b], 'casual', '', [], { keep: ['t', 's'], layer: 's' }).chosen.map(i => i.id), ['t', 'b', 's']);
  assert.match(matchOutfit([s, t, b], 'casual', '', [], { keep: ['t', 's'], layer: 's' }).rationale, /open shirt/);
  const look = stepLook(toLook([t, b]), [s, t, b], 'outerwear', 1);
  assert.equal(look.outerwear.id, 's');
  const alone = stepLook(look, [s, t, b], 'tops', -1);
  assert.ok(alone.tops.id === 's' && !alone.outerwear && alone.bottoms, 'without the tee the shirt is the top');
});

test('pieces are named by what they are, not just their category', () => {
  const name = (category, color, ...tags) => rules.garmentName({ category, color, tags });
  assert.equal(name('tops', 'Yellow', 'festive', 'kurti'), 'yellow kurti');
  assert.equal(name('tops', 'blue', 'denim shirt', 'button-up'), 'blue denim shirt');
  assert.equal(name('tops', 'red', 'top only', 'cap sleeves', 'casual'), 'red top');
  assert.equal(name('bottoms', 'black', 'office'), 'black bottoms');
  assert.equal(name('dresses', 'black', 'black dress'), 'black dress');
  assert.equal(name('accessories', ''), 'accessory');
});
