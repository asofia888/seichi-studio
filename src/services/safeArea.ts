/**
 * Where text stays readable once the video is on YouTube, in the 1920x1080 / 1080x1920 layout
 * the renderer draws in. Telops, cards and the opening/ending titles are laid out inside it, and
 * the preview can outline it.
 */
import { AspectRatio } from '../types';

export interface SafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Shorts (9:16): the player covers the top (status bar, search), the bottom (title, channel,
 * description) and the right side (like / comment / share buttons). YouTube publishes no exact
 * figures; these are the ones most guides use.
 * Landscape (16:9): a 5% margin at the sides (title safe), and room above the player's progress bar.
 */
const SHORTS_SAFE_AREA: SafeArea = { top: 288, right: 192, bottom: 672, left: 48 };
const LANDSCAPE_SAFE_AREA: SafeArea = { top: 80, right: 96, bottom: 80, left: 96 };

export function safeArea(aspectRatio: AspectRatio): SafeArea {
  return aspectRatio === '9:16' ? SHORTS_SAFE_AREA : LANDSCAPE_SAFE_AREA;
}

/** The layout the renderer draws in (exports scale it up for 4K) */
export function layoutSize(aspectRatio: AspectRatio): { width: number; height: number } {
  return aspectRatio === '9:16' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
}

/** The safe area as a rectangle in layout pixels */
export function safeRect(aspectRatio: AspectRatio) {
  const { width, height } = layoutSize(aspectRatio);
  const safe = safeArea(aspectRatio);
  const left = safe.left;
  const top = safe.top;
  const right = width - safe.right;
  const bottom = height - safe.bottom;
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
  };
}

export type SafeRect = ReturnType<typeof safeRect>;
