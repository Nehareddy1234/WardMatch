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

test('what the photo service reads becomes labels', async () => {
  const M = await maths;
  const shirt = M.suggestion({ category: 'tops', name: 'denim shirt', color: 'blue', button_up: true, needs_bottom: false, pattern: '', occasions: ['casual'] });
  assert.deepEqual(shirt.tags, ['denim shirt', 'button-up', 'casual']);
  assert.ok(shirt.needs_bottom && !shirt.needs_review && shirt.read);
  assert.deepEqual(M.suggestion({ category: 'dresses', name: 'floral dress', color: 'red', button_up: false, needs_bottom: false, pattern: 'floral', occasions: [] }).tags, ['floral dress']);
  assert.ok(M.suggestion({ category: null, name: '', color: '', pattern: '' }).needs_review);
  assert.ok(M.otherKind('bottoms', 'tops') && !M.otherKind('dresses', 'tops') && !M.otherKind(null, 'tops') && !M.otherKind('tops', 'accessories'));
});

const paint = (w, h, color) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set([...color(i % w, Math.floor(i / w)), 255], i * 4); return { data, width: w, height: h }; };
test('white clothes, and green in a print, survive a coloured backdrop', async () => {
  const M = await maths, w = 200, h = 200, alpha = (pic, x, y) => pic.data[(y * w + x) * 4 + 3];
  const body = (x, y) => x > 40 && x < 160 && y > 30 && y < 170, gap = (x, y) => x > 60 && x < 80 && y > 60 && y < 140, leaf = (x, y) => Math.hypot(x - 120, y - 100) < 4;
  const pic = paint(w, h, (x, y) => gap(x, y) || !body(x, y) ? [0, 200, 60] : leaf(x, y) ? [20, 180, 60] : [250, 250, 250]);
  assert.equal(M.cutFromKey(pic), true);
  assert.equal(alpha(pic, 10, 10), 0);
  assert.equal(alpha(pic, 100, 50), 255);
  assert.equal(alpha(pic, 70, 100), 0, 'a gap beside an arm is backdrop');
  assert.equal(alpha(pic, 120, 100), 255, 'a green leaf is cloth');
  const teal = paint(w, h, (x, y) => body(x, y) ? [40, 130, 100] : [255, 0, 200]);
  assert.ok(M.cutFromKey(teal) && alpha(teal, 100, 100) === 255 && alpha(teal, 5, 5) === 0);
  assert.equal(M.cutFromKey(paint(w, h, (x, y) => body(x, y) ? [20, 20, 20] : [255, 255, 255])), false, 'a white backdrop goes the usual way');
});

test('white embroidery at the edge is not cut out with the background', async () => {
  const M = await maths, w = 300, h = 300;
  // Pink body, a white patch inside it, joined to the outside by a narrow white stitch.
  const pic = paint(w, h, (x, y) => (Math.hypot(x - 150, y - 130) < 40 || (y > 128 && y < 133 && x < 150) ? [255, 255, 255] : x > 60 && x < 240 && y > 40 && y < 260 ? [230, 150, 165] : [255, 255, 255]));
  assert.equal(M.cutFromWhite(pic), true);
  assert.equal(pic.data[(130 * w + 150) * 4 + 3], 255);
  assert.equal(pic.data[(10 * w + 10) * 4 + 3], 0);
});

