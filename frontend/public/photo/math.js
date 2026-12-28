// Picture maths for the in-browser photo tools. No browser APIs here, so tests can load it in Node.
// It mirrors backend/garment_cutout.py, photo_enhance.py, product_photo.py and clothing_classifier.py.
// A picture is { data: RGBA bytes, width, height }; a mask is one byte or float per pixel.

/** Separable box minimum: shrinks a 0/1 mask by r pixels. */
export function erode(mask, w, h, r) {
  const pass = (src, count, len, step, stride) => {
    const out = new Uint8Array(src.length);
    for (let c = 0; c < count; c++) {
      let run = r; // outside the picture does not eat into the mask
      const at = i => c * stride + i * step;
      const back = new Int32Array(len);
      for (let i = 0; i < len; i++) { run = src[at(i)] ? run + 1 : 0; back[i] = run; }
      run = r;
      for (let i = len - 1; i >= 0; i--) { run = src[at(i)] ? run + 1 : 0; out[at(i)] = run > r && back[i] > r ? 1 : 0; }
    }
    return out;
  };
  return pass(pass(mask, h, w, 1, w), w, h, w, 1);
}
const invert = m => m.map(v => v ? 0 : 1);
export const dilate = (m, w, h, r) => invert(erode(invert(m), w, h, r));

/** Close to a Gaussian: three box blurs. */
export function blur(src, w, h, sigma) {
  const r = Math.max(1, Math.round(sigma * .95));
  const line = (a, b, count, len, step, stride) => {
    for (let c = 0; c < count; c++) {
      const o = c * stride; let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[o + Math.min(len - 1, Math.max(0, i)) * step];
      for (let i = 0; i < len; i++) {
        b[o + i * step] = sum / (2 * r + 1);
        sum += a[o + Math.min(len - 1, i + r + 1) * step] - a[o + Math.max(0, i - r) * step];
      }
    }
  };
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  for (let n = 0; n < 3; n++) { line(a, b, h, w, 1, w); line(b, a, w, h, w, 1); }
  return a;
}

