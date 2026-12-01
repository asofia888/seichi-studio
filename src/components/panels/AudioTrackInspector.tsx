import React from 'react';
import { ProjectData, AudioTrackItem } from '../../types';
import { getPlayhead } from '../../services/playhead';
import { PlayheadSeconds, usePlayhead } from '../usePlayhead';
import { WaveformVisualizer } from '../WaveformVisualizer';
import { Mic, Music, Wind, Volume2, Scissors, Clock, MoveHorizontal, Crosshair } from 'lucide-react';

/** Where the playhead is across the selected sound's overview (the whole video, left to right) */
const PlayheadNeedle: React.FC<{ duration: number }> = ({ duration }) => {
  const percent = usePlayhead((time) => Math.round((time / Math.max(1, duration)) * 1000) / 10);
  return (
    <div
      className="absolute top-0 bottom-0 w-0.5 bg-[#C84B31] pointer-events-none z-10"
      style={{ left: `${percent}%` }}
    >
      <div className="w-2.5 h-2.5 -ml-[4px] -mt-0.5 bg-[#C84B31] rotate-45 rounded-xs shadow" />
    </div>
  );
};

interface AudioTrackInspectorProps {
  project: ProjectData;
  /** The sound being adjusted (the selected one, or the first) */
  activeTrack: AudioTrackItem | null;
  onSelectAudio?: (id: string | null) => void;
  onUpdateTrack: (id: string, patch: Partial<AudioTrackItem>) => void;
}

