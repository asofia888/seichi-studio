/**
 * How a photo or video whose shape differs from the video's is put in the frame: filling it
 * (cut to fit, showing the part chosen with `framing`), or whole over a blurred copy of itself.
 * Used alike by the preview, the export and the settings in the 素材 tab.
 */
import { AspectRatio, VideoClipItem } from '../types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Which part of the source stays in view when it is cut to fit: 0 = left / top, 1 = right / bottom */
export interface Framing {
  x: number;
  y: number;
}

export const CENTERED: Framing = { x: 0.5, y: 0.5 };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The source scaled to fill a W x H frame, placed so that `framing` decides what is cut off */
export function coverRect(srcW: number, srcH: number, W: number, H: number, framing: Framing = CENTERED): Rect {
  const scale = Math.max(W / srcW, H / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  // (+ 0 turns the -0 of a source flush with an edge into 0)
  return { x: (W - w) * clamp01(framing.x) + 0, y: (H - h) * clamp01(framing.y) + 0, w, h };
}

/** The source scaled to fit inside a W x H frame whole, centred */
export function containRect(srcW: number, srcH: number, W: number, H: number): Rect {
  const scale = Math.min(W / srcW, H / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** Whether the clip needs its whole frame, not just the centre cut to the video's shape */
export function needsWholeFrame(clip: VideoClipItem): boolean {
  return clip.fit === 'blur' || (clip.framing !== undefined && (clip.framing.x !== 0.5 || clip.framing.y !== 0.5));
}

/**
 * Size to decode a whole frame at for a W x H video: no larger than the file's own and no
 * larger than filling the frame needs, keeping its shape
 */
export function wholeFrameSize(srcW: number, srcH: number, W: number, H: number): Size {
  const scale = Math.min(1, Math.max(W / srcW, H / srcH));
  return { width: Math.max(1, Math.round(srcW * scale)), height: Math.max(1, Math.round(srcH * scale)) };
}

/** Upright (taller than wide) or lying (wider than tall), allowing a few percent either way for square-ish sources */
function orientation(width: number, height: number): 'portrait' | 'landscape' | 'square' {
  if (height > width * 1.05) return 'portrait';
  if (width > height * 1.05) return 'landscape';
  return 'square';
}

/**
 * How a newly added source is best shown: a portrait phone video in a landscape video (or the
 * other way round) would lose most of its picture filling the frame, so it is shown whole over a
 * blurred copy of itself
 */
export function suggestedFit(source: Size, aspectRatio: AspectRatio): 'cover' | 'blur' {
  const src = orientation(source.width, source.height);
  const frame = aspectRatio === '9:16' ? 'portrait' : 'landscape';
  return src !== 'square' && src !== frame ? 'blur' : 'cover';
}

/** Which way a source overflows the frame when it fills it (the way `framing` can move it) */
export function overflowAxis(source: Size, aspectRatio: AspectRatio): 'x' | 'y' | null {
  const frameRatio = aspectRatio === '9:16' ? 9 / 16 : 16 / 9;
  const ratio = source.width / source.height;
  if (Math.abs(ratio - frameRatio) < 0.01) return null;
  return ratio > frameRatio ? 'x' : 'y';
}