/** Pixels where test(i) holds and that connect to the picture's border through others like them. */
export function fromBorder(w, h, test) {
  const seen = new Uint8Array(w * h), stack = [];
  const push = i => { if (!seen[i] && test(i)) { seen[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  return seen;
}

/** Like fromBorder, but does not squeeze through gaps narrower than about twice r. */
function flood(w, h, test, r) {
  const open = Uint8Array.from({ length: w * h }, (_, i) => test(i) ? 1 : 0), core = erode(open, w, h, r);
  const reached = dilate(fromBorder(w, h, i => core[i]), w, h, r + 1);
  return reached.map((v, i) => v & open[i]);
}

/** Drops specks, keeps every sizeable piece: a pair of shoes is two. */
export function keepParts(alpha, w, h) {
  const label = new Int32Array(w * h), sizes = [0], stack = [];
  for (let s = 0; s < alpha.length; s++) {
    if (label[s] || alpha[s] <= 40) continue;
    const id = sizes.length; let size = 0;
    label[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w; size++;
      for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy + dx;
        if (j < 0 || j >= alpha.length || (dx < 0 && !x) || (dx > 0 && x === w - 1) || label[j] || alpha[j] <= 40) continue;
        label[j] = id; stack.push(j);
      }
    }
    sizes.push(size);
  }
  const least = .15 * sizes.reduce((a, b) => Math.max(a, b), 0);
  return alpha.map((a, i) => label[i] && sizes[label[i]] >= least ? a : 0);
}

/** Removes hairlines such as floor-tile joints stuck to the garment; straps are wider and stay. */
export function dropThreads(alpha, w, h) {
  const thick = dilate(erode(Uint8Array.from(alpha, a => a > 127 ? 1 : 0), w, h, 3), w, h, 6);
  return alpha.map((a, i) => thick[i] ? a : 0);
}

/** Degrees to turn the picture (clockwise) so the garment hangs upright; 0 unless clearly tilted. */
export function tilt(alpha, w, h, limit = 35) {
  const k = Math.min(1, 160 / Math.max(w, h)), sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
  const small = Uint8Array.from({ length: sw * sh }, (_, i) => alpha[Math.min(h - 1, Math.floor((Math.floor(i / sw) + .5) / k)) * w + Math.min(w - 1, Math.floor((i % sw + .5) / k))] > 127 ? 1 : 0);
  const side = Math.ceil(Math.hypot(sw, sh)) + 2, mid = side / 2, turned = new Int8Array(side * side);
  // How well the garment mirrors onto itself. Parts whose mirror image is outside the photo are not compared.
  const score = degrees => {
    const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180), centers = [], filled = [];
    let total = 0;
    for (let y = 0; y < side; y++) {
      let a = -1, b = -1;
      for (let x = 0; x < side; x++) {
        const dx = x - mid, dy = y - mid, u = Math.floor(c * dx + s * dy + sw / 2), v = Math.floor(-s * dx + c * dy + sh / 2);
        const value = u < 0 || v < 0 || u >= sw || v >= sh ? -1 : small[v * sw + u];
        turned[y * side + x] = value;
        if (value === 1) { total++; if (a < 0) a = x; b = x; }
      }
      if (a >= 0) { filled.push(y); centers.push((a + b) / 2); }
    }
    if (!total) return 0;
    const n = filled.length, center = Math.round(2 * quantile(centers.slice(Math.floor(n * .2), Math.ceil(n * .85) + 1), .5));
    let best = 0;
    for (let twice = center - 16; twice <= center + 16; twice += 2) {
      let both = 0, either = 0, seen = 0;
      for (const y of filled) for (let x = 0; x < side; x++) {
        const p = turned[y * side + x], q = twice - x >= 0 && twice - x < side ? turned[y * side + twice - x] : -1;
        if (p < 0 || q < 0) continue;
        seen += p; both += p & q; either += p | q;
      }
      if (seen >= .8 * total && both / either > best) best = both / either;
    }
    return best;
  };
  const level = score(0);
  let rough = 0, top = level;
  for (let a = -limit; a <= limit; a += 5) { const v = score(a); if (v > top) { top = v; rough = a; } }
  let angle = rough;
  for (let a = rough - 4; a <= rough + 4; a++) { const v = score(a); if (v > top) { top = v; angle = a; } }
  return top - level < .04 ? 0 : angle;
}

/** Smallest box around everything visible, or null when there is nothing. */
export function bounds(alpha, w, h) {
  let l = w, t = h, r = -1, b = -1, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha[y * w + x] > 40) {
    n++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
  }
  return n < .01 * w * h ? null : { left: l, top: t, width: r - l + 1, height: b - t + 1 };
}

const quantile = (values, q) => {
  if (!values.length) return 0;
  const s = Float64Array.from(values).sort(), p = (s.length - 1) * q, i = Math.floor(p);
  return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (p - i);
};

/** Proportions as fractions of the trimmed picture's width, used to place it on the mannequin. */
export function measure(mask, w, h) {
  const centers = [];
  for (let y = Math.floor(h * .2); y <= Math.min(h - 1, Math.floor(h * .85)); y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) centers.push((a + b) / 2);
  }
  const axis = Math.min(w - 1, Math.max(0, Math.round(centers.length ? quantile(centers, .5) : w / 2)));
  const run = y => {
    if (!mask[y * w + axis]) return 0;
    let a = axis, b = axis;
    while (a > 0 && mask[y * w + a - 1]) a--;
    while (b < w - 1 && mask[y * w + b + 1]) b++;
    return b - a + 1;
  };
  const width = (from, to, q) => {
    const found = [];
    for (let y = Math.floor(h * from); y < Math.max(Math.floor(h * from) + 1, Math.floor(h * to)); y++) { const n = run(y); if (n) found.push(n); }
    return found.length ? quantile(found, q) / w : 1;
  };
  let a = -1, b = -1;
  for (let x = 0; x < w; x++) for (let y = Math.floor(h * .02); y < Math.max(Math.floor(h * .02) + 1, Math.floor(h * .08)); y++)
    if (mask[y * w + x]) { if (a < 0) a = x; b = x; break; }
  return { ratio: w / h, axis: axis / w, body: width(.35, .8, .25), bodice: width(.15, .5, .1),
    waist: a >= 0 ? (b - a + 1) / w : 1, waist_axis: a >= 0 ? (a + b) / 2 / w : .5 };
}

