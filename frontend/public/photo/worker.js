// Photo tools that run inside the browser, so uploads work on a phone without the Python service.
// Only `redraw` sends a photo anywhere: to a free public Hugging Face demo.
// eslint-disable-next-line import/no-unresolved
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.0/dist/ort.wasm.min.mjs';
import * as M from './math.js';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.0/dist/';
ort.env.wasm.numThreads = 1; // more needs page headers GitHub Pages cannot send
const HUB = 'https://huggingface.co/';
const MODELS = { // fixed versions, both openly licensed (Apache-2.0 and MIT)
  cut: { url: `${HUB}onnx-community/ormbg-ONNX/resolve/034e2d884afbab897e10e78fc5bb566b29533fd6/onnx/model_uint8.onnx`, what: 'background remover' },
  label: { url: `${HUB}onnx-community/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M-ONNX/resolve/9463a9c508a344c837ffefe9d724f3827bf2dc79/onnx/model_uint8.onnx`, what: 'clothes recogniser' },
};
const SPACE = 'https://black-forest-labs-flux-3-image-klein.hf.space';
let report = () => {};

// ---- pictures
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const open = b64 => createImageBitmap(new Blob([bytes(b64)]));
const surface = (w, h, white) => {
  const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  if (white) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
  return { canvas, ctx };
};
/** Scaled copy, on white unless its transparency matters. */
function draw(image, max, white = true) {
  const k = Math.min(1, max / Math.max(image.width, image.height));
  const s = surface(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k)), white);
  s.ctx.drawImage(image, 0, 0, s.canvas.width, s.canvas.height);
  return s;
}
const pixels = ({ canvas, ctx }) => ctx.getImageData(0, 0, canvas.width, canvas.height);
async function encode(canvas, type) {
  const data = new Uint8Array(await (await canvas.convertToBlob({ type, quality: .93 })).arrayBuffer());
  let text = '';
  for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return btoa(text);
}
const jpeg = canvas => encode(canvas, 'image/jpeg');
/** Trims to the garment. */
function trim(pic) {
  const { width: w, height: h, data } = pic, alpha = Uint8Array.from({ length: w * h }, (_, i) => data[i * 4 + 3]);
  const box = M.bounds(alpha, w, h);
  if (!box) throw new Error('No clothing was found in this photo.');
  const all = surface(w, h), cut = surface(box.width, box.height);
  all.ctx.putImageData(pic, 0, 0);
  cut.ctx.drawImage(all.canvas, -box.left, -box.top);
  return cut;
}

// ---- models: downloaded once, then kept by the browser. One in memory at a time, phones have little.
let loaded = { name: '', session: null };
async function model(name) {
  if (loaded.name === name) return loaded.session;
  const { url, what } = MODELS[name];
  const store = await caches.open('wm-photo-models').catch(() => null);
  let file = await store?.match(url).then(r => r?.arrayBuffer());
  if (!file) {
    const res = await fetch(url).catch(() => null);
    if (!res?.ok) throw new Error(`Could not download the ${what}. Check your internet and try again.`);
    const total = +res.headers.get('content-length') || 0, reader = res.body.getReader(), parts = [];
    let got = 0, shown = -1;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      const now = total ? Math.floor(got / total * 20) * 5 : 0;
      if (now !== shown) { shown = now; report(`Getting the ${what}, first time only${total ? `: ${now}%` : ''}`); }
    }
    const blob = new Blob(parts);
    await store?.put(url, new Response(blob)).catch(() => {}); // no space left: works, downloads again next time
    file = await blob.arrayBuffer();
    report('');
  }
  await loaded.session?.release();
  loaded = { name: '', session: null };
  loaded = { name, session: await ort.InferenceSession.create(new Uint8Array(file), { executionProviders: ['wasm'], enableCpuMemArena: false }) };
  return loaded.session;
}
const tensor = (pic, mean = [0, 0, 0], std = [1, 1, 1]) => {
  const n = pic.width * pic.height, out = new Float32Array(3 * n);
  for (let c = 0; c < 3; c++) for (let i = 0; i < n; i++) out[c * n + i] = (pic.data[i * 4 + c] / 255 - mean[c]) / std[c];
  return new ort.Tensor('float32', out, [1, 3, pic.height, pic.width]);
};

