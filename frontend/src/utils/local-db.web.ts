import type { Fit } from '../mannequin-fit';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type WardrobeItem = {
  id: string;
  image_path: string;
  /** The photo before enhancement, kept so the user can go back. */
  original_path?: string | null;
  category: string;
  color: string;
  tags: string[];
  needs_bottom: boolean;
  /** What it cost, for cost per wear. */
  price?: number | null;
  /** Transparent version of image_path for the mannequin; cleared when the photo changes. */
  cutout_path?: string | null;
  cutout_fit?: Fit | null;
  created_at: string;
};

export type Outfit = {
  id: string;
  item_ids: string[];
  occasion: string;
  rationale: string;
  flatlay_path: string;
  tryon_path: string;
  saved: boolean;
  trend: boolean;
  /** Local days (YYYY-MM-DD) it was worn or is planned for. */
  dates?: string[];
  tucked?: boolean;
  created_at: string;
  items?: WardrobeItem[];
};

export type ChatMessage = {
  id: string;
  session_id: string;
  user_text: string;
  user_image_path?: string;
  ai_text: string;
  model: string;
  created_at: string;
};

export type ColorAnalysis = {
  id: string;
  season: string;
  description: string;
  best_colors: string[];
  avoid_colors: string[];
  created_at: string;
};

const stores = ['wardrobe', 'outfits', 'chats', 'color'] as const;
type Store = typeof stores[number];
let connection: Promise<IDBDatabase> | undefined;

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}
function completed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted')); });
}
async function database() {
  if (!connection) connection = (async () => {
    const opening = indexedDB.open('wardmatch', 1);
    opening.onupgradeneeded = () => { for (const name of stores) opening.result.createObjectStore(name, { keyPath: 'id' }); };
    const db = await request(opening);
    // Copy legacy data before removing it. Atomic puts make retrying migration safe.
    for (const name of stores) {
      const key = `wardmatch_web_${name}`;
      const raw = await AsyncStorage.getItem(key);
      if (raw) {
        const records = JSON.parse(raw);
        if (!Array.isArray(records)) throw new Error('Legacy wardrobe data is invalid; migration was stopped.');
        const tx = db.transaction(name, 'readwrite');
        const done = completed(tx);
        for (const record of records) tx.objectStore(name).put(record);
        await done;
        await AsyncStorage.removeItem(key);
      }
    }
    return db;
  })().catch(error => { connection = undefined; throw error; });
  return connection;
}
async function all<T>(name: Store): Promise<T[]> {
  const db = await database();
  return request(db.transaction(name).objectStore(name).getAll());
}
async function get<T>(name: Store, id: string): Promise<T | null> {
  const db = await database();
  return (await request<T | undefined>(db.transaction(name).objectStore(name).get(id))) || null;
}
async function add<T extends object>(name: Store, value: T) {
  const record = { ...value, id: 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const n = crypto.getRandomValues(new Uint8Array(1))[0] & 15; return (c === 'x' ? n : (n & 3) | 8).toString(16); }), created_at: new Date().toISOString() };
  const db = await database(); const tx = db.transaction(name, 'readwrite'); const done = completed(tx);
  tx.objectStore(name).add(record); await done; return record;
}
async function update(name: Store, id: string, fields: object) {
  const db = await database(); const tx = db.transaction(name, 'readwrite'); const done = completed(tx);
  const store = tx.objectStore(name); const row = store.get(id);
  row.onsuccess = () => { if (row.result) store.put({ ...row.result, ...fields }); };
  await done;
}
async function remove(name: Store, id: string) {
  const db = await database(); const tx = db.transaction(name, 'readwrite'); const done = completed(tx);
  tx.objectStore(name).delete(id); await done;
}
const newest = <T extends { created_at: string }>(rows: T[]) => rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
export async function saveImage(base64: string, _prefix: string) { return `data:image/${base64.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${base64}`; }

export const localDb = {
  addWardrobe: (item: Omit<WardrobeItem, 'id' | 'created_at'>) => add('wardrobe', item),
  listWardrobe: async (category?: string) => newest((await all<WardrobeItem>('wardrobe')).filter(i => !category || category === 'all' || i.category === category)),
  getItem: (id: string) => get<WardrobeItem>('wardrobe', id),
  updateWardrobe: (id: string, fields: Partial<Pick<WardrobeItem, 'category' | 'color' | 'tags' | 'needs_bottom' | 'image_path' | 'original_path' | 'price' | 'cutout_path' | 'cutout_fit'>>) =>
    update('wardrobe', id, fields.image_path ? { cutout_path: null, cutout_fit: null, ...fields } : fields),
  deleteWardrobe: async (id: string) => {
    const db = await database(); const tx = db.transaction(['wardrobe', 'outfits'], 'readwrite'); const done = completed(tx);
    tx.objectStore('wardrobe').delete(id);
    const store = tx.objectStore('outfits'); const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return;
      const o = c.value as Outfit;
      if (o.item_ids.includes(id)) c.update({ ...o, item_ids: o.item_ids.filter(x => x !== id), flatlay_path: '', tryon_path: '', trend: false, rationale: 'A piece was deleted from this look. Review the remaining pieces or create a new outfit.' });
      c.continue();
    };
    await done;
  },
  addOutfit: (o: Omit<Outfit, 'id' | 'created_at' | 'items'>) => add('outfits', o),
  listOutfits: async () => newest(await all<Outfit>('outfits')),
  getOutfit: (id: string) => get<Outfit>('outfits', id),
  saveOutfit: (id: string) => update('outfits', id, { saved: true }),
  setOutfitDates: (id: string, dates: string[]) => update('outfits', id, { dates }),
  updateOutfitTryon: (id: string, tryon_path: string) => update('outfits', id, { tryon_path }),
  deleteOutfit: (id: string) => remove('outfits', id),
  addChat: (c: Omit<ChatMessage, 'id' | 'created_at'>) => add('chats', c),
  listChats: async (id: string) => (await all<ChatMessage>('chats')).filter(c => c.session_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at)),
  addColor: (c: Omit<ColorAnalysis, 'id' | 'created_at'>) => add('color', c),
  getLatestColor: async () => newest(await all<ColorAnalysis>('color'))[0] || null,
};
