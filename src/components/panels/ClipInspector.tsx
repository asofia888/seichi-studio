import React from 'react';
import { ProjectData, TransitionType, VideoClipItem } from '../../types';
import type { ProjectUpdate } from '../../services/projectHistory';
import { notify } from '../../services/notifications';
import { CENTERED, overflowAxis } from '../../services/framing';
import { canvasRenderer } from '../../services/canvasRenderer';
import { clipSpeed, isOverlayClip } from '../../services/composition';
import { clipEditLimits, moveClipToTrack, setClipSpeed } from '../../services/timelineEdit';
import { Sliders, Sparkles } from 'lucide-react';

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const DEFAULT_TRANSITION_SEC = 0.8;
const TRANSITION_CHOICES: { type: TransitionType | 'cut'; label: string }[] = [
  { type: 'cut', label: 'カット' },
  { type: 'dissolve', label: 'ディゾルブ' },
  { type: 'fade_black', label: '黒フェード' },
  { type: 'fade_white', label: '白フェード' },
];
const COLOR_CONTROLS = [
  { key: 'brightness', label: '明るさ' },
  { key: 'contrast', label: 'コントラスト' },
  { key: 'saturation', label: '彩度' },
  { key: 'temperature', label: '色温度（− 青み ／ ＋ 暖かみ）' },
] as const;
const NEUTRAL_COLOR = { brightness: 0, contrast: 0, saturation: 0, temperature: 0 };
const FIT_CHOICES = [
  { fit: 'cover', label: '画面いっぱい' },
  { fit: 'blur', label: '全体を表示（背景ぼかし）' },
] as const;

interface ClipInspectorProps {
  project: ProjectData;
  clip: VideoClipItem;
  onUpdateProject: (update: ProjectUpdate) => void;
}

/**
 * The selected clip's settings: where and how long, which track, how it begins, speed, colour,
 * how its picture fills the frame, its sound, and (for a photo) the slow zoom
 */
