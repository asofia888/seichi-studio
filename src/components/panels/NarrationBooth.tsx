import React, { useState } from 'react';
import { AudioTrackItem } from '../../types';
import { audioEngine } from '../../services/audioEngine';
import { PlayheadSeconds } from '../usePlayhead';
import { Mic, MicOff, Trash2, Gauge } from 'lucide-react';

interface NarrationBoothProps {
  narrationTracks: AudioTrackItem[];
  isRecordingMic: boolean;
  onToggleRecordMic: () => void;
  /** Loudness the selected profile sets narration to */
  narrationTargetLufs: number;
  /** A track's loudness as it plays, or why it is not known */
  trackLoudness: (track: AudioTrackItem) => { lufs: number | null; label: string };
  onNormalize: (trackId: string, targetLufs: number) => void;
  onUpdateTrack: (id: string, patch: Partial<AudioTrackItem>) => void;
  onDeleteTrack: (id: string) => void;
}

/** Recording narration at the playhead (with how it is recorded), and the takes so far */
export const NarrationBooth: React.FC<NarrationBoothProps> = ({
  narrationTracks,
  isRecordingMic,
  onToggleRecordMic,
  narrationTargetLufs,
  trackLoudness,
  onNormalize: handleNormalizeSingleTrack,
  onUpdateTrack: handleUpdateTrack,
  onDeleteTrack: handleDeleteTrack,
}) => {
  const [recordingSettings, setRecordingSettings] = useState(() => audioEngine.getRecordingSettings());

  return (
    <div className="bg-[#141924] border border-[#232d3d] rounded-lg p-3.5 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[#EF4444] flex items-center space-x-1.5 text-xs">
          <Mic className="w-4 h-4 text-red-400" />
          <span>ブラウザ直接 ナレーション収録</span>
        </span>
        <span className="text-[11px] text-gray-400 font-mono">
          現在位置: <PlayheadSeconds digits={1} />s
        </span>
      </div>

      <p className="text-xs text-[#8A99AD] leading-relaxed">
        「録音開始」を押してマイクに向かって話すと、現在の再生位置にナレーション音声が自動でタイムライン配置されます。
      </p>

      <div className="space-y-1">
        <label className="flex items-center space-x-2 text-xs text-gray-300 cursor-pointer">
          <input
            type="checkbox"
            checked={recordingSettings.headphones}
            disabled={isRecordingMic}
            onChange={(e) => {
              const next = { ...recordingSettings, headphones: e.target.checked };
              audioEngine.setRecordingSettings(next);
              setRecordingSettings(next);
            }}
            className="accent-red-400 cursor-pointer"
          />
          <span>ヘッドホンで聞きながら録る（声がよりクリアに）</span>
        </label>
        <p className="text-[11px] text-gray-500 leading-relaxed">
          {recordingSettings.headphones
            ? '録音中はプレビューの音をヘッドホンで聞いてください。スピーカーから出すと、BGM などが録音に入ります。'
            : 'スピーカーから流れる BGM などが録音に入らないよう、ブラウザのエコー除去を使います（声が少しこもることがあります）。'}{' '}
          音量の自動調整は切ってあるため、録音後に音が割れていたり小さすぎたりすると、お知らせします。
        </p>
      </div>

      <button
        onClick={onToggleRecordMic}
        className={`w-full py-2.5 rounded-lg font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md cursor-pointer ${
          isRecordingMic
            ? 'bg-red-600 text-white animate-pulse shadow-red-500/40'
            : 'bg-[#291717] hover:bg-[#3d1e1e] border border-[#782828] text-red-200'
        }`}
      >
        {isRecordingMic ? (
          <>
            <MicOff className="w-4 h-4" />
            <span>● 録音を停止してタイムラインに配置</span>
          </>
        ) : (
          <>
            <Mic className="w-4 h-4 text-red-400" />
            <span>
              マイク録音を開始（
              <PlayheadSeconds digits={1} />
              sから）
            </span>
          </>
        )}
      </button>

      {/* Narration Clips List with Track Normalization */}
      {narrationTracks.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-[#1f2735]">
          <span className="text-xs text-gray-400 block font-medium">録音済みナレーション一覧:</span>
          {narrationTracks.map((narr) => {
            const narrLoud = trackLoudness(narr);
            return (
              <div key={narr.id} className="bg-[#1b1717] border border-[#3d2424] rounded-lg p-2.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="truncate flex items-center space-x-2">
                    <Mic className="w-3.5 h-3.5 text-red-400 shrink-0" />
                    <span className="truncate font-medium text-white">{narr.name}</span>
                    <span className="text-[11px] text-gray-400 font-mono">
                      ({narr.startTime}s - {(narr.startTime + narr.duration).toFixed(1)}s)
                    </span>
                  </div>
                  <button
                    onClick={() => handleDeleteTrack(narr.id)}
                    className="text-gray-400 hover:text-red-400 p-1 cursor-pointer"
                    title="削除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between text-xs text-gray-300">
                  <span className="font-mono text-red-300">
                    音量: {Math.round(narr.volume * 100)}% ({narrLoud.label})
                  </span>
                  <button
                    onClick={() => handleNormalizeSingleTrack(narr.id, narrationTargetLufs)}
                    className="px-2 py-0.5 bg-[#2a1d1d] hover:bg-[#382626] border border-red-500/50 text-red-200 rounded text-[11px] flex items-center space-x-1 cursor-pointer transition-colors"
                    title="このナレーションクリップのみを目標LUFSに自動補正"
                  >
                    <Gauge className="w-3 h-3 text-red-400" />
                    <span>{narrationTargetLufs} LUFSにノーマライズ</span>
                  </button>
                </div>

                <input
                  aria-label={`${narr.name} の音量`}
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={narr.volume}
                  onChange={(e) => handleUpdateTrack(narr.id, { volume: parseFloat(e.target.value) })}
                  className="w-full h-1 bg-[#3d2424] accent-red-500"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