/** The garment alone, as a transparent picture the size of `s`. */
async function segment(s) {
  const { width: w, height: h } = s.canvas, side = Math.max(w, h), N = 1024, k = N / side;
  // The model wants a square. Stretch the photo's own edges into the gap instead of squeezing the garment.
  const x = (side - w) / 2 * k, y = (side - h) / 2 * k, sq = surface(N, N);
  if (x > 0) { sq.ctx.drawImage(s.canvas, 0, 0, 1, h, 0, 0, x + 1, N); sq.ctx.drawImage(s.canvas, w - 1, 0, 1, h, N - x - 1, 0, x + 1, N); }
  if (y > 0) { sq.ctx.drawImage(s.canvas, 0, 0, w, 1, 0, 0, N, y + 1); sq.ctx.drawImage(s.canvas, 0, h - 1, w, 1, 0, N - y - 1, N, y + 1); }
  sq.ctx.drawImage(s.canvas, x, y, w * k, h * k);
  const session = await model('cut');
  const result = await session.run({ [session.inputNames[0]]: tensor(pixels(sq)) });
  const raw = result[session.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity;
  for (const v of raw) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const grey = new ImageData(N, N);
  for (let i = 0; i < N * N; i++) { const v = (raw[i] - lo) / Math.max(hi - lo, 1e-6) * 255; grey.data.set([v, v, v, 255], i * 4); }
  const big = surface(N, N), fit = surface(w, h);
  big.ctx.putImageData(grey, 0, 0);
  fit.ctx.drawImage(big.canvas, x, y, w * k, h * k, 0, 0, w, h);
  const m = pixels(fit).data;
  return M.applyMask(pixels(s), Float32Array.from({ length: w * h }, (_, i) => m[i * 4] / 255));
}

let labels;
async function recognise(image) {
  labels ||= await (await fetch(new URL('labels.json', import.meta.url))).json();
  const s = surface(224, 224, true), k = Math.min(224 / image.width, 224 / image.height);
  s.ctx.drawImage(image, (224 - image.width * k) / 2, (224 - image.height * k) / 2, image.width * k, image.height * k);
  const session = await model('label'), rows = labels.ids.length, len = labels.ids[0].length;
  const ints = list => new ort.Tensor('int64', BigInt64Array.from(list.flat(), BigInt), [rows, len]);
  const out = await session.run({ input_ids: ints(labels.ids), attention_mask: ints(labels.mask), pixel_values: tensor(pixels(s), labels.mean, labels.std) });
  return M.rank(Array.from(out.logits_per_image.data), labels.labels);
}

// ---- the free AI redraw
/** The person's own photo service, see photo-service/. */
async function callService({ url, code }, image, fields) {
  const form = new FormData();
  form.append('image', image, 'garment');
  for (const [name, value] of Object.entries(fields)) for (const one of [value].flat()) form.append(name, one);
  const r = await fetch(url, { method: 'POST', body: form, headers: { Authorization: `Bearer ${code}` }, signal: AbortSignal.timeout(120000) });
  if (r.status === 401) throw new Error('code refused');
  if (r.status === 429) { // the free allowance starts again at 00:00 UTC
    const now = new Date(), minutes = 1440 - now.getUTCHours() * 60 - now.getUTCMinutes();
    throw new Error(`quota used up, back in ${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:00`);
  }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const askService = async (service, png, prompt) =>
  (await fetch(`data:image/jpeg;base64,${(await callService(service, png, { prompt })).image_b64}`)).blob();
/** What the clothes in a picture are. Far more reliable than the small recogniser below. */
const askLabels = async (service, canvas) => callService(service, await canvas.convertToBlob({ type: 'image/jpeg', quality: .9 }), { job: 'read' });

async function askSpace(png, prompt, token) {
  const signal = AbortSignal.timeout(180000);
  const get = async (path, options) => { const r = await fetch(SPACE + path, { ...options, signal, headers: { ...options?.headers, ...(token && { Authorization: `Bearer ${token}` }) } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r; };
  const config = await (await get('/config')).json();
  const call = config.dependencies.find(d => d.api_name === 'generate');
  if (!call) throw new Error('changed');
  const form = new FormData();
  form.append('files', png, 'garment.png');
  const [path] = await (await get('/gradio_api/upload', { method: 'POST', body: form })).json();
  const session_hash = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  await get('/gradio_api/queue/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    fn_index: call.id, session_hash, event_data: null, trigger_id: null,
    data: [prompt, [{ image: { path, meta: { _type: 'gradio.FileData' } }, caption: null }], 'Distilled (16 steps)', 0, true, 1024, 1024, 8, 1, false],
  }) });
  const reader = (await get(`/gradio_api/queue/data?session_hash=${session_hash}`)).body.pipeThrough(new TextDecoderStream()).getReader();
  for (let text = ''; ;) {
    const { done, value } = await reader.read();
    if (done) throw new Error('closed early');
    text += value;
    for (let end; (end = text.indexOf('\n\n')) >= 0; text = text.slice(end + 2)) {
      const line = text.slice(0, end);
      if (!line.startsWith('data:')) continue;
      const message = JSON.parse(line.slice(5));
      if (message.msg === 'estimation' && message.rank > 0) report(`Waiting for the free AI, ${message.rank} ahead of you`);
      if (message.msg === 'process_starts') report('');
      if (message.msg !== 'process_completed') continue;
      reader.cancel().catch(() => {});
      if (!message.success) throw new Error(message.output?.error || message.title || 'failed');
      const file = message.output.data[0];
      return (await fetch(`${SPACE}/gradio_api/file=${file.path}`, { signal })).blob();
    }
  }
}

/** Asks twice, and says plainly what went wrong. */
async function patiently(ask) {
  for (let go = 0; ; go++) {
    try { return await ask(); } catch (e) {
      const text = String(e?.message || e);
      if (text === 'code refused') throw new Error('Your photo service did not accept its code. Connect it again under You, Shop photos.');
      if (/quota|exceeded/i.test(text)) {
        const wait = text.match(/in (\d+):(\d\d):\d\d/);
        throw new Error(`Today's free AI redraw limit is used up. ${wait ? `Try again in about ${+wait[1]} h ${+wait[2]} min.` : 'It resets 24 hours after your first use.'}`);
      }
      if (go) throw new Error('The free AI is busy or offline. Try again in a minute.');
    }
  }
}

/** Pieces side by side on white, small enough to count as one tile of the free allowance. */
async function sheet(images, shown = 1) {
  const s = surface(512, 512, true), cols = Math.ceil(Math.sqrt(images.length)), rows = Math.ceil(images.length / cols), w = 512 / cols, h = 512 / rows;
  for (const [n, image] of images.entries()) {
    const pic = await open(image), tall = pic.height * shown, k = Math.min((w - 16) / pic.width, (h - 16) / tall);
    s.ctx.drawImage(pic, 0, 0, pic.width, tall, (n % cols) * w + (w - pic.width * k) / 2, Math.floor(n / cols) * h + (h - tall * k) / 2, pic.width * k, tall * k);
  }
  return s.canvas.convertToBlob({ type: 'image/jpeg', quality: .93 });
}

const jobs = {
  async dress({ person, pictures, prompt, tucked, service }) {
    const model = await fetch(new URL(`../people/${person}.jpg`, import.meta.url));
    if (!model.ok) throw new Error('Could not load the model. Check your internet and try again.');
    const body = await model.blob(), more = await Promise.all(pictures.map((images, n) => sheet(images, tucked && !n ? .78 : 1))); // a visible hem gets drawn over the waistband
    return patiently(() => callService(service, body, { prompt, shape: 'tall', more }));
  },
  async clean({ image }) {
    const s = draw(await open(image), 1024), pic = await segment(s), { data, width: w, height: h } = pic;
    // Cloth running along a photo edge means part of it is missing.
    const along = (n, at) => { let hit = 0; for (let i = 0; i < n; i++) if (data[at(i) * 4 + 3] > 127) hit++; return hit / n > .04; };
    const cropped = along(w, i => i) || along(w, i => (h - 1) * w + i) || along(h, i => i * w) || along(h, i => i * w + w - 1);
    let { canvas } = trim(pic);
    const flat = pixels({ canvas, ctx: canvas.getContext('2d') });
    const angle = M.tilt(Uint8Array.from({ length: flat.width * flat.height }, (_, i) => flat.data[i * 4 + 3]), flat.width, flat.height);
    if (angle) {
      const side = Math.ceil(Math.hypot(canvas.width, canvas.height)), up = surface(side, side);
      up.ctx.translate(side / 2, side / 2); up.ctx.rotate(angle * Math.PI / 180); up.ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
      ({ canvas } = trim(pixels(up)));
    }
    const N = 1200, k = N * .86 / Math.max(canvas.width, canvas.height), out = surface(N, N, true);
    out.ctx.drawImage(canvas, (N - canvas.width * k) / 2, (N - canvas.height * k) / 2, canvas.width * k, canvas.height * k);
    return { image_b64: await jpeg(out.canvas), cropped };
  },
  async classify({ image }) {
    const picture = await open(image), small = surface(160, 160, true);
    small.ctx.drawImage(picture, 0, 0, 160, 160);
    return { ...await recognise(picture), color: M.colorName(pixels(small)) };
  },
  async read({ image, service }) {
    return M.suggestion(await askLabels(service, draw(await open(image), 640).canvas));
  },
  async cutout({ image, enhance }) {
    const s = draw(await open(image), 900, false), pic = pixels(s);
    let clear = 0;
    for (let i = 3; i < pic.data.length; i += 4) if (pic.data[i] < 10) clear++;
    let cut = pic; // already transparent
    if (clear < .05 * pic.width * pic.height) {
      if (enhance) M.brighten(pic);
      if (!M.cutFromWhite(pic)) cut = await segment(s);
    }
    const { canvas, ctx } = trim(cut), { data, width, height } = pixels({ canvas, ctx });
    return { image_b64: await encode(canvas, 'image/png'), fit: M.measure(Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3] > 127 ? 1 : 0), width, height) };
  },
  async enhance({ image }) {
    const s = draw(await open(image), 1600), pic = pixels(s);
    M.brighten(pic); s.ctx.putImageData(pic, 0, 0);
    return { image_b64: await jpeg(s.canvas) };
  },
  async rotate({ image, degrees }) {
    const s = draw(await open(image), 1600), { width: w, height: h } = s.canvas, out = surface(w, h, true);
    out.ctx.translate(w / 2, h / 2); out.ctx.rotate(degrees * Math.PI / 180); out.ctx.drawImage(s.canvas, -w / 2, -h / 2);
    return { image_b64: await jpeg(out.canvas) };
  },
  async redraw({ image, prompt, category, refining, token, service }) {
    // Redrawing the photo here also drops hidden data such as where it was taken.
    const source = draw(await open(image), 1024), png = await source.canvas.convertToBlob({ type: 'image/png' });
    const made = await patiently(() => service ? askService(service, png, prompt) : askSpace(png, prompt, token));
    const s = draw(await createImageBitmap(made), 1024), pic = pixels(s);
    const cut = !!service && M.cutFromKey(pic);
    if (!cut) M.whitenBackdrop(pic);
    if (!refining) M.matchColors(pic, pixels(source)); // a refinement may change colour on purpose
    s.ctx.putImageData(pic, 0, 0);
    const different_garment = !!category && await (service
      ? askLabels(service, draw(s.canvas, 640).canvas).then(r => M.otherKind(r.category, category))
      : recognise(s.canvas).then(r => M.isDifferent(r.scores, category))).catch(() => false);
    return { image_b64: cut ? await encode(s.canvas, 'image/png') : await jpeg(s.canvas), different_garment };
  },
};

// One job at a time: two models running together can close the page on a phone.
let queue = Promise.resolve();
onmessage = ({ data: { id, job, input } }) => {
  queue = queue.then(async () => {
    report = progress => postMessage({ id, progress });
    try { postMessage({ id, value: await jobs[job](input) }); }
    catch (e) { postMessage({ id, error: e?.message || String(e) }); }
  });
};
