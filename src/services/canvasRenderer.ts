/**
 * Canvas Renderer for Sacred Sanctuary Studio
 * High fidelity 60/30fps rendering engine for 16:9 and 9:16
 * Handles Ken Burns photo pan/zoom, traditional shrine borders,
 * multi-language telops, etiquette tips, and access cards.
 */
import { ProjectData, MultilingualSubtitleItem, AccessCardItem, SupportedLanguage } from '../types';
import { audioEngine } from './audioEngine';
import {
  clipSoundSpan,
  clipSpeed,
  colorAdjustment,
  pictureAt,
  pictureLayers,
  PictureLayer,
  soundEnvelopeAt,
} from './composition';
import { safeRect, SafeRect } from './safeArea';

export interface DecodedFrame {
  image: CanvasImageSource;
  width: number;
  height: number;
}

export interface ExportRenderOptions {
  /** Frame decoded for this timestamp, per video clip on screen (null if it could not be decoded) */
  videoFrames: Map<string, DecodedFrame | null>;
  /** Output pixels per layout pixel: 2 renders the 1920x1080 layout as 3840x2160 (default 1) */
  pixelScale?: number;
}

/** How dark the vignette makes the edges of the picture when the project does not say (0 to 1) */
export const DEFAULT_VIGNETTE = 0.65;

// Japanese characters that must not begin a line (kinsoku): they stay at the end of the previous line
const NO_LINE_START = '、。，．,.・：；？！!?ー～〜」』）】〕〉》ゝゞぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ';
// ...and ones that must not end a line: they go to the next line with what they open
const NO_LINE_END = '「『（【〔〈《';
// Punctuation that ends a clause: a good place for a line to end, and where a phrase never continues
const CLAUSE_END = '、。，．！？';
// A line that has to break ends after the last of these, if that keeps it at least half full
const PREFERRED_LINE_END = '、。，．,！？!?;；」』）】';

const HIRAGANA = /^[ぁ-ゟ]+$/u;
const KANJI = /^[一-鿿々〆]+$/u;
const ENDS_WITH_KANJI = /[一-鿿々〆]$/u;

const wordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/**
 * Japanese text as phrases that a line break should not split: each word together with the
 * particles and endings after it (「参道に」「厳かな」「漂わせます。」), kanji compounds whole
 * (「杉並木」「二礼二拍手一礼」), brackets with what they enclose. Without a word segmenter in
 * the browser, every character is its own piece, as before.
 */
function japanesePhrases(run: string): string[] {
  if (!wordSegmenter) return Array.from(run);
  const phrases: string[] = [];
  for (const { segment } of wordSegmenter.segment(run)) {
    const prev = phrases[phrases.length - 1];
    const last = prev?.slice(-1) ?? '';
    const joinsPrevious =
      prev !== undefined &&
      (NO_LINE_END.includes(last) ||
        Array.from(segment).every((ch) => NO_LINE_START.includes(ch)) ||
        (!CLAUSE_END.includes(last) &&
          (HIRAGANA.test(segment) || (KANJI.test(segment) && ENDS_WITH_KANJI.test(prev)))));
    if (joinsPrevious) phrases[phrases.length - 1] = prev + segment;
    else phrases.push(segment);
  }
  return phrases;
}

/**
 * The pieces a line may break between: Latin words with their trailing space, runs of white
 * space, and Japanese phrases
 */
export function lineBreakUnits(text: string): string[] {
  return (text.match(/[^\s　-鿿＀-￯]+\s*|\s+|[　-鿿＀-￯]+/gu) || []).flatMap((t) =>
    /^[　-鿿＀-￯]/u.test(t) && !/^\s/u.test(t) ? japanesePhrases(t) : [t],
  );
}

export class CanvasRenderer {
  private imageCache: Map<string, HTMLImageElement> = new Map();
  private videoCache: Map<string, HTMLVideoElement> = new Map();

  /**
   * Load an image into the cache and wait until it can be drawn
   */
  public async preloadImage(url: string): Promise<HTMLImageElement> {
    const img = this.cachedImage(url);
    await img.decode(); // rejects if the image is broken
    return img;
  }