test('a person is dressed in every piece with at most three pictures of clothes', () => {
  const { dressPlan } = load('src/photo-prompts.ts');
  const p = (category, tags = [], extra = {}) => ({ category, tags, color: '', ...extra });
  const full = dressPlan([p('shoes', ['sneakers']), p('outerwear', ['shirt'], { open: true, color: 'blue' }), p('bottoms', ['trousers']), p('tops', ['t-shirt'], { color: 'white' }), p('accessories', ['handbag'])]);
  assert.deepEqual(full.groups, [[3], [2], [1, 0, 4]]);
  assert.match(full.prompt, /white t-shirt from image 2.*trousers from image 3.*open and unbuttoned.*sneakers from image 4; the handbag from image 4/);
  assert.doesNotMatch(full.prompt, /Keep the white sneakers/);
  const kurti = dressPlan([p('tops', ['kurti'])]);
  assert.match(kurti.prompt, /kurti from image 2, worn loose.*plain blue jeans/);
  const dress = dressPlan([p('dresses')]);
  assert.match(dress.prompt, /no trousers under the dress/);
  assert.doesNotMatch(dress.prompt, /blue jeans/);
  assert.match(dressPlan([p('tops'), p('bottoms')], true).prompt, /ends at the waistband.*nothing of the top below/);
  const figure = dressPlan([p('tops'), p('bottoms')], false, 'mannequin').prompt;
  assert.match(figure, /shop mannequin in image 1.*blank head/);
  assert.doesNotMatch(figure, /face, hair/);
  assert.ok(full.prompt.length < 2000, 'the service cuts longer prompts');
});

test('hangers, hooks and things hanging beside a garment are not kept', async () => {
  const M = await maths, w = 320, h = 400, navy = [20, 30, 90], yellow = [250, 200, 40], wall = [215, 205, 190], cloth = [180, 140, 135];
  const shirt = (x, y) => x >= 80 && x < 240 && y >= 120 && y < 350, hook = (x, y) => x >= 157 && x < 163 && y >= 60 && y < 122, bar = (x, y) => x >= 135 && x < 185 && y >= 150 && y < 155;
  const beside = (x, y) => x >= 30 && x < 95 && y >= 40 && y < 118, rail = (x, y) => y >= 60 && y < 72 && x >= 100;
  const scene = paint(w, h, (x, y) => bar(x, y) || hook(x, y) ? yellow : shirt(x, y) ? navy : beside(x, y) || rail(x, y) ? cloth : wall);
  const mask = Float32Array.from({ length: w * h }, (_, i) => { const x = i % w, y = Math.floor(i / w); return shirt(x, y) || hook(x, y) || beside(x, y) ? 1 : rail(x, y) ? .6 : 0; });
  M.applyMask(scene, mask);
  const a = (x, y) => scene.data[(y * w + x) * 4 + 3];
  assert.equal(a(160, 75), 0, 'hook'); assert.equal(a(60, 80), 0, 'cloth beside it'); assert.equal(a(260, 66), 0, 'rail');
  assert.equal(a(90, 200), 255); assert.equal(a(160, 340), 255);
  const at = (152 * w + 160) * 4;
  assert.ok(scene.data[at] < 90 && scene.data[at + 2] > 60, 'the bar in the neck takes the colour of the shirt');
});

test('straps, handles and buttons are kept', async () => {
  const M = await maths, w = 320, h = 400, red = [190, 30, 40];
  const strap = (x, y) => y >= 60 && y < 122 && ((x >= 115 && x < 122) || (x >= 198 && x < 205)), dress = (x, y) => x >= 80 && x < 240 && y >= 120 && y < 350, button = (x, y) => Math.hypot(x - 160, y - 200) < 4;
  const scene = paint(w, h, (x, y) => strap(x, y) ? [240, 220, 150] : button(x, y) ? [250, 250, 250] : dress(x, y) ? red : [215, 205, 190]);
  M.applyMask(scene, Float32Array.from({ length: w * h }, (_, i) => { const x = i % w, y = Math.floor(i / w); return button(x, y) ? .1 : strap(x, y) || dress(x, y) ? 1 : 0; }));
  const a = (x, y) => scene.data[(y * w + x) * 4 + 3];
  assert.equal(a(118, 80), 255); assert.equal(a(201, 80), 255);
  assert.equal(a(160, 200), 255); assert.ok(scene.data[(200 * w + 160) * 4 + 1] > 200, 'the button keeps its colour');
});
