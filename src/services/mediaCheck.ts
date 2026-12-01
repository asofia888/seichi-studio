/**
 * Checks a photo or video as it is added, so a file this browser cannot show (an iPhone HEIC
 * photo in Chrome, an HEVC video without a decoder) or one that may not look as it was shot
 * (HDR) is pointed out at once, with what to do about it, instead of turning up later as a
 * black clip in the preview or the exported video.
 */
import type { Input } from 'mediabunny';
import type { NoticeKind } from './notifications';
import type { Size } from './framing';

export interface MediaNotice {
  kind: NoticeKind;
  message: string;
}

export interface MediaCheck {
  /** False: the file cannot be shown in this browser, and is not added */
  usable: boolean;
  notices: MediaNotice[];
  /** Its picture's size as shown (turned upright), when known */
  size?: Size;
}

/** What could be found out about a video file */
export interface VideoFacts {
  /** The browser's player can open it (the preview uses that) */
  playable: boolean;
  /** Its picture can be decoded frame by frame (the export uses that); null when the file could not be read at all */
  decodable: boolean | null;
  /** 'avc', 'hevc', 'vp9', 'av1'... (null: unknown) */
  codec: string | null;
  hdr: boolean;
}

const CODEC_NAMES: Record<string, string> = {
  avc: 'H.264',
  hevc: 'HEVC（H.265）',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
};

const codecName = (codec: string | null) => (codec ? (CODEC_NAMES[codec] ?? codec.toUpperCase()) : null);

const HEVC_ADVICE =
  'H.264 の MP4 に変換してから追加するか、HEVC を再生できるブラウザ（Safari など）で開いてください。iPhone は「設定 > カメラ > フォーマット」を「互換性優先」にすると、次から H.264 で撮れます。';

const isHeic = (file: File) => /image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);

/** The message for a video whose picture cannot be decoded in this browser (also used by the automatic edit) */
export function undecodableVideoAdvice(codec: string | null): string {
  return codec === 'hevc' ? HEVC_ADVICE : 'H.264 の MP4 に変換してから追加してください。';
}

/** The message for an HDR video (also used by the automatic edit) */
export function hdrVideoMessage(fileName: string): string {
  return `「${fileName}」は HDR の動画です。書き出すと明るさや色が撮影時と変わることがあるため、プレビューで確かめ、気になる場合は「色補正」で整えてください（iPhone は「設定 > カメラ > ビデオ撮影 > HDRビデオ」をオフにすると、次から通常の動画で撮れます）。`;
}

/** Whether a video can be added, and what to tell the user about it */
export function videoVerdict(fileName: string, facts: VideoFacts): MediaCheck {
  const codec = codecName(facts.codec);
  const notices: MediaNotice[] = [];
  if (!facts.playable && facts.decodable !== true) {
    return {
      usable: false,
      notices: [
        {
          kind: 'error',
          message: `「${fileName}」は${codec ? ` ${codec} の動画で、` : ''}このブラウザでは再生できないため、追加しませんでした。${undecodableVideoAdvice(facts.codec)}`,
        },
      ],
    };
  }
  if (facts.decodable === false) {
    notices.push({
      kind: 'error',
      message: `「${fileName}」はプレビューでは再生できますが、${codec ?? 'この形式'}の映像を書き出しで読み込めないため、書き出した動画ではこの部分が黒くなります。${undecodableVideoAdvice(facts.codec)}`,
    });
  } else if (!facts.playable) {
    notices.push({
      kind: 'error',
      message: `「${fileName}」はこのブラウザのプレビューでは映りませんが、書き出した動画には入ります。`,
    });
  }
  if (facts.hdr) notices.push({ kind: 'info', message: hdrVideoMessage(fileName) });
  return { usable: true, notices };
}

/** Whether a photo can be shown here (the preview and the export draw it from an <img>) */
export async function checkPhoto(file: File, url: string): Promise<MediaCheck> {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return { usable: true, notices: [], size: { width: img.naturalWidth, height: img.naturalHeight } };
  } catch {
    const message = isHeic(file)
      ? `「${file.name}」は iPhone の HEIC 形式の写真で、このブラウザでは表示できないため、追加しませんでした。JPEG に変換してから追加してください（iPhone は「設定 > カメラ > フォーマット」を「互換性優先」にすると、次から JPEG で撮れます）。`
      : `「${file.name}」は、このブラウザで表示できない画像のため、追加しませんでした。JPEG か PNG にしてから追加してください。`;
    return { usable: false, notices: [{ kind: 'error', message }] };
  }
}

const asDuration = (d: number) => (Number.isFinite(d) && d > 0 ? Math.round(d * 100) / 100 : null);

/** Whether the browser's player can open a video, and its length in seconds (null when it cannot tell) */
function probePlayer(url: string): Promise<{ playable: boolean; duration: number | null; size?: Size }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const finish = (playable: boolean, d: number) => {
      if (settled) return;
      settled = true;
      const size = video.videoWidth > 0 ? { width: video.videoWidth, height: video.videoHeight } : undefined;
      resolve({ playable, duration: asDuration(d), size });
    };
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      if (video.duration !== Infinity) return finish(true, video.duration);
      // WebM files recorded in a browser carry no duration; seeking to the end makes the browser work it out
      video.ondurationchange = () => {
        if (Number.isFinite(video.duration)) finish(true, video.duration);
      };
      video.currentTime = Number.MAX_SAFE_INTEGER;
      setTimeout(() => finish(true, NaN), 5000);
    };
    video.onerror = () => finish(false, NaN);
    video.src = url;
  });
}

/** Codec, decodability, HDR and length of a video file's picture (decodable null: the file could not be read) */
async function inspectVideo(file: File): Promise<Omit<VideoFacts, 'playable'> & { duration: number | null }> {
  const unreadable = { decodable: null, codec: null, hdr: false, duration: null };
  let input: Input | null = null;
  try {
    // Loaded when first needed, as for the export: the editor opens without it
    const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny');
    input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) return unreadable;
    const codec = await track.getCodec();
    const decodable = await track.canDecode();
    const hdr = await track.hasHighDynamicRange().catch(() => false);
    const duration = await input.computeDuration().then(asDuration, () => null);
    return { decodable, codec, hdr, duration };
  } catch {
    return unreadable;
  } finally {
    input?.dispose();
  }
}

/** Check a video as it is added; `duration` is its length (null when neither the player nor the file says) */
export async function checkVideo(file: File, url: string): Promise<MediaCheck & { duration: number | null }> {
  const [player, facts] = await Promise.all([probePlayer(url), inspectVideo(file)]);
  return {
    ...videoVerdict(file.name, { ...facts, playable: player.playable }),
    duration: player.duration ?? facts.duration,
    size: player.size,
  };
}
