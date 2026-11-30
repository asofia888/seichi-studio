import React, { useRef, useEffect, useState } from 'react';
import { ProjectData, SupportedLanguage } from '../types';
import { canvasRenderer } from '../services/canvasRenderer';
import { audioEngine } from '../services/audioEngine';
import { isOnTitleCard, pictureAt, pictureLayers } from '../services/composition';
import { layoutSize, safeArea } from '../services/safeArea';
import { usePlayhead } from './usePlayhead';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Mic,
  MicOff,
  HelpCircle,
  Activity,
  Scan,
} from 'lucide-react';

interface VideoPreviewProps {
  project: ProjectData;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  previewLang: SupportedLanguage;
  isRecordingMic: boolean;
  onToggleRecordMic: () => void;
  onOpenShortcuts?: () => void;
}

export const VideoPreview: React.FC<VideoPreviewProps> = ({
  project,
  isPlaying,
  onTogglePlay,
  onSeek,
  previewLang,
  isRecordingMic,
  onToggleRecordMic,
  onOpenShortcuts,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // The preview follows the playhead frame by frame
  const currentTime = usePlayhead();

  // Measured output level (dBFS) of what is actually playing
  const [levels, setLevels] = useState({ left: -Infinity, right: -Infinity, peak: -Infinity });

  // Re-render canvas whenever currentTime, project, or language changes
  const renderRef = useRef(() => {});
  useEffect(() => {
    renderRef.current = () => {
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) canvasRenderer.renderFrame(ctx, project, currentTime, previewLang, isPlaying);
    };
    renderRef.current();
  }, [currentTime, project, previewLang, isPlaying]);

  // ...and when a video clip's frame arrives after the playhead moved (e.g. a seek while paused)
  useEffect(() => {
    canvasRenderer.onVideoFrameReady = () => renderRef.current();
    return () => {
      canvasRenderer.onVideoFrameReady = null;
    };
  }, []);

  // Level meter: read the engine's output analysers every frame while playing
  useEffect(() => {
    if (!isPlaying) {
      setLevels({ left: -Infinity, right: -Infinity, peak: -Infinity });
      return;
    }
    let frameId: number;
    const update = () => {
      setLevels(audioEngine.getOutputLevels());
      frameId = requestAnimationFrame(update);
    };
    frameId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frameId);
  }, [isPlaying]);

  // -60 dBFS (empty) to 0 dBFS (full)
  const meterFill = (db: number) => Math.max(0, Math.min(1, (db + 60) / 60));
  const meterColor = (db: number) =>
    db > -6
      ? 'linear-gradient(to right, #10B981, #F59E0B, #EF4444)'
      : db > -18
        ? 'linear-gradient(to right, #10B981, #F59E0B)'
        : '#10B981';
  const isClipping = levels.peak > -1;
  const loudestDb = Math.max(levels.left, levels.right);

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const ms = Math.floor((secs % 1) * 10);
    return `${String(mins).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ms}`;
  };

  const handleStep = (delta: number) => {
    const next = Math.max(0, Math.min(project.duration, currentTime + delta));
    onSeek(next);
  };

  const isLandscape = project.aspectRatio === '16:9';

  // Outline of where telops stay clear of YouTube's player. Shown at first on Shorts, whose
  // buttons, title and description cover much of the picture; the button turns it on or off.
  const [safeGuideChoice, setSafeGuideChoice] = useState<boolean | null>(null);
  const showSafeGuide = safeGuideChoice ?? !isLandscape;
  const layout = layoutSize(project.aspectRatio);
  const safe = safeArea(project.aspectRatio);
  const safeGuideStyle = {
    left: `${(safe.left / layout.width) * 100}%`,
    right: `${(safe.right / layout.width) * 100}%`,
    top: `${(safe.top / layout.height) * 100}%`,
    bottom: `${(safe.bottom / layout.height) * 100}%`,
    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.22)',
  };

  // No photo or video at the playhead (outside the OP/ED cards): the frame is left dark, so say why
  const hasNoPicture =
    !isOnTitleCard(project, currentTime) &&
    !project.mutedTracks?.video &&
    pictureLayers(pictureAt(project, currentTime)).length === 0;

  return (
    <div className="flex-1 flex flex-col bg-[#0b0d11] items-center justify-between p-3 select-none overflow-hidden border-b border-[#1f2631]">
      {/* Aspect Ratio Container */}
      <div className="w-full flex-1 flex items-center justify-center relative min-h-0">
        <div
          className={`relative border border-[#26303d] rounded-md shadow-2xl bg-black overflow-hidden flex items-center justify-center ${
            isLandscape ? 'aspect-video max-h-[92%] w-auto max-w-[96%]' : 'aspect-[9/16] max-h-[96%] w-auto'
          }`}
        >
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="プレビュー"
            className="w-full h-full object-contain pointer-events-none"
          />

          {/* Recording Badge on Canvas */}
          {isRecordingMic && (
            <div className="absolute top-4 left-4 flex items-center space-x-2 bg-red-950/80 border border-red-500/80 px-3 py-1 rounded-full animate-pulse z-10">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
              <span className="text-xs font-semibold text-red-200">ナレーション録音中...</span>
            </div>
          )}

          {/* Shown on screen only, never drawn into the video */}
          {hasNoPicture && (
            <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
              <span className="text-xs text-white/60 bg-black/50 border border-white/10 px-3 py-1.5 rounded text-center">
                {project.videoClips.length === 0
                  ? '「素材」タブから写真・動画を追加してください'
                  : 'ここには写真・動画がありません（書き出すと黒い画面になります）'}
              </span>
            </div>
          )}

          {/* Safe area guide: on screen only, never drawn into the video */}
          {showSafeGuide && (
            <div
              aria-hidden="true"
              className="absolute pointer-events-none border border-dashed border-cyan-300/70 rounded-sm"
              style={safeGuideStyle}
            >
              <span className="absolute top-1 left-1.5 text-[10px] leading-none text-cyan-100/80 bg-black/40 px-1 py-0.5 rounded-sm">
                {isLandscape ? 'テロップの安全範囲' : 'ショートの安全範囲'}
              </span>
            </div>
          )}

          {/* Aspect ratio watermark */}
          <div className="absolute top-3 right-3 text-[11px] text-white/40 tracking-wider font-mono bg-black/60 px-2 py-0.5 rounded">
            {project.aspectRatio} • {isLandscape ? '1920x1080' : '1080x1920'}
          </div>
        </div>
      </div>

      {/* Control Bar */}
      <div className="w-full max-w-4xl bg-[#131821] border border-[#222b38] rounded-lg px-4 py-2 mt-2 flex items-center justify-between space-x-3 shadow-lg">
        {/* Playback Transport Buttons */}
        <div className="flex items-center space-x-1">
          <button
            onClick={() => onSeek(0)}
            className="p-1.5 text-[#9aa0a6] hover:text-[#D4AF37] hover:bg-[#1a2330] rounded transition-colors"
            title="先頭へ戻る (Home)"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleStep(-1 / (project.fps || 30))}
            className="p-1.5 text-[#9aa0a6] hover:text-[#D4AF37] hover:bg-[#1a2330] rounded transition-colors"
            title="1コマ戻る (←)"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            onClick={onTogglePlay}
            className={`p-2 rounded-full transition-all shadow-md mx-1 ${
              isPlaying
                ? 'bg-[#c84b31] text-white hover:bg-[#d8583d]'
                : 'bg-[#D4AF37] text-[#0B0D11] hover:brightness-110'
            }`}
            title={isPlaying ? '一時停止 (Space)' : '再生 (Space)'}
          >
            {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
          </button>

          <button
            onClick={() => handleStep(1 / (project.fps || 30))}
            className="p-1.5 text-[#9aa0a6] hover:text-[#D4AF37] hover:bg-[#1a2330] rounded transition-colors"
            title="1コマ進む (→)"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            onClick={() => onSeek(project.duration)}
            className="p-1.5 text-[#9aa0a6] hover:text-[#D4AF37] hover:bg-[#1a2330] rounded transition-colors"
            title="末尾へ移動 (End)"
          >
            <ChevronsRight className="w-4 h-4" />
          </button>
        </div>

        {/* Scrub Bar & Time display */}
        <div className="flex-1 flex items-center space-x-3">
          <input
            aria-label="再生位置"
            type="range"
            min="0"
            max={project.duration}
            step="0.05"
            value={currentTime}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            className="flex-1 h-1.5 bg-[#253040] rounded-lg appearance-none cursor-pointer accent-[#D4AF37]"
          />

          <div className="font-mono text-xs text-[#aeb5c0] w-28 text-right select-none shrink-0">
            <span className="text-[#F7F6F2] font-semibold">{formatTime(currentTime)}</span>
            <span className="text-[#94A3B8]"> / {formatTime(project.duration)}</span>
          </div>
        </div>

        {/* Real-time Stereo VU Meter */}
        <div className="hidden sm:flex items-center space-x-1.5 px-2 py-1 bg-[#0b0e14] border border-[#202735] rounded font-mono text-[11px] shrink-0">
          <Activity className="w-3 h-3 text-[#D4AF37]" />
          <div className="flex flex-col space-y-1 w-16">
            {/* L Channel */}
            <div className="h-1.5 w-full bg-[#1b222f] rounded-full overflow-hidden flex">
              <div
                className="h-full transition-all duration-75 rounded-full"
                style={{
                  width: `${meterFill(levels.left) * 100}%`,
                  background: meterColor(levels.left),
                }}
              />
            </div>
            {/* R Channel */}
            <div className="h-1.5 w-full bg-[#1b222f] rounded-full overflow-hidden flex">
              <div
                className="h-full transition-all duration-75 rounded-full"
                style={{
                  width: `${meterFill(levels.right) * 100}%`,
                  background: meterColor(levels.right),
                }}
              />
            </div>
          </div>
          <span
            className={`text-[11px] font-mono w-8 text-right ${isClipping ? 'text-red-400 font-bold' : 'text-gray-400'}`}
            title={isClipping ? '音が割れています（ピークが0dBFS付近）。音量を下げてください。' : '出力レベル (dBFS)'}
          >
            {Number.isFinite(loudestDb) && loudestDb > -60 ? `${Math.round(loudestDb)}dB` : '-∞'}
          </span>
        </div>

        {/* Narration Quick Mic Button */}
        <div className="flex items-center space-x-1.5 pl-2 border-l border-[#253040]">
          <button
            onClick={onToggleRecordMic}
            className={`flex items-center space-x-1 px-3 py-1.5 rounded text-xs font-medium transition-all ${
              isRecordingMic
                ? 'bg-red-600 text-white animate-pulse shadow-red-500/50 shadow-md'
                : 'bg-[#1e2735] text-[#e2e8f0] hover:bg-[#283547] hover:text-white border border-[#374457]'
            }`}
            title="現在位置からナレーションをマイク録音 (R)"
          >
            {isRecordingMic ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-red-400" />}
            <span>{isRecordingMic ? '録音停止' : '録音'}</span>
          </button>

          {/* Safe area guide on / off */}
          <button
            type="button"
            onClick={() => setSafeGuideChoice(!showSafeGuide)}
            aria-pressed={showSafeGuide}
            className={`flex items-center space-x-1 px-2 py-1.5 rounded text-xs font-medium transition-colors border ${
              showSafeGuide
                ? 'bg-[#123039] text-[#CFFAFE] border-[#22D3EE]/60'
                : 'bg-[#1e2735] text-[#e2e8f0] border-[#374457] hover:bg-[#283547] hover:text-white'
            }`}
            title="YouTube の再生画面（ショートではボタン・タイトル・説明）に隠れない範囲を、プレビューに点線で表示します。書き出す動画には入りません"
          >
            <Scan className="w-3.5 h-3.5" aria-hidden="true" />
            <span>安全範囲</span>
          </button>

          {/* Shortcuts Help */}
          {onOpenShortcuts && (
            <button
              onClick={onOpenShortcuts}
              className="p-1.5 text-gray-400 hover:text-white hover:bg-[#1a2330] rounded transition-colors"
              title="キーボードショートカット一覧 (?)"
            >
              <HelpCircle className="w-4 h-4 text-[#A0AEC0]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
