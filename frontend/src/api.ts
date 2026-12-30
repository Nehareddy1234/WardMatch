import { asWorn, isButtonUp } from './outfit-rules';
import { matchOutfit, listPieces, localAdvice, improveOutfit, MatchOptions } from './local-stylist';
import { wearCounts } from './wear';
import type { Fit } from './mannequin-fit';
export type { OutfitTip, Weather, MatchOptions } from './local-stylist';
import { Platform } from 'react-native';
import { devicePhotos, keepLook, keptLook, serviceless } from './device-photos';
import { dressPlan, lookPrompt, packshotPrompt, refinePrompt, type PhotoService } from './photo-prompts';
import * as FileSystem from 'expo-file-system/legacy';
import { storage } from './utils/storage';
import { localDb, saveImage, WardrobeItem, Outfit, ChatMessage, ColorAnalysis } from './utils/local-db';

export type { WardrobeItem, Outfit, ChatMessage, ColorAnalysis };

export type ClothingSuggestion = { category: string | null; color: string; tags: string[]; needs_bottom: boolean; confidence: number; needs_review: boolean; guesses?: Record<string, string>; read?: boolean };

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:8000';

export interface AISettings {
  provider: 'anthropic' | 'openai' | 'google';
  model: string;
}

export interface TrendTheme {
  name: string;
  description: string;
}

export interface TrendColor {
  name: string;
  hex: string;
}

export interface TrendBrief {
  season?: string;
  headline: string;
  themes: TrendTheme[];
  colors: TrendColor[];
  silhouettes: string[];
  styling_notes: string[];
  source: 'rss+ai' | 'rss' | 'ai' | 'local';
  sources?: string[];
  generated_at?: string;
  from_cache?: boolean;
}

const SECURE_KEY = 'wardmatch_api_key';
const SETTINGS_KEY = 'wardmatch_settings';
const CHAT_SESSION_KEY = 'wardmatch_chat_session';

async function extractError(res: Response): Promise<Error> {
  const text = await res.text();
  try {
    const data = JSON.parse(text);
    if (data && typeof data.detail === 'string') return new Error(data.detail);
  } catch {
    // not JSON
  }
  return new Error(text || `Request failed (${res.status})`);
}