  /** Cached image for a URL: starts loading on first use and returns null until it is ready */
  private getLoadedImage(url: string): HTMLImageElement | null {
    const img = this.cachedImage(url);
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  private cachedImage(url: string): HTMLImageElement {
    let img = this.imageCache.get(url);
    if (!img) {
      img = new Image();
      // Loading finishes after the frame was drawn without it; while paused nothing else would redraw it
      img.addEventListener('load', () => this.onVideoFrameReady?.());
      img.src = url;
      this.imageCache.set(url, img);
    }
    return img;
  }

  /**
   * Break text into lines no wider than maxWidth in the current ctx.font.
   * Latin text breaks at spaces and Japanese between phrases, so a word is never cut in two
   * (「厳か｜な」); a line that has to break ends at a comma or 、。 when that keeps it at least
   * half full. Text beyond maxLines is cut off with an ellipsis.
   */
  private wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
    const fits = (s: string) => ctx.measureText(s).width <= maxWidth;
    // A piece wider than a line is split anyway
    const tokens = lineBreakUnits(text).flatMap((t) => (fits(t.trimEnd()) ? [t] : Array.from(t)));

    const lines: string[] = [];
    let line: string[] = []; // the pieces on the line being filled
    const textOf = (pieces: string[]) => pieces.join('');
    const startLine = (pieces: string[]) => (pieces.length > 0 ? [pieces[0].trimStart(), ...pieces.slice(1)] : []);
    // Where to end the line instead, after a clause: the number of pieces it keeps, or 0 for none
    const clauseBreak = (pieces: string[], next: string) => {
      for (let keep = pieces.length - 1; keep > 0; keep--) {
        const kept = textOf(pieces.slice(0, keep)).trimEnd();
        if (!PREFERRED_LINE_END.includes(kept.slice(-1))) continue;
        if (ctx.measureText(kept).width < maxWidth / 2) return 0;
        return fits((textOf(startLine(pieces.slice(keep))) + next).trimEnd()) ? keep : 0;
      }
      return 0;
    };

    for (const token of tokens) {
      if (token.includes('\n')) {
        lines.push(textOf(line).trimEnd());
        line = [];
        continue;
      }
      if (textOf(line).trim() && !fits((textOf(line) + token).trimEnd()) && !NO_LINE_START.includes(token[0])) {
        const keep = clauseBreak(line, token);
        if (keep > 0) {
          lines.push(textOf(line.slice(0, keep)).trimEnd());
          line = [...startLine(line.slice(keep)), token];
        } else {
          lines.push(textOf(line).trimEnd());
          line = startLine([token]);
        }
      } else {
        line.push(token);
      }
    }
    if (textOf(line).trim()) lines.push(textOf(line).trimEnd());

    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    let last = Array.from(kept[maxLines - 1]);
    while (last.length > 0 && !fits(last.join('') + '…')) last.pop();
    kept[maxLines - 1] = last.join('') + '…';
    return kept;
  }

