import type { DevicePhotos, PhotoJobs } from './photo-prompts';

// Photo tools in public/photo/, run beside the page so it stays responsive.
let worker: Worker | null = null;
let next = 0;
const waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
const listeners = new Set<(message: string) => void>();
const tell = (message: string) => listeners.forEach(l => l(message));

export const onPhotoProgress = (listener: (message: string) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function start() {
  if (worker) return worker;
  worker = new Worker(`${process.env.EXPO_BASE_URL || ''}/photo/worker.js`, { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.progress !== undefined) { tell(data.progress); return; }
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    tell('');
    if (data.error) job?.reject(new Error(data.error)); else job?.resolve(data.value);
  };
  worker.onerror = () => {
    // Usually no internet on first use, or the phone ran out of memory. The next photo starts afresh.
    worker?.terminate(); worker = null; tell('');
    waiting.forEach(job => job.reject(new Error('The photo tools could not run. Check your internet, close other tabs and try again.')));
    waiting.clear();
  };
  return worker;
}

export const devicePhotos: DevicePhotos | null = typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' ? null
  : <J extends keyof PhotoJobs>(job: J, input: PhotoJobs[J][0]) => new Promise<PhotoJobs[J][1]>((resolve, reject) => {
    const id = ++next;
    waiting.set(id, { resolve, reject });
    start().postMessage({ id, job, input });
  });

export const serviceless = !process.env.EXPO_PUBLIC_BACKEND_URL && typeof location !== 'undefined' && !['localhost', '127.0.0.1'].includes(location.hostname);

export const personPhoto = (person: string) => `${process.env.EXPO_BASE_URL || ''}/people/${person}.jpg`;

// Not named wardmatch-*, which the service worker clears on every update.
const LOOKS = 'looks-on-a-person', MOST = 60;
const lookUrl = (key: string) => `${location.origin}/look?${encodeURIComponent(key)}`;
const readUrl = (blob: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result as string); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
export const keptLook = async (key: string): Promise<string | null> => {
  try { const hit = await (await caches.open(LOOKS)).match(lookUrl(key)); return hit ? await readUrl(await hit.blob()) : null; } catch { return null; }
};
export const keepLook = async (key: string, image_b64: string): Promise<void> => {
  try {
    const cache = await caches.open(LOOKS);
    await cache.delete(lookUrl(key));
    await cache.put(lookUrl(key), await fetch(`data:image/jpeg;base64,${image_b64}`));
    for (const old of (await cache.keys()).slice(0, -MOST)) await cache.delete(old);
  } catch { /* Shown once, and can be made again. */ }
};