/** Colours for soft edge pixels, borrowed from the solid cloth beside them. */
function borrowEdges(data, w, h, solid, replace, sigma) {
  const weight = blur(solid, w, h, sigma);
  for (let c = 0; c < 3; c++) {
    const sum = blur(Float32Array.from(solid, (s, i) => s ? data[i * 4 + c] : 0), w, h, sigma);
    for (let i = 0; i < solid.length; i++) if (replace(i) && weight[i] > .01) data[i * 4 + c] = sum[i] / weight[i];
  }
}

/** Groups of touching pixels, as lists of positions. */
function groups(mask, w, h) {
  const seen = new Uint8Array(mask.length), found = [];
  for (let s = 0; s < mask.length; s++) if (mask[s] && !seen[s]) {
    const list = [s]; seen[s] = 1;
    for (let n = 0; n < list.length; n++) {
      const i = list[n], x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < mask.length && mask[j] && !seen[j]) { seen[j] = 1; list.push(j); }
    }
    found.push(list);
  }
  return found.sort((a, b) => b.length - a.length);
}

/**
 * Finds what is not clothing in the model's mask: things behind the garment the model was unsure of, and the hanger.
 * Returns the mask without them, and where a hanger's bar crosses the cloth. Only drops what looks unlike the garment.
 */
