import { describe, expect, it } from 'vitest';
import { videoVerdict } from './mediaCheck';

describe('videoVerdict', () => {
  const ok = { playable: true, decodable: true, codec: 'avc', hdr: false };

  it('adds an ordinary video without a word', () => {
    expect(videoVerdict('参道.mp4', ok)).toEqual({ usable: true, notices: [] });
  });

  it('leaves out an HEVC video this browser cannot play, and says how to get one it can', () => {
    const verdict = videoVerdict('IMG_0001.MOV', { playable: false, decodable: false, codec: 'hevc', hdr: true });
    expect(verdict.usable).toBe(false);
    expect(verdict.notices).toHaveLength(1);
    expect(verdict.notices[0].kind).toBe('error');
    expect(verdict.notices[0].message).toContain('HEVC（H.265）');
    expect(verdict.notices[0].message).toContain('互換性優先');
  });

  it('leaves out a file that is neither playable nor readable', () => {
    const verdict = videoVerdict('壊れた.mp4', { playable: false, decodable: null, codec: null, hdr: false });
    expect(verdict.usable).toBe(false);
    expect(verdict.notices[0].message).toContain('H.264 の MP4');
  });

  it('adds a video the export cannot read, warning that it will be black there', () => {
    const verdict = videoVerdict('a.mp4', { ...ok, decodable: false, codec: 'vp8' });
    expect(verdict.usable).toBe(true);
    expect(verdict.notices.map((n) => n.kind)).toEqual(['error']);
    expect(verdict.notices[0].message).toContain('黒くなります');
  });

  it('adds an HDR video with advice about its colours', () => {
    const verdict = videoVerdict('夕景.mov', { ...ok, codec: 'hevc', hdr: true });
    expect(verdict.usable).toBe(true);
    expect(verdict.notices).toEqual([{ kind: 'info', message: expect.stringContaining('HDR の動画') }]);
  });
});
