import { matchOutfit, localAdvice } from './local-stylist';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { storage } from './utils/storage';
import { localDb, saveImage, WardrobeItem, Outfit, ChatMessage, ColorAnalysis } from './utils/local-db';

export type { WardrobeItem, Outfit, ChatMessage, ColorAnalysis };

export type ClothingSuggestion = { category: string | null; color: string; tags: string[]; needs_bottom: boolean; confidence: number; needs_review: boolean };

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

  // Local Python computer vision. Does not need an AI key or a paid service.
  classifyPhoto: async (image_b64: string): Promise<ClothingSuggestion> => {
    let response: Response;
    try {
      response = await timedFetch(`${BASE}/api/photos/classify`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image_b64 }),
      });
    } catch {
      throw new Error('Local classifier is unavailable. Start the local service with start-local.ps1, or label this photo manually.');
    }
    if (!response.ok) throw await extractError(response);
    return response.json();
  },

  cleanProductPhoto: async (image_b64: string, model: 'isnet-general-use' | 'birefnet-general-lite' = 'isnet-general-use'): Promise<string> => {
    let response: Response;
    try {
      response = await timedFetch(`${BASE}/api/photos/cleanup`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_b64, model }),
      });
    } catch {
      throw new Error('Cannot reach local photo cleanup, or it timed out. Start the Python backend; the first run downloads a model. You can also disable cleanup.');
    }
    if (!response.ok) throw await extractError(response);
    const result = await response.json();
    return result.image_b64;
  },

  // Wardrobe
  listWardrobe: (category?: string) => localDb.listWardrobe(category),
  getItem: (id: string) => localDb.getItem(id),
  addWardrobe: async (image_b64: string, manual?: { category: string; color: string; tags: string[]; needs_bottom: boolean }, cleanup = false, preservePhoto = false): Promise<WardrobeItem> => {
    if (cleanup) image_b64 = await api.cleanProductPhoto(image_b64);
    if (manual) {
      const image_path = await saveImage(image_b64, 'wardrobe');
      return localDb.addWardrobe({ ...manual, image_path });
    }
    const meta = await callAI<{image_b64: string, category: string, color: string, tags: string[], needs_bottom: boolean}>('/ai/process-item', { image_b64 });
    const image_path = await saveImage(cleanup || preservePhoto ? image_b64 : meta.image_b64, 'wardrobe');
    return await localDb.addWardrobe({ ...meta, image_path });
  },
  updateWardrobe: (id: string, fields: { category?: string; color?: string; tags?: string[]; needs_bottom?: boolean }) =>
    localDb.updateWardrobe(id, fields),
  deleteWardrobe: (id: string) => localDb.deleteWardrobe(id),

  // Outfits
  listOutfits: async () => Promise.all((await localDb.listOutfits()).map(hydrateOutfit)),
  getOutfit: async (id: string): Promise<Outfit | null> => {
    const o = await localDb.getOutfit(id);
    return o ? hydrateOutfit(o) : null;
  },
  generateOutfit: async (occasion: string = 'casual everyday', style_note?: string, trend_aware = false): Promise<Outfit> => {
    const items = await localDb.listWardrobe();
    if (!trend_aware) {
      const history = await localDb.listOutfits();
      const { chosen, rationale } = matchOutfit(items, occasion, style_note, history.map(o => o.item_ids));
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
