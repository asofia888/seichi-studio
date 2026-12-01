import { describe, expect, it } from 'vitest';
import { containRect, coverRect, needsWholeFrame, overflowAxis, suggestedFit, wholeFrameSize } from './framing';
import { VideoClipItem } from '../types';

describe('coverRect', () => {
  it('fills the frame, centred unless told otherwise', () => {
    // A portrait phone video (1080x1920) in a landscape frame overflows top and bottom
    const centred = coverRect(1080, 1920, 1920, 1080);
    expect(centred.w).toBe(1920);
    expect(centred.h).toBeCloseTo(3413.33, 1);
    expect(centred.x).toBe(0);
    expect(centred.y).toBeCloseTo((1080 - 3413.33) / 2, 1);
  });

  it('keeps the chosen part in view', () => {
    expect(coverRect(1080, 1920, 1920, 1080, { x: 0.5, y: 0 }).y).toBe(0); // the top
    const bottom = coverRect(1080, 1920, 1920, 1080, { x: 0.5, y: 1 });
    expect(bottom.y + bottom.h).toBeCloseTo(1080); // the bottom
    // A landscape picture in a Shorts frame moves sideways
    const left = coverRect(1920, 1080, 1080, 1920, { x: 0, y: 0.5 });
    expect(left.x).toBe(0);
    expect(left.y).toBe(0);
  });
});

describe('containRect', () => {
  it('shows the whole picture, centred', () => {
    expect(containRect(1080, 1920, 1920, 1080)).toEqual({ x: (1920 - 607.5) / 2, y: 0, w: 607.5, h: 1080 });
    expect(containRect(1920, 1080, 1920, 1080)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });
});

describe('suggestedFit', () => {
  it('shows a portrait source whole in a landscape video, and a landscape one whole in a Short', () => {
    expect(suggestedFit({ width: 1080, height: 1920 }, '16:9')).toBe('blur');
    expect(suggestedFit({ width: 3840, height: 2160 }, '9:16')).toBe('blur');
  });

  it('lets a source of the same orientation (or a square one) fill the frame', () => {
    expect(suggestedFit({ width: 4032, height: 3024 }, '16:9')).toBe('cover'); // a 4:3 photo
    expect(suggestedFit({ width: 1080, height: 1920 }, '9:16')).toBe('cover');
    expect(suggestedFit({ width: 1080, height: 1080 }, '16:9')).toBe('cover');
  });
});

describe('overflowAxis', () => {
  it('says which way the source can be moved when it fills the frame', () => {
    expect(overflowAxis({ width: 1080, height: 1920 }, '16:9')).toBe('y');
    expect(overflowAxis({ width: 4032, height: 3024 }, '16:9')).toBe('y');
    expect(overflowAxis({ width: 1920, height: 1080 }, '9:16')).toBe('x');
    expect(overflowAxis({ width: 1920, height: 1080 }, '16:9')).toBeNull();
  });
});

describe('needsWholeFrame / wholeFrameSize', () => {
  const clip = (parts: Partial<VideoClipItem>): VideoClipItem => ({
    id: 'c',
    name: 'c',
    type: 'video',
    startTime: 0,
    duration: 5,
    trimStart: 0,
    trimEnd: 5,
    ...parts,
  });

  it('decodes the whole frame only for a clip shown whole or cut off-centre', () => {
    expect(needsWholeFrame(clip({}))).toBe(false);
    expect(needsWholeFrame(clip({ fit: 'cover', framing: { x: 0.5, y: 0.5 } }))).toBe(false);
    expect(needsWholeFrame(clip({ fit: 'blur' }))).toBe(true);
    expect(needsWholeFrame(clip({ framing: { x: 0.5, y: 0.2 } }))).toBe(true);
  });

  it('decodes no larger than the file, nor than filling the frame needs', () => {
    // A 4K portrait video for a 1080p landscape video: filling needs it 1920 wide
    expect(wholeFrameSize(2160, 3840, 1920, 1080)).toEqual({ width: 1920, height: 3413 });
    // A small one is never blown up
    expect(wholeFrameSize(720, 1280, 3840, 2160)).toEqual({ width: 720, height: 1280 });
  });
});
