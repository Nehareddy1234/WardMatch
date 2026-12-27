import type { Fit } from '../mannequin-fit';
import * as SQLite from 'expo-sqlite';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

const DB_NAME = 'wardmatch.db';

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

let db: SQLite.SQLiteDatabase | null = null;

let initializing: Promise<SQLite.SQLiteDatabase> | null = null;
export function initDb(): Promise<SQLite.SQLiteDatabase> {
  if (!initializing) initializing = openDb().catch(error => { db = null; initializing = null; throw error; });
  return initializing;
}
async function openDb() {
  db = await SQLite.openDatabaseAsync(DB_NAME);

  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS wardrobe (
      id TEXT PRIMARY KEY,
      image_path TEXT NOT NULL,
      category TEXT NOT NULL,
      color TEXT NOT NULL,
      tags TEXT NOT NULL,
      needs_bottom INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outfits (
      id TEXT PRIMARY KEY,
      item_ids TEXT NOT NULL,
      occasion TEXT NOT NULL,
      rationale TEXT NOT NULL,
      flatlay_path TEXT,
      tryon_path TEXT,
      saved INTEGER DEFAULT 0,
      trend INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      user_text TEXT NOT NULL,
      user_image_path TEXT,
      ai_text TEXT NOT NULL,
      model TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS color_analysis (
      id TEXT PRIMARY KEY,
      season TEXT NOT NULL,
      description TEXT NOT NULL,
      best_colors TEXT NOT NULL,
      avoid_colors TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
  // Migration for databases created before the trend column existed.
  try {
    await db.execAsync('ALTER TABLE outfits ADD COLUMN trend INTEGER DEFAULT 0');
  } catch {
    // Column already exists.
  }
  // Migration for wardrobes created before enhanced photos kept their original.
  try {
    await db.execAsync('ALTER TABLE wardrobe ADD COLUMN original_path TEXT');
  } catch {
    // Column already exists.
  }
  // Mannequin cutouts, prices and wear dates.
  for (const column of ['wardrobe ADD COLUMN price REAL', 'wardrobe ADD COLUMN cutout_path TEXT', 'wardrobe ADD COLUMN cutout_fit TEXT', 'outfits ADD COLUMN dates TEXT', 'outfits ADD COLUMN tucked INTEGER DEFAULT 0']) {
    try { await db.execAsync(`ALTER TABLE ${column}`); } catch { /* Column already exists. */ }
  }
  return db;
}

const toItem = (r: any): WardrobeItem => ({ ...r, tags: JSON.parse(r.tags), needs_bottom: !!r.needs_bottom, cutout_fit: r.cutout_fit ? JSON.parse(r.cutout_fit) : null });
const toOutfit = (r: any): Outfit => ({ ...r, item_ids: JSON.parse(r.item_ids), saved: !!r.saved, trend: !!r.trend, tucked: !!r.tucked, dates: r.dates ? JSON.parse(r.dates) : [] });

export async function saveImage(base64: string, namePrefix: string): Promise<string> {
  if (Platform.OS === 'web') {
    return `data:image/${base64.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,${base64}`;
  }
  const filename = `${namePrefix}_${uuid()}.${base64.startsWith('iVBOR') ? 'png' : 'jpg'}`;
  const path = `${FileSystem.documentDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
  return path;
}

async function removeImage(path?: string) {
  if (path && FileSystem.documentDirectory && path.startsWith(FileSystem.documentDirectory)) {
    await FileSystem.deleteAsync(path, { idempotent: true });
  }
}

export const localDb = {
  // Wardrobe
  addWardrobe: async (item: Omit<WardrobeItem, 'id' | 'created_at'>) => {
    const db = await initDb();
    const id = uuid();
    const created_at = new Date().toISOString();
    await db.runAsync(
      'INSERT INTO wardrobe (id, image_path, category, color, tags, needs_bottom, created_at, original_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, item.image_path, item.category, item.color, JSON.stringify(item.tags), item.needs_bottom ? 1 : 0, created_at, item.original_path ?? null]
    );
    return { id, created_at, ...item };
  },
  listWardrobe: async (category?: string): Promise<WardrobeItem[]> => {
    const db = await initDb();
    let query = 'SELECT * FROM wardrobe';
    const params: any[] = [];
    if (category && category !== 'all') {
      query += ' WHERE category = ?';
      params.push(category);
    }
    query += ' ORDER BY created_at DESC';
    const rows = await db.getAllAsync<any>(query, params);
    return rows.map(toItem);
  },
  getItem: async (id: string): Promise<WardrobeItem | null> => {
    const db = await initDb();
    const row = await db.getFirstAsync<any>('SELECT * FROM wardrobe WHERE id = ?', [id]);
    return row ? toItem(row) : null;
  },
  updateWardrobe: async (id: string, fields: { category?: string; color?: string; tags?: string[]; needs_bottom?: boolean; image_path?: string; original_path?: string | null; price?: number | null; cutout_path?: string | null; cutout_fit?: Fit | null }) => {
    const db = await initDb();
    if (fields.image_path) fields = { cutout_path: null, cutout_fit: null, ...fields };
    const sets: string[] = [];
    const params: any[] = [];
    if (fields.category !== undefined) { sets.push('category = ?'); params.push(fields.category); }
    if (fields.color !== undefined) { sets.push('color = ?'); params.push(fields.color); }
    if (fields.tags !== undefined) { sets.push('tags = ?'); params.push(JSON.stringify(fields.tags)); }
    if (fields.needs_bottom !== undefined) { sets.push('needs_bottom = ?'); params.push(fields.needs_bottom ? 1 : 0); }
    if (fields.image_path !== undefined) { sets.push('image_path = ?'); params.push(fields.image_path); }
    if (fields.original_path !== undefined) { sets.push('original_path = ?'); params.push(fields.original_path); }
    if (fields.price !== undefined) { sets.push('price = ?'); params.push(fields.price); }
    if (fields.cutout_path !== undefined) { sets.push('cutout_path = ?'); params.push(fields.cutout_path); }
    if (fields.cutout_fit !== undefined) { sets.push('cutout_fit = ?'); params.push(fields.cutout_fit && JSON.stringify(fields.cutout_fit)); }
    if (sets.length === 0) return;
    const old = await db.getFirstAsync<any>('SELECT * FROM wardrobe WHERE id = ?', [id]);
    params.push(id);
    await db.runAsync(`UPDATE wardrobe SET ${sets.join(', ')} WHERE id = ?`, params);
    // Delete replaced photo files, but never one the item still uses.
    const now = await db.getFirstAsync<any>('SELECT * FROM wardrobe WHERE id = ?', [id]);
    for (const path of [old?.image_path, old?.original_path, old?.cutout_path]) {
      if (path && now && ![now.image_path, now.original_path, now.cutout_path].includes(path)) await removeImage(path);
    }
  },
  deleteWardrobe: async (id: string) => {
    const db = await initDb();
    const item = await db.getFirstAsync<WardrobeItem>('SELECT * FROM wardrobe WHERE id = ?', [id]);
    const affected = (await db.getAllAsync<any>('SELECT * FROM outfits')).filter(o => JSON.parse(o.item_ids).includes(id));
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM wardrobe WHERE id = ?', [id]);
      for (const o of affected) await db.runAsync("UPDATE outfits SET item_ids = ?, flatlay_path = '', tryon_path = '', trend = 0, rationale = ? WHERE id = ?", [JSON.stringify(JSON.parse(o.item_ids).filter((x: string) => x !== id)), 'A piece was deleted from this look. Review the remaining pieces or create a new outfit.', o.id]);
    });
    await removeImage(item?.image_path);
    await removeImage(item?.original_path ?? undefined);
    await removeImage(item?.cutout_path ?? undefined);
    for (const o of affected) { await removeImage(o.flatlay_path); await removeImage(o.tryon_path); }
  },
  // Outfits
  addOutfit: async (outfit: Omit<Outfit, 'id' | 'created_at' | 'items'>) => {
    const db = await initDb();
    const id = uuid();
    const created_at = new Date().toISOString();
    await db.runAsync(
        'INSERT INTO outfits (id, item_ids, occasion, rationale, flatlay_path, tryon_path, saved, trend, created_at, tucked) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, JSON.stringify(outfit.item_ids), outfit.occasion, outfit.rationale, outfit.flatlay_path, outfit.tryon_path, outfit.saved ? 1 : 0, outfit.trend ? 1 : 0, created_at, outfit.tucked ? 1 : 0]
    );
    return { id, created_at, ...outfit };
  },
  listOutfits: async (): Promise<Outfit[]> => {
    const db = await initDb();
    const rows = await db.getAllAsync<any>('SELECT * FROM outfits ORDER BY created_at DESC');
    return rows.map(toOutfit);
  },
  getOutfit: async (id: string): Promise<Outfit | null> => {
    const db = await initDb();
    const row = await db.getFirstAsync<any>('SELECT * FROM outfits WHERE id = ?', [id]);
    return row ? toOutfit(row) : null;
  },
  saveOutfit: async (id: string) => {
    const db = await initDb();
    await db.runAsync('UPDATE outfits SET saved = 1 WHERE id = ?', [id]);
  },
  setOutfitDates: async (id: string, dates: string[]) => {
    const db = await initDb();
    await db.runAsync('UPDATE outfits SET dates = ? WHERE id = ?', [JSON.stringify(dates), id]);
  },
  updateOutfitTryon: async (id: string, tryon_path: string) => {
    const db = await initDb();
    const old = await db.getFirstAsync<Outfit>('SELECT * FROM outfits WHERE id = ?', [id]);
    await db.runAsync('UPDATE outfits SET tryon_path = ? WHERE id = ?', [tryon_path, id]);
    if (old?.tryon_path !== tryon_path) await removeImage(old?.tryon_path);
  },
  deleteOutfit: async (id: string) => {
    const db = await initDb();
    const old = await db.getFirstAsync<Outfit>('SELECT * FROM outfits WHERE id = ?', [id]);
    await db.runAsync('DELETE FROM outfits WHERE id = ?', [id]);
    await removeImage(old?.flatlay_path); await removeImage(old?.tryon_path);
  },
  // Chat
  addChat: async (chat: Omit<ChatMessage, 'id' | 'created_at'>) => {
    const db = await initDb();
    const id = uuid();
    const created_at = new Date().toISOString();
    await db.runAsync(
        'INSERT INTO chats (id, session_id, user_text, user_image_path, ai_text, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, chat.session_id, chat.user_text, chat.user_image_path || '', chat.ai_text, chat.model, created_at]
    );
    return { id, created_at, ...chat };
  },
  listChats: async (session_id: string): Promise<ChatMessage[]> => {
    const db = await initDb();
    const rows = await db.getAllAsync<any>('SELECT * FROM chats WHERE session_id = ? ORDER BY created_at ASC', [session_id]);
    return rows.map(r => ({ ...r }));
  },
  // Color
  addColor: async (color: Omit<ColorAnalysis, 'id' | 'created_at'>) => {
      const db = await initDb();
      const id = uuid();
      const created_at = new Date().toISOString();
      await db.runAsync(
          'INSERT INTO color_analysis (id, season, description, best_colors, avoid_colors, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [id, color.season, color.description, JSON.stringify(color.best_colors), JSON.stringify(color.avoid_colors), created_at]
      );
      return { id, created_at, ...color };
  },
  getLatestColor: async (): Promise<ColorAnalysis | null> => {
      const db = await initDb();
      const row = await db.getFirstAsync<any>('SELECT * FROM color_analysis ORDER BY created_at DESC');
      return row ? {...row, best_colors: JSON.parse(row.best_colors), avoid_colors: JSON.parse(row.avoid_colors)} : null;
  }
};

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}
