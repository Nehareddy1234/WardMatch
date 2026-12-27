// Garment photos are cut out on white, so the page is pure white and the
// clothes sit directly on it. Keep photos off tinted panels.
export const C = {
  surface: '#FFFFFF',
  onSurface: '#171B3A',
  surfaceSecondary: '#F1F3FA',
  surfaceTertiary: '#DDE1F0',
  onSurfaceInverse: '#FFFFFF',
  brand: '#2B3A8C',
  highlight: '#FFC54A',
  borderStrong: '#8A90AE',
  divider: '#DDE1F0',
  muted: '#565C7A',
  success: '#1F6B45',
  error: '#B3261E',
};

export const SP = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 };

// One family per weight: native platforms cannot synthesise weights reliably.
export const F = {
  regular: 'FamiljenGrotesk_400Regular',
  medium: 'FamiljenGrotesk_500Medium',
  bold: 'FamiljenGrotesk_700Bold',
};

export const WIDE = 900;

export const CATEGORIES = ['all', 'tops', 'bottoms', 'dresses', 'outerwear', 'shoes', 'accessories'];
