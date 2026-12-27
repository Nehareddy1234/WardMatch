// Redraws a clothing photo as a shop photo. Nothing is stored or logged.
// The address is public, so ACCESS_CODE keeps strangers from using up the free daily allowance.
const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const MAX_BYTES = 4_000_000;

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

    let image, prompt;
    try { const form = await request.formData(); image = form.get('image'); prompt = String(form.get('prompt') || '').slice(0, 2000); } catch { /* answered below */ }
    if (!(image instanceof File) || !prompt) return answer(400, { error: 'input' });

    const form = new FormData();
    form.append('prompt', prompt);
    form.append('input_image_0', image, 'garment.png');
    form.append('width', '1024');
    form.append('height', '1024');
    const packed = new Response(form);
    try {
      const made = await env.AI.run(MODEL, { multipart: { body: packed.body, contentType: packed.headers.get('Content-Type') } });
      return answer(200, { image_b64: made.image });
    } catch (e) {
      const text = String(e?.message || e);
      const limit = /neurons|4006|allocation|limit/i.test(text);
      return answer(limit ? 429 : 502, { error: limit ? 'limit' : 'failed', detail: text.slice(0, 200) });
    }
  },
};
