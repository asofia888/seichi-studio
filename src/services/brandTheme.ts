/**
 * The look of the telops, cards and titles, from the project's branding: the typeface of names
 * and titles, the main colour (lines, labels, the gold of the default look), the accent (the
 * vermilion of etiquette cards and map pins) and the dark of the card backgrounds.
 */
import { BrandingSettings } from '../types';

/** The branding settings that make the look */
export type BrandLook = Pick<BrandingSettings, 'fontFamily' | 'primaryColor' | 'accentColor' | 'darkColor'>;

export const DEFAULT_LOOK: BrandLook = {
  fontFamily: 'Shippori Mincho',
  primaryColor: '#D4AF37',
  accentColor: '#C84B31',
  darkColor: '#0D0F12',
};

/** Typefaces offered for names and titles (all loaded by index.html) */
export const DISPLAY_FONTS: { family: BrandingSettings['fontFamily']; label: string }[] = [
  { family: 'Shippori Mincho', label: 'しっぽり明朝（端正）' },
  { family: 'Zen Old Mincho', label: 'Zen オールド明朝（古風）' },
  { family: 'Noto Serif JP', label: 'Noto Serif JP（すっきり）' },
];

export interface BrandTheme {
  primary: string;
  /** The main colour lightened, for values written under a label (御祭神, ご利益) */
  primaryLight: string;
  accent: string;
  dark: string;
  /** CSS font family list for names and titles */
  displayFont: string;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#rgb` or `#rrggbb` as [r, g, b], or null when it is not one */
function parseHex(hex: string): [number, number, number] | null {
  if (!HEX.test(hex)) return null;
  const digits =
    hex.length === 4
      ? hex
          .slice(1)
          .split('')
          .map((d) => d + d)
          .join('')
      : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16)) as [number, number, number];
}

const toHex = (rgb: number[]) =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** `hex` if it is a colour, otherwise `fallback` */
const colourOr = (hex: string, fallback: string) => (parseHex(hex) ? hex : fallback);

/** The colour at `alpha` opacity, for the canvas */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex) ?? [0, 0, 0];
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** The colour mixed with white by `amount` (0 = as it is, 1 = white) */
export function lighten(hex: string, amount: number): string {
  const rgb = parseHex(hex) ?? [0, 0, 0];
  return toHex(rgb.map((v) => v + (255 - v) * amount));
}

/**
 * Relative luminance (WCAG 2), 0 = black to 1 = white: used to warn when the card background is
 * too light for the white text drawn on it
 */
export function luminance(hex: string): number {
  const rgb = parseHex(hex) ?? [0, 0, 0];
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function brandTheme(branding: BrandLook): BrandTheme {
  const primary = colourOr(branding.primaryColor, DEFAULT_LOOK.primaryColor);
  const family = DISPLAY_FONTS.some((f) => f.family === branding.fontFamily)
    ? branding.fontFamily
    : DEFAULT_LOOK.fontFamily;
  return {
    primary,
    primaryLight: lighten(primary, 0.45),
    accent: colourOr(branding.accentColor, DEFAULT_LOOK.accentColor),
    dark: colourOr(branding.darkColor, DEFAULT_LOOK.darkColor),
    // Japanese falls back to the other Mincho faces, then to the system's
    displayFont: `'${family}', 'Noto Serif JP', serif`,
  };
}