async function timedFetch(url: string, options: RequestInit, milliseconds = 300000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try { return await fetch(url, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

/**
 * Photo work goes to the Python service when it is there, otherwise to the tools built into the web app.
 * `onDevice` is used when the service cannot be reached.
 */
async function photoService<T>(path: string, body: object, onDevice: (() => Promise<T>) | null | false, unreachable: string): Promise<T> {
  if (serviceless && onDevice) return onDevice();
  let response: Response;
  try {
    response = await timedFetch(`${BASE}/api/photos/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (e: any) {
    // A timeout means the service is there but slow; only a missing service is replaced.
    if (onDevice && e?.name !== 'AbortError') return onDevice();
    throw new Error(unreachable);
  }
  if (!response.ok) throw await extractError(response);
  return response.json();
}
const NO_SERVICE = 'Cannot reach the local photo service. Start the Python backend.';

async function callAI<T>(path: string, body: any): Promise<T> {
  const key = await storage.secureGet(SECURE_KEY, null);
  if (!key) throw new Error('This optional AI feature needs a key. Your wardrobe and local outfit builder work without one.');
  let res: Response;
  try {
    res = await timedFetch(`${BASE}/api${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, api_key: key }),
    });
  } catch {
    throw new Error('Cannot reach the AI backend. Is the server running?');
  }
  if (!res.ok) throw await extractError(res);
  return await res.json();
}

// Convert a locally stored wardrobe item into the payload shape the backend
// expects (image_b64 instead of a local image_path).
async function itemToPayload(it: WardrobeItem) {
  let image_b64 = '';
  try {
    if (it.image_path.startsWith('data:')) {
      image_b64 = it.image_path.split(',')[1] || '';
    } else if (Platform.OS === 'web') {
      const res = await fetch(it.image_path);
      const blob = await res.blob();
      image_b64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(((reader.result as string) || '').split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } else {
      image_b64 = await FileSystem.readAsStringAsync(it.image_path, {
        encoding: FileSystem.EncodingType.Base64,
      });
    }
  } catch {
    throw new Error('A wardrobe photo could not be read. Replace the photo before using AI.');
  }
  return {
    id: it.id,
    category: it.category,
    color: it.color,
    tags: it.tags,
    needs_bottom: it.needs_bottom,
    image_b64,
  };
}

async function hydrateOutfit(o: Outfit): Promise<Outfit> {
  const found = await Promise.all(o.item_ids.map(id => localDb.getItem(id)));
  return { ...o, items: found.filter((i): i is WardrobeItem => !!i) };
}

// Two views asking for the same piece share one request.
const cutting = new Map<string, Promise<{ uri: string; fit: Fit }>>();

async function storeCutout(item: WardrobeItem, image_b64: string, enhance: boolean, ironed: boolean): Promise<{ uri: string; fit: Fit }> {
  const made = await photoService<{ image_b64: string; fit: Fit }>('cutout', { image_b64, enhance }, devicePhotos && (() => devicePhotos!('cutout', { image: image_b64, enhance })), NO_SERVICE);
  const uri = await saveImage(made.image_b64, 'cutout');
  const fit = { ...made.fit, ironed };
  // The photo may have been replaced while this was running.
  if ((await localDb.getItem(item.id))?.image_path === item.image_path) await localDb.updateWardrobe(item.id, { cutout_path: uri, cutout_fit: fit });
  return { uri, fit };
}

const SERVICE = 'photo_service';
/** Reads the connect link of photo-service/. Only Cloudflare addresses, so a link cannot send photos elsewhere. */
export const readServiceLink = (text: string): PhotoService | null => {
  try {
    const { url, code } = JSON.parse(atob(text.split('photos=')[1].trim().replace(/-/g, '+').replace(/_/g, '/')));
    return /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url) && /^[\w-]{20,}$/.test(code) ? { url, code } : null;
  } catch { return null; }
};
const ownService = async (): Promise<PhotoService | undefined> => JSON.parse(await storage.getItem(SERVICE, null) || 'null') || undefined;
const HF_KEY = 'hf_token', RETRY_AT = 'shop_photo_retry_at', WAITING = 'shop_photo_waiting', KEEP_REAL = 'shop_photo_keep_real';
const readList = async (key: string): Promise<string[]> => JSON.parse(await storage.getItem(key, null) || '[]');
const editList = async (key: string, id: string, on: boolean) => {
  const list = (await readList(key)).filter(i => i !== id);
  await storage.setItem(key, JSON.stringify(on ? [...list, id] : list));
};
let finishing = false;

/** Pictures being made now, so another screen can wait for the same one. */
const dressing = new Map<string, Promise<string>>();

/** The made-up people, and the mannequin, in public/people/. */
export const PEOPLE = [
  { id: 'mannequin', label: 'Mannequin' },
  { id: 'slim', label: 'Slim woman' }, { id: 'woman', label: 'Average woman' }, { id: 'curvy', label: 'Fuller woman' },
  { id: 'man', label: 'Average man' }, { id: 'broad', label: 'Larger man' },
];

async function drawOnPerson(items: WardrobeItem[], tucked: boolean, person: string, key: string): Promise<string> {
  const service = await ownService();
  if (!devicePhotos || !service) throw new Error('Connect your photo service first, under You, Shop photos.');
  const worn = asWorn(items), { groups, prompt } = dressPlan(worn.map(i => ({ ...i, open: i.category === 'outerwear' && isButtonUp(i) })), tucked, person === 'mannequin' ? 'mannequin' : 'person');
  const pictures: string[][] = [];
  for (const group of groups) {
    const sheet: string[] = [];
    for (const n of group) sheet.push((await itemToPayload({ ...items[n], image_path: (await api.cutout(items[n])).uri })).image_b64);
    pictures.push(sheet);
  }
  const { image_b64 } = await devicePhotos('dress', { person, pictures, prompt, tucked: tucked && ['tops', 'bottoms'].every(c => worn.some(i => i.category === c)), service });
  await keepLook(key, image_b64);
  return `data:image/jpeg;base64,${image_b64}`;
}

export const api = {
  // Key & Settings
  getApiKey: async () => await storage.secureGet(SECURE_KEY, null),
  setApiKey: async (key: string) => { if (!await storage.secureSet(SECURE_KEY, key)) throw new Error('Could not save key.'); },
  deleteApiKey: async () => { if (!await storage.secureRemove(SECURE_KEY)) throw new Error('Could not remove key.'); },
  getSettings: async (): Promise<AISettings> => {
    const s = await storage.getItem(SETTINGS_KEY, null);
    return s ? JSON.parse(s) : { provider: 'anthropic', model: 'claude-3-5-sonnet-20240620' };
  },
  saveSettings: async (s: AISettings) => await storage.setItem(SETTINGS_KEY, JSON.stringify(s)),

  // Opt-in: the backend sends the photo to a free Hugging Face demo, or Gemini if configured.
  reshapeStatus: async (): Promise<{ configured: boolean; paid: boolean; provider?: string }> => {
    const none = { configured: !!devicePhotos, paid: false, provider: 'huggingface' };
    if (devicePhotos && await ownService()) return { ...none, provider: 'cloudflare' };
    if (serviceless) return none;
    try { const r = await timedFetch(`${BASE}/api/photos/reshape/status`, {}); return r.ok ? await r.json() : none; }
    catch { return none; }
  },
  reshapePhoto: async (image_b64: string, look: 'flat' | 'held' | 'ghost', instruction?: string, piece: { category?: string; tags?: string[]; color?: string } = {}): Promise<string> => {
    const token = await storage.getItem(HF_KEY, null) || undefined, service = await ownService();
    const tags = (piece.tags || []).slice(0, 30), category = piece.category || undefined;
    const here = devicePhotos && (() => devicePhotos!('redraw', { image: image_b64, category, refining: !!instruction, token, service,
      prompt: instruction ? refinePrompt(instruction, category, tags) : service && look === 'ghost' ? packshotPrompt(category, tags, piece.color) : lookPrompt(look, category, tags) }));
    const result = await (service && here ? here() : photoService<{ image_b64: string; different_garment?: boolean }>('reshape', { image_b64, look, instruction, category, tags }, here,
      'Cannot reach the backend, or the photo service took too long. Try again.')).catch(async (e: any) => {
      const message = String(e?.message || ''), wait = message.match(/about (\d+) h (\d+) min/);
      // Remembered so waiting pieces do not keep asking until it resets.
      if (/limit is used up/i.test(message)) await storage.setItem(RETRY_AT, Date.now() + (wait ? +wait[1] * 60 + +wait[2] + 1 : 180) * 60000);
      throw e;
    });
    if (result.different_garment) throw new Error('The AI turned this into a different piece, so we kept your photo. Check the type is right, then try again.');
    return result.image_b64;
  },

  /**
   * Automatic enhance: AI shop photo when allowed and possible, otherwise the offline one.
   * `reason` says why the AI picture was not used.
   */
  autoEnhance: async (image_b64: string, piece: { category?: string; tags?: string[]; color?: string }, online: boolean): Promise<{ b64: string; made: 'enhanced' | 'redrawn'; reason?: string }> => {
    let reason: string | undefined;
    if (online && piece.category) {
      try { return { b64: await api.reshapePhoto(image_b64, 'ghost', undefined, piece), made: 'redrawn' }; }
      catch (e: any) { reason = e?.message || 'The AI service did not answer.'; }
    }
    return { b64: await api.enhancePhoto(image_b64), made: 'enhanced', reason };
  },
  /** Which of the person's own accounts makes the shop photos; null means the public demo. */
  photoAccount: async (): Promise<'cloudflare' | 'huggingface' | null> =>
    await ownService() ? 'cloudflare' : await storage.getItem(HF_KEY, null) ? 'huggingface' : null,
  /** Takes a photo service link or a Hugging Face key. Both stay on this device. */
  connectPhotos: async (text: string): Promise<void> => {
    const link = text.includes('photos='), service = readServiceLink(text);
    if (link && !service) throw new Error('This link is not complete. Copy the whole link and try again.');
    let r: Response;
    try {
      r = service ? await timedFetch(service.url, { headers: { Authorization: `Bearer ${service.code}` } }, 20000)
        : await timedFetch('https://huggingface.co/api/whoami-v2', { headers: { Authorization: `Bearer ${text}` } }, 20000);
    } catch { throw new Error(`Could not reach ${service ? 'your photo service' : 'Hugging Face'}. Check your internet and try again.`); }
    if (!r.ok) throw new Error(service ? 'Your photo service did not accept this link.' : 'Hugging Face did not accept this key. Copy the whole key, starting with hf_.');
    if (!await storage.setItem(service ? SERVICE : HF_KEY, service ? JSON.stringify(service) : text)) throw new Error('Could not save this on the device.');
    await storage.removeItem(RETRY_AT);
  },
  disconnectPhotos: async (): Promise<void> => {
    for (const key of [SERVICE, HF_KEY, RETRY_AT]) if (!await storage.removeItem(key)) throw new Error('Could not disconnect.');
  },

  /** Marks a piece saved without its AI picture, so it is made later. */
  awaitShopPhoto: (id: string) => editList(WAITING, id, true),
  /** Pieces still shown as plain cut-outs, except those the person switched back on purpose. */
  plainPieces: async (): Promise<WardrobeItem[]> => {
    const keep = await readList(KEEP_REAL);
    return (await localDb.listWardrobe()).filter(i => !i.cutout_fit?.ironed && !keep.includes(i.id));
  },
  /**
   * Makes the shop photos that are due: the waiting ones by itself, every plain one when asked.
   * Stops at the daily limit and returns why, or '' when finished or not due.
   */
  finishShopPhotos: async (asked: boolean, onStep: (left: number) => void): Promise<string> => {
    if (finishing) return '';
    if (!asked && (!await api.getAutoAI() || Date.now() < (await storage.getItem(RETRY_AT, 0) || 0))) return '';
    finishing = true;
    try {
      const waiting = await readList(WAITING), due = (await api.plainPieces()).filter(i => asked || waiting.includes(i.id));
      let problem = '';
      for (const [n, item] of due.entries()) {
        onStep(due.length - n);
        try { await api.ironForMannequin(item); }
        catch (e: any) {
          problem = e?.message || 'The AI service did not answer.';
          if (/different piece/.test(problem)) { await editList(WAITING, item.id, false); continue; } // trying again by itself would only waste the limit
          await editList(WAITING, item.id, true);
          break;
        }
      }
      return problem;
    } finally { finishing = false; onStep(0); }
  },
  getAutoAI: async () => (await storage.getItem('auto_ai_enhance', null)) !== 'off',
  setAutoAI: async (on: boolean) => { await storage.setItem('auto_ai_enhance', on ? 'on' : 'off'); },

  /** Dressing a person takes several pictures at once, which only the person's own photo service accepts. */
  canDressPerson: async () => !!devicePhotos && !!await ownService(),
  getPerson: async (): Promise<string> => { const id = await storage.getItem('dress_person', null); return PEOPLE.some(p => p.id === id) ? id! : 'woman'; },
  setPerson: async (id: string) => { await storage.setItem('dress_person', id); },
  /** Changes with anything that changes the picture. */
  lookKey: (items: WardrobeItem[], tucked: boolean, person: string) => [person, tucked ? 'tucked' : 'loose',
    ...asWorn(items).map(i => `${i.id}:${i.category}:${i.color}:${i.tags.join(',')}:${i.image_path.length}${i.image_path.slice(-24)}:${i.cutout_fit?.ironed ? i.cutout_path?.length : 0}`).sort()].join('|'),
  lookOnPerson: (key: string) => keptLook(key),
  isDressing: (key: string) => dressing.has(key),
  dressPerson: (items: WardrobeItem[], tucked: boolean, person: string): Promise<string> => {
    const key = api.lookKey(items, tucked, person), running = dressing.get(key);
    if (running) return running;
    const work = drawOnPerson(items, tucked, person, key).finally(() => dressing.delete(key));
    dressing.set(key, work);
    return work;
  },

  // Offline: softens creases on the real photo, nothing is redrawn.
  enhancePhoto: async (image_b64: string): Promise<string> => {
    return (await photoService('enhance', { image_b64 }, devicePhotos && (() => devicePhotos!('enhance', { image: image_b64 })), NO_SERVICE)).image_b64;
  },

  // Offline exposure and sharpness repair on the local backend.
  fixLighting: async (image_b64: string): Promise<string> => {
    return (await photoService('fix-lighting', { image_b64 }, devicePhotos && (() => devicePhotos!('enhance', { image: image_b64 })), NO_SERVICE)).image_b64;
  },
  /** Turns a finished photo; positive is clockwise. */
  rotatePhoto: async (image_b64: string, degrees: number): Promise<string> => {
    return (await photoService('rotate', { image_b64, degrees }, devicePhotos && (() => devicePhotos!('rotate', { image: image_b64, degrees })), NO_SERVICE)).image_b64;
  },
  itemPhoto: async (item: WardrobeItem): Promise<string> => (await itemToPayload(item)).image_b64,
  /** Saves an enhanced photo; the first real photo stays available as original_path. */
  setItemPhoto: async (item: WardrobeItem, image_b64: string): Promise<void> => {
    const image_path = await saveImage(image_b64, 'wardrobe');
    await localDb.updateWardrobe(item.id, { image_path, original_path: item.original_path || item.image_path });
  },
  restoreItemPhoto: async (item: WardrobeItem): Promise<void> => {
    if (item.original_path) await localDb.updateWardrobe(item.id, { image_path: item.original_path, original_path: null });
  },

  /** Transparent cutout for the mannequin. Made once by the local backend, then kept with the piece. */
  cutout: (item: WardrobeItem): Promise<{ uri: string; fit: Fit }> => {
    // Cutouts made before the bodice was measured are made again.
    if (item.cutout_path && item.cutout_fit?.bodice) return Promise.resolve({ uri: item.cutout_path, fit: item.cutout_fit });
    const key = `${item.id}|${item.image_path}`;
    const running = cutting.get(key);
    if (running) return running;
    const work = (async () => {
      const { image_b64 } = await itemToPayload(item);
      return storeCutout(item, image_b64, !item.original_path, false);
    })().finally(() => cutting.delete(key));
    cutting.set(key, work);
    return work;
  },

  /** Opt-in: AI makes an ironed shop picture, shown on the mannequin and in the closet. image_path stays the real photo. */
  ironForMannequin: async (item: WardrobeItem): Promise<{ uri: string; fit: Fit }> => {
    const { image_b64 } = await itemToPayload(item);
    const made = await storeCutout(item, await api.reshapePhoto(image_b64, 'ghost', undefined, item), false, true);
    await editList(WAITING, item.id, false);
    return made;
  },
  /** Keeps a finished AI picture as the piece's shop photo, with the real photo underneath. */
  setShopPhoto: async (item: WardrobeItem, image_b64: string): Promise<void> => { await storeCutout(item, image_b64, false, true); },
  /** Back to the real photo everywhere. */
  dropShopPhoto: async (item: WardrobeItem) => {
    await editList(WAITING, item.id, false);
    await editList(KEEP_REAL, item.id, true);
    return localDb.updateWardrobe(item.id, { cutout_path: null, cutout_fit: null });
  },

  // Local Python computer vision. Does not need an AI key or a paid service.
  recogniseItem: async (item: WardrobeItem): Promise<ClothingSuggestion> => api.classifyPhoto((await itemToPayload(item)).image_b64),
  classifyPhoto: async (image_b64: string): Promise<ClothingSuggestion> => {
    const service = await ownService();
    if (service && devicePhotos) try { return await devicePhotos('read', { image: image_b64, service }); } catch { /* the smaller recogniser answers instead */ }
    return photoService<ClothingSuggestion>('classify', { image_b64 }, devicePhotos && (() => devicePhotos!('classify', { image: image_b64 })),
      'Local classifier is unavailable. Start the local service with start-local.ps1, or label this photo manually.');
  },

  cleanProductPhoto: async (image_b64: string, model: 'isnet-general-use' | 'birefnet-general-lite' = 'birefnet-general-lite', smoothWrinkles = false, onCropped?: (cropped: boolean) => void): Promise<string> => {
    const result = await photoService<{ image_b64: string; cropped?: boolean }>('cleanup', { image_b64, model, smooth_wrinkles: smoothWrinkles },
      devicePhotos && (() => devicePhotos!('clean', { image: image_b64 })),
      'Cannot reach local photo cleanup, or it timed out. Start the Python backend; the first run downloads a model. You can also disable cleanup.');
    onCropped?.(!!result.cropped);
    return result.image_b64;
  },

  // Wardrobe
  listWardrobe: (category?: string) => localDb.listWardrobe(category),
  getItem: (id: string) => localDb.getItem(id),
  addWardrobe: async (image_b64: string, manual?: { category: string; color: string; tags: string[]; needs_bottom: boolean }, cleanup = false, preservePhoto = false, original_b64?: string): Promise<WardrobeItem> => {
    if (cleanup) image_b64 = await api.cleanProductPhoto(image_b64);
    const original_path = original_b64 ? await saveImage(original_b64, 'wardrobe') : null;
    if (manual) {
      const image_path = await saveImage(image_b64, 'wardrobe');
      return localDb.addWardrobe({ ...manual, image_path, original_path });
    }
    const meta = await callAI<{image_b64: string, category: string, color: string, tags: string[], needs_bottom: boolean}>('/ai/process-item', { image_b64 });
    const image_path = await saveImage(cleanup || preservePhoto ? image_b64 : meta.image_b64, 'wardrobe');
    return await localDb.addWardrobe({ ...meta, image_path, original_path });
  },
  updateWardrobe: (id: string, fields: { category?: string; color?: string; tags?: string[]; needs_bottom?: boolean; price?: number | null }) =>
    localDb.updateWardrobe(id, fields),
  deleteWardrobe: (id: string) => localDb.deleteWardrobe(id),

  // Outfits
  listOutfits: async () => Promise.all((await localDb.listOutfits()).map(hydrateOutfit)),
  getOutfit: async (id: string): Promise<Outfit | null> => {
    const o = await localDb.getOutfit(id);
    return o ? hydrateOutfit(o) : null;
  },
  generateOutfit: async (occasion: string = 'casual everyday', style_note?: string, trend_aware = false, options: MatchOptions = {}): Promise<Outfit> => {
    const items = await localDb.listWardrobe();
    if (!trend_aware) {
      const history = await localDb.listOutfits();
      const { chosen, rationale } = matchOutfit(items, occasion, style_note, history.map(o => o.item_ids), { wears: wearCounts(history), ...options });
      const outfit = await localDb.addOutfit({ item_ids: chosen.map(i => i.id), occasion, rationale, flatlay_path: '', tryon_path: '', saved: false, trend: false });
      return { ...outfit, items: chosen };
    }
    const payloadItems = await Promise.all(items.map(itemToPayload));
    const res = await callAI<{
      item_ids: string[]; occasion: string; rationale: string; flatlay_b64: string;
      items: WardrobeItem[]; trend_aware: boolean; trend_headline: string;
    }>('/ai/generate-outfit', { occasion, style_note, trend_aware, items: payloadItems });
    const flatlay_path = res.flatlay_b64 ? await saveImage(res.flatlay_b64, 'flatlay') : '';
    return await localDb.addOutfit({
      item_ids: res.item_ids,
      occasion: res.occasion,
      rationale: res.rationale,
      flatlay_path,
      tryon_path: '',
      saved: false,
      trend: !!res.trend_aware,
    });
  },
  /** Picks a look without saving it. */
  suggestLook: async (occasion: string, options: MatchOptions = {}): Promise<WardrobeItem[]> =>
    matchOutfit(await localDb.listWardrobe(), occasion, '', [], { wears: wearCounts(await localDb.listOutfits()), ...options }).chosen,
  createOutfit: async (items: WardrobeItem[], occasion: string, tucked = false): Promise<Outfit> => {
    const created = await localDb.addOutfit({ item_ids: items.map(i => i.id), occasion, rationale: `${listPieces(asWorn(items))}.`, flatlay_path: '', tryon_path: '', saved: true, trend: false, tucked });
    return { ...created, items };
  },
  setOutfitDates: (id: string, dates: string[]) => localDb.setOutfitDates(id, dates),
  wearCounts: async () => wearCounts(await localDb.listOutfits()),
  tryOn: async (outfit_id: string, selfie_b64?: string): Promise<Outfit> => {
    const outfit = await localDb.getOutfit(outfit_id);
    if (!outfit) throw new Error('Outfit not found');
    const resolved = await Promise.all(outfit.item_ids.map(id => localDb.getItem(id)));
    const items = await Promise.all(
      resolved.filter((i): i is WardrobeItem => !!i).map(itemToPayload)
    );
    if (items.length === 0) throw new Error('This outfit has no pieces left in your closet.');
    const res = await callAI<{tryon_b64: string}>('/ai/tryon', { items, selfie_b64 });
    const tryon_path = await saveImage(res.tryon_b64, 'tryon');
    await localDb.updateOutfitTryon(outfit_id, tryon_path);
    return hydrateOutfit({ ...outfit, tryon_path });
  },
  improveOutfit: async (o: Outfit) => improveOutfit(o.items || [], await localDb.listWardrobe(), o.occasion || ''),
  /** Builds a new look with the tip applied (swap replaces the same category, add appends). */
  applyTip: async (o: Outfit, itemId: string): Promise<Outfit> => {
    const piece = await localDb.getItem(itemId);
    if (!piece) throw new Error('That piece is no longer in your closet.');
    const items = (o.items || []).filter(i => i.category !== piece.category).concat(piece);
    const created = await localDb.addOutfit({ item_ids: items.map(i => i.id), occasion: o.occasion, rationale: `${listPieces(asWorn(items))}.`, flatlay_path: '', tryon_path: '', saved: false, trend: false });
    return { ...created, items };
  },
  saveOutfit: (id: string) => localDb.saveOutfit(id),
  deleteOutfit: (id: string) => localDb.deleteOutfit(id),

  // Trends
  getTrends: async (refresh = false): Promise<TrendBrief> => {
    const key = await storage.secureGet(SECURE_KEY, null);
    if (!key) return { source: 'local', headline: 'Everyday styling ideas', themes: [{ name: 'Start with a neutral', description: 'Pair one main color with cream, navy, black or grey.' }, { name: 'Dress for the occasion', description: 'Tag pieces with casual, office or sport to improve local matching.' }], colors: [], silhouettes: [], styling_notes: ['Check the weather before adding a layer.', 'Balance a loose top with a more fitted bottom, or vice versa.'] };
    let res: Response;
    try {
      res = await timedFetch(`${BASE}/api/ai/trends`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ api_key: key || undefined, refresh }),
      });
    } catch {
      throw new Error('Cannot reach the AI backend. Is the server running?');
    }
    if (!res.ok) throw await extractError(res);
    return await res.json();
  },

  // Stylist Chat
  chat: async (message: string, image_b64?: string, session_id?: string, model: string = 'claude'): Promise<{session_id: string, message: ChatMessage}> => {
    const history = session_id ? await localDb.listChats(session_id) : [];
    const key = await api.getApiKey();
    if (!key && image_b64) throw new Error('Local styling cannot interpret photos. Remove the attachment or connect optional AI.');
    const res = !key ? { ai_text: localAdvice(message, await localDb.listWardrobe()) } : await callAI<{ai_text: string}>('/ai/chat', { message, image_b64, model, history: history.slice(-6).map(m => ({user_text: m.user_text, ai_text: m.ai_text})) });
    const sid = session_id || `session_${Date.now()}`;
    const user_image_path = image_b64 ? await saveImage(image_b64, 'chat') : '';
    const msg = await localDb.addChat({ session_id: sid, user_text: message, user_image_path, ai_text: res.ai_text, model });
    await storage.setItem(CHAT_SESSION_KEY, sid);
    return { session_id: sid, message: msg };
  },
  chatHistory: (session_id: string) => localDb.listChats(session_id),
  currentSessionId: async (): Promise<string | undefined> => {
    const sid = await storage.getItem(CHAT_SESSION_KEY, null);
    return sid || undefined;
  },
  newChatSession: async () => {
    await storage.removeItem(CHAT_SESSION_KEY);
  },

  // Color Analysis
  colorAnalyze: async (selfie_b64: string): Promise<ColorAnalysis> => {
    const res = await callAI<ColorAnalysis>('/ai/color-analysis', { selfie_b64 });
    return await localDb.addColor(res);
  },
  latestColor: () => localDb.getLatestColor(),

  // Shop
  shop: async (category?: string): Promise<{ id: string; brand: string; name: string; price: number; category: string; image_url: string }[]> => {
    const q = category && category !== 'all' ? `?category=${encodeURIComponent(category)}` : '';
    let res: Response;
    try {
      res = await timedFetch(`${BASE}/api/shop/products${q}`, {}, 20000);
    } catch {
      throw new Error('Cannot reach the AI backend. Is the server running?');
    }
    if (!res.ok) throw await extractError(res);
    return await res.json();
  },

  // Test Key
  testKey: async (apiKey: string) => {
    const response = await timedFetch(`${BASE}/api/ai/test-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, model: 'claude' }),
    }, 30000);
    if (!response.ok) throw await extractError(response);
    return response.json();
  }
};
