// Redraws a clothing photo as a shop photo, and names the clothes in a photo. Nothing is stored or logged.
// The address is public, so ACCESS_CODE keeps strangers from using up the free daily allowance.
const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const READER = '@cf/google/gemma-4-26b-a4b-it';
const MAX_BYTES = 4_000_000;

const CATEGORIES = ['tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'accessories', 'none'];
const QUESTION = `Look at the main clothing item in this photo and describe it for a wardrobe app. Reply with JSON only:
{"category": one of ${CATEGORIES.join(', ')},
"name": the specific garment in 1 to 3 lowercase words, for example t-shirt, polo shirt, denim shirt, blouse, kurti, tank top, jeans, palazzo pants, leggings, pleated skirt, maxi dress, gown, jumpsuit, saree, lehenga, anarkali suit, blazer, denim jacket, cardigan, sneakers, heels, handbag, dupatta, watch,
"color": its main colour in 1 or 2 lowercase words,
"button_up": true only for a shirt or blouse with a full row of buttons or snaps from the neckline to the hem, false for polo shirts, kurtis, cardigans, jackets and dresses,
"needs_bottom": true only for a kurti, kurta or tunic that is worn over trousers,
"pattern": one of plain, floral, striped, checked, printed, embroidered, graphic,
"occasions": 1 to 3 of casual, office, formal, party, festive, sport}
Kurtis, kurtas, tunics, shirts and sweaters are tops. An embroidered or plain ethnic garment that reaches the calves or ankles is an anarkali suit: a dress, not a kurti. Sarees, lehengas and jumpsuits are dresses. Jackets, coats, blazers and cardigans are outerwear. A folded cloth without sleeves or a neckline is a scarf, dupatta or saree. Use none if there is no clothing item.`;

const word = (value, length) => String(value || '').toLowerCase().replace(/[^a-z0-9 -]/g, '').trim().slice(0, length);
/** Only known fields and values leave here, whatever the model wrote. */
function readLabels(text) {
  const found = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  if (!CATEGORIES.includes(found.category)) throw new Error('unreadable answer');
  const pick = (list, allowed) => (Array.isArray(list) ? list : [list]).map(v => word(v, 20)).filter(v => allowed.includes(v));
  return {
    category: found.category === 'none' ? null : found.category, name: word(found.name, 40), color: word(found.color, 30),
    button_up: found.button_up === true, needs_bottom: found.needs_bottom === true,
    pattern: pick(found.pattern, ['floral', 'striped', 'checked', 'printed', 'embroidered', 'graphic'])[0] || '',
    occasions: pick(found.occasions, ['casual', 'office', 'formal', 'party', 'festive', 'sport']).slice(0, 3),
  };
}

async function read(env, image) {
  const bytes = new Uint8Array(await image.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const reply = await env.AI.run(READER, {
    messages: [{ role: 'user', content: [
      { type: 'image_url', image_url: { url: `data:${image.type === 'image/png' ? 'image/png' : 'image/jpeg'};base64,${btoa(binary)}` } },
      { type: 'text', text: QUESTION },
    ] }],
    max_completion_tokens: 300, temperature: 0, chat_template_kwargs: { enable_thinking: false },
  });
  return { ...readLabels(reply.choices?.[0]?.message?.content ?? reply.response ?? ''), usage: reply.usage };
}

const same = async (a, b) => {
  const hash = text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return crypto.subtle.timingSafeEqual(await hash(a), await hash(b));
};

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const headers = { Vary: 'Origin', 'Cache-Control': 'no-store' };
    if (env.ORIGINS.split(',').includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const answer = (status, body) => Response.json(body, { status, headers });

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Max-Age': '86400' } });
    }
    const code = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!env.ACCESS_CODE || !await same(code, env.ACCESS_CODE)) return answer(401, { error: 'code' });
    if (request.method === 'GET') return answer(200, { ok: true });
    if (request.method !== 'POST') return answer(405, { error: 'method' });
    if (+(request.headers.get('Content-Length') || MAX_BYTES + 1) > MAX_BYTES) return answer(413, { error: 'size' });

    let image, prompt, job, more = [], tall = false;
    try { const form = await request.formData(); image = form.get('image'); prompt = String(form.get('prompt') || '').slice(0, 2000); job = form.get('job'); more = form.getAll('more').filter(f => f instanceof File).slice(0, 3); tall = form.get('shape') === 'tall'; } catch { /* answered below */ }
    if (!(image instanceof File) || (!prompt && job !== 'read')) return answer(400, { error: 'input' });

    const failed = e => {
      const text = String(e?.message || e);
      const limit = /neurons|4006|allocation|limit/i.test(text);
      return answer(limit ? 429 : 502, { error: limit ? 'limit' : 'failed', detail: text.slice(0, 200) });
    };
    if (job === 'read') {
      try { return answer(200, await read(env, image)); } catch (e) { return failed(e); }
    }

    const form = new FormData();
    form.append('prompt', prompt);
    form.append('input_image_0', image, 'garment.png');
    more.forEach((file, i) => form.append(`input_image_${i + 1}`, file, 'garment.png'));
    // Both are about one megapixel, the least that is charged for.
    form.append('width', tall ? '832' : '1024');
    form.append('height', tall ? '1216' : '1024');
    const packed = new Response(form);
    try {
      const made = await env.AI.run(MODEL, { multipart: { body: packed.body, contentType: packed.headers.get('Content-Type') } });
      return answer(200, { image_b64: made.image });
    } catch (e) { return failed(e); }
  },
};
