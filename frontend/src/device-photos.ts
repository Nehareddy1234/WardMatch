import type { DevicePhotos } from './photo-prompts';

/** Phone apps built with Expo have no in-browser photo tools; they use the photo service. */
export const devicePhotos: DevicePhotos | null = null;
/** True where the photo service cannot be running, so it is not even tried. */
export const serviceless = false;
export const onPhotoProgress = (_listener: (message: string) => void) => () => {};