export function dropClutter(pic, mask) {
  const { data, width: W, height: H } = pic, k = Math.min(1, 320 / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k)), n = w * h;
  // Work on a small copy: quick, and fine patterns blend into the cloth's overall colour.
  const seen = new Float32Array(n), sure = new Float32Array(n), rgb = [0, 1, 2].map(() => new Float32Array(n));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, j = Math.min(h - 1, Math.floor(y * k)) * w + Math.min(w - 1, Math.floor(x * k));
    seen[j]++; sure[j] += mask[i];
    for (let c = 0; c < 3; c++) rgb[c][j] += data[i * 4 + c];
  }
  const lab = Array.from({ length: n }, (_, j) => { sure[j] /= seen[j] || 1; return toLab(...rgb.map(c => Math.round(c[j] / (seen[j] || 1)))); });
  const none = { mask, bar: null }, on = Uint8Array.from(sure, v => v > .35 ? 1 : 0), firm = Uint8Array.from(sure, v => v > .9 ? 1 : 0);
  const body = groups(erode(firm, w, h, 3), w, h)[0];
  if (!body || body.length < .02 * n) return none;
  let left = w, right = 0, top = h, bottom = 0;
  for (const j of body) { const x = j % w, y = Math.floor(j / w); left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const wide = right - left + 1;

  // The garment's own colours: every one covering at least a hundredth of it.
  const key = ([l, a, b]) => `${Math.round(l / 12)},${Math.round(a / 10)},${Math.round(b / 10)}`, count = new Map();
  for (const j of body) count.set(key(lab[j]), (count.get(key(lab[j])) || 0) + 1);
  const own = [...count].filter(([, c]) => c >= .01 * body.length).map(([name]) => name.split(',').map((v, i) => v * (i ? 10 : 12)));
  const far = (p, q) => Math.hypot((p[0] - q[0]) * .7, p[1] - q[1], p[2] - q[2]);
  const foreign = Uint8Array.from(lab, p => own.every(q => far(p, q) > 17) ? 1 : 0);

  const drop = new Uint8Array(n);
  // Unsure over more than an edge's width, and not in the garment's colours.
  const unsure = Uint8Array.from(on, (v, j) => v && sure[j] < .9 ? 1 : 0), broad = dilate(erode(unsure, w, h, 2), w, h, 4);
  for (let j = 0; j < n; j++) if (unsure[j] && broad[j] && foreign[j]) drop[j] = 1;

  // Something else hanging beside the garment's shoulders. A set's top half sits above the middle, so it stays.
  const reach = Math.max(3, Math.round(wide * .03));
  for (const list of groups(erode(Uint8Array.from(on, (v, j) => v && foreign[j] && !drop[j] ? 1 : 0), w, h, reach), w, h)) {
    const x = list.reduce((sum, j) => sum + j % w, 0) / list.length, y = list.reduce((sum, j) => sum + Math.floor(j / w), 0) / list.length;
    if (y > top + (bottom - top) * .12 || Math.abs(x - (left + right) / 2) < wide * .25 || list.length > .35 * body.length) continue;
    const part = new Uint8Array(n);
    for (const j of list) part[j] = 1;
    const whole = dilate(part, w, h, reach + 3);
    for (let j = 0; j < n; j++) if (whole[j] && on[j] && foreign[j]) drop[j] = 1;
  }

  // A hanger: a narrow hook rising above the middle of the garment, and whatever of its colour joins it.
  const r = Math.max(2, Math.round(wide * .035)), thick = dilate(erode(on, w, h, r), w, h, r + 1);
  const thin = Uint8Array.from(on, (v, j) => v && !thick[j] && !drop[j] && j % w > left + wide * .25 && j % w < right - wide * .25 && Math.floor(j / w) < top + (bottom - top) * .2 ? 1 : 0);
  let steel = null;
  for (const list of groups(thin, w, h)) {
    if (list.length < 8) break;
    const ys = list.map(j => Math.floor(j / w)), up = Math.min(...ys), tall = Math.max(...ys) - up + 1;
    const hook = list.filter(j => Math.floor(j / w) < up + tall * .4).map(j => j % w), span = Math.max(...hook) - Math.min(...hook) + 1;
    // Straps rise beside the middle, a hook from it.
    if (Math.abs((Math.max(...hook) + Math.min(...hook)) / 2 - (left + right) / 2) > wide * .12) continue;
    if (tall < wide * .06 || span > wide * .18 || up >= top) continue;
    const mostly = list.filter(j => foreign[j]).length > .5 * list.length;
    if (!mostly && (span > wide * .12 || tall < wide * .1)) continue;
    for (const j of list) drop[j] = 1;
    if (mostly) steel = [0, 1, 2].map(c => quantile(list.filter(j => foreign[j]).map(j => lab[j][c]), .5));
    break;
  }
  let bar = null;
  if (steel) {
    const alike = Uint8Array.from(lab, (p, j) => on[j] && foreign[j] && far(p, steel) < 28 && Math.floor(j / w) < top + (bottom - top) * .35 ? 1 : 0);
    const below = body.filter(j => far(lab[j], steel) < 22 && Math.floor(j / w) >= top + (bottom - top) * .35).length;
    if (below < .003 * body.length) {
      // Its arms at the edge go; the bar across the inside of the neck is painted over.
      const outside = dilate(Uint8Array.from(on, (v, j) => !v || drop[j] ? 1 : 0), w, h, 2);
      for (const list of groups(alike, w, h)) {
        if (list.length > .05 * body.length) continue;
        if (list.filter(j => outside[j]).length > .3 * list.length || list.some(j => Math.floor(j / w) < top)) for (const j of list) drop[j] = 1;
        else { bar ||= new Uint8Array(n); for (const j of list) bar[j] = 1; }
      }
    }
  }
  if (!drop.some(Boolean) && !bar) return none;
  // Slivers left between what was dropped and the garment.
  const beside = dilate(drop, w, h, 2);
  for (const list of groups(Uint8Array.from(on, (v, j) => v && foreign[j] && !drop[j] && Math.floor(j / w) < top + (bottom - top) * .12 ? 1 : 0), w, h))
    if (list.length < .05 * body.length && list.some(j => beside[j]) && list.some(j => Math.floor(j / w) < top)) for (const j of list) drop[j] = 1;
  // The soft rim of what was dropped goes too, up to the garment's own colours.
  const near = dilate(drop, w, h, 3);
  for (let j = 0; j < n; j++) if (near[j] && (foreign[j] || sure[j] < .6)) drop[j] = 1;
  const big = m => { const soft = blur(m, w, h, .7); return Float32Array.from({ length: W * H }, (_, i) => {
    const x = Math.min(w - 1, Math.max(0, (i % W + .5) * k - .5)), y = Math.min(h - 1, Math.max(0, (Math.floor(i / W) + .5) * k - .5)), a = Math.floor(x), b = Math.floor(y), c = Math.min(w - 1, a + 1), d = Math.min(h - 1, b + 1), u = x - a, v = y - b;
    return (soft[b * w + a] * (1 - u) + soft[b * w + c] * u) * (1 - v) + (soft[d * w + a] * (1 - u) + soft[d * w + c] * u) * v;
  }); };
  const gone = big(drop);
  return { mask: Float32Array.from(mask, (m, i) => m * Math.min(1, Math.max(0, 1.5 - 2.5 * gone[i]))), bar: bar && big(dilate(bar, w, h, 1)) };
}

