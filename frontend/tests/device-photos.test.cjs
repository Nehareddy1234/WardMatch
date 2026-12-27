/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const maths = import(require('node:url').pathToFileURL(path.join(root, 'public/photo/math.js')).href);
function load(file) {
  const js = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const m = { exports: {} };
  new Function('module', 'exports', 'require', js)(m, m.exports, require);
  return m.exports;
}
/** A coloured shape on a backdrop. */
function picture(w, h, inside, color, back = [255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...(inside(i % w, Math.floor(i / w)) ? color : back), 255], i * 4);
  return { data, width: w, height: h };
}
const box = (l, t, r, b) => (x, y) => x >= l && x < r && y >= t && y < b;

test('erode and dilate move an edge by the asked amount', async () => {
  const M = await maths, w = 20, h = 20, on = box(5, 5, 15, 15);
  const m = Uint8Array.from({ length: 400 }, (_, i) => on(i % w, Math.floor(i / w)) ? 1 : 0), sum = a => a.reduce((x, y) => x + y, 0);
  assert.equal(sum(M.erode(m, w, h, 2)), 36);
  assert.equal(sum(M.dilate(m, w, h, 2)), 196);
});

test('a coloured piece on white is cut out, a white one is left to the model', async () => {
  const M = await maths, blue = picture(200, 200, box(60, 40, 140, 160), [30, 50, 120]);
  assert.equal(M.cutFromWhite(blue), true);
  assert.equal(blue.data[3], 0);
  assert.equal(blue.data[(100 * 200 + 100) * 4 + 3], 255);
  assert.equal(M.cutFromWhite(picture(200, 200, box(60, 40, 140, 160), [248, 248, 248])), false);
  assert.equal(M.cutFromWhite(picture(200, 200, box(60, 40, 140, 160), [30, 50, 120], [120, 90, 60])), false);
});

test('specks go, both shoes stay', async () => {
  const M = await maths, w = 60, on = (x, y) => box(5, 20, 25, 40)(x, y) || box(35, 20, 55, 40)(x, y) || box(29, 2, 31, 4)(x, y);
  const kept = M.keepParts(Uint8Array.from({ length: 3600 }, (_, i) => on(i % w, Math.floor(i / w)) ? 255 : 0), w, 60);
  assert.equal(kept.filter(Boolean).length, 800);
  assert.deepEqual(M.bounds(kept, w, 60), { left: 5, top: 20, width: 50, height: 20 });
});

test('mannequin proportions follow the garment', async () => {
  const M = await maths, w = 100, h = 200;
  // Narrow bodice above a full skirt.
  const m = Uint8Array.from({ length: w * h }, (_, i) => { const x = i % w, y = Math.floor(i / w), half = y < 80 ? 20 : 50; return Math.abs(x - 49.5) < half ? 1 : 0; });
  const fit = M.measure(m, w, h);
  assert.equal(fit.ratio, .5);
  assert.ok(Math.abs(fit.axis - .5) < .02 && Math.abs(fit.bodice - .4) < .02 && fit.body > .9 && Math.abs(fit.waist - .4) < .02);
});

test('colours are named and the AI colour is pulled back', async () => {
  const M = await maths, piece = box(40, 40, 160, 160);
  assert.equal(M.colorName(picture(160, 160, piece, [20, 30, 90])), 'navy blue');
  assert.equal(M.colorName(picture(160, 160, piece, [15, 15, 15])), 'black');
  assert.equal(M.colorName(picture(160, 160, piece, [200, 150, 20])), 'mustard');
  const real = picture(200, 200, piece, [40, 60, 130]), at = (100 * 200 + 100) * 4, far = c => Math.abs(c[0] - 40) + Math.abs(c[1] - 60) + Math.abs(c[2] - 130);
  const ai = picture(200, 200, piece, [55, 70, 125]);
  M.matchColors(ai, real);
  assert.ok(far(ai.data.slice(at, at + 3)) < 6, String(ai.data.slice(at, at + 3)));
  assert.deepEqual([...ai.data.slice(0, 3)], [255, 255, 255]);
  const room = picture(200, 200, piece, [55, 70, 125]);
  M.matchColors(room, picture(200, 200, piece, [40, 60, 130], [120, 70, 40]));
  assert.deepEqual([...room.data.slice(at, at + 3)], [55, 70, 125]);
});

test('labels are ranked and a changed garment is noticed', async () => {
  const M = await maths, labels = [['tops', 'shirt'], ['tops', 'kurta tunic'], ['bottoms', 'skirt'], ['unknown', 'unrelated object']];
  const top = M.rank([20, 24, 18, 15], labels);
  assert.deepEqual([top.category, top.tags, top.needs_bottom, top.needs_review, top.guesses.bottoms], ['tops', ['kurta tunic'], true, false, 'skirt']);
  assert.equal(M.rank([20, 20, 19.9, 15], labels).needs_review, true);
  assert.equal(M.isDifferent(top.scores, 'bottoms'), true);
  assert.equal(M.isDifferent(top.scores, 'dresses'), false);
});

test('AI wording matches the Python service', () => {
  const { lookPrompt, refinePrompt } = load('src/photo-prompts.ts');
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/prompts.json'), 'utf8'));
  for (const c of cases) assert.equal(c.look ? lookPrompt(c.look, c.category || undefined, c.tags) : refinePrompt(c.instruction, c.category || undefined, c.tags), c.prompt);
});

test('floor lines are dropped, straps and the garment stay', async () => {
  const M = await maths, w = 200, h = 200, a = new Uint8Array(w * h), put = (l, t, r, b) => { for (let y = t; y < b; y++) for (let x = l; x < r; x++) a[y * w + x] = 255; };
  put(60, 60, 140, 160); put(80, 20, 90, 60); // body and a strap
  put(100, 160, 102, 200); put(140, 150, 200, 152); // tile joints touching the hem
  const kept = M.dropThreads(a, w, h);
  assert.equal(kept[30 * w + 85], 255);
  assert.equal(kept[62 * w + 61], 255);
  assert.equal(kept[185 * w + 101], 0);
  assert.equal(kept[151 * w + 180], 0);
});

test('a tilted garment is turned upright, a straight one is left alone', async () => {
  const M = await maths, w = 300, h = 300;
  // Trapezium body with two sleeves, turned by the given degrees.
  const shirt = degrees => Uint8Array.from({ length: w * h }, (_, i) => {
    const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180), dx = i % w - 150, dy = Math.floor(i / w) - 150;
    const x = Math.abs(c * dx + s * dy), y = -s * dx + c * dy;
    return (y > -90 && y < 90 && x < 40 + (y + 90) * .12) || (y > -90 && y < -50 && x < 95) ? 255 : 0;
  });
  assert.equal(M.tilt(shirt(0), w, h), 0);
  for (const d of [12, -9]) assert.ok(Math.abs(M.tilt(shirt(d), w, h) + d) <= 2, `${d}: ${M.tilt(shirt(d), w, h)}`);
});