  /**
   * Draw one line of text, shrinking the font (down to minSize) so it fits maxWidth,
   * then cutting it off with an ellipsis if it still does not fit.
   * `font` is a CSS font string with "{size}" where the pixel size goes.
   */
  private drawFittedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    font: string,
    size: number,
    minSize: number,
  ) {
    let px = size;
    ctx.font = font.replace('{size}', String(px));
    while (px > minSize && ctx.measureText(text).width > maxWidth) {
      px -= 1;
      ctx.font = font.replace('{size}', String(px));
    }
    ctx.fillText(this.wrapText(ctx, text, maxWidth, 1)[0] ?? '', x, y);
  }

  /**
   * Preload or retrieve video element
   */
  public getVideoElement(id: string, url: string): HTMLVideoElement {
    let vid = this.videoCache.get(id);
    if (!vid) {
      vid = document.createElement('video');
      vid.crossOrigin = 'anonymous';
      vid.playsInline = true;
      vid.src = url;
      // Loading and seeking finish after the frame was drawn; while paused nothing else would redraw it
      vid.addEventListener('loadeddata', () => this.onVideoFrameReady?.());
      vid.addEventListener('seeked', () => this.onVideoFrameReady?.());
      this.videoCache.set(id, vid);
      audioEngine.connectMediaElement(vid); // so the level meter includes the clip's own sound
    }
    return vid;
  }

  /** Called when the preview has something new to show: a video finished loading or seeking, or a photo finished loading */
  public onVideoFrameReady: (() => void) | null = null;

  /**
   * Main render method for a specific frame.
   * Without `exportOptions` it renders the live preview and drives the <video> elements;
   * with them it renders an export frame and leaves the preview's <video> elements untouched.
   */
  public renderFrame(
    ctx: CanvasRenderingContext2D,
    project: ProjectData,
    currentTime: number,
    displayLang: SupportedLanguage = 'ja',
    isPlaying: boolean = false,
    exportOptions?: ExportRenderOptions,
  ) {
    const isLandscape = project.aspectRatio === '16:9';
    const W = isLandscape ? 1920 : 1080;
    const H = isLandscape ? 1080 : 1920;
    // Text and cards stay where YouTube's player never covers them (on Shorts: its buttons and captions)
    const area = safeRect(project.aspectRatio);

    // Ensure canvas dimensions match target; everything is laid out in W x H and scaled to it
    const pixelScale = exportOptions?.pixelScale ?? 1;
    if (ctx.canvas.width !== W * pixelScale || ctx.canvas.height !== H * pixelScale) {
      ctx.canvas.width = W * pixelScale;
      ctx.canvas.height = H * pixelScale;
    }
    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);

    const picture = pictureAt(project, currentTime);
    const layers = pictureLayers(picture);
    if (!exportOptions) {
      // Only the clips on screen may play; any other video (e.g. the previous clip) must stop, or its sound keeps going
      const onScreen = new Set(layers.map((l) => l.clip.id));
      for (const [id, vid] of this.videoCache) {
        if (!onScreen.has(id) && !vid.paused) vid.pause();
      }
    }

    // 1. Clear background (Deep sacred charcoal #0b0d11)
    ctx.fillStyle = '#0b0d11';
    ctx.fillRect(0, 0, W, H);

    // 2. Render OP if within opening time
    if (project.branding.opDuration > 0 && currentTime < project.branding.opDuration) {
      this.renderOpeningCard(ctx, project, currentTime, W, H, area, displayLang);
      return;
    }

    // 3. Render ED if within ending time
    const edStart = project.duration - project.branding.edDuration;
    if (project.branding.edDuration > 0 && currentTime >= edStart) {
      this.renderEndingCard(ctx, project, currentTime - edStart, W, H, area, displayLang);
      return;
    }

    // 4. The clips on screen (two while one dissolves into the next, then the B-roll) with the
    // vignette over them, and the dip of a fade transition over everything.
    // Where no clip is placed the frame stays dark, in the preview exactly as in the export.
    for (const layer of layers) {
      this.renderLayer(ctx, project, layer, currentTime, W, H, isPlaying, exportOptions);
    }
    if (layers.length > 0) {
      this.renderVignette(ctx, W, H, project.vignette ?? DEFAULT_VIGNETTE);
    }
    if (picture.dip && picture.dip.alpha > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, picture.dip.alpha);
      ctx.fillStyle = picture.dip.color === 'white' ? '#FFFFFF' : '#000000';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // 5. Render Subtitles / Shrine Cards (if not hidden)
    const isSubtitlesMuted = project.mutedTracks?.subtitles === true;
    if (!isSubtitlesMuted) {
      const activeSubs = project.subtitles.filter(
        (s) => currentTime >= s.startTime && currentTime < s.startTime + s.duration,
      );

      for (const sub of activeSubs) {
        if (sub.category === 'sanctuary_header') {
          this.renderSanctuaryHeaderCard(ctx, sub, area, isLandscape, displayLang);
        } else if (sub.category === 'etiquette_tip') {
          this.renderEtiquetteTipCard(ctx, sub, area, isLandscape, displayLang);
        } else {
          this.renderCommentarySubtitle(ctx, sub, area, isLandscape, displayLang);
        }
      }

      // 6. Render Access Guide Card (simple pin map or uploaded map image + info)
      const activeAccessCard = project.accessCards.find(
        (a) => currentTime >= a.startTime && currentTime < a.startTime + a.duration,
      );
      if (activeAccessCard) {
        this.renderAccessCard(ctx, activeAccessCard, currentTime, area, isLandscape, displayLang);
      }
    }
  }

  // Colour-corrected clips are drawn here first, so their tint touches only their own picture
  private scratchCanvas: HTMLCanvasElement | null = null;

  /**
   * Draw one clip at its opacity, with its colour correction
   */
  private renderLayer(
    ctx: CanvasRenderingContext2D,
    project: ProjectData,
    layer: PictureLayer,
    currentTime: number,
    W: number,
    H: number,
    isPlaying: boolean,
    exportOptions?: ExportRenderOptions,
  ) {
    if (!exportOptions) this.syncPreviewVideo(project, layer, currentTime, isPlaying);

    const { filter, tint } = colorAdjustment(layer.clip);
    if (!filter && !tint) {
      ctx.save();
      ctx.globalAlpha = layer.alpha;
      this.renderClip(ctx, layer, W, H, exportOptions);
      ctx.restore();
      return;
    }

    if (!this.scratchCanvas) this.scratchCanvas = document.createElement('canvas');
    const scratch = this.scratchCanvas;
    if (scratch.width !== ctx.canvas.width || scratch.height !== ctx.canvas.height) {
      scratch.width = ctx.canvas.width;
      scratch.height = ctx.canvas.height;
    }
    const sctx = scratch.getContext('2d')!;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, scratch.width, scratch.height);
    sctx.setTransform(ctx.getTransform());
    sctx.filter = filter ?? 'none';
    this.renderClip(sctx, layer, W, H, exportOptions);
    sctx.filter = 'none';
    if (tint) {
      sctx.globalCompositeOperation = 'multiply';
      sctx.fillStyle = tint;
      sctx.fillRect(0, 0, W, H);
      sctx.globalCompositeOperation = 'source-over';
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = layer.alpha;
    ctx.drawImage(scratch, 0, 0);
    ctx.restore();
  }

  /** Keep a preview <video> playing (or paused) at the moment, speed and volume the layer calls for */
  private syncPreviewVideo(project: ProjectData, layer: PictureLayer, currentTime: number, isPlaying: boolean) {
    const clip = layer.clip;
    if (clip.type !== 'video' || !clip.dataUrl) return;
    const vid = this.getVideoElement(clip.id, clip.dataUrl);

    const speed = clipSpeed(clip);
    if (vid.playbackRate !== speed) vid.playbackRate = speed;
    // The export changes the pitch along with the speed, so the preview does too
    vid.preservesPitch = false;
    const envelope = soundEnvelopeAt(clipSoundSpan(project, clip), currentTime);
    vid.volume = Math.max(0, Math.min(1, (clip.volume ?? 1) * envelope));

    if (isPlaying && vid.paused && vid.readyState >= 2) {
      vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
    if (Math.abs(vid.currentTime - layer.sourceTime) > 0.3) {
      vid.currentTime = layer.sourceTime;
    }
  }

  /**
   * Render Media Clip (Video or Photo with Ken Burns effect)
   */
  private renderClip(
    ctx: CanvasRenderingContext2D,
    layer: PictureLayer,
    W: number,
    H: number,
    exportOptions?: ExportRenderOptions,
  ) {
    const clip = layer.clip;

    if (clip.type === 'image' && clip.dataUrl) {
      const img = this.getLoadedImage(clip.dataUrl);

      if (img) {
        ctx.save();

        // Ken Burns effect calculation (switched off: the photo stays still)
        const kb = clip.kenBurns || { enabled: true, scaleStart: 1.0, scaleEnd: 1.15, panX: 3, panY: 2 };
        const motion = kb.enabled === false ? null : kb;
        const ease = this.easeInOutQuad(layer.progress);
        const scale = motion ? motion.scaleStart + (motion.scaleEnd - motion.scaleStart) * ease : 1;
        const panX = motion ? ((motion.panX * ease) / 100) * W : 0;
        const panY = motion ? ((motion.panY * ease) / 100) * H : 0;

        // Custom focal target shift (if focal point is specified)
        const focusShiftX = motion?.focusPoint ? (0.5 - motion.focusPoint.x) * (scale - 1) * W * 0.8 : 0;
        const focusShiftY = motion?.focusPoint ? (0.5 - motion.focusPoint.y) * (scale - 1) * H * 0.8 : 0;

        ctx.translate(W / 2 + panX + focusShiftX, H / 2 + panY + focusShiftY);
        ctx.scale(scale, scale);

        // Aspect fit cover
        const imgRatio = img.naturalWidth / img.naturalHeight;
        const screenRatio = W / H;
        let drawW = W;
        let drawH = H;
        if (imgRatio > screenRatio) {
          drawH = H;
          drawW = H * imgRatio;
        } else {
          drawW = W;
          drawH = W / imgRatio;
        }

        ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
      }
    } else if (clip.type === 'video' && exportOptions) {
      // Export: draw the frame decoded for exactly this timestamp
      const frame = exportOptions.videoFrames.get(clip.id);
      if (frame) {
        this.drawCover(ctx, frame.image, frame.width, frame.height, W, H);
      }
    } else if (clip.type === 'video' && clip.dataUrl) {
      const vid = this.getVideoElement(clip.id, clip.dataUrl);
      if (vid.readyState >= 2) {
        this.drawCover(ctx, vid, vid.videoWidth || W, vid.videoHeight || H, W, H);
      }
    }
  }

  /** Draw a source scaled to fill the W x H frame (cropping the overflow), centered */
  private drawCover(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    W: number,
    H: number,
  ) {
    const srcRatio = srcW / srcH;
    let dw = W;
    let dh = H;
    if (srcRatio > W / H) {
      dw = H * srcRatio;
    } else {
      dh = W / srcRatio;
    }
    ctx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }

  /**
   * Vignette: darkens the edges of the picture by up to `strength` (0 = none)
   */
  private renderVignette(ctx: CanvasRenderingContext2D, W: number, H: number, strength: number) {
    if (strength <= 0) return;
    const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H * 0.85);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${Math.min(1, strength)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  /**
   * 1. 聖地名カード (Sanctuary Header Card), at the top left of the safe area
   */
  private renderSanctuaryHeaderCard(
    ctx: CanvasRenderingContext2D,
    sub: MultilingualSubtitleItem,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    ctx.save();

    const name = sub.sanctuaryMeta?.name[lang] || sub.text[lang] || sub.text.ja;
    const location = sub.sanctuaryMeta?.location[lang] || sub.sanctuaryMeta?.location.ja || '';
    const deity = sub.sanctuaryMeta?.deity[lang] || sub.sanctuaryMeta?.deity.ja || '';
    const blessing = sub.sanctuaryMeta?.blessing[lang] || sub.sanctuaryMeta?.blessing.ja || '';

    if (isLandscape) {
      // 16:9 Landscape Card: traditional plaque at the top left
      const cardW = 900;
      const cardH = 344;
      const x = area.left;
      const y = area.top;

      // Dark lacquered wood background with gold borders
      ctx.fillStyle = 'rgba(11, 14, 18, 0.88)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 10);
      ctx.fill();

      // Gold border
      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Inner thin border
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 10, y + 10, cardW - 20, cardH - 20);

      // Vermilion accent seal
      ctx.fillStyle = '#C84B31';
      ctx.fillRect(x + 34, y + 34, 8, 62);

      // Title (Shrine Name)
      const textLeft = x + 62;
      const textRight = x + cardW - 40;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      this.drawFittedText(
        ctx,
        name,
        textLeft,
        y + 88,
        textRight - textLeft,
        `bold {size}px 'Shippori Mincho', 'Noto Serif JP', serif`,
        64,
        40,
      );

      // Location
      if (location) {
        ctx.fillStyle = '#D4AF37';
        this.drawFittedText(
          ctx,
          `📍 ${location}`,
          textLeft,
          y + 144,
          textRight - textLeft,
          `500 {size}px 'Noto Serif JP', serif`,
          32,
          24,
        );
      }

      // Divider
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 36, y + 174);
      ctx.lineTo(x + cardW - 36, y + 174);
      ctx.stroke();

      // Labels and values; values start after the widest label so English labels never overlap them
      const labelFont = `600 30px 'Noto Serif JP', serif`;
      const deityLabel = lang === 'ja' ? '【御祭神】' : '【Deity】';
      const blessingLabel = lang === 'ja' ? '【ご利益】' : '【Blessing】';
      ctx.font = labelFont;
      const valueX =
        x + 36 + Math.max(150, Math.max(ctx.measureText(deityLabel).width, ctx.measureText(blessingLabel).width) + 18);

      // Deity (御祭神)
      if (deity) {
        ctx.fillStyle = 'rgba(247, 246, 242, 0.7)';
        ctx.font = labelFont;
        ctx.fillText(deityLabel, x + 36, y + 236);
        ctx.fillStyle = '#F7F6F2';
        this.drawFittedText(
          ctx,
          deity,
          valueX,
          y + 236,
          textRight - valueX,
          `500 {size}px 'Shippori Mincho', serif`,
          34,
          26,
        );
      }

      // Blessings (ご利益)
      if (blessing) {
        ctx.fillStyle = 'rgba(247, 246, 242, 0.7)';
        ctx.font = labelFont;
        ctx.fillText(blessingLabel, x + 36, y + 298);
        ctx.fillStyle = '#E8D595';
        this.drawFittedText(
          ctx,
          blessing,
          valueX,
          y + 298,
          textRight - valueX,
          `500 {size}px 'Shippori Mincho', serif`,
          34,
          26,
        );
      }
    } else {
      // 9:16 Shorts Card: shrine badge across the top of the safe area
      const cardW = area.width;
      const cardH = 430;
      const x = area.left;
      const y = area.top;
      const cx = x + cardW / 2;

      ctx.fillStyle = 'rgba(11, 14, 18, 0.9)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 14);
      ctx.fill();

      ctx.strokeStyle = '#D4AF37';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      const textW = cardW - 64;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      this.drawFittedText(ctx, name, cx, y + 100, textW, `bold {size}px 'Shippori Mincho', serif`, 72, 44);

      if (location) {
        ctx.fillStyle = '#D4AF37';
        this.drawFittedText(ctx, `📍 ${location}`, cx, y + 166, textW, `500 {size}px 'Noto Serif JP', serif`, 40, 28);
      }

      if (deity) {
        ctx.fillStyle = 'rgba(247, 246, 242, 0.7)';
        ctx.font = `600 32px 'Noto Serif JP', serif`;
        ctx.fillText(lang === 'ja' ? '御祭神' : 'Enshrined Deity', cx, y + 246);
        ctx.fillStyle = '#F7F6F2';
        this.drawFittedText(ctx, deity, cx, y + 310, textW, `500 {size}px 'Shippori Mincho', serif`, 46, 30);
      }

      if (blessing) {
        ctx.fillStyle = '#E8D595';
        this.drawFittedText(ctx, blessing, cx, y + 384, textW, `500 {size}px 'Noto Serif JP', serif`, 40, 28);
      }
    }

    ctx.restore();
  }

  /**
   * 2. 解説テロップ (Commentary Subtitle), along the bottom of the safe area
   */
  private renderCommentarySubtitle(
    ctx: CanvasRenderingContext2D,
    sub: MultilingualSubtitleItem,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    const text = sub.text[lang] || sub.text.ja || '';
    if (!text) return;

    ctx.save();

    const fontSize = isLandscape ? 60 : 64;
    ctx.font = `600 ${fontSize}px 'Shippori Mincho', 'Noto Serif JP', serif`;
    ctx.textAlign = 'center';

    // Long lines (English translations especially) wrap; the banner grows upward from the bottom of the safe area
    const paddingX = isLandscape ? 48 : 32;
    const paddingY = Math.round(fontSize * 0.4);
    const lines = this.wrapText(ctx, text, area.width - paddingX * 2, isLandscape ? 3 : 4);
    if (lines.length === 0) {
      ctx.restore();
      return;
    }
    const lineHeight = Math.round(fontSize * 1.35);
    const textWidth = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bannerW = Math.min(area.width, textWidth + paddingX * 2);
    const bannerH = fontSize + paddingY * 2 + (lines.length - 1) * lineHeight;
    const bannerY = area.bottom - bannerH;
    const bannerX = area.centerX - bannerW / 2;

    // Background bar
    ctx.fillStyle = 'rgba(10, 12, 16, 0.85)';
    ctx.beginPath();
    ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 8);
    ctx.fill();

    // Gold top line accent
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bannerX + 18, bannerY);
    ctx.lineTo(bannerX + bannerW - 18, bannerY);
    ctx.stroke();

    // Text shadow and text
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#FFFFFF';
    lines.forEach((l, i) => {
      ctx.fillText(l, area.centerX, bannerY + paddingY + fontSize * 0.85 + i * lineHeight);
    });

    // If English is selected and different from Japanese, show the Japanese smaller above it
    if (lang !== 'ja' && sub.text.ja && sub.text.ja !== text) {
      ctx.shadowBlur = 6;
      ctx.fillStyle = 'rgba(212, 175, 55, 0.9)';
      this.drawFittedText(
        ctx,
        sub.text.ja,
        area.centerX,
        bannerY - 14,
        area.width,
        `400 {size}px 'Noto Serif JP', serif`,
        Math.round(fontSize * 0.55),
        24,
      );
    }

    ctx.restore();
  }

  /**
   * 3. 参拝のポイント/作法の注釈 (Etiquette Tip Card): top right of the safe area (16:9), across its top (9:16)
   */
  private renderEtiquetteTipCard(
    ctx: CanvasRenderingContext2D,
    sub: MultilingualSubtitleItem,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    ctx.save();

    const title = sub.etiquetteTip?.title[lang] || sub.etiquetteTip?.title.ja || '参拝作法・作法心得';
    const detail = sub.etiquetteTip?.detail[lang] || sub.text[lang] || sub.text.ja;

    const cardW = isLandscape ? 760 : area.width;
    const x = isLandscape ? area.right - cardW : area.left;
    const y = area.top;
    const pad = isLandscape ? 24 : 28;

    // Detail text wraps (up to 3 lines) and the card grows to fit it
    const detailSize = isLandscape ? 36 : 44;
    const detailFont = `600 ${detailSize}px 'Shippori Mincho', serif`;
    ctx.font = detailFont;
    const detailLines = this.wrapText(ctx, detail, cardW - pad * 2 - 8, 3);
    const lineHeight = Math.round(detailSize * 1.45);
    const badgeSize = isLandscape ? 28 : 32;
    const badgeH = Math.round(badgeSize * 1.8);
    const firstBaseline = y + pad + badgeH + pad + Math.round(detailSize * 0.85);
    const cardH =
      firstBaseline - y + Math.max(0, detailLines.length - 1) * lineHeight + Math.round(detailSize * 0.3) + pad;

    // Vermilion and Gold shrine scroll banner
    ctx.fillStyle = 'rgba(18, 14, 12, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 10);
    ctx.fill();

    ctx.strokeStyle = '#C84B31'; // Vermilion border
    ctx.lineWidth = 3;
    ctx.stroke();

    // Header badge sized to its title
    const badgeFont = `bold {size}px 'Noto Serif JP', serif`;
    const badgeText = '⛩️ ' + title;
    ctx.font = badgeFont.replace('{size}', String(badgeSize));
    const badgeW = Math.min(
      cardW - pad * 2,
      Math.max(isLandscape ? 240 : 280, ctx.measureText(badgeText).width + badgeSize * 1.2),
    );
    ctx.fillStyle = '#C84B31';
    ctx.beginPath();
    ctx.roundRect(x + pad, y + pad, badgeW, badgeH, 6);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    this.drawFittedText(
      ctx,
      badgeText,
      x + pad + badgeW / 2,
      y + pad + badgeH / 2 + Math.round(badgeSize * 0.36),
      badgeW - 20,
      badgeFont,
      badgeSize,
      Math.round(badgeSize * 0.75),
    );

    // Detail text
    ctx.fillStyle = '#F7F6F2';
    ctx.font = detailFont;
    ctx.textAlign = 'left';
    detailLines.forEach((l, i) => ctx.fillText(l, x + pad + 4, firstBaseline + i * lineHeight));

    ctx.restore();
  }

  /**
   * 4. アクセス案内カード (simple pin map or uploaded map image + shrine directions).
   * 16:9: map on the left, directions on the right. 9:16: the card fills the safe area, with the
   * directions under the map, which takes whatever room they leave.
   */
  private renderAccessCard(
    ctx: CanvasRenderingContext2D,
    card: AccessCardItem,
    currentTime: number,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    ctx.save();

    const elapsed = currentTime - card.startTime;
    let alpha = 1.0;
    // Fade in
    if (elapsed < 0.6) alpha = elapsed / 0.6;
    // Fade out
    const remaining = card.startTime + card.duration - currentTime;
    if (remaining < 0.6) alpha = remaining / 0.6;

    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

    const cardW = isLandscape ? 1600 : area.width;
    const cardH = isLandscape ? 880 : area.height;
    const cardX = isLandscape ? area.centerX - cardW / 2 : area.left;
    const cardY = isLandscape ? area.centerY - cardH / 2 : area.top;

    // Card background
    ctx.fillStyle = 'rgba(10, 13, 17, 0.95)';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 18);
    ctx.fill();

    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Title
    const title = card.sanctuaryName[lang] || card.sanctuaryName.ja;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    const heading = lang === 'ja' ? `⛩️ ${title} 参拝アクセス案内` : `⛩️ Access to ${title}`;
    this.drawFittedText(
      ctx,
      heading,
      cardX + cardW / 2,
      cardY + (isLandscape ? 84 : 76),
      cardW - 80,
      `bold {size}px 'Shippori Mincho', serif`,
      isLandscape ? 56 : 46,
      isLandscape ? 36 : 30,
    );

    // Directions, wrapped first: in 9:16 the map gets the room they leave
    const items = [
      { label: lang === 'ja' ? '【所在地】' : '【Address】', val: card.address[lang] || card.address.ja },
      {
        label: lang === 'ja' ? '【最寄り駅/IC】' : '【Transit】',
        val: card.nearestStation[lang] || card.nearestStation.ja,
      },
      { label: lang === 'ja' ? '【駐車場】' : '【Parking】', val: card.parking[lang] || card.parking.ja },
      { label: lang === 'ja' ? '【参拝時間】' : '【Hours】', val: card.visitingHours[lang] || card.visitingHours.ja },
    ];
    const pad = isLandscape ? 56 : 32;
    const mapW = isLandscape ? 760 : cardW - pad * 2;
    const infoX = isLandscape ? cardX + pad + mapW + pad : cardX + pad;
    const infoW = cardX + cardW - pad - infoX;
    const labelSize = 30;
    const valueSize = isLandscape ? 36 : 38;
    const labelFont = `600 ${labelSize}px 'Noto Serif JP', serif`;
    const valueFont = `500 ${valueSize}px 'Shippori Mincho', serif`;
    ctx.font = valueFont;
    const rows = items.map((item) => ({ label: item.label, lines: this.wrapText(ctx, item.val || '-', infoW, 2) }));
    const labelToValue = valueSize + 14;
    const valueLineHeight = Math.round(valueSize * 1.3);
    const rowSpacing = isLandscape ? 64 : 60;
    // From the first label's baseline to the last value's baseline
    const infoSpan = rows.reduce(
      (h, row, i) =>
        h + labelToValue + (row.lines.length - 1) * valueLineHeight + (i < rows.length - 1 ? rowSpacing : 0),
      0,
    );
    const labelAscent = Math.round(labelSize * 0.88);
    const valueDescent = Math.round(valueSize * 0.25);

    // Map container dimension
    const mapX = cardX + pad;
    const mapY = cardY + (isLandscape ? 128 : 108);
    const mapH = isLandscape ? 700 : cardY + cardH - pad - valueDescent - infoSpan - labelAscent - 40 - mapY;

    // Draw Map (uploaded map image, cropped to fill the frame without stretching, or the stylized map)
    if (mapH >= 100) {
      const mapImg =
        card.mapMode === 'custom_image' && card.customMapDataUrl ? this.getLoadedImage(card.customMapDataUrl) : null;
      if (mapImg) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(mapX, mapY, mapW, mapH);
        ctx.clip();
        ctx.translate(mapX, mapY);
        this.drawCover(ctx, mapImg, mapImg.naturalWidth, mapImg.naturalHeight, mapW, mapH);
        ctx.restore();

        // Credit for the uploaded map (e.g. © OpenStreetMap contributors)
        if (card.attribution) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
          ctx.font = `20px sans-serif`;
          ctx.textAlign = 'right';
          ctx.fillText(card.attribution, mapX + mapW - 12, mapY + mapH - 12);
        }
      } else {
        // Simple decorative map with a pin at the coordinates (no map data, so no map credit)
        this.renderStylizedMapProxy(ctx, mapX, mapY, mapW, mapH, card.latLng);
      }
    }

    // Access Information details: each label with its value under it
    let baseline = isLandscape
      ? mapY + (mapH - (labelAscent + infoSpan + valueDescent)) / 2 + labelAscent // centred beside the map
      : mapY + Math.max(0, mapH) + 40 + labelAscent;
    ctx.textAlign = 'left';
    rows.forEach((row, i) => {
      ctx.fillStyle = '#D4AF37';
      ctx.font = labelFont;
      ctx.fillText(row.label, infoX, baseline);

      // Long addresses wrap onto a second line
      ctx.fillStyle = '#F7F6F2';
      ctx.font = valueFont;
      baseline += labelToValue;
      row.lines.forEach((l, j) => ctx.fillText(l, infoX, baseline + j * valueLineHeight));
      baseline += (row.lines.length - 1) * valueLineHeight + (i < rows.length - 1 ? rowSpacing : 0);
    });

    ctx.restore();
  }

  /**
   * Simple decorative map: grid, a river line, and a pin with the coordinates (not real map data)
   */
  private renderStylizedMapProxy(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    latLng: { lat: number; lng: number },
  ) {
    const s = 1.6; // drawn larger than the map's 1:1 design, so the pin and coordinates read on a phone

    // Stylized cartographic background
    ctx.fillStyle = '#1c242c';
    ctx.fillRect(x, y, w, h);

    // Map contour grid
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.12)';
    ctx.lineWidth = 1;
    for (let gx = x; gx < x + w; gx += 40 * s) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy < y + h; gy += 40 * s) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }

    // Stylized river/path curve
    ctx.strokeStyle = 'rgba(70, 130, 180, 0.4)';
    ctx.lineWidth = 6 * s;
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.7);
    ctx.bezierCurveTo(x + w * 0.3, y + h * 0.8, x + w * 0.6, y + h * 0.2, x + w, y + h * 0.4);
    ctx.stroke();

    // Map Pin
    const pinX = x + w / 2;
    const pinY = y + h / 2 - 10 * s;

    // Pin pulse ring
    ctx.strokeStyle = 'rgba(200, 75, 49, 0.5)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.arc(pinX, pinY, 24 * s, 0, Math.PI * 2);
    ctx.stroke();

    // Pin body
    ctx.fillStyle = '#C84B31';
    ctx.beginPath();
    ctx.arc(pinX, pinY - 14 * s, 14 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(pinX - 14 * s, pinY - 14 * s);
    ctx.lineTo(pinX, pinY + 8 * s);
    ctx.lineTo(pinX + 14 * s, pinY - 14 * s);
    ctx.fill();

    // Pin inner torii icon
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `${Math.round(14 * s)}px serif`;
    ctx.textAlign = 'center';
    ctx.fillText('⛩️', pinX, pinY - 10 * s);

    // Coordinate tag
    ctx.fillStyle = 'rgba(247, 246, 242, 0.85)';
    ctx.font = `${Math.round(13 * s)}px monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(`${latLng.lat.toFixed(4)}°N, ${latLng.lng.toFixed(4)}°E`, pinX, pinY + 36 * s);
  }

  /**
   * 5. オープニング (Opening Intro Card)
   */
  private renderOpeningCard(
    ctx: CanvasRenderingContext2D,
    project: ProjectData,
    currentTime: number,
    W: number,
    H: number,
    area: SafeRect,
    lang: SupportedLanguage,
  ) {
    const { opDuration, opTitle, opSubtitle } = project.branding;
    const isLandscape = W > H;
    this.renderTitleCard(ctx, W, H, area, Math.sin((currentTime / opDuration) * Math.PI), {
      iconSize: isLandscape ? 110 : 120,
      title: opTitle[lang] || opTitle.ja,
      titleSize: isLandscape ? 84 : 72,
      subtitle: opSubtitle[lang] || opSubtitle.ja,
      subtitleSize: isLandscape ? 42 : 40,
      subtitleColor: '#D4AF37',
    });
  }

  /**
   * 6. エンディング (Ending Outro Card)
   */
  private renderEndingCard(
    ctx: CanvasRenderingContext2D,
    project: ProjectData,
    elapsed: number,
    W: number,
    H: number,
    area: SafeRect,
    lang: SupportedLanguage,
  ) {
    const { edDuration, edTitle, edSubtitle } = project.branding;
    const isLandscape = W > H;
    this.renderTitleCard(ctx, W, H, area, Math.sin((elapsed / edDuration) * Math.PI), {
      iconSize: isLandscape ? 100 : 110,
      title: edTitle[lang] || edTitle.ja,
      titleSize: isLandscape ? 64 : 56,
      subtitle: edSubtitle[lang] || edSubtitle.ja,
      subtitleSize: isLandscape ? 40 : 36,
      subtitleColor: 'rgba(247, 246, 242, 0.75)',
    });
  }

  /**
   * Opening / ending card: the torii, a title and a subtitle on black, centred in the safe area.
   * Long titles wrap onto a second line instead of shrinking, so they stay large on a phone.
   */
  private renderTitleCard(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    area: SafeRect,
    alpha: number,
    card: {
      iconSize: number;
      title: string;
      titleSize: number;
      subtitle: string;
      subtitleSize: number;
      subtitleColor: string;
    },
  ) {
    ctx.save();
    ctx.fillStyle = '#090B0E';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.textAlign = 'center';

    const maxW = area.width - (W > H ? 120 : 40);
    const titleFont = `bold ${card.titleSize}px 'Shippori Mincho', serif`;
    ctx.font = titleFont;
    const titleLines = card.title ? this.wrapText(ctx, card.title, maxW, 2) : [];
    const subtitleFont = `500 ${card.subtitleSize}px 'Noto Serif JP', serif`;
    ctx.font = subtitleFont;
    const subtitleLines = card.subtitle ? this.wrapText(ctx, card.subtitle, maxW, 2) : [];

    const titleLineHeight = Math.round(card.titleSize * 1.3);
    const subtitleLineHeight = Math.round(card.subtitleSize * 1.4);
    const titleGap = Math.round(card.titleSize * 0.45);
    const subtitleGap = Math.round(card.subtitleSize * 0.6);
    const height =
      card.iconSize +
      (titleLines.length > 0 ? titleGap + titleLines.length * titleLineHeight : 0) +
      (subtitleLines.length > 0 ? subtitleGap + subtitleLines.length * subtitleLineHeight : 0);
    let top = area.centerY - height / 2;

    // Torii icon
    ctx.fillStyle = '#D4AF37';
    ctx.font = `${card.iconSize}px serif`;
    ctx.fillText('⛩️', area.centerX, top + card.iconSize * 0.85);
    top += card.iconSize;

    // Title (channel name / series title, or the closing words)
    if (titleLines.length > 0) {
      top += titleGap;
      ctx.fillStyle = '#F7F6F2';
      ctx.font = titleFont;
      titleLines.forEach((l, i) => ctx.fillText(l, area.centerX, top + i * titleLineHeight + card.titleSize));
      top += titleLines.length * titleLineHeight;
    }

    // Subtitle
    if (subtitleLines.length > 0) {
      top += subtitleGap;
      ctx.fillStyle = card.subtitleColor;
      ctx.font = subtitleFont;
      subtitleLines.forEach((l, i) =>
        ctx.fillText(l, area.centerX, top + i * subtitleLineHeight + Math.round(card.subtitleSize * 1.05)),
      );
    }

    ctx.restore();
  }

  private easeInOutQuad(t: number): number {
    return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
  }
}

export const canvasRenderer = new CanvasRenderer();