/** Uses the model's mask (0..1). Changes the picture in place. */
export function applyMask(pic, mask) {
  const { data, width: w, height: h } = pic;
  const tidy = dropClutter(pic, mask);
  // Buttons, dots and beads the model took for background: tiny holes with cloth all around.
  mask = Float32Array.from(tidy.mask);
  for (const hole of groups(Uint8Array.from(mask, m => m > .9 ? 0 : 1), w, h)) if (hole.length < .0006 * w * h) for (const i of hole) mask[i] = 1;
  if (tidy.bar) borrowEdges(data, w, h, Uint8Array.from(mask, (m, i) => m > .9 && tidy.bar[i] < .02 ? 1 : 0), i => tidy.bar[i] > .15, Math.max(3, w * .012));
  const alpha = Float32Array.from(mask, m => Math.min(1, Math.max(0, (m - .1) / .8)));
  borrowEdges(data, w, h, Uint8Array.from(alpha, a => a > .98 ? 1 : 0), i => alpha[i] < .98, 3);
  const kept = keepParts(dropThreads(Uint8Array.from(alpha, a => Math.round(a * 255)), w, h), w, h);
  for (let i = 0; i < kept.length; i++) data[i * 4 + 3] = kept[i];
  return pic;
}

/** Fast cutout for a picture already on white. False when white or pale cloth makes the edge a guess. */
export function cutFromWhite(pic) {
  const { data, width: w, height: h } = pic, n = w * h;
  const low = i => Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const chroma = i => Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) - low(i);
  let edge = 0, white = 0;
  for (let i = 0; i < n; i++) { const x = i % w; if (i < 3 * w || i >= n - 3 * w || x < 3 || x >= w - 3) { edge++; if (low(i) > 245) white++; } }
  if (white / edge < .98) return false;
  // Soft shadows count as background, unless that eats into pale cloth or white embroidery.
  const area = m => m.reduce((sum, v) => sum + v, 0);
  const strict = flood(w, h, i => low(i) > 250 && chroma(i) < 6, 3), loose = flood(w, h, i => low(i) > 246 || (low(i) > 190 && chroma(i) < 9), 3);
  const back = area(loose) - area(strict) < .06 * (n - area(strict)) ? loose : strict;
  const cloth = dilate(erode(invert(back), w, h, 1), w, h, 1);
  const inside = erode(cloth, w, h, 2), deep = erode(cloth, w, h, 7);
  let rim = 0, clear = 0;
  for (let i = 0; i < n; i++) if (inside[i] && !deep[i]) { rim++; if (low(i) < 190 || chroma(i) > 14) clear++; }
  if (rim < 200 || clear / rim < .85) return false;
  const alpha = blur(erode(cloth, w, h, 1), w, h, .8);
  borrowEdges(data, w, h, inside, i => !inside[i], 2);
  const kept = keepParts(Uint8Array.from(alpha, a => Math.round(a * 255)), w, h);
  for (let i = 0; i < n; i++) data[i * 4 + 3] = kept[i];
  return true;
}

/** AI pictures often come back on off-white, which shows as a box in the closet. */
/**
 * Cuts out a garment drawn on a bright green or magenta backdrop, which even white clothes stand out from.
 * Backdrop only counts where it reaches the border or is a sizeable gap, so green leaves in a print stay.
 */
