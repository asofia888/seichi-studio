/**
 * Canvas Renderer for Sacred Sanctuary Studio
 * High fidelity 60/30fps rendering engine for 16:9 and 9:16
 * Handles Ken Burns photo pan/zoom, traditional shrine borders,
 * multi-language telops, etiquette tips, and access cards.
 */
import { ProjectData, SupportedLanguage, VideoClipItem, BrandingSettings } from '../types';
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
import { safeRect } from './safeArea';
import { containRect, coverRect, Size } from './framing';
import { brandTheme } from './brandTheme';
import { TelopCardPainter, telopOpacity } from './telopCards';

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
// Width of the tiny copy a blurred backdrop is spread from
const BACKDROP_WIDTH = 48;

export class CanvasRenderer {
  // Telops, cards and titles, in the look of the branding of the project being drawn
  private cards = new TelopCardPainter((url) => this.getLoadedImage(url));
  private themeOf: BrandingSettings | null = null;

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

  /** Size of a clip's photo or video as shown, once it has loaded (null before) */
  public sourceSize(clip: VideoClipItem): Size | null {
    if (!clip.dataUrl) return null;
    if (clip.type === 'image') {
      const img = this.getLoadedImage(clip.dataUrl);
      return img && img.naturalWidth > 0 ? { width: img.naturalWidth, height: img.naturalHeight } : null;
    }
    const vid = this.videoCache.get(clip.id);
    return vid && vid.videoWidth > 0 ? { width: vid.videoWidth, height: vid.videoHeight } : null;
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
    // The project's typeface and colours (worked out again only when the branding changes)
    if (project.branding !== this.themeOf) {
      this.cards.theme = brandTheme(project.branding);
      this.themeOf = project.branding;
    }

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
      this.cards.renderOpeningCard(ctx, project, currentTime, W, H, area, displayLang);
      return;
    }

    // 3. Render ED if within ending time
    const edStart = project.duration - project.branding.edDuration;
    if (project.branding.edDuration > 0 && currentTime >= edStart) {
      this.cards.renderEndingCard(ctx, project, currentTime - edStart, W, H, area, displayLang);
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
        ctx.save();
        ctx.globalAlpha = telopOpacity(project.subtitles, sub, currentTime);
        if (sub.category === 'sanctuary_header') {
          this.cards.renderSanctuaryHeaderCard(ctx, sub, area, isLandscape, displayLang);
        } else if (sub.category === 'etiquette_tip') {
          this.cards.renderEtiquetteTipCard(ctx, sub, area, isLandscape, displayLang);
        } else {
          this.cards.renderCommentarySubtitle(ctx, sub, area, isLandscape, displayLang);
        }
        ctx.restore();
      }

      // 6. Render Access Guide Card (simple pin map or uploaded map image + info)
      const activeAccessCard = project.accessCards.find(
        (a) => currentTime >= a.startTime && currentTime < a.startTime + a.duration,
      );
      if (activeAccessCard) {
        this.cards.renderAccessCard(ctx, activeAccessCard, currentTime, area, isLandscape, displayLang);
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
    audioEngine.setLowCut(vid, clip.lowCut === true);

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

        // Filling the frame (from the chosen part), or whole over a blurred copy of itself
        const srcW = img.naturalWidth;
        const srcH = img.naturalHeight;
        const isWhole = clip.fit === 'blur';
        if (isWhole) this.drawBlurredBackdrop(ctx, img, srcW, srcH, W, H);
        const at = isWhole ? containRect(srcW, srcH, W, H) : coverRect(srcW, srcH, W, H, clip.framing);
        // Moved and zoomed about the centre of the frame
        const offsetX = at.x + at.w / 2 - W / 2;
        const offsetY = at.y + at.h / 2 - H / 2;

        ctx.translate(W / 2 + panX + focusShiftX, H / 2 + panY + focusShiftY);
        ctx.scale(scale, scale);
        ctx.drawImage(img, offsetX - at.w / 2, offsetY - at.h / 2, at.w, at.h);
        ctx.restore();
      }
    } else if (clip.type === 'video' && exportOptions) {
      // Export: draw the frame decoded for exactly this timestamp
      // (decoded already cut to the frame, or whole when the clip needs it: see needsWholeFrame)
      const frame = exportOptions.videoFrames.get(clip.id);
      if (frame) {
        this.drawFramed(ctx, clip, frame.image, frame.width, frame.height, W, H);
      }
    } else if (clip.type === 'video' && clip.dataUrl) {
      const vid = this.getVideoElement(clip.id, clip.dataUrl);
      if (vid.readyState >= 2) {
        this.drawFramed(ctx, clip, vid, vid.videoWidth || W, vid.videoHeight || H, W, H);
      }
    }
  }

  /** Draw a video frame the way the clip is set to fill the frame */
  private drawFramed(
    ctx: CanvasRenderingContext2D,
    clip: VideoClipItem,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    W: number,
    H: number,
  ) {
    if (clip.fit === 'blur') {
      this.drawBlurredBackdrop(ctx, source, srcW, srcH, W, H);
      const at = containRect(srcW, srcH, W, H);
      ctx.drawImage(source, at.x, at.y, at.w, at.h);
      return;
    }
    const at = coverRect(srcW, srcH, W, H, clip.framing);
    ctx.drawImage(source, at.x, at.y, at.w, at.h);
  }

  // A tiny copy of the picture, which spread over the frame is a soft blur of it
  private backdropCanvas: HTMLCanvasElement | null = null;

  /**
   * Fill the frame with a blurred, darkened copy of the source (behind it shown whole): scaled
   * down to a few dozen pixels (softened a little more where the browser can) and back up, which
   * blurs in every browser and costs next to nothing
   */
  private drawBlurredBackdrop(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    W: number,
    H: number,
  ) {
    const small = (this.backdropCanvas ??= document.createElement('canvas'));
    const width = BACKDROP_WIDTH;
    const height = Math.max(1, Math.round((BACKDROP_WIDTH * H) / W));
    small.width = width; // (also clears it)
    small.height = height;
    const sctx = small.getContext('2d');
    if (!sctx) return;
    sctx.imageSmoothingQuality = 'high';
    if ('filter' in sctx) sctx.filter = 'blur(1.5px)';
    const at = coverRect(srcW, srcH, width, height);
    sctx.drawImage(source, at.x, at.y, at.w, at.h);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // A little larger than the frame, so its soft edges fall outside (the clip's colour correction still applies)
    ctx.drawImage(small, -W * 0.06, -H * 0.06, W * 1.12, H * 1.12);
    ctx.restore();
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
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

  private easeInOutQuad(t: number): number {
    return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
  }
}

export const canvasRenderer = new CanvasRenderer();
