import React, { useRef } from 'react';
import { ProjectData, VideoClipItem } from '../../types';
import { getPlayhead } from '../../services/playhead';
import type { ProjectUpdate } from '../../services/projectHistory';
import { saveMediaFile } from '../../services/storage';
import { notify } from '../../services/notifications';
import { checkPhoto, checkVideo } from '../../services/mediaCheck';
import { suggestedFit } from '../../services/framing';
import { DEFAULT_VIGNETTE } from '../../services/canvasRenderer';
import { isOverlayClip } from '../../services/composition';
import { moveClipInOrder, openOverlaySpan, rippleDeleteClip } from '../../services/timelineEdit';
import { ClipInspector } from './ClipInspector';
import { Upload, Trash2, Image as ImageIcon, Film, Layers, ArrowUp, ArrowDown } from 'lucide-react';

// A photo laid over the main track as B-roll shows this long
const OVERLAY_PHOTO_SEC = 4;
interface MediaPanelProps {
  project: ProjectData;
  onUpdateProject: (update: ProjectUpdate) => void;
  selectedClipId: string | null;
  onSelectClip: (id: string) => void;
}

export const MediaPanel: React.FC<MediaPanelProps> = ({ project, onUpdateProject, selectedClipId, onSelectClip }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Set by the B-roll button: the files picked next are laid over the main track at the playhead
  const addAsOverlayRef = useRef(false);

  const selectedClip = project.videoClips.find((c) => c.id === selectedClipId);
  const vignette = project.vignette ?? DEFAULT_VIGNETTE;

  // Handle local file upload (images or videos)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const asOverlay = addAsOverlayRef.current;
    addAsOverlayRef.current = false;
    const overlayAt = getPlayhead();

    // startTime is first the offset from the end of the timeline; it becomes absolute when placed below
    const newClips: VideoClipItem[] = [];
    let offset = 0;
    let shownWhole = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isVideo = file.type.startsWith('video');
      const url = URL.createObjectURL(file);
      // A file this browser cannot show is not added; one that can, may still come with advice (e.g. HDR)
      const video = isVideo ? await checkVideo(file, url) : null;
      const check = video ?? (await checkPhoto(file, url));
      for (const notice of check.notices) notify(notice.message, notice.kind);
      if (!check.usable) {
        URL.revokeObjectURL(url);
        continue;
      }
      // If the file cannot be kept in this browser, it is still usable until the page is reloaded
      const blobKey = await saveMediaFile(file).catch(() => {
        notify(
          `「${file.name}」をブラウザに保存できませんでした。ページを再読み込みすると、この素材は表示されなくなります。`,
          'error',
        );
        return undefined;
      });
      // Videos use their real length (10s if it cannot be read); photos show for 8s (4s as B-roll)
      const sourceDuration = video?.duration ?? null;
      // A portrait phone video in a landscape video (or the other way round) is shown whole
      const fit = check.size ? suggestedFit(check.size, project.aspectRatio) : 'cover';
      if (fit === 'blur') shownWhole++;
      const clipDuration = isVideo ? (sourceDuration ?? 10) : asOverlay ? OVERLAY_PHOTO_SEC : 8;

      newClips.push({
        id: `clip_${Date.now()}_${i}`,
        name: file.name.replace(/\.[^/.]+$/, ''),
        type: isVideo ? 'video' : 'image',
        dataUrl: url,
        blobKey,
        startTime: offset,
        duration: clipDuration,
        trimStart: 0,
        trimEnd: clipDuration,
        ...(sourceDuration ? { sourceDuration } : {}),
        ...(fit === 'blur' ? { fit } : {}),
        // B-roll covers the picture but lets the main clip's voice carry on, and eases in and out
        ...(asOverlay
          ? { track: 'overlay' as const, volume: 0, transition: { type: 'dissolve' as const, duration: 0.5 } }
          : {}),
        kenBurns: !isVideo
          ? {
              enabled: true,
              scaleStart: 1.0,
              scaleEnd: 1.15,
              panX: 2,
              panY: -1,
            }
          : undefined,
      });

      offset += clipDuration;
    }
    if (newClips.length === 0) return;
    if (shownWhole > 0) {
      notify(
        `${project.aspectRatio === '9:16' ? '横長' : '縦長'}の素材${shownWhole > 1 ? ` ${shownWhole} 件` : ''}は、全体が見えるよう背景をぼかして置きました。画面いっぱいにするには「画面への収め方」で切り替えてください。`,
      );
    }

    if (asOverlay) {
      // One after another from the playhead, each cut short where an existing B-roll clip begins
      onUpdateProject((prev) => {
        let next = prev;
        let at = overlayAt;
        for (const clip of newClips) {
          const span = openOverlaySpan(next, at, clip.duration);
          if (!span) break;
          next = {
            ...next,
            videoClips: [...next.videoClips, { ...clip, startTime: span.start, duration: span.duration }],
          };
          at = span.start + span.duration;
        }
        if (next === prev) notify('再生位置の後ろに、Bロールを置ける空きがありません。', 'error');
        return { ...next, updatedAt: new Date().toISOString() };
      });
      onSelectClip(newClips[0].id);
      return;
    }

    // Storing the files takes a moment, so place the clips after the end of the latest project
    onUpdateProject((prev) => {
      const mainClips = prev.videoClips.filter((c) => !isOverlayClip(c));
      const start =
        mainClips.length > 0 ? Math.max(...mainClips.map((c) => c.startTime + c.duration)) : prev.branding.opDuration; // after the opening
      return {
        ...prev,
        videoClips: [...prev.videoClips, ...newClips.map((c) => ({ ...c, startTime: start + c.startTime }))],
        updatedAt: new Date().toISOString(),
      };
    });
    onSelectClip(newClips[0].id);
  };

  // Add artistic sacred gradient placeholder image
  const handleAddSampleSacredPhoto = (name: string, hue1: string, hue2: string) => {
    // Generate high-resolution procedural canvas image for shrine testing
    const offCanvas = document.createElement('canvas');
    offCanvas.width = 1920;
    offCanvas.height = 1080;
    const ctx = offCanvas.getContext('2d')!;

    // Forest / shrine gradient
    const grad = ctx.createLinearGradient(0, 0, 1920, 1080);
    grad.addColorStop(0, hue1);
    grad.addColorStop(0.5, hue2);
    grad.addColorStop(1, '#0b0f14');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1920, 1080);

    // Decorative torii motif
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.4)';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(700, 400);
    ctx.bezierCurveTo(900, 370, 1020, 370, 1220, 400);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = "bold 64px 'Shippori Mincho', serif";
    ctx.textAlign = 'center';
    ctx.fillText(name, 960, 560);

    const dataUrl = offCanvas.toDataURL('image/jpeg', 0.9);

    const mainClips = project.videoClips.filter((c) => !isOverlayClip(c));
    const curStartTime = mainClips.length > 0 ? Math.max(...mainClips.map((c) => c.startTime + c.duration)) : 3;

    const newClip: VideoClipItem = {
      id: `clip_${Date.now()}`,
      name,
      type: 'image',
      dataUrl,
      startTime: curStartTime,
      duration: 10,
      trimStart: 0,
      trimEnd: 10,
      kenBurns: {
        enabled: true,
        scaleStart: 1.0,
        scaleEnd: 1.15,
        panX: 3,
        panY: -2,
      },
    };

    onUpdateProject({
      ...project,
      videoClips: [...project.videoClips, newClip],
      updatedAt: new Date().toISOString(),
    });
    onSelectClip(newClip.id);
  };

  // What follows on the main track moves up, so no empty stretch is left behind
  const handleDeleteClip = (id: string) => onUpdateProject(rippleDeleteClip(project, id));

  const handleMoveInOrder = (id: string, direction: -1 | 1) => {
    const moved = moveClipInOrder(project, id, direction);
    if (moved) onUpdateProject(moved);
  };

  const sortedClips = [...project.videoClips].sort(
    (a, b) => Number(isOverlayClip(a)) - Number(isOverlayClip(b)) || a.startTime - b.startTime,
  );

  return (
    <div className="h-full flex flex-col p-4 overflow-y-auto space-y-5 text-sm text-[#E2E8F0]">
      {/* Upload button area */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="font-semibold text-[#D4AF37] flex items-center space-x-1.5">
            <Film className="w-4 h-4" />
            <span>動画クリップ・写真の追加</span>
          </span>
          <span className="text-xs text-[#8A99AD]">{project.videoClips.length}件</span>
        </div>

        <button
          onClick={() => {
            addAsOverlayRef.current = false;
            fileInputRef.current?.click();
          }}
          className="w-full py-3 border-2 border-dashed border-[#2f3b4c] hover:border-[#D4AF37] rounded-lg bg-[#141a24] hover:bg-[#192230] flex flex-col items-center justify-center space-y-1 transition-colors group cursor-pointer"
        >
          <Upload className="w-5 h-5 text-[#8A99AD] group-hover:text-[#D4AF37]" />
          <span className="text-xs text-[#CBD5E1] group-hover:text-white font-medium">PCから動画・写真を選択</span>
          <span className="text-[11px] text-[#94A3B8]">MP4, MOV, WebM, JPG, PNG対応</span>
        </button>
        <input
          aria-label="動画・写真ファイル"
          ref={fileInputRef}
          type="file"
          accept="video/*,image/*,.heic,.heif"
          multiple
          onChange={handleFileUpload}
          className="hidden"
        />
        <button
          onClick={() => {
            addAsOverlayRef.current = true;
            fileInputRef.current?.click();
          }}
          className="mt-1.5 w-full py-1.5 border border-[#3b3f73] hover:border-[#818CF8] rounded bg-[#15162a] hover:bg-[#1c1e38] flex items-center justify-center space-x-1.5 text-xs text-[#C7D2FE] transition-colors"
          title="再生位置から、本編の上に重ねる映像（Bロール）として追加します。本編の声はそのまま聞こえます"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Bロールとして再生位置に重ねる</span>
        </button>

        {/* Quick Sample Sacred Photos */}
        <div className="mt-2.5">
          <span className="text-xs text-[#8A99AD] block mb-1">サンプル写真を追加（テスト用）:</span>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => handleAddSampleSacredPhoto('奥社 杉並木の参道', '#10281e', '#1e3a2b')}
              className="px-2 py-1 bg-[#16211c] hover:bg-[#1e2f27] border border-[#2b4c3b] rounded text-xs text-[#A7F3D0] truncate text-left"
            >
              🌲 杉並木の参道
            </button>
            <button
              onClick={() => handleAddSampleSacredPhoto('随神門（朱塗りの楼門）', '#361b17', '#241413')}
              className="px-2 py-1 bg-[#241715] hover:bg-[#331f1c] border border-[#522b26] rounded text-xs text-[#FECACA] truncate text-left"
            >
              ⛩️ 朱塗りの随神門
            </button>
            <button
              onClick={() => handleAddSampleSacredPhoto('奥社拝殿と神域の岩峰', '#192330', '#111722')}
              className="px-2 py-1 bg-[#141b25] hover:bg-[#1d2735] border border-[#2c3d53] rounded text-xs text-[#BFDBFE] truncate text-left"
            >
              ⛰️ 奥社拝殿と岩峰
            </button>
            <button
              onClick={() => handleAddSampleSacredPhoto('手水舎（清流と神水）', '#11222b', '#0e181e')}
              className="px-2 py-1 bg-[#13222a] hover:bg-[#1c303c] border border-[#2b4b5c] rounded text-xs text-[#BAE6FD] truncate text-left"
            >
              💧 手水舎の清流
            </button>
          </div>
        </div>
      </div>

      {/* Clip List */}
      <div>
        <span className="text-xs font-semibold text-[#A0AEC0] uppercase tracking-wider block mb-2">
          タイムライン上のクリップ一覧
        </span>

        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {sortedClips.map((clip) => {
            const isSelected = clip.id === selectedClipId;
            const overlay = isOverlayClip(clip);
            const trackClips = sortedClips.filter((c) => isOverlayClip(c) === overlay);
            const index = trackClips.indexOf(clip);
            return (
              <div
                key={clip.id}
                className={`p-2 rounded border flex items-center justify-between transition-colors ${
                  isSelected
                    ? 'bg-[#1e2838] border-[#D4AF37] text-white'
                    : 'bg-[#12161f] border-[#202734] hover:bg-[#181f2c] text-[#CBD5E1]'
                }`}
              >
                {/* The row itself is the button that selects the clip; the buttons beside it act on it */}
                <button
                  type="button"
                  onClick={() => onSelectClip(clip.id)}
                  aria-pressed={isSelected}
                  className="flex items-center space-x-2 flex-1 min-w-0 -my-2 -ml-2 py-2 pl-2 text-left cursor-pointer"
                >
                  <span className="text-xs text-[#94A3B8] font-mono">
                    {overlay ? `B${index + 1}` : `${index + 1}.`}
                  </span>
                  {overlay ? (
                    <Layers className="w-3.5 h-3.5 text-[#818CF8] shrink-0" />
                  ) : clip.type === 'video' ? (
                    <Film className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                  )}
                  <span className="text-xs truncate font-medium flex-1">{clip.name}</span>
                  <span className="text-[11px] text-[#8A99AD] font-mono shrink-0">
                    {clip.startTime}s - {Math.round((clip.startTime + clip.duration) * 100) / 100}s
                  </span>
                </button>

                <div className="flex items-center space-x-2 shrink-0 ml-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveInOrder(clip.id, -1);
                    }}
                    disabled={index === 0}
                    className="p-0.5 hover:text-white text-gray-400 rounded disabled:opacity-30"
                    title="ひとつ前と入れ替える"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMoveInOrder(clip.id, 1);
                    }}
                    disabled={index === trackClips.length - 1}
                    className="p-0.5 hover:text-white text-gray-400 rounded disabled:opacity-30"
                    title="ひとつ後と入れ替える"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteClip(clip.id);
                    }}
                    className="p-1 hover:text-red-400 text-gray-400 rounded"
                    title={overlay ? '削除' : '削除（後ろのクリップを詰める）'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Vignette over every photo and video */}
      <div className="border border-[#263142] rounded-lg p-3 bg-[#131822] space-y-1.5 text-xs">
        <div className="flex justify-between text-[#8A99AD]">
          <label htmlFor="vignette-strength">周辺減光（画面の四隅を暗くする）</label>
          <span className="font-mono text-[#D4AF37]">{vignette > 0 ? `${Math.round(vignette * 100)}%` : 'オフ'}</span>
        </div>
        <input
          id="vignette-strength"
          type="range"
          min="0"
          max="0.8"
          step="0.05"
          value={vignette}
          onChange={(e) => {
            const value = parseFloat(e.target.value);
            onUpdateProject((prev) => ({ ...prev, vignette: value, updatedAt: new Date().toISOString() }));
          }}
          className="w-full h-1 bg-[#253245] accent-[#D4AF37]"
        />
        <p className="text-[11px] text-[#94A3B8] leading-relaxed">
          すべての写真・動画にかかります。素材の色をそのまま見せたいときは 0〜30% 程度に弱めてください。
        </p>
      </div>

      {/* The selected clip's settings */}
      {selectedClip && <ClipInspector project={project} clip={selectedClip} onUpdateProject={onUpdateProject} />}
    </div>
  );
};