export const ClipInspector: React.FC<ClipInspectorProps> = ({ project, clip: selectedClip, onUpdateProject }) => {
  const handleUpdateSelectedClip = (patch: Partial<VideoClipItem>) => {
    if (!selectedClip) return;
    const updated = project.videoClips.map((c) => (c.id === selectedClip.id ? { ...c, ...patch } : c));
    onUpdateProject({
      ...project,
      videoClips: updated,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleTrack = () => {
    if (!selectedClip) return;
    const target = isOverlayClip(selectedClip) ? 'main' : 'overlay';
    const moved = moveClipToTrack(project, selectedClip.id, target);
    if (!moved) {
      notify(
        target === 'overlay'
          ? '同じ時間にほかのBロールがあるため移せません。Bロールの位置をずらしてください。'
          : '同じ時間に本編のクリップがあるため戻せません。本編に空きを作ってください。',
        'error',
      );
      return;
    }
    onUpdateProject(moved);
  };

  const handleSetTransition = (type: TransitionType | 'cut') => {
    if (!selectedClip) return;
    handleUpdateSelectedClip({
      transition:
        type === 'cut' ? undefined : { type, duration: selectedClip.transition?.duration ?? DEFAULT_TRANSITION_SEC },
    });
  };

  // The selected clip's transition on every clip of the main track (each one's way in from the clip before)
  const handleApplyTransitionToAll = () => {
    if (!selectedClip) return;
    const transition = selectedClip.transition;
    onUpdateProject({
      ...project,
      videoClips: project.videoClips.map((c) => (isOverlayClip(c) ? c : { ...c, transition })),
      updatedAt: new Date().toISOString(),
    });
    notify(transition ? '本編のすべてのつなぎに同じ設定を使いました。' : '本編のすべてのつなぎをカットにしました。');
  };

  const selectedLimits = clipEditLimits(project, selectedClip);

  return (
    <div className="border border-[#263142] rounded-lg p-3 bg-[#131822] space-y-3">
      <div className="flex items-center justify-between border-b border-[#212937] pb-2">
        <span className="text-xs font-semibold text-[#D4AF37] flex items-center space-x-1">
          <Sliders className="w-3.5 h-3.5" />
          <span>クリップ設定: {selectedClip.name}</span>
        </span>
        <span className="text-[11px] text-gray-400 uppercase">{selectedClip.type}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div>
          <label htmlFor="media-field-1" className="text-[#8A99AD] block mb-1">
            開始秒 (秒)
          </label>
          <input
            id="media-field-1"
            type="number"
            step="0.5"
            value={selectedClip.startTime}
            onChange={(e) => {
              // Between the neighbouring clips on the same track
              const wanted = Math.max(0, parseFloat(e.target.value) || 0);
              const latest = selectedLimits!.latestEnd - selectedClip.duration;
              handleUpdateSelectedClip({
                startTime: Math.max(selectedLimits!.earliestStart, Math.min(latest, wanted)),
              });
            }}
            className="w-full bg-[#1c2433] border border-[#2b3749] rounded px-2 py-1 text-white font-mono"
          />
        </div>
        <div>
          <label htmlFor="media-field-2" className="text-[#8A99AD] block mb-1">
            表示尺 (秒)
          </label>
          <input
            id="media-field-2"
            type="number"
            step="0.5"
            value={selectedClip.duration}
            onChange={(e) => {
              // Up to the next clip on the same track, and (for a video) the end of its source
              const wanted = Math.max(1, parseFloat(e.target.value) || 1);
              const longest = selectedLimits!.latestTail - selectedClip.startTime;
              handleUpdateSelectedClip({ duration: Math.round(Math.min(longest, wanted) * 100) / 100 });
            }}
            className="w-full bg-[#1c2433] border border-[#2b3749] rounded px-2 py-1 text-white font-mono"
          />
        </div>
      </div>

      {/* Which track: the main sequence or B-roll laid over it */}
      <div className="pt-2 border-t border-[#212937] flex items-center justify-between text-xs">
        <span className="text-[#8A99AD]">{isOverlayClip(selectedClip) ? 'Bロール（本編の上に重ねる）' : '本編'}</span>
        <button
          onClick={handleToggleTrack}
          className="px-2 py-0.5 rounded border border-[#3b3f73] bg-[#15162a] hover:bg-[#1c1e38] text-xs text-[#C7D2FE]"
        >
          {isOverlayClip(selectedClip) ? '本編に戻す' : 'Bロールに移す'}
        </button>
      </div>

      {/* How the clip begins */}
      <div className="pt-2 border-t border-[#212937] text-xs space-y-1.5">
        <span className="text-[#8A99AD] block">
          {isOverlayClip(selectedClip) ? '出入りのつなぎ' : '前のクリップからのつなぎ'}
        </span>
        <div className="grid grid-cols-4 gap-1">
          {TRANSITION_CHOICES.filter(
            (c) => !isOverlayClip(selectedClip) || c.type === 'cut' || c.type === 'dissolve',
          ).map((choice) => {
            const current = selectedClip.transition?.type ?? 'cut';
            return (
              <button
                key={choice.type}
                onClick={() => handleSetTransition(choice.type)}
                className={`py-1 rounded border text-[11px] transition-colors ${
                  current === choice.type
                    ? 'bg-[#292015] border-[#D4AF37] text-[#F7E7B4] font-semibold'
                    : 'bg-[#121722] border-[#222c3d] text-gray-300 hover:bg-[#1a2333]'
                }`}
              >
                {choice.label}
              </button>
            );
          })}
        </div>
        {selectedClip.transition && (
          <div>
            <div className="flex justify-between text-[#8A99AD]">
              <label htmlFor="transition-duration">長さ</label>
              <span className="font-mono text-[#D4AF37]">{selectedClip.transition.duration.toFixed(1)}秒</span>
            </div>
            <input
              id="transition-duration"
              type="range"
              min="0.2"
              max="2"
              step="0.1"
              value={selectedClip.transition.duration}
              onChange={(e) =>
                handleUpdateSelectedClip({
                  transition: { ...selectedClip.transition!, duration: parseFloat(e.target.value) },
                })
              }
              className="w-full h-1 bg-[#253245] accent-[#D4AF37]"
            />
          </div>
        )}
        {!isOverlayClip(selectedClip) && (
          <button
            onClick={handleApplyTransitionToAll}
            className="w-full py-1 rounded border border-[#2b3749] bg-[#121722] hover:bg-[#1a2333] text-[11px] text-gray-300"
          >
            このつなぎを本編のすべてのクリップに使う
          </button>
        )}
        <p className="text-[11px] text-[#94A3B8] leading-relaxed">
          {isOverlayClip(selectedClip)
            ? 'ディゾルブにすると、Bロールが本編からふわっと現れ、ふわっと消えます。'
            : '切り替わりの前後半分ずつにかかります。前にクリップがないときは、黒（白）からのフェードインになります。'}
        </p>
      </div>

      {/* Speed */}
      {selectedClip.type === 'video' && (
        <div className="pt-2 border-t border-[#212937] text-xs space-y-1">
          <div className="flex justify-between items-center text-[#8A99AD]">
            <label htmlFor="clip-speed">再生速度</label>
            <select
              id="clip-speed"
              value={clipSpeed(selectedClip)}
              onChange={(e) => onUpdateProject(setClipSpeed(project, selectedClip.id, parseFloat(e.target.value)))}
              className="bg-[#1c2433] border border-[#2b3749] rounded px-2 py-0.5 text-white font-mono text-xs"
            >
              {SPEEDS.map((speed) => (
                <option key={speed} value={speed}>
                  {speed}x{speed < 1 ? '（スロー）' : speed > 1 ? '（早送り）' : ''}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[11px] text-[#94A3B8] leading-relaxed">
            映る範囲はそのままで、長さが変わります（本編では後ろのクリップも一緒にずれます）。元の音は高さも変わるので、気になるときは下の音量を0%にしてください。
          </p>
        </div>
      )}

      {/* Colour correction */}
      <div className="pt-2 border-t border-[#212937] text-xs space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[#8A99AD]">色補正</span>
          {selectedClip.color && (
            <button
              onClick={() => handleUpdateSelectedClip({ color: undefined })}
              className="text-[11px] text-gray-400 hover:text-red-300"
            >
              元に戻す
            </button>
          )}
        </div>
        {COLOR_CONTROLS.map(({ key, label }) => {
          const value = selectedClip.color?.[key] ?? 0;
          return (
            <div key={key}>
              <div className="flex justify-between text-xs text-[#8A99AD]">
                <label htmlFor={`color-${key}`}>{label}</label>
                <span className="font-mono text-[#D4AF37]">{value > 0 ? `+${value}` : value}</span>
              </div>
              <input
                id={`color-${key}`}
                type="range"
                min="-50"
                max="50"
                step="1"
                value={value}
                onChange={(e) =>
                  handleUpdateSelectedClip({
                    color: { ...NEUTRAL_COLOR, ...selectedClip.color, [key]: parseInt(e.target.value, 10) },
                  })
                }
                className="w-full h-1 bg-[#253245] accent-[#D4AF37]"
              />
            </div>
          );
        })}
      </div>

      {/* How the picture fills the frame */}
      {(() => {
        const fit = selectedClip.fit ?? 'cover';
        const framing = selectedClip.framing ?? CENTERED;
        const size = canvasRenderer.sourceSize(selectedClip);
        // Only the way it overflows can be moved (both while its size is not known yet)
        const axis = size ? overflowAxis(size, project.aspectRatio) : undefined;
        const sliders = (
          [
            { key: 'x', label: '見せる位置（左右）', ends: ['左', '右'] },
            { key: 'y', label: '見せる位置（上下）', ends: ['上', '下'] },
          ] as const
        ).filter(({ key }) => axis === undefined || axis === key);
        return (
          <div className="pt-2 border-t border-[#212937] text-xs space-y-2">
            <div className="text-[#8A99AD]" id="clip-fit-label">
              画面への収め方
            </div>
            <div role="group" aria-labelledby="clip-fit-label" className="grid grid-cols-2 gap-1">
              {FIT_CHOICES.map((choice) => (
                <button
                  key={choice.fit}
                  type="button"
                  aria-pressed={fit === choice.fit}
                  onClick={() => handleUpdateSelectedClip({ fit: choice.fit })}
                  className={`px-2 py-1.5 rounded border transition-colors cursor-pointer ${
                    fit === choice.fit
                      ? 'bg-[#2A2410] border-[#D4AF37] text-[#F7E7B4]'
                      : 'bg-[#141b26] border-[#283447] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            {fit === 'blur' ? (
              <p className="text-[11px] text-[#64748B] leading-relaxed">
                写真・動画の全体を表示し、余った部分をぼかした同じ絵で埋めます。縦長の動画を横の動画に入れるときなどに。
              </p>
            ) : axis === null ? (
              <p className="text-[11px] text-[#64748B] leading-relaxed">
                画面と同じ形のため、切り取られる部分はありません。
              </p>
            ) : (
              <>
                {sliders.map(({ key, label, ends }) => (
                  <div key={key} className="space-y-1">
                    <div className="flex justify-between text-[#8A99AD]">
                      <span>{label}</span>
                      <span className="font-mono text-[#D4AF37]">
                        {framing[key] === 0.5
                          ? '中央'
                          : `${framing[key] < 0.5 ? ends[0] : ends[1]} ${Math.round(Math.abs(framing[key] - 0.5) * 200)}%`}
                      </span>
                    </div>
                    <input
                      aria-label={label}
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={framing[key]}
                      onChange={(e) =>
                        handleUpdateSelectedClip({ framing: { ...framing, [key]: parseFloat(e.target.value) } })
                      }
                      className="w-full h-1 bg-[#253245] accent-[#D4AF37]"
                    />
                  </div>
                ))}
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  画面からはみ出して切り取られる部分のうち、どこを見せるかを選びます。
                </p>
              </>
            )}
          </div>
        );
      })()}

      {/* Original sound recorded with the video */}
      {selectedClip.type === 'video' && (
        <div className="pt-2 border-t border-[#212937] text-xs space-y-1">
          <div className="flex justify-between text-[#8A99AD]">
            <span>動画の元音声の音量</span>
            <span className="font-mono text-[#D4AF37]">{Math.round((selectedClip.volume ?? 1) * 100)}%</span>
          </div>
          <input
            aria-label="動画の元音声の音量"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={selectedClip.volume ?? 1}
            onChange={(e) => handleUpdateSelectedClip({ volume: parseFloat(e.target.value) })}
            className="w-full h-1 bg-[#253245] accent-[#D4AF37]"
          />
          <label className="flex items-center justify-between text-[#8A99AD] pt-1 cursor-pointer">
            <span>低音カット（風切り音を減らす）</span>
            <input
              type="checkbox"
              checked={selectedClip.lowCut === true}
              onChange={(e) => handleUpdateSelectedClip({ lowCut: e.target.checked })}
              className="accent-[#D4AF37] cursor-pointer"
            />
          </label>
          <p className="text-[11px] text-[#64748B] leading-relaxed">
            屋外で撮った動画の「ボボボ」という風の音や、歩くときの振動音が減ります。鐘や太鼓の低い響きも弱まります。
          </p>
        </div>
      )}

      {/* Ken Burns effect toggle for photos */}
      {selectedClip.type === 'image' && (
        <div className="pt-2 border-t border-[#212937] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#E2E8F0] flex items-center space-x-1">
              <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>ケン・バーンズ効果 (写真のゆっくりズーム)</span>
            </span>
            <input
              aria-label="ケン・バーンズ効果"
              type="checkbox"
              checked={selectedClip.kenBurns?.enabled ?? true}
              onChange={(e) =>
                handleUpdateSelectedClip({
                  kenBurns: {
                    ...(selectedClip.kenBurns || {
                      scaleStart: 1.0,
                      scaleEnd: 1.15,
                      panX: 2,
                      panY: -1,
                    }),
                    enabled: e.target.checked,
                  },
                })
              }
              className="rounded text-[#D4AF37] focus:ring-0"
            />
          </div>

          {selectedClip.kenBurns?.enabled && (
            <div className="space-y-2 bg-[#171f2c] p-2.5 rounded border border-[#232f42]">
              {/* Preset Motion Selector */}
              <div>
                <span className="text-xs text-[#A0AEC0] block mb-1 font-medium">動作プリセット:</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'zoom_in', name: '⛩️ 鳥居・本殿へズームイン', start: 1.0, end: 1.25, px: 0, py: 0 },
                    { id: 'zoom_out', name: '🌲 全景へ引き (ズームアウト)', start: 1.25, end: 1.0, px: 0, py: 0 },
                    { id: 'pan_right', name: '➡️ 参道パン (左→右)', start: 1.12, end: 1.12, px: -4, py: 0 },
                    { id: 'pan_left', name: '⬅️ 参道パン (右→左)', start: 1.12, end: 1.12, px: 4, py: 0 },
                    { id: 'tilt_up', name: '⬆️ 巨木・鳥居仰ぎ見 (下→上)', start: 1.15, end: 1.15, px: 0, py: 4 },
                    { id: 'subtle_drift', name: '✨ 御神気 (ゆったり微動)', start: 1.0, end: 1.08, px: 2, py: 1 },
                  ].map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() =>
                        handleUpdateSelectedClip({
                          kenBurns: {
                            ...selectedClip.kenBurns!,
                            preset: preset.id as any,
                            scaleStart: preset.start,
                            scaleEnd: preset.end,
                            panX: preset.px,
                            panY: preset.py,
                          },
                        })
                      }
                      className={`px-2 py-1 text-left rounded text-[11px] truncate border transition-colors ${
                        selectedClip.kenBurns?.preset === preset.id
                          ? 'bg-amber-950/70 border-amber-500 text-amber-200'
                          : 'bg-[#121722] border-[#222c3d] text-gray-300 hover:bg-[#1a2333]'
                      }`}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interactive Click-to-Focus Reticle on Image */}
              {selectedClip.dataUrl && (
                <div className="pt-2 border-t border-[#232f42]">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-[#A0AEC0] font-medium">
                      🎯 注視点 (写真をクリック、または矢印キーでズーム中心を設定):
                    </span>
                    {selectedClip.kenBurns?.focusPoint && (
                      <button
                        onClick={() =>
                          handleUpdateSelectedClip({
                            kenBurns: {
                              ...selectedClip.kenBurns!,
                              focusPoint: undefined,
                            },
                          })
                        }
                        className="text-[11px] text-gray-400 hover:text-red-300"
                      >
                        中央にリセット
                      </button>
                    )}
                  </div>

                  <div
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const clickX = (e.clientX - rect.left) / rect.width;
                      const clickY = (e.clientY - rect.top) / rect.height;
                      handleUpdateSelectedClip({
                        kenBurns: {
                          ...selectedClip.kenBurns!,
                          focusPoint: {
                            x: Math.round(clickX * 100) / 100,
                            y: Math.round(clickY * 100) / 100,
                          },
                        },
                      });
                    }}
                    tabIndex={0}
                    role="slider"
                    aria-label="注視点（矢印キーで上下左右に動かせます）"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round((selectedClip.kenBurns?.focusPoint?.x ?? 0.5) * 100)}
                    aria-valuetext={`横 ${Math.round((selectedClip.kenBurns?.focusPoint?.x ?? 0.5) * 100)}%、縦 ${Math.round(
                      (selectedClip.kenBurns?.focusPoint?.y ?? 0.5) * 100,
                    )}%`}
                    onKeyDown={(e) => {
                      // Without a mouse: the arrow keys move the point 5% at a time
                      const step = {
                        ArrowLeft: [-0.05, 0],
                        ArrowRight: [0.05, 0],
                        ArrowUp: [0, -0.05],
                        ArrowDown: [0, 0.05],
                      }[e.key];
                      if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const point = selectedClip.kenBurns?.focusPoint ?? { x: 0.5, y: 0.5 };
                      const within = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
                      handleUpdateSelectedClip({
                        kenBurns: {
                          ...selectedClip.kenBurns!,
                          focusPoint: { x: within(point.x + step[0]), y: within(point.y + step[1]) },
                        },
                      });
                    }}
                    className="relative w-full h-28 bg-black rounded border border-[#2b3749] overflow-hidden cursor-crosshair group shadow-inner"
                  >
                    <img
                      src={selectedClip.dataUrl}
                      alt=""
                      className="w-full h-full object-cover opacity-85 group-hover:opacity-100 transition-opacity pointer-events-none"
                    />

                    {/* Reticle Target Marker */}
                    <div
                      className="absolute w-5 h-5 -ml-2.5 -mt-2.5 pointer-events-none flex items-center justify-center"
                      style={{
                        left: `${(selectedClip.kenBurns?.focusPoint?.x ?? 0.5) * 100}%`,
                        top: `${(selectedClip.kenBurns?.focusPoint?.y ?? 0.5) * 100}%`,
                      }}
                    >
                      <div className="w-5 h-5 rounded-full border-2 border-[#D4AF37] bg-amber-500/30 animate-pulse" />
                      <div className="absolute w-1 h-1 bg-[#D4AF37] rounded-full" />
                    </div>

                    <div className="absolute bottom-1 right-1 bg-black/75 px-1.5 py-0.5 rounded text-[11px] font-mono text-amber-300">
                      {selectedClip.kenBurns?.focusPoint
                        ? `(${Math.round(selectedClip.kenBurns.focusPoint.x * 100)}%, ${Math.round(
                            selectedClip.kenBurns.focusPoint.y * 100,
                          )}%)`
                        : '中心 (50%, 50%)'}
                    </div>
                  </div>
                </div>
              )}

              {/* Manual Scale Sliders */}
              <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                <div>
                  <span className="text-[#8A99AD] block">開始倍率: {selectedClip.kenBurns.scaleStart}x</span>
                  <input
                    aria-label="開始倍率"
                    type="range"
                    min="1.0"
                    max="1.35"
                    step="0.02"
                    value={selectedClip.kenBurns.scaleStart}
                    onChange={(e) =>
                      handleUpdateSelectedClip({
                        kenBurns: {
                          ...selectedClip.kenBurns!,
                          scaleStart: parseFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-1 bg-[#253245] accent-[#D4AF37]"
                  />
                </div>
                <div>
                  <span className="text-[#8A99AD] block">終了倍率: {selectedClip.kenBurns.scaleEnd}x</span>
                  <input
                    aria-label="終了倍率"
                    type="range"
                    min="1.0"
                    max="1.35"
                    step="0.02"
                    value={selectedClip.kenBurns.scaleEnd}
                    onChange={(e) =>
                      handleUpdateSelectedClip({
                        kenBurns: {
                          ...selectedClip.kenBurns!,
                          scaleEnd: parseFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-1 bg-[#253245] accent-[#D4AF37]"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
