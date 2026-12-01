import { describe, expect, it } from 'vitest';
import { canvasRenderer } from './canvasRenderer';
import { lineBreakUnits } from './textLayout';
import { telopOpacity } from './telopCards';
import { safeRect } from './safeArea';
import { initialProjectData } from './sampleData';
import { AspectRatio, MultilingualSubtitleItem, ProjectData, SupportedLanguage } from '../types';

interface DrawnText {
  text: string;
  size: number;
  font: string;
  fill: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * A stand-in for a canvas 2D context that records every piece of text drawn, with where it lands.
 * Text is measured as 0.6 em per Latin character and 1 em per Japanese one.
 */
function recordingContext() {
  const drawn: DrawnText[] = [];
  const state: Record<string | symbol, unknown> = { font: '10px serif', textAlign: 'start' };
  const saved: Record<string | symbol, unknown>[] = [];
  const sizeOf = (font: string) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
  const measure = (text: string) =>
    Array.from(text).reduce((w, ch) => w + (ch.codePointAt(0)! < 0x2000 ? 0.6 : 1) * sizeOf(String(state.font)), 0);
  const known: Record<string | symbol, unknown> = {
    canvas: { width: 0, height: 0 },
    measureText: (text: string) => ({ width: measure(text) }),
    fillText: (text: string, x: number, y: number) => {
      const size = sizeOf(String(state.font));
      const width = measure(text);
      const align = state.textAlign;
      const left = align === 'center' ? x - width / 2 : align === 'right' || align === 'end' ? x - width : x;
      drawn.push({
        text,
        size,
        font: String(state.font),
        fill: String(state.fillStyle),
        left,
        right: left + width,
        top: y - size * 0.88,
        bottom: y + size * 0.12,
      });
    },
    save: () => saved.push({ ...state }),
    restore: () => Object.assign(state, saved.pop()),
    createRadialGradient: () => ({ addColorStop: () => {} }),
  };
  const ctx = new Proxy(known, {
    get: (target, prop) => (prop in target ? target[prop] : prop in state ? state[prop] : () => {}),
    set: (_, prop, value) => {
      state[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, drawn };
}

/** The sample project without its photos (there is no image decoder here), in `aspectRatio` */
function sampleProject(aspectRatio: AspectRatio, parts: Partial<ProjectData> = {}): ProjectData {
  return { ...structuredClone(initialProjectData), aspectRatio, videoClips: [], ...parts };
}

/** Every piece of text drawn at each half second of the project */
function textThroughout(project: ProjectData, lang: SupportedLanguage): DrawnText[] {
  const { ctx, drawn } = recordingContext();
  for (let t = 0; t < project.duration; t += 0.5) {
    canvasRenderer.renderFrame(ctx, project, t, lang);
  }
  return drawn;
}

const LONG_JA = '樹齢四百年を超える杉並木が参道を包み込み、厳かな静けさの中で神域へと続く道を照らしています。';
const LONG_EN =
  'Towering cedar trees over four hundred years old line the approach, casting a solemn stillness over the path that leads into the sacred grounds of the inner sanctuary.';

describe('canvasRenderer text layout', () => {
  for (const aspectRatio of ['16:9', '9:16'] as const) {
    for (const lang of ['ja', 'en'] as const) {
      it(`keeps every telop, card and title inside the safe area (${aspectRatio}, ${lang})`, () => {
        const area = safeRect(aspectRatio);
        const project = sampleProject(aspectRatio);
        project.subtitles.push({
          id: 'long',
          startTime: 20,
          duration: 5,
          category: 'commentary',
          text: { ja: LONG_JA, en: LONG_EN },
        });
        const drawn = textThroughout(project, lang);
        expect(drawn.length).toBeGreaterThan(0);
        const outside = drawn.filter(
          (d) =>
            d.left < area.left - 1 || d.right > area.right + 1 || d.top < area.top - 1 || d.bottom > area.bottom + 1,
        );
        expect(outside.map((d) => d.text)).toEqual([]);
      });
    }
  }

  it('draws commentary large enough to read on a phone', () => {
    for (const [aspectRatio, minSize] of [
      ['16:9', 60],
      ['9:16', 64],
    ] as const) {
      const project = sampleProject(aspectRatio, {
        subtitles: [
          { id: 's', startTime: 0, duration: 5, category: 'commentary', text: { ja: '杉並木の参道', en: '' } },
        ],
        branding: { ...initialProjectData.branding, opDuration: 0, edDuration: 0 },
      });
      const { ctx, drawn } = recordingContext();
      canvasRenderer.renderFrame(ctx, project, 1, 'ja');
      expect(drawn.map((d) => [d.text, d.size])).toEqual([['杉並木の参道', minSize]]);
    }
  });

  it('never draws text smaller than 20 px (1080p layout)', () => {
    for (const aspectRatio of ['16:9', '9:16'] as const) {
      for (const lang of ['ja', 'en'] as const) {
        const tiny = textThroughout(sampleProject(aspectRatio), lang).filter((d) => d.size < 20);
        expect(tiny.map((d) => `${d.text} (${d.size}px)`)).toEqual([]);
      }
    }
  });

  it('wraps a long opening title onto a second line instead of shrinking it', () => {
    const project = sampleProject('9:16', {
      branding: {
        ...initialProjectData.branding,
        opTitle: { ja: '信州戸隠 五社めぐり 聖地巡礼の旅', en: '' },
        opSubtitle: { ja: '', en: '' },
      },
    });
    const { ctx, drawn } = recordingContext();
    canvasRenderer.renderFrame(ctx, project, project.branding.opDuration / 2, 'ja');
    const title = drawn.filter((d) => d.text !== '⛩️');
    expect(title.length).toBe(2);
    expect(title.every((d) => d.size === 72)).toBe(true);
    const withoutSpaces = (s: string) => s.replace(/\s/g, '');
    expect(withoutSpaces(title.map((d) => d.text).join(''))).toBe(withoutSpaces('信州戸隠 五社めぐり 聖地巡礼の旅'));
  });
});

describe('branding', () => {
  it('draws names and titles in the chosen typeface and colour', () => {
    const project = sampleProject('16:9', {
      branding: {
        ...initialProjectData.branding,
        fontFamily: 'Zen Old Mincho',
        primaryColor: '#3366CC',
        opTitle: { ja: '戸隠', en: '' },
        opSubtitle: { ja: '五社めぐり', en: '' },
      },
    });
    const { ctx, drawn } = recordingContext();
    canvasRenderer.renderFrame(ctx, project, project.branding.opDuration / 2, 'ja');
    const title = drawn.find((d) => d.text === '戸隠');
    const subtitle = drawn.find((d) => d.text === '五社めぐり');
    expect(title?.font).toContain("'Zen Old Mincho'");
    expect(subtitle?.fill).toBe('#3366CC');
  });

  it('falls back to the default look for a colour that is not one', () => {
    const project = sampleProject('16:9', {
      branding: { ...initialProjectData.branding, primaryColor: 'gold', opSubtitle: { ja: '副題', en: '' } },
    });
    const { ctx, drawn } = recordingContext();
    canvasRenderer.renderFrame(ctx, project, project.branding.opDuration / 2, 'ja');
    expect(drawn.find((d) => d.text === '副題')?.fill).toBe('#D4AF37');
  });
});

describe('line breaking', () => {
  it('keeps Japanese words and their particles together', () => {
    expect(lineBreakUnits('樹齢四百年を超える巨大な杉並木が、静寂の参道に厳かな空気を漂わせます。')).toEqual([
      '樹齢四百年を',
      '超える',
      '巨大な',
      '杉並木が、',
      '静寂の',
      '参道に',
      '厳かな',
      '空気を',
      '漂わせます。',
    ]);
    expect(lineBreakUnits('「手水舎」で心身を清めてから参拝しましょう')).toEqual([
      '「手水舎」で',
      '心身を',
      '清めてから',
      '参拝しましょう',
    ]);
  });

  it('keeps Latin words whole, with their spaces', () => {
    expect(lineBreakUnits('Access to 戸隠神社, 9:00 - 17:00')).toEqual([
      'Access ',
      'to ',
      '戸隠神社',
      ', ',
      '9:00 ',
      '- ',
      '17:00',
    ]);
  });

  it('ends a telop line after 、 rather than in the middle of a word', () => {
    const text = '樹齢四百年を超える巨大な杉並木が、静寂の参道に厳かな空気を漂わせます。';
    const lines = (aspectRatio: AspectRatio) => {
      const project = sampleProject(aspectRatio, {
        subtitles: [{ id: 's', startTime: 0, duration: 5, category: 'commentary', text: { ja: text, en: '' } }],
        branding: { ...initialProjectData.branding, opDuration: 0, edDuration: 0 },
      });
      const { ctx, drawn } = recordingContext();
      canvasRenderer.renderFrame(ctx, project, 1, 'ja');
      return drawn.map((d) => d.text);
    };
    expect(lines('16:9')).toEqual(['樹齢四百年を超える巨大な杉並木が、', '静寂の参道に厳かな空気を漂わせます。']);
    // Narrower on Shorts: three lines, each ending between phrases
    expect(lines('9:16')).toEqual(['樹齢四百年を超える巨大な', '杉並木が、静寂の参道に', '厳かな空気を漂わせます。']);
  });
});

describe('telopOpacity', () => {
  const telop = (id: string, startTime: number, duration: number, category = 'commentary' as const) =>
    ({ id, startTime, duration, category, text: { ja: id, en: '' } }) as MultilingualSubtitleItem;

  it('fades a telop in and out', () => {
    const a = telop('a', 2, 4);
    expect(telopOpacity([a], a, 2)).toBe(0);
    expect(telopOpacity([a], a, 2.15)).toBeCloseTo(0.5);
    expect(telopOpacity([a], a, 4)).toBe(1);
    expect(telopOpacity([a], a, 5.85)).toBeCloseTo(0.5);
  });

  it('changes straight to the next telop of the same kind, without a blink', () => {
    const first = telop('first', 2, 3);
    const second = telop('second', 5, 3);
    const both = [first, second];
    expect(telopOpacity(both, first, 4.95)).toBe(1);
    expect(telopOpacity(both, second, 5)).toBe(1);
    // ...but still fades in at the start of the first and out at the end of the last
    expect(telopOpacity(both, first, 2)).toBe(0);
    expect(telopOpacity(both, second, 7.85)).toBeCloseTo(0.5);
    // A card of another kind starting there fades in as usual
    const card = telop('card', 5, 3, 'sanctuary_header' as never);
    expect(telopOpacity([first, card], card, 5)).toBe(0);
  });

  it('fades a very short telop over a third of its length', () => {
    const blink = telop('blink', 0, 0.6);
    expect(telopOpacity([blink], blink, 0.1)).toBeCloseTo(0.5);
    expect(telopOpacity([blink], blink, 0.3)).toBe(1);
  });
});
