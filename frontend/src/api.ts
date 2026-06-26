import AsyncStorage from '@react-native-async-storage/async-storage';

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL || '';

export type AuthUser = { id: string; email: string; name: string; created_at: string };
export type WardrobeItem = {
  id: string;
  user_id: string;
  image_b64: string;
  category: string;
  color: string;
  tags: string[];
  needs_bottom?: boolean;
  created_at: string;
};
export type Outfit = {
  id: string;
  user_id: string;
  item_ids: string[];
  occasion: string;
  rationale: string;
  flatlay_b64: string;
  tryon_b64: string;
  saved: boolean;
  created_at: string;
  items?: WardrobeItem[];
};
export type ChatMessage = {
  id: string;
  session_id: string;
  user_text: string;
  user_image_b64?: string;
  ai_text: string;
  model: string;
  created_at: string;
};

async function authHeaders(): Promise<Record<string, string>> {
  const token = await AsyncStorage.getItem('altaai_token');
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function call<T>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  const headers = await authHeaders();
  const res = await fetch(`${BASE}/api${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`${res.status}: ${txt}`);
  }
  return res.json();
}

export const api = {
  register: (email: string, password: string, name: string) =>
    call<{ access_token: string; user: AuthUser }>('/auth/register', { method: 'POST', body: { email, password, name } }),
  login: (email: string, password: string) =>
    call<{ access_token: string; user: AuthUser }>('/auth/login', { method: 'POST', body: { email, password } }),
  me: () => call<AuthUser>('/auth/me'),

  listWardrobe: (category?: string) =>
    call<WardrobeItem[]>(`/wardrobe/items${category && category !== 'all' ? `?category=${category}` : ''}`),
  addWardrobe: (image_b64: string) =>
    call<WardrobeItem>('/wardrobe/items', { method: 'POST', body: { image_b64 } }),
  updateWardrobe: (id: string, patch: Partial<Pick<WardrobeItem, 'category' | 'color' | 'tags' | 'needs_bottom'>>) =>
    call<WardrobeItem>(`/wardrobe/items/${id}`, { method: 'PATCH', body: patch }),
  deleteWardrobe: (id: string) => call<{ ok: boolean }>(`/wardrobe/items/${id}`, { method: 'DELETE' }),
  getItem: (id: string) => call<WardrobeItem>(`/wardrobe/items/${id}`),

  generateOutfit: (occasion?: string, style_note?: string) =>
    call<Outfit>('/outfits/generate', { method: 'POST', body: { occasion, style_note } }),
  tryOn: (outfit_id: string, selfie_b64?: string) =>
    call<Outfit>('/outfits/tryon', { method: 'POST', body: { outfit_id, selfie_b64 } }),
  listOutfits: (saved_only = false) =>
    call<Outfit[]>(`/outfits${saved_only ? '?saved_only=true' : ''}`),
  getOutfit: (id: string) => call<Outfit>(`/outfits/${id}`),
  saveOutfit: (id: string) => call<{ ok: boolean }>(`/outfits/${id}/save`, { method: 'POST' }),
  deleteOutfit: (id: string) => call<{ ok: boolean }>(`/outfits/${id}`, { method: 'DELETE' }),

  chat: (message: string, image_b64?: string, session_id?: string, model: string = 'claude') =>
    call<{ session_id: string; message: ChatMessage }>('/stylist/chat', {
      method: 'POST',
      body: { message, image_b64, session_id, model },
    }),
  chatHistory: (session_id?: string) =>
    call<ChatMessage[]>(`/stylist/history${session_id ? `?session_id=${session_id}` : ''}`),

  colorAnalyze: (selfie_b64: string) =>
    call<{ season: string; description: string; best_colors: string[]; avoid_colors: string[] }>(
      '/color-analysis',
      { method: 'POST', body: { selfie_b64 } }
    ),
  latestColor: () =>
    call<{ season?: string; description?: string; best_colors?: string[]; avoid_colors?: string[] }>(
      '/color-analysis/latest'
    ),

  shop: (category?: string) =>
    call<{ id: string; brand: string; name: string; price: number; category: string; image_url: string }[]>(
      `/shop/products${category && category !== 'all' ? `?category=${category}` : ''}`
    ),
};