export function cutFromKey(pic) {
  const { data, width: w, height: h } = pic, n = w * h;
  const green = i => (data[i * 4 + 1] - Math.max(data[i * 4], data[i * 4 + 2])) / Math.max(40, data[i * 4 + 1]);
  const magenta = i => (Math.min(data[i * 4], data[i * 4 + 2]) - data[i * 4 + 1]) / Math.max(40, data[i * 4], data[i * 4 + 2]);
  const edge = [];
  for (let i = 0; i < n; i++) { const x = i % w; if (i < 4 * w || i >= n - 4 * w || x < 4 || x >= w - 4) edge.push(i); }
  const isGreen = quantile(edge.map(green), .5) > .5, key = isGreen ? green : magenta;
  const full = quantile(edge.map(key), .5);
  if (full < .5 || quantile(edge.map(key), .03) < .6 * full) return false;
  const back = fromBorder(w, h, i => key(i) > .55 * full);
  // Gaps such as the one between an arm and the body are enclosed, but large and purely backdrop.
  const gaps = Uint8Array.from({ length: n }, (_, i) => !back[i] && key(i) > .85 * full ? 255 : 0);
  const large = dilate(erode(Uint8Array.from(gaps, v => v ? 1 : 0), w, h, 3), w, h, 4);
  for (let i = 0; i < n; i++) if (gaps[i] && large[i]) back[i] = 1;
  const near = dilate(back, w, h, 3);
  const alpha = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4, k = near[i] ? key(i) / full : 0;
    alpha[i] = back[i] && k > .8 ? 0 : near[i] ? Math.round(255 * Math.min(1, Math.max(0, (.8 - k) / .65))) : 255;
    if (!near[i]) continue;
    // Take the backdrop's colour out of the edge.
    if (isGreen) data[p + 1] = Math.min(data[p + 1], Math.max(data[p], data[p + 2]));
    else { const spill = Math.max(0, Math.min(data[p], data[p + 2]) - data[p + 1]); data[p] -= spill; data[p + 2] -= spill; }
  }
  const kept = keepParts(alpha, w, h), share = kept.reduce((sum, a) => sum + (a > 127), 0) / n;
  if (share < .02 || share > .95) return false;
  borrowEdges(data, w, h, Uint8Array.from(kept, a => a > 250 ? 1 : 0), i => kept[i] > 0 && kept[i] <= 250, 2);
  for (let i = 0; i < n; i++) { data[i * 4 + 3] = kept[i]; if (!kept[i]) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255; }
  return true;
}

export function whitenBackdrop({ data, width: w, height: h }) {
  const edge = [[], [], []];
  for (let i = 0; i < w * h; i++) { const x = i % w; if (i < 8 * w || i >= (h - 8) * w || x < 8 || x >= w - 8) for (let c = 0; c < 3; c++) edge[c].push(data[i * 4 + c]); }
  const tone = edge.map(e => quantile(e, .2)), least = Math.min(...tone);
  if (least < 215 || least >= 254) return;
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) data[i] = Math.min(255, data[i] * 255 / tone[i % 4] + .5);
}

const linear = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const f = t => t > .008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116, g = t => t > .206893 ? t ** 3 : (t - 16 / 116) / 7.787;
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => linear(i));
function toLab(r, gr, b) {
  r = LINEAR[r]; gr = LINEAR[gr]; b = LINEAR[b];
  const x = f((.412453 * r + .35758 * gr + .180423 * b) / .950456), y = f(.212671 * r + .71516 * gr + .072169 * b), z = f((.019334 * r + .119193 * gr + .950227 * b) / 1.088754);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function toRgb(L, a, b) {
  const y = (L + 16) / 116, X = g(y + a / 500) * .950456, Y = g(y), Z = g(y - b / 200) * 1.088754;
  return [3.240479 * X - 1.53715 * Y - .498535 * Z, -.969256 * X + 1.875991 * Y + .041556 * Z, .055648 * X - .204043 * Y + 1.057311 * Z]
    .map(v => 255 * (v <= .0031308 ? 12.92 * Math.max(0, v) : 1.055 * v ** (1 / 2.4) - .055));
}
const garment = ({ data, width: w, height: h }) => invert(fromBorder(w, h, i => Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 236));
function middleColor({ data, width: w, height: h }, cloth) {
  const inside = erode(cloth, w, h, 3), found = [[], [], []];
  for (let i = 0; i < inside.length; i += 3) if (inside[i]) toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]).forEach((v, c) => found[c].push(v));
  return found[0].length < 170 ? null : found.map(v => quantile(v, .5));
}

/** Pulls the AI picture's colour back towards the real piece, by a bounded amount. */
export function matchColors(result, source) {
  const cloth = garment(result), piece = garment(source);
  // A photo still showing its room has no backdrop to tell the piece apart from.
  if (piece.reduce((n, v) => n + v, 0) > .95 * piece.length) return;
  const now = middleColor(result, cloth), real = middleColor(source, piece);
  if (!now || !real) return;
  const shift = real.map((v, c) => Math.max(c ? -14 : -8, Math.min(c ? 14 : 8, v - now[c])));
  const { data, width: w, height: h } = result, weight = blur(cloth, w, h, 1.5);
  for (let i = 0; i < cloth.length; i++) if (cloth[i]) {
    const lab = toLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    toRgb(...lab.map((v, c) => v + shift[c] * weight[i])).forEach((v, c) => { data[i * 4 + c] = v; });
  }
}

