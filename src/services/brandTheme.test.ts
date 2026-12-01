import { describe, expect, it } from 'vitest';
import { brandTheme, DEFAULT_LOOK, lighten, luminance, withAlpha } from './brandTheme';

describe('brandTheme', () => {
  it('makes the default look from the default branding', () => {
    const theme = brandTheme(DEFAULT_LOOK);
    expect(theme.primary).toBe('#D4AF37');
    expect(theme.accent).toBe('#C84B31');
    expect(theme.displayFont).toBe("'Shippori Mincho', 'Noto Serif JP', serif");
    // Close to the light gold the cards always used (#E8D595)
    expect(theme.primaryLight).toBe('#E7D391');
  });

  it('keeps the default for anything that is not a colour or an offered typeface', () => {
    const theme = brandTheme({
      fontFamily: 'Comic Sans' as never,
      primaryColor: 'red',
      accentColor: '#12',
      darkColor: '#123',
    });
    expect(theme.primary).toBe('#D4AF37');
    expect(theme.accent).toBe('#C84B31');
    expect(theme.dark).toBe('#123');
    expect(theme.displayFont).toContain("'Shippori Mincho'");
  });
});

describe('colour helpers', () => {
  it('adds opacity and lightens', () => {
    expect(withAlpha('#D4AF37', 0.35)).toBe('rgba(212, 175, 55, 0.35)');
    expect(withAlpha('#fff', 1)).toBe('rgba(255, 255, 255, 1)');
    expect(lighten('#000000', 0.5)).toBe('#808080');
  });

  it('measures how light a colour is', () => {
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#FFFFFF')).toBeCloseTo(1);
    expect(luminance('#0D0F12')).toBeLessThan(0.01);
  });
});
