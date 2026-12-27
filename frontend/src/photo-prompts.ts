import type { Fit } from './mannequin-fit';

export type Look = 'flat' | 'held' | 'ghost';
type Suggestion = { category: string | null; color: string; tags: string[]; needs_bottom: boolean; confidence: number; needs_review: boolean; guesses?: Record<string, string>; /** Read by the photo service, which is reliable. */ read?: boolean };
export type PhotoService = { url: string; code: string };
/** Each job of public/photo/worker.js: what goes in, what comes out. Pictures are base64. */
export type PhotoJobs = {
  clean: [{ image: string }, { image_b64: string; cropped: boolean }];
  classify: [{ image: string }, Suggestion];
  read: [{ image: string; service: PhotoService }, Suggestion];
  cutout: [{ image: string; enhance: boolean }, { image_b64: string; fit: Fit }];
  enhance: [{ image: string }, { image_b64: string }];
  rotate: [{ image: string; degrees: number }, { image_b64: string }];
  redraw: [{ image: string; prompt: string; category?: string; refining: boolean; /** The person's own Hugging Face key, for a higher daily limit. */ token?: string; /** The person's own photo service, used instead of the public demo. */ service?: PhotoService }, { image_b64: string; different_garment: boolean }];
};
export type DevicePhotos = <J extends keyof PhotoJobs>(job: J, input: PhotoJobs[J][0]) => Promise<PhotoJobs[J][1]>;

// Same wording as backend/garment_prompts.py; tests compare the two.
const NOUNS: Record<string, string[]> = { // first entry is the fallback
  tops: ['top', 't-shirt', 'shirt', 'blouse', 'sweater', 'hoodie', 'kurta', 'kurti'],
  bottoms: ['pair of bottoms', 'skirt', 'trousers', 'jeans', 'shorts', 'palazzo'],
  dresses: ['dress', 'gown', 'jumpsuit', 'saree', 'lehenga'],
  outerwear: ['jacket', 'coat', 'blazer', 'cardigan'],
  shoes: ['pair of shoes', 'sneakers', 'sandals', 'boots'],
  accessories: ['accessory', 'handbag', 'hat', 'belt', 'scarf', 'jewelry'],
};

export function garmentNoun(category?: string, tags: string[] = []): string {
  if (!category || !NOUNS[category]) return 'garment';
  const text = tags.join(' ').toLowerCase();
  return NOUNS[category].slice(1).find(noun => text.includes(noun)) || NOUNS[category][0];
}

export function lookPrompt(look: Look, category?: string, tags: string[] = []): string {
  const noun = garmentNoun(category, tags);
  if (category === 'shoes' || category === 'accessories') {
    return `Clean product photo of this exact ${noun}, neatly arranged, front view. Keep it the same ${noun} with the same shape, colour, material and details. Plain white background.`;
  }
  let pose: string, fixed: string;
  if (category === 'bottoms') {
    pose = {
      flat: 'let it hang straight and even, waistband level at the top, as a clean online-shop photo, front view',
      held: 'show it hanging straight down as if held by its waistband, front view, no hands or hanger',
      ghost: "show it as if worn by an invisible person: upright, symmetrical, filled out in a natural 3D shape with soft folds, like a fashion shop's product photo, front view, waistband level at the top, no mannequin, legs or skin visible",
    }[look];
    fixed = 'Remove any hanger. Do not add sleeves, a neckline, a collar or buttons. ';
  } else {
    const sleeves = category && ['tops', 'dresses', 'outerwear'].includes(category) ? 'existing sleeves ' : 'sleeves, if it has any, ';
    pose = {
      flat: `let it hang straight and even, ${sleeves}relaxed at the sides, as a clean online-shop photo, front view`,
      held: `show it hanging straight down as if held by its shoulders, front view, ${sleeves}hanging straight, no hands or hanger`,
      ghost: "show it as if worn by an invisible person: upright, symmetrical, filled out in a natural 3D shape with soft folds, like a fashion shop's product photo, front view, no mannequin, neck, arms or skin visible",
    }[look];
    fixed = 'Remove any hanger. Keep it open or closed as it is. Do not add or remove sleeves, collar or buttons. ';
  }
  return `Iron this ${noun}: remove all wrinkles and ${pose}. It must stay the same ${noun}. ${fixed}`
    + 'Brighten the light. Keep the same width, proportions, full length, colour, fabric, pattern size, trims, embroidery and print exactly the same. Plain white background.';
}

/**
 * Worn look for the small model of photo-service/, which draws a stand or a person as soon as the words hint at one.
 * It draws on a bright backdrop that cutFromKey() removes, because white clothes get lost on white.
 */
export function packshotPrompt(category?: string, tags: string[] = [], color = ''): string {
  const key = /green|olive|teal|mint|sage|lime|turquoise|emerald|aqua|cyan/i.test(color) ? 'flat bright magenta (#ff00c8)' : 'flat bright green (#00c040)';
  const backdrop = `The whole background is one single even colour, ${key}, with no shadow, gradient or reflection.`;
  if (category === 'shoes' || category === 'accessories') return lookPrompt('ghost', category, tags).replace('Plain white background.', backdrop);
  const noun = garmentNoun(category, tags), bottoms = category === 'bottoms';
  const shape = bottoms ? 'gentle folds and light shading, waistband level at the top. The waistband is open and empty: through it you see only the inside back'
    : 'rounded shoulders, a softly shaped waist, gentle folds and light shading, sleeves, if it has any, hanging relaxed at the sides. The neckline is open and empty: through it you see only the inside back';
  return `Isolated packshot of only this ${noun}, cut out on a ${key} chroma key background. Iron it: remove all wrinkles. Upright, symmetrical, front view, filled out in a natural 3D shape with ${shape} of the ${noun}. It must stay the same ${noun}. Remove any hanger. `
    + (bottoms ? '' : 'Keep it open or closed as it is. Do not add or remove sleeves, collar or buttons. ')
    + `Brighten the light. Keep the same width, proportions, full length, colour, fabric, pattern size, trims, embroidery and print exactly the same. ${backdrop}`;
}

export const refinePrompt = (instruction: string, category?: string, tags: string[] = []) =>
  `${instruction.trim()} Keep everything else about this ${garmentNoun(category, tags)} exactly the same. Plain white background.`;
