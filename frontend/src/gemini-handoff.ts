import { Platform, Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';

/**
 * Free "ironed" / ghost-mannequin path: the user runs the generation in their own Gemini
 * app/website (e.g. a Gemini Pro subscription). WardMatch never signs in to,
 * scripts or calls that account; it only hands over the photo and a prompt.
 */
const KEEP = 'Keep the exact same garment: colour, fabric, embroidery, print, buttons, neckline, sleeve length and ' +
  'overall length must match the photo; do not add, remove or redesign any detail. No person, no hanger, no props. ' +
  'Pure white background, soft even studio light, square image.';

export type GeminiLook = 'flat' | 'held' | 'ghost';
export const GEMINI_LOOKS: { id: GeminiLook; label: string }[] = [
  { id: 'ghost', label: 'Shop photo' },
  { id: 'flat', label: 'Hanging flat' },
  { id: 'held', label: 'Held up' },
];

const POSE: Record<GeminiLook, { upper: string; bottoms: string }> = {
  flat: { upper: 'hanging straight and even with any existing sleeves relaxed at the sides, front view, hanger removed, open or closed exactly as in the photo',
    bottoms: 'hanging straight and even, waistband level at the top, front view, hanger removed' },
  held: { upper: 'held up straight by its shoulders and hanging naturally, front view, hem level, no hands or hanger visible',
    bottoms: 'held up by its waistband and hanging naturally, front view, hem level, no hands or hanger visible' },
  ghost: { upper: 'worn by an invisible mannequin with a natural 3D shape, front view, inside back of the neckline visible',
    bottoms: 'worn by an invisible mannequin with a natural 3D shape, front view, no legs or mannequin visible' },
};
const NOUN: Record<string, string> = { tops: 'top', bottoms: 'pair of bottoms (skirt, trousers or shorts, as in the photo)', dresses: 'dress', outerwear: 'jacket', shoes: 'pair of shoes', accessories: 'accessory' };

/** Names the garment so Gemini does not turn, say, a skirt into a blouse. */
export function geminiPrompt(look: GeminiLook, category?: string): string {
  const noun = NOUN[category || ''] || 'garment';
  if (category === 'shoes' || category === 'accessories') return `Turn this into a clean product photo of this exact ${noun}, neatly arranged, front view. ${KEEP}`;
  const bottoms = category === 'bottoms';
  return `Turn this photo into a professional product photo of this ${noun}, freshly ironed with every crease removed, ` +
    `${POSE[look][bottoms ? 'bottoms' : 'upper']}. It must stay the same ${noun}; ` +
    `${bottoms ? 'do not add sleeves, a neckline, a collar or buttons' : 'do not add or remove sleeves'}. ${KEEP}`;
}

const GEMINI_URL = 'https://gemini.google.com/app';

/** Saves/shares the cleaned photo and copies the prompt. Returns a hint for the user. */
export async function sendToGemini(b64: string, look: GeminiLook = 'flat', category?: string): Promise<string> {
  const png = b64.startsWith('iVBOR');
  const name = `wardmatch-garment-${Date.now()}.${png ? 'png' : 'jpg'}`;
  const mime = png ? 'image/png' : 'image/jpeg';
  await Clipboard.setStringAsync(geminiPrompt(look, category));
  if (Platform.OS === 'web') {
    const link = document.createElement('a');
    link.href = `data:${mime};base64,${b64}`;
    link.download = name;
    link.click();
    window.open(GEMINI_URL, '_blank', 'noopener');
    return `Prompt copied and photo downloaded (${name}). In Gemini, attach the photo, paste the prompt, then download the result and tap "Use its result".`;
  }
  const path = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(path, b64, { encoding: FileSystem.EncodingType.Base64 });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(path, { mimeType: mime, dialogTitle: 'Share to Gemini' });
  } else {
    await Linking.openURL(GEMINI_URL);
  }
  return 'Prompt copied. Pick Gemini in the share sheet, paste the prompt, save the result, then tap "Use its result".';
}