/** The selected sound: where it starts, how long it plays, what is skipped at its start, its fades and low cut */
export const AudioTrackInspector: React.FC<AudioTrackInspectorProps> = ({
  project,
  activeTrack,
  onSelectAudio,
  onUpdateTrack: handleUpdateTrack,
}) => (
  <div className="bg-[#131924] border border-[#242f40] rounded-xl p-3.5 space-y-3.5 shadow-md">
    <div className="flex items-center justify-between">
      <span className="font-semibold text-[#D4AF37] flex items-center space-x-1.5 text-xs">
        <Scissors className="w-4 h-4 text-[#D4AF37]" />
        <span>オーディオトリミング & 時間調整</span>
      </span>
      {activeTrack && (
        <span className="text-[11px] font-mono text-[#A0AEC0] bg-[#1a2332] px-2 py-0.5 rounded border border-[#26354b]">
          {activeTrack.startTime.toFixed(1)}s 〜 {(activeTrack.startTime + activeTrack.duration).toFixed(1)}s
        </span>
      )}
    </div>

    <p className="text-xs text-[#8A99AD] leading-relaxed">
      タイムライン上の音声クリップを選択し、開始時間・長さ・冒頭無音カットをスライダーで視覚的に調整できます。
    </p>

    {project.audioTracks.length === 0 ? (
      <div className="text-center py-4 text-xs text-gray-400 border border-dashed border-[#263345] rounded-lg">
        音声トラックがありません。ナレーションを録音するか、BGMを読み込んでください。
      </div>
    ) : (
      <div className="space-y-3">
        {/* Track Selector Pills */}
        <div className="space-y-1">
          <div className="text-[11px] text-gray-400 uppercase font-medium">調整対象トラックを選択:</div>
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 scrollbar-none">
            {project.audioTracks.map((tr) => {
              const isCur = activeTrack?.id === tr.id;
              return (
                <button
                  key={tr.id}
                  onClick={() => onSelectAudio?.(tr.id)}
                  className={`px-2.5 py-1 rounded-md text-xs flex items-center space-x-1.5 shrink-0 border transition-all cursor-pointer ${
                    isCur
                      ? 'bg-[#292015] border-[#D4AF37] text-[#F7E7B4] shadow-sm font-semibold ring-1 ring-[#D4AF37]/30'
                      : 'bg-[#151c27] border-[#222d3d] text-gray-400 hover:text-gray-200 hover:bg-[#1a2332]'
                  }`}
                >
                  {tr.type === 'narration' && <Mic className="w-3 h-3 text-red-400 shrink-0" />}
                  {tr.type === 'bgm' && <Music className="w-3 h-3 text-indigo-400 shrink-0" />}
                  {tr.type === 'ambience' && <Wind className="w-3 h-3 text-emerald-400 shrink-0" />}
                  <span className="truncate max-w-[120px]">{tr.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {activeTrack && (
          <div className="bg-[#0e131d] border border-[#202b3c] rounded-lg p-3 space-y-3 text-xs">
            {/* Visual Mini-Timeline Span Bar */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-gray-400 font-mono">
                <span>0.0s</span>
                <span className="text-[#D4AF37] font-semibold">
                  {activeTrack.name} ({activeTrack.duration.toFixed(1)}秒間)
                </span>
                <span>{Math.floor(project.duration)}s</span>
              </div>

              <div className="relative h-9 w-full bg-[#080b11] rounded-md border border-[#1e2738] overflow-hidden">
                {/* Active Trimmed Region */}
                <div
                  className="absolute top-0 bottom-0 rounded overflow-hidden flex items-center border transition-all duration-100"
                  style={{
                    left: `${(activeTrack.startTime / Math.max(1, project.duration)) * 100}%`,
                    width: `${Math.max(2, (activeTrack.duration / Math.max(1, project.duration)) * 100)}%`,
                    borderColor:
                      activeTrack.type === 'narration' ? '#EF4444' : activeTrack.type === 'bgm' ? '#818CF8' : '#34D399',
                    backgroundColor:
                      activeTrack.type === 'narration'
                        ? 'rgba(239, 68, 68, 0.22)'
                        : activeTrack.type === 'bgm'
                          ? 'rgba(129, 140, 248, 0.22)'
                          : 'rgba(52, 211, 153, 0.22)',
                  }}
                >
                  <WaveformVisualizer
                    waveform={activeTrack.waveform}
                    color={
                      activeTrack.type === 'narration' ? '#F87171' : activeTrack.type === 'bgm' ? '#818CF8' : '#34D399'
                    }
                    volume={activeTrack.volume}
                  />
                </div>

                {/* Red Playhead Needle */}
                <PlayheadNeedle duration={project.duration} />
              </div>
            </div>

            {/* Quick Playhead Snapping Action Buttons */}
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                onClick={() => {
                  const newStart = Math.max(0, Math.min(project.duration - 0.5, Math.floor(getPlayhead() * 10) / 10));
                  handleUpdateTrack(activeTrack.id, { startTime: newStart });
                }}
                className="py-1 px-2 bg-[#172130] hover:bg-[#202d42] border border-[#2a3c57] rounded text-xs text-[#93C5FD] flex items-center justify-center space-x-1 cursor-pointer transition-colors"
                title="現在位置に音声クリップの開始時間を移動"
              >
                <Crosshair className="w-3 h-3 text-[#60A5FA]" />
                <span>
                  再生位置 (<PlayheadSeconds digits={1} />
                  s) から開始
                </span>
              </button>

              <button
                onClick={() => {
                  const playhead = getPlayhead();
                  if (playhead > activeTrack.startTime) {
                    const newDuration = Math.max(0.5, Math.floor((playhead - activeTrack.startTime) * 10) / 10);
                    handleUpdateTrack(activeTrack.id, { duration: newDuration });
                  }
                }}
                className="py-1 px-2 bg-[#26171b] hover:bg-[#361e24] border border-[#522b34] rounded text-xs text-[#FCA5A5] flex items-center justify-center space-x-1 cursor-pointer transition-colors"
                title="現在位置でクリップをカット（終了）"
              >
                <Scissors className="w-3 h-3 text-red-400" />
                <span>
                  再生位置 (<PlayheadSeconds digits={1} />
                  s) で終了
                </span>
              </button>
            </div>

            {/* Slider 1: 開始時間 (startTime) */}
            <div className="space-y-1.5 pt-2 border-t border-[#1a2332]">
              <div className="flex justify-between items-center text-gray-300">
                <span className="flex items-center space-x-1">
                  <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>① タイムライン開始時間:</span>
                </span>
                <div className="flex items-center space-x-1">
                  <input
                    aria-label="タイムライン開始時間（秒）"
                    type="number"
                    step="0.1"
                    min="0"
                    max={Math.max(0, project.duration - 0.5)}
                    value={activeTrack.startTime}
                    onChange={(e) => {
                      const val = Math.max(0, parseFloat(e.target.value) || 0);
                      handleUpdateTrack(activeTrack.id, { startTime: val });
                    }}
                    className="w-16 bg-[#182130] border border-[#2b3a4f] rounded px-1.5 py-0.5 text-right font-mono text-white text-xs"
                  />
                  <span className="text-gray-400 font-mono">秒</span>
                </div>
              </div>

              <input
                aria-label="タイムライン開始時間（スライダー）"
                type="range"
                min="0"
                max={Math.max(1, project.duration - 0.5)}
                step="0.1"
                value={activeTrack.startTime}
                onChange={(e) => handleUpdateTrack(activeTrack.id, { startTime: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-[#1f293a] accent-[#D4AF37] cursor-pointer"
              />

              <div className="flex justify-end space-x-1 text-[11px]">
                <button
                  onClick={() => handleUpdateTrack(activeTrack.id, { startTime: 0 })}
                  className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                >
                  先頭 (0.0s)
                </button>
                <button
                  onClick={() =>
                    handleUpdateTrack(activeTrack.id, {
                      startTime: Math.max(0, Math.round((activeTrack.startTime - 0.5) * 10) / 10),
                    })
                  }
                  className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                >
                  -0.5秒
                </button>
                <button
                  onClick={() =>
                    handleUpdateTrack(activeTrack.id, {
                      startTime: Math.round((activeTrack.startTime + 0.5) * 10) / 10,
                    })
                  }
                  className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                >
                  +0.5秒
                </button>
              </div>
            </div>

            {/* Slider 2: 長さ・デュレーション (duration) */}
            <div className="space-y-1.5 pt-2 border-t border-[#1a2332]">
              <div className="flex justify-between items-center text-gray-300">
                <span className="flex items-center space-x-1">
                  <MoveHorizontal className="w-3.5 h-3.5 text-[#60A5FA]" />
                  <span>② クリップの長さ (再生時間):</span>
                </span>
                <div className="flex items-center space-x-1">
                  <input
                    aria-label="クリップの長さ（秒）"
                    type="number"
                    step="0.1"
                    min="0.5"
                    max={Math.max(project.duration, 120)}
                    value={activeTrack.duration}
                    onChange={(e) => {
                      const val = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                      handleUpdateTrack(activeTrack.id, { duration: val });
                    }}
                    className="w-16 bg-[#182130] border border-[#2b3a4f] rounded px-1.5 py-0.5 text-right font-mono text-white text-xs"
                  />
                  <span className="text-gray-400 font-mono">秒</span>
                </div>
              </div>

              <input
                aria-label="クリップの長さ（スライダー）"
                type="range"
                min="0.5"
                max={Math.max(project.duration, 60)}
                step="0.1"
                value={activeTrack.duration}
                onChange={(e) => handleUpdateTrack(activeTrack.id, { duration: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-[#1f293a] accent-[#60A5FA] cursor-pointer"
              />

              <div className="flex justify-end space-x-1 text-[11px]">
                <button
                  onClick={() =>
                    handleUpdateTrack(activeTrack.id, {
                      duration: Math.max(0.5, Math.round((activeTrack.duration - 1.0) * 10) / 10),
                    })
                  }
                  className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                >
                  -1.0秒
                </button>
                <button
                  onClick={() =>
                    handleUpdateTrack(activeTrack.id, {
                      duration: Math.round((activeTrack.duration + 1.0) * 10) / 10,
                    })
                  }
                  className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                >
                  +1.0秒
                </button>
              </div>
            </div>

            {/* Slider 3: 音源冒頭カット (trimStart) */}
            <div className="space-y-1.5 pt-2 border-t border-[#1a2332]">
              <div className="flex justify-between items-center text-gray-300">
                <span className="flex items-center space-x-1" title="録音開始時の無音や息継ぎをスキップ">
                  <Scissors className="w-3.5 h-3.5 text-amber-400" />
                  <span>③ 音源の冒頭カット (息継ぎ・無音スキップ):</span>
                </span>
                <div className="flex items-center space-x-1">
                  <input
                    aria-label="音源の冒頭カット（秒）"
                    type="number"
                    step="0.05"
                    min="0"
                    max="10"
                    value={activeTrack.trimStart || 0}
                    onChange={(e) => {
                      const val = Math.max(0, parseFloat(e.target.value) || 0);
                      handleUpdateTrack(activeTrack.id, { trimStart: val });
                    }}
                    className="w-16 bg-[#182130] border border-[#2b3a4f] rounded px-1.5 py-0.5 text-right font-mono text-white text-xs"
                  />
                  <span className="text-gray-400 font-mono">秒</span>
                </div>
              </div>

              <input
                aria-label="音源の冒頭カット（スライダー）"
                type="range"
                min="0"
                max="5.0"
                step="0.05"
                value={activeTrack.trimStart || 0}
                onChange={(e) => handleUpdateTrack(activeTrack.id, { trimStart: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-[#1f293a] accent-amber-400 cursor-pointer"
              />

              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span>※ 音源ファイルの先頭から指定秒数スキップして再生</span>
                <div className="flex space-x-1">
                  <button
                    onClick={() => handleUpdateTrack(activeTrack.id, { trimStart: 0 })}
                    className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                  >
                    0.0s (カットなし)
                  </button>
                  <button
                    onClick={() => handleUpdateTrack(activeTrack.id, { trimStart: 0.2 })}
                    className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                  >
                    +0.2s
                  </button>
                  <button
                    onClick={() => handleUpdateTrack(activeTrack.id, { trimStart: 0.5 })}
                    className="px-1.5 py-0.5 bg-[#161f2c] hover:bg-[#202b3d] text-gray-300 rounded border border-[#243347] cursor-pointer"
                  >
                    +0.5s
                  </button>
                </div>
              </div>
            </div>

            {/* Slider 4: フェードイン・フェードアウト時間 (Fade In & Fade Out) */}
            <div className="space-y-2 pt-2 border-t border-[#1a2332]">
              <div className="flex justify-between items-center text-gray-300">
                <span className="flex items-center space-x-1">
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>④ フェード設定 (余韻・滑らかな立ち上がり):</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 bg-[#111722] p-2 rounded-lg border border-[#1d2737]">
                {/* Fade In */}
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-gray-300">
                    <span>フェードイン:</span>
                    <span className="font-mono text-emerald-300">
                      {(activeTrack.fadeInSec ?? (activeTrack.type === 'narration' ? 0.05 : 1.5)).toFixed(1)}秒
                    </span>
                  </div>
                  <input
                    aria-label="フェードイン（秒）"
                    type="range"
                    min="0"
                    max="4.0"
                    step="0.1"
                    value={activeTrack.fadeInSec ?? (activeTrack.type === 'narration' ? 0.05 : 1.5)}
                    onChange={(e) => handleUpdateTrack(activeTrack.id, { fadeInSec: parseFloat(e.target.value) })}
                    className="w-full h-1 bg-[#1f293a] accent-emerald-400 cursor-pointer"
                  />
                  <div className="flex space-x-1 text-[11px]">
                    <button
                      onClick={() => handleUpdateTrack(activeTrack.id, { fadeInSec: 0 })}
                      className="px-1 py-0.5 bg-[#17202c] hover:bg-[#202c3d] text-gray-400 rounded cursor-pointer"
                    >
                      なし
                    </button>
                    <button
                      onClick={() => handleUpdateTrack(activeTrack.id, { fadeInSec: 1.0 })}
                      className="px-1 py-0.5 bg-[#17202c] hover:bg-[#202c3d] text-gray-400 rounded cursor-pointer"
                    >
                      1.0s
                    </button>
                    <button
                      onClick={() => handleUpdateTrack(activeTrack.id, { fadeInSec: 2.0 })}
                      className="px-1 py-0.5 bg-[#17202c] hover:bg-[#202c3d] text-gray-400 rounded cursor-pointer"
                    >
                      2.0s
                    </button>
                  </div>
                </div>

                {/* Fade Out */}
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-gray-300">
                    <span>フェードアウト:</span>
                    <span className="font-mono text-emerald-300">
                      {(activeTrack.fadeOutSec ?? (activeTrack.type === 'narration' ? 0.1 : 2.0)).toFixed(1)}秒
                    </span>
                  </div>
                  <input
                    aria-label="フェードアウト（秒）"
                    type="range"
                    min="0"
                    max="5.0"
                    step="0.1"
                    value={activeTrack.fadeOutSec ?? (activeTrack.type === 'narration' ? 0.1 : 2.0)}
                    onChange={(e) => handleUpdateTrack(activeTrack.id, { fadeOutSec: parseFloat(e.target.value) })}
                    className="w-full h-1 bg-[#1f293a] accent-emerald-400 cursor-pointer"
                  />
                  <div className="flex space-x-1 text-[11px]">
                    <button
                      onClick={() => handleUpdateTrack(activeTrack.id, { fadeOutSec: 0 })}
                      className="px-1 py-0.5 bg-[#17202c] hover:bg-[#202c3d] text-gray-400 rounded cursor-pointer"
                    >
                      なし
                    </button>
                    <button
                      onClick={() => handleUpdateTrack(activeTrack.id, { fadeOutSec: 1.5 })}
                      className="px-1 py-0.5 bg-[#17202c] hover:bg-[#202c3d] text-gray-400 rounded cursor-pointer"
                    >
                      1.5s
                    </button>
                    <button
                      onClick={() => handleUpdateTrack(activeTrack.id, { fadeOutSec: 3.0 })}
                      className="px-1 py-0.5 bg-[#17202c] hover:bg-[#202c3d] text-gray-400 rounded cursor-pointer"
                    >
                      3.0s (余韻)
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Low cut: wind, handling noise, air conditioning */}
            <div className="pt-2 border-t border-[#1a2332] space-y-1">
              <label className="flex items-center justify-between text-gray-300 cursor-pointer">
                <span className="flex items-center space-x-1">
                  <Wind className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                  <span>⑤ 低音カット（風・振動・空調の音を減らす）</span>
                </span>
                <input
                  type="checkbox"
                  checked={activeTrack.lowCut === true}
                  onChange={(e) => handleUpdateTrack(activeTrack.id, { lowCut: e.target.checked })}
                  className="accent-sky-400 cursor-pointer"
                />
              </label>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                {activeTrack.type === 'narration'
                  ? '100Hz より低い音を消します。声はほとんど変わらず、机の振動やパソコンのファンの音が減ります（録音したナレーションは最初からオン）。'
                  : '100Hz より低い音を消します。BGM・環境音では低音の響きも弱まるため、ゴーッという雑音が気になるときだけ使ってください。'}
              </p>
            </div>

            {/* Final Status Readout */}
            <div className="bg-[#121924] p-2 rounded border border-[#1d2736] flex justify-between items-center text-xs text-gray-300">
              <span className="text-gray-400">タイムライン再生区間:</span>
              <span className="font-mono text-[#F7E7B4] font-semibold">
                {activeTrack.startTime.toFixed(1)}s 〜 {(activeTrack.startTime + activeTrack.duration).toFixed(1)}s
                (有効長: {activeTrack.duration.toFixed(1)}s)
              </span>
            </div>
          </div>
        )}
      </div>
    )}
  </div>
);
