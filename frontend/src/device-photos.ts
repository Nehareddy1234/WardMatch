import type { DevicePhotos } from './photo-prompts';

/** Phone apps built with Expo have no in-browser photo tools; they use the photo service. */
export const devicePhotos: DevicePhotos | null = null;
/** True where the photo service cannot be running, so it is not even tried. */
export const serviceless = false;
export const personPhoto = (_person: string) => '';
/** Pictures of outfits on a person, kept on this device. */
export const keptLook = async (_key: string): Promise<string | null> => null;
export const keepLook = async (_key: string, _image_b64: string): Promise<void> => {};
export const onPhotoProgress = (_listener: (message: string) => void) => () => {};
