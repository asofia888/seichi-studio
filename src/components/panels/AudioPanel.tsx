import React, { useEffect, useRef, useState } from 'react';
import { ProjectData, AudioTrackItem } from '../../types';
import type { ProjectUpdate } from '../../services/projectHistory';
import { audioEngine, LOUDNESS_PROFILES } from '../../services/audioEngine';
import { saveMediaFile } from '../../services/storage';
import { notify } from '../../services/notifications';
import { WaveformVisualizer } from '../WaveformVisualizer';
import { AudioTrackInspector } from './AudioTrackInspector';
import { NarrationBooth } from './NarrationBooth';
import { Mic, Music, Wind, Upload, Sparkles, Gauge, CheckCircle2 } from 'lucide-react';

interface AudioPanelProps {
  project: ProjectData;
  onUpdateProject: (update: ProjectUpdate) => void;
  isRecordingMic: boolean;
  onToggleRecordMic: () => void;
  selectedAudioId?: string | null;
  onSelectAudio?: (id: string | null) => void;
}

export const AudioPanel: React.FC<AudioPanelProps> = ({
  project,
  onUpdateProject,
  isRecordingMic,
  onToggleRecordMic,
  selectedAudioId,
  onSelectAudio,
}) => {
  const bgmFileInputRef = useRef<HTMLInputElement | null>(null);
  const ambienceFileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedProfile, setSelectedProfile] = useState<'youtube' | 'sacred_calm' | 'shorts'>('youtube');
  const [normalizationNotice, setNormalizationNotice] = useState<string | null>(null);
  const [recentSummary, setRecentSummary] = useState<
    { trackName: string; type: string; oldVol: number; newVol: number; gainDeltaDb: number }[] | null
  >(null);

  const bgmTrack = project.audioTracks.find((t) => t.type === 'bgm');
  const ambienceTrack = project.audioTracks.find((t) => t.type === 'ambience');
  const narrationTracks = project.audioTracks.filter((t) => t.type === 'narration');

  const currentProfile = LOUDNESS_PROFILES[selectedProfile];

  // Active track for trimming and timing inspection
  const activeTrack = project.audioTracks.find((t) => t.id === selectedAudioId) || project.audioTracks[0] || null;

  // Measured loudness of each sound file at 100% volume (LUFS), keyed by file URL
  const [measuredLufs, setMeasuredLufs] = useState<Record<string, number | null>>({});
  useEffect(() => {
    let alive = true;
    for (const t of project.audioTracks) {
      const url = t.dataUrl;
      if (!url) continue;
      audioEngine.measureLoudness(url).then((lufs) => {
        if (alive) setMeasuredLufs((m) => (m[url] === lufs ? m : { ...m, [url]: lufs }));
      });
    }
    return () => {
      alive = false;
    };
  }, [project.audioTracks]);

  /** Loudness of a track as it plays (file loudness adjusted by its volume), or why it is unavailable */
  const trackLoudness = (t?: AudioTrackItem): { lufs: number | null; label: string } => {
    if (!t) return { lufs: null, label: '未設定' };
    if (!t.dataUrl) return { lufs: null, label: '音声なし' };
    const source = measuredLufs[t.dataUrl];
    if (source === undefined) return { lufs: null, label: '測定中…' };
    if (source === null) return { lufs: null, label: '測定不可' };
    if (t.volume <= 0) return { lufs: null, label: '無音' };
    const lufs = Math.round((source + 20 * Math.log10(t.volume)) * 10) / 10;
    return { lufs, label: `${lufs} LUFS` };
  };

  /** Volume that brings a track to the target loudness (at most 100%), or null if it has not been measured */
  const volumeForTarget = (t: AudioTrackItem, targetLufs: number) => {
    const source = t.dataUrl ? measuredLufs[t.dataUrl] : undefined;
    if (typeof source !== 'number') return null;
    const volume = Math.pow(10, (targetLufs - source) / 20);
    return { volume: Math.round(Math.min(1, volume) * 100) / 100, capped: volume > 1 };
  };

  const dbChange = (oldVol: number, newVol: number) =>
    oldVol > 0 && newVol > 0 ? Math.round(20 * Math.log10(newVol / oldVol) * 10) / 10 : 0;

  const bgmLoudness = trackLoudness(bgmTrack);
  const ambienceLoudness = trackLoudness(ambienceTrack);
  const primaryNarrLoudness = trackLoudness(narrationTracks.find((t) => t.dataUrl) ?? narrationTracks[0]);

  const handleUpdateTrack = (id: string, patch: Partial<AudioTrackItem>) => {
    const updated = project.audioTracks.map((t) => (t.id === id ? { ...t, ...patch } : t));
    onUpdateProject({
      ...project,
      audioTracks: updated,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDeleteTrack = (id: string) => {
    const updated = project.audioTracks.filter((t) => t.id !== id);
    onUpdateProject({
      ...project,
      audioTracks: updated,
      updatedAt: new Date().toISOString(),
    });
  };

  // Set every measured track to the selected profile's loudness target
  const handleNormalizeAll = () => {
    const summary: { trackName: string; type: string; oldVol: number; newVol: number; gainDeltaDb: number }[] = [];
    let skipped = 0;
    let capped = 0;
    const updatedTracks = project.audioTracks.map((track) => {
      const target =
        track.type === 'bgm'
          ? currentProfile.bgmTargetLufs
          : track.type === 'ambience'
            ? currentProfile.ambienceTargetLufs
            : currentProfile.narrationTargetLufs;
      const result = volumeForTarget(track, target);
      let updated = track;
      if (result) {
        if (result.capped) capped++;
        updated = { ...track, volume: result.volume };
        summary.push({
          trackName: track.name,
          type: track.type,
          oldVol: track.volume,
          newVol: result.volume,
          gainDeltaDb: dbChange(track.volume, result.volume),
        });
      } else {
        skipped++;
      }
      if (updated.type === 'bgm') {
        updated = {
          ...updated,
          autoDucking: {
            enabled: updated.autoDucking?.enabled ?? true,
            duckVolume: currentProfile.defaultDuckingVolume,
            fadeSec: updated.autoDucking?.fadeSec ?? 0.4,
          },
        };
      }
      return updated;
    });

    onUpdateProject({
      ...project,
      audioTracks: updatedTracks,
      updatedAt: new Date().toISOString(),
    });

    setRecentSummary(summary);
    const notes = [
      skipped > 0 ? `${skipped}件は音声ファイルがない・測定中のため対象外` : '',
      capped > 0 ? `${capped}件は音源が小さいため100%で頭打ち` : '',
    ].filter(Boolean);
    setNormalizationNotice(
      `【${currentProfile.name}】基準に${summary.length}トラックの音量を補正しました。${notes.length ? `（${notes.join('、')}）` : ''}`,
    );
    setTimeout(() => setNormalizationNotice(null), 6000);
  };

  // Set one track to a loudness target
  const handleNormalizeSingleTrack = (trackId: string, targetLufs: number) => {
    const track = project.audioTracks.find((t) => t.id === trackId);
    if (!track) return;
    const result = volumeForTarget(track, targetLufs);
    if (!result) {
      setNormalizationNotice(`「${track.name}」は${trackLoudness(track).label}のため補正できません。`);
      setTimeout(() => setNormalizationNotice(null), 4000);
      return;
    }
    handleUpdateTrack(trackId, { volume: result.volume });

    const delta = dbChange(track.volume, result.volume);
    const sign = delta >= 0 ? `+${delta}` : `${delta}`;
    setNormalizationNotice(
      `「${track.name}」を目標値 ${targetLufs} LUFS に補正 (${sign} dB / 音量 ${Math.round(result.volume * 100)}%)${
        result.capped ? '。音源が小さいため100%で頭打ちです' : ''
      }`,
    );
    setTimeout(() => setNormalizationNotice(null), 4000);
  };

  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>, type: 'bgm' | 'ambience') => {
    const file = e.target.files?.[0];
    if (!file) return;

    // If the file cannot be kept in this browser, it is still usable until the page is reloaded
    const blobKey = await saveMediaFile(file).catch(() => {
      notify(
        `「${file.name}」をブラウザに保存できませんでした。ページを再読み込みすると、この音声は鳴らなくなります。`,
        'error',
      );
      return undefined;
    });
    const url = URL.createObjectURL(file);
    const waveform = await audioEngine.extractWaveform(file, 50);

    const newTrack: AudioTrackItem = {
      id: `audio_${type}_${Date.now()}`,
      name: file.name.replace(/\.[^/.]+$/, ''),
      type,
      startTime: 0,
      duration: 0, // set to the project length below
      volume: type === 'bgm' ? 0.65 : 0.45,
      dataUrl: url,
      blobKey,
      waveform,
      autoDucking:
        type === 'bgm'
          ? {
              enabled: true,
              duckVolume: 0.25,
              fadeSec: 0.4,
            }
          : undefined,
    };

    // Replace the existing BGM / ambience track or add one, in the latest project
    // (storing and analysing the file takes a moment, and edits may happen meanwhile)
    onUpdateProject((prev) => {
      const track = { ...newTrack, duration: prev.duration };
      const existingIndex = prev.audioTracks.findIndex((t) => t.type === type);
      const audioTracks =
        existingIndex >= 0
          ? prev.audioTracks.map((t, i) => (i === existingIndex ? track : t))
          : [...prev.audioTracks, track];
      return { ...prev, audioTracks, updatedAt: new Date().toISOString() };
    });
  };

  return (
    <div className="h-full flex flex-col p-4 overflow-y-auto space-y-5 text-sm text-[#E2E8F0]">
      {/* ⚡ 1. Loudness Normalization Control Hub */}
      <div className="bg-gradient-to-b from-[#18202d] to-[#121822] border border-[#2d3a4e] rounded-xl p-3.5 space-y-3.5 shadow-lg">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#D4AF37] flex items-center space-x-1.5 text-xs">
            <Gauge className="w-4 h-4 text-[#D4AF37]" />
            <span>ラウドネスノーマライゼーション (自動基準化)</span>
          </span>
          <span className="text-[11px] font-mono bg-[#D4AF37]/15 text-[#F7E7B4] border border-[#D4AF37]/30 px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap ml-2">
            LUFS基準
          </span>
        </div>

        <p className="text-xs text-[#94A3B8] leading-relaxed">
          YouTube等の配信プラットフォーム基準に合わせて、ナレーション・BGM・環境音の音量をワンクリックで黄金比率に自動最適化します。
        </p>

        {/* Profile Tabs */}
        <div className="space-y-1.5">
          <div className="text-xs text-gray-300 font-medium block">目標ラウドネス基準プロファイル:</div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['youtube', 'sacred_calm', 'shorts'] as const).map((key) => {
              const prof = LOUDNESS_PROFILES[key];
              const isSelected = selectedProfile === key;
              return (
                <button
                  key={key}
                  onClick={() => setSelectedProfile(key)}
                  className={`p-2 rounded-lg border text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#251e15] border-[#D4AF37] text-[#F7E7B4] shadow-md ring-1 ring-[#D4AF37]/40'
                      : 'bg-[#141b25] border-[#222e3e] text-gray-400 hover:text-gray-200 hover:bg-[#1a2330]'
                  }`}
                >
                  <div className="font-semibold text-xs truncate">{prof.name}</div>
                  <div className="text-[11px] font-mono mt-0.5 opacity-80">{prof.badge}</div>
                </button>
              );
            })}
          </div>
          <div className="text-xs text-[#A0AEC0] bg-[#0f141d] p-2 rounded border border-[#1e2634] leading-relaxed">
            <span className="text-[#D4AF37] font-semibold">{currentProfile.name}: </span>
            {currentProfile.description}
          </div>
        </div>

        {/* Live LUFS Balance Levels Indicator */}
        <div className="bg-[#0c1017] p-2.5 rounded-lg border border-[#1f2837] space-y-2 text-xs">
          <div className="flex items-center justify-between text-xs text-gray-400 border-b border-[#1b2330] pb-1">
            <span>測定ラウドネス（音量反映後・ITU-R BS.1770）</span>
            <span className="text-[11px] text-[#93C5FD] shrink-0 whitespace-nowrap ml-2">基準目標</span>
          </div>

          {/* Voice/Narration row */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-red-300 flex items-center space-x-1">
                <Mic className="w-3 h-3 text-red-400" />
                <span>主音声 (ナレーション)</span>
              </span>
              <span className="font-mono text-gray-300">
                {primaryNarrLoudness.label}
                <span className="text-[#94A3B8] ml-1.5 font-normal">
                  / 目標 {currentProfile.narrationTargetLufs} LUFS
                </span>
              </span>
            </div>
            <div className="w-full bg-[#1e2838] h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-red-500 h-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.max(5, ((primaryNarrLoudness.lufs ?? -40) + 40) * 3))}%`,
                }}
              />
            </div>
          </div>

          {/* BGM row */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-indigo-300 flex items-center space-x-1">
                <Music className="w-3 h-3 text-indigo-400" />
                <span>BGM (雅楽・瞑想旋律)</span>
              </span>
              <span className="font-mono text-gray-300">
                {bgmLoudness.label}
                <span className="text-[#94A3B8] ml-1.5 font-normal">/ 目標 {currentProfile.bgmTargetLufs} LUFS</span>
              </span>
            </div>
            <div className="w-full bg-[#1e2838] h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-indigo-400 h-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.max(5, ((bgmLoudness.lufs ?? -40) + 40) * 3))}%`,
                }}
              />
            </div>
          </div>

          {/* Ambience row */}
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-emerald-300 flex items-center space-x-1">
                <Wind className="w-3 h-3 text-emerald-400" />
                <span>自然音 (風・せせらぎ)</span>
              </span>
              <span className="font-mono text-gray-300">
                {ambienceLoudness.label}
                <span className="text-[#94A3B8] ml-1.5 font-normal">
                  / 目標 {currentProfile.ambienceTargetLufs} LUFS
                </span>
              </span>
            </div>
            <div className="w-full bg-[#1e2838] h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-emerald-400 h-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.max(5, ((ambienceLoudness.lufs ?? -40) + 40) * 3))}%`,
                }}
              />
            </div>
          </div>
        </div>

        {/* Normalize All Action Button */}
        <button
          onClick={handleNormalizeAll}
          className="w-full py-2.5 bg-gradient-to-r from-[#D4AF37] to-[#E5C07B] hover:brightness-110 text-[#0B0D11] text-xs font-bold rounded-lg shadow-md flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-[#0B0D11]" />
          <span>全トラックを一括ノーマライズ ({currentProfile.name})</span>
        </button>

        {/* Feedback Alert Toast */}
        {normalizationNotice && (
          <div className="bg-emerald-950/60 border border-emerald-500/60 rounded-lg p-2.5 text-xs text-emerald-200 flex items-start space-x-2 animate-fadeIn">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span className="leading-tight">{normalizationNotice}</span>
          </div>
        )}

        {/* Recent Adjustments Breakdown Summary */}
        {recentSummary && recentSummary.length > 0 && (
          <div className="bg-[#10141d] p-2 rounded border border-[#202938] space-y-1 text-xs">
            <span className="text-gray-400 block font-medium">調整詳細:</span>
            {recentSummary.map((item, idx) => {
              const sign = item.gainDeltaDb >= 0 ? `+${item.gainDeltaDb}` : `${item.gainDeltaDb}`;
              return (
                <div key={idx} className="flex justify-between items-center text-gray-300 font-mono">
                  <span className="truncate max-w-[140px] text-gray-200">{item.trackName}</span>
                  <span>
                    {Math.round(item.oldVol * 100)}% →{' '}
                    <span className="text-[#D4AF37] font-semibold">{Math.round(item.newVol * 100)}%</span> ({sign}dB)
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. The selected sound: when and how it plays */}
      <AudioTrackInspector
        project={project}
        activeTrack={activeTrack}
        onSelectAudio={onSelectAudio}
        onUpdateTrack={handleUpdateTrack}
      />

      {/* 3. Recording narration, and the takes so far */}
      <NarrationBooth
        narrationTracks={narrationTracks}
        isRecordingMic={isRecordingMic}
        onToggleRecordMic={onToggleRecordMic}
        narrationTargetLufs={currentProfile.narrationTargetLufs}
        trackLoudness={trackLoudness}
        onNormalize={handleNormalizeSingleTrack}
        onUpdateTrack={handleUpdateTrack}
        onDeleteTrack={handleDeleteTrack}
      />

      {/* 3. BGM & Automatic Ducking Settings */}
      <div className="bg-[#141924] border border-[#232d3d] rounded-lg p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#D4AF37] flex items-center space-x-1.5 text-xs">
            <Music className="w-4 h-4 text-[#A78BFA]" />
            <span>雅楽・瞑想BGM & 自動ダッキング</span>
          </span>
          <span className="text-[11px] bg-amber-400/10 text-amber-300 border border-amber-400/30 px-1.5 py-0.5 rounded">
            Auto-Ducking
          </span>
        </div>

        <p className="text-xs text-[#8A99AD] leading-relaxed">
          ナレーション再生時、BGM音量を自動で滑らかに下げることで、語りの声が澄んで明瞭に聞こえるよう自動調整されます。
        </p>

        {bgmTrack && (
          <div className="space-y-3 text-xs bg-[#192130] p-2.5 rounded border border-[#263345]">
            <div>
              <div className="flex justify-between items-center text-gray-300 mb-1">
                <span>
                  通常時 BGM音量: <span className="font-mono text-[#D4AF37]">{Math.round(bgmTrack.volume * 100)}%</span>
                  <span className="text-[11px] text-gray-400 ml-1.5 font-mono">({bgmLoudness.label})</span>
                </span>
                <button
                  onClick={() => handleNormalizeSingleTrack(bgmTrack.id, currentProfile.bgmTargetLufs)}
                  className="px-2 py-0.5 bg-[#202738] hover:bg-[#2b354c] border border-indigo-400/50 text-indigo-200 rounded text-[11px] flex items-center space-x-1 cursor-pointer transition-colors"
                  title="BGMのみを目標LUFSに自動補正"
                >
                  <Gauge className="w-3 h-3 text-indigo-400" />
                  <span>{currentProfile.bgmTargetLufs} LUFSにノーマライズ</span>
                </button>
              </div>

              <input
                aria-label="BGMの音量"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={bgmTrack.volume}
                onChange={(e) => handleUpdateTrack(bgmTrack.id, { volume: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-[#2b3a4f] accent-[#D4AF37]"
              />

              {/* BGM Waveform Visualizer Preview */}
              <div className="h-6 w-full bg-[#111722] rounded mt-2 px-1 border border-[#1f2838] overflow-hidden flex items-center">
                <WaveformVisualizer waveform={bgmTrack.waveform} color="#818CF8" volume={bgmTrack.volume} />
              </div>
            </div>

            {/* Auto Ducking Toggle & Level */}
            <div className="pt-2 border-t border-[#263345] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-gray-300 font-medium">ナレーション中の音量低下 (ダッキング)</span>
                <input
                  aria-label="ナレーション中の音量低下（ダッキング）"
                  type="checkbox"
                  checked={bgmTrack.autoDucking?.enabled ?? true}
                  onChange={(e) =>
                    handleUpdateTrack(bgmTrack.id, {
                      autoDucking: {
                        ...(bgmTrack.autoDucking || { duckVolume: 0.2, fadeSec: 0.4 }),
                        enabled: e.target.checked,
                      },
                    })
                  }
                  className="rounded text-[#D4AF37]"
                />
              </div>

              {bgmTrack.autoDucking?.enabled && (
                <div>
                  <div className="flex justify-between text-xs text-gray-400 mb-1">
                    <span>ナレーション発話時のBGM倍率:</span>
                    <span className="font-mono text-amber-300">
                      {Math.round((bgmTrack.autoDucking.duckVolume ?? 0.2) * 100)}% に減衰
                    </span>
                  </div>
                  <input
                    aria-label="ダッキング中のBGM音量"
                    type="range"
                    min="0.05"
                    max="0.5"
                    step="0.05"
                    value={bgmTrack.autoDucking.duckVolume ?? 0.2}
                    onChange={(e) =>
                      handleUpdateTrack(bgmTrack.id, {
                        autoDucking: {
                          ...bgmTrack.autoDucking!,
                          duckVolume: parseFloat(e.target.value),
                        },
                      })
                    }
                    className="w-full h-1 bg-[#2b3a4f] accent-amber-400"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        <button
          onClick={() => bgmFileInputRef.current?.click()}
          className="w-full py-1.5 bg-[#1e2736] hover:bg-[#283547] border border-[#334257] rounded text-xs text-gray-200 flex items-center justify-center space-x-1 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-[#A78BFA]" />
          <span>手持ちのBGM音源（MP3, WAV等）を読み込む</span>
        </button>
        <input
          aria-label="BGM音源ファイル"
          ref={bgmFileInputRef}
          type="file"
          accept="audio/*"
          onChange={(e) => handleUploadAudio(e, 'bgm')}
          className="hidden"
        />
      </div>

      {/* 4. Ambience & Nature Sound */}
      <div className="bg-[#141924] border border-[#232d3d] rounded-lg p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#10B981] flex items-center space-x-1.5 text-xs">
            <Wind className="w-4 h-4 text-emerald-400" />
            <span>自然音・環境音（せせらぎ／鳥の声／風）</span>
          </span>
        </div>

        {ambienceTrack && (
          <div className="bg-[#192130] p-2.5 rounded border border-[#263345] space-y-2 text-xs">
            <div className="flex justify-between items-center text-gray-300">
              <span>
                環境音音量:{' '}
                <span className="font-mono text-emerald-400">{Math.round(ambienceTrack.volume * 100)}%</span>
                <span className="text-[11px] text-gray-400 ml-1.5 font-mono">({ambienceLoudness.label})</span>
              </span>
              <button
                onClick={() => handleNormalizeSingleTrack(ambienceTrack.id, currentProfile.ambienceTargetLufs)}
                className="px-2 py-0.5 bg-[#172620] hover:bg-[#21382e] border border-emerald-500/50 text-emerald-200 rounded text-[11px] flex items-center space-x-1 cursor-pointer transition-colors"
                title="自然音のみを目標LUFSに自動補正"
              >
                <Gauge className="w-3 h-3 text-emerald-400" />
                <span>{currentProfile.ambienceTargetLufs} LUFSにノーマライズ</span>
              </button>
            </div>

            <input
              aria-label="環境音の音量"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={ambienceTrack.volume}
              onChange={(e) => handleUpdateTrack(ambienceTrack.id, { volume: parseFloat(e.target.value) })}
              className="w-full h-1.5 bg-[#2b3a4f] accent-emerald-400"
            />

            {/* Ambience Waveform Visualizer Preview */}
            <div className="h-6 w-full bg-[#111722] rounded mt-2 px-1 border border-[#1f2838] overflow-hidden flex items-center">
              <WaveformVisualizer waveform={ambienceTrack.waveform} color="#34D399" volume={ambienceTrack.volume} />
            </div>
          </div>
        )}

        <button
          onClick={() => ambienceFileInputRef.current?.click()}
          className="w-full py-1.5 bg-[#1e2736] hover:bg-[#283547] border border-[#334257] rounded text-xs text-gray-200 flex items-center justify-center space-x-1 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5 text-emerald-400" />
          <span>自然音の音源ファイルを読み込む</span>
        </button>
        <input
          aria-label="自然音の音源ファイル"
          ref={ambienceFileInputRef}
          type="file"
          accept="audio/*"
          onChange={(e) => handleUploadAudio(e, 'ambience')}
          className="hidden"
        />
      </div>
    </div>
  );
};