/** Lifts a dim photo of a piece on white; colours keep their balance. */
export function brighten(pic) {
  const { data } = pic, cloth = garment(pic), light = [];
  for (let i = 0; i < cloth.length; i += 5) if (cloth[i]) light.push(Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]));
  if (light.length < 100) return;
  const gain = Math.min(1.25, Math.max(1, 225 / Math.max(1, quantile(light, .95))));
  // A dark piece is meant to be dark: lift it only a little.
  const lift = 1 + (gain - 1) * Math.min(1, quantile(light, .5) / 130);
  for (let i = 0; i < cloth.length; i++) if (cloth[i]) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(255, data[i * 4 + c] * lift);
}

/** Names the main colour. Expects a small picture on white. */
export function colorName({ data }) {
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (Math.min(data[i], data[i + 1], data[i + 2]) >= 242) continue;
    const key = (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(i);
  }
  if (!bins.size) return 'white';
  const top = [...bins.values()].reduce((a, b) => b.length > a.length ? b : a);
  const [r, gr, b] = [0, 1, 2].map(c => quantile(top.map(i => data[i + c]), .5) / 255);
  const v = Math.max(r, gr, b), d = v - Math.min(r, gr, b), s = v ? d / v : 0;
  const hue = !d ? 0 : 60 * (v === r ? ((gr - b) / d + 6) % 6 : v === gr ? (b - r) / d + 2 : (r - gr) / d + 4);
  if (v < .18) return 'black';
  if (s < .07) return v > .88 ? 'white' : 'gray';
  if (hue >= 25 && hue < 65 && s < .3 && v > .75) return 'cream';
  if (hue < 15 || hue >= 335) return v > .7 && s < .55 ? 'pink' : 'red';
  if (hue >= 32 && hue < 60 && s > .5 && v > .45 && v < .8) return 'mustard';
  if (hue < 45) return v < .65 ? 'brown' : 'orange';
  if (hue < 70) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 195) return 'teal';
  if (hue < 255) return v < .5 ? 'navy blue' : s < .35 ? 'light blue' : 'blue';
  return hue < 315 ? 'purple' : 'pink';
}

/** Turns label scores into the app's suggestion. labels: [category, name][] */
export function rank(scores, labels) {
  const categories = [...new Set(labels.map(l => l[0]))];
  const best = c => labels.reduce((m, l, i) => l[0] === c && (m < 0 || scores[i] > scores[m]) ? i : m, -1);
  const peak = categories.map(c => scores[best(c)]), max = Math.max(...peak);
  const e = peak.map(v => Math.exp(v - max)), sum = e.reduce((a, b) => a + b, 0), p = e.map(v => v / sum);
  const order = categories.map((_, i) => i).sort((a, b) => p[b] - p[a]);
  const top = categories[order[0]], known = top !== 'unknown';
  return {
    category: known ? top : null, tags: known ? [labels[best(top)][1]] : [], needs_bottom: top === 'tops' || top === 'outerwear',
    confidence: p[order[0]], needs_review: !known || p[order[0]] < .45 || p[order[0]] - p[order[1]] < .15,
    guesses: Object.fromEntries(categories.filter(c => c !== 'unknown').map(c => [c, labels[best(c)][1]])),
    scores: Object.fromEntries(categories.map((c, i) => [c, p[i]])),
  };
}
const family = c => ['tops', 'dresses', 'outerwear'].includes(c) ? 'upper' : c;
/** The photo service's answer as the app's suggestion. */
export function suggestion({ category, name, color, button_up, needs_bottom, pattern, occasions = [] }) {
  const tags = [name, button_up && !/button.?up/.test(name) && 'button-up', !name.includes(pattern) && pattern, ...occasions].filter(Boolean);
  return { category: category || null, tags, color, needs_bottom: category === 'tops' || needs_bottom, confidence: category ? 1 : 0, needs_review: !category,
    guesses: category ? { [category]: name } : {}, read: true };
}
/** Whether clothes read from an AI picture are another kind. Folded scarves and bags are too easily misread to judge. */
export const otherKind = (found, expected) => !!found && found !== 'accessories' && expected !== 'accessories' && family(found) !== family(expected);
/** True when an AI picture clearly shows another kind of garment. */
export function isDifferent(scores, expected) {
  let same = 0, other = 0;
  for (const [c, p] of Object.entries(scores)) if (family(c) === family(expected)) same += p; else if (c !== 'unknown') other = Math.max(other, p);
  return other > .4 && same < .3;
}
