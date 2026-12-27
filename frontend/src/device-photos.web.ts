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
