import React from 'react';
import { ProjectData, SupportedLanguage } from '../../types';
import type { ProjectUpdate } from '../../services/projectHistory';
import { setEndingDuration, setOpeningDuration } from '../../services/timelineEdit';
import { Clapperboard, AlertTriangle } from 'lucide-react';

// Lengths offered for each card (seconds); 0 = no card
const OPENING_CHOICES = [0, 1, 2, 3, 4, 5, 6, 8, 10];
const ENDING_CHOICES = [0, 3, 5, 8, 10, 15, 20];
// YouTube's end screen (suggested videos, subscribe button) needs the last 5 to 20 seconds of the video
const END_SCREEN_MIN_SEC = 5;
const END_SCREEN_MAX_SEC = 20;
const RECOMMENDED_ENDING_SEC = 10;

type CardTextKey = 'opTitle' | 'opSubtitle' | 'edTitle' | 'edSubtitle';

/** The offered lengths, plus the current one if it is not among them (e.g. from an older project file) */
const choicesWith = (choices: number[], current: number) =>
  choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b);

const inputClass =
  'w-full bg-[#1b2330] border border-[#2b3749] rounded px-2.5 py-1.5 text-white placeholder:text-[#64748B]';
const selectClass = 'bg-[#1b2330] border border-[#2b3749] rounded px-2 py-1 text-white text-xs cursor-pointer';

interface TitleCardsSectionProps {
  project: ProjectData;
  onUpdateProject: (update: ProjectUpdate) => void;
}

/**
 * The opening and ending cards: whether each is shown, for how long, and its words in both languages
 */
export const TitleCardsSection: React.FC<TitleCardsSectionProps> = ({ project, onUpdateProject }) => {
  const { branding } = project;
  const isShorts = project.aspectRatio === '9:16';
  const ed = branding.edDuration;

  const setText = (key: CardTextKey, lang: SupportedLanguage, value: string) =>
    onUpdateProject((prev) => ({
      ...prev,
      branding: { ...prev.branding, [key]: { ...prev.branding[key], [lang]: value } },
      updatedAt: new Date().toISOString(),
    }));

  const textFields = (card: 'op' | 'ed') => {
    const name = card === 'op' ? 'オープニング' : 'エンディング';
    const rows: { key: CardTextKey; label: string }[] =
      card === 'op'
        ? [
            { key: 'opTitle', label: 'タイトル' },
            { key: 'opSubtitle', label: 'サブタイトル' },
          ]
        : [
            { key: 'edTitle', label: 'メッセージ' },
            { key: 'edSubtitle', label: 'サブメッセージ' },
          ];
    return rows.map(({ key, label }) => (
      <div key={key} className="space-y-1">
        <label htmlFor={`${key}-ja`} className="text-[#8A99AD] block">
          {label}
        </label>
        <input
          id={`${key}-ja`}
          type="text"
          aria-label={`${name}の${label}（日本語）`}
          value={branding[key].ja}
          onChange={(e) => setText(key, 'ja', e.target.value)}
          placeholder="日本語"
          className={`${inputClass} font-serif-jp`}
        />
        <input
          type="text"
          aria-label={`${name}の${label}（英語）`}
          value={branding[key].en}
          onChange={(e) => setText(key, 'en', e.target.value)}
          placeholder="English（空欄なら日本語を表示）"
          className={inputClass}
        />
      </div>
    ));
  };

  return (
    <section
      id="title-cards"
      aria-labelledby="title-cards-heading"
      className="border border-[#293548] rounded-lg p-3 bg-[#131924] space-y-4 text-xs scroll-mt-4"
    >
      <h3
        id="title-cards-heading"
        className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider flex items-center space-x-1.5"
      >
        <Clapperboard className="w-4 h-4" aria-hidden="true" />
        <span>オープニング・エンディング</span>
      </h3>

      {/* Opening */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label htmlFor="opening-duration" className="text-[#E2E8F0] font-medium">
            オープニング
          </label>
          <select
            id="opening-duration"
            value={branding.opDuration}
            onChange={(e) => onUpdateProject((prev) => setOpeningDuration(prev, Number(e.target.value)))}
            className={selectClass}
          >
            {choicesWith(OPENING_CHOICES, branding.opDuration).map((sec) => (
              <option key={sec} value={sec}>
                {sec === 0 ? 'なし' : `${sec} 秒`}
              </option>
            ))}
          </select>
        </div>
        <p className="text-[11px] text-[#94A3B8] leading-relaxed">
          冒頭は見どころの映像から始めると、最後まで見てもらいやすくなります。入れる場合は 2〜3
          秒がおすすめです（長さを変えると、後ろの映像・テロップ・音声も一緒に動きます）。
        </p>
        {branding.opDuration > 0 && textFields('op')}
      </div>

      {/* Ending */}
      <div className="space-y-2 border-t border-[#212b3c] pt-3">
        <div className="flex items-center justify-between">
          <label htmlFor="ending-duration" className="text-[#E2E8F0] font-medium">
            エンディング
          </label>
          <select
            id="ending-duration"
            value={ed}
            onChange={(e) => onUpdateProject((prev) => setEndingDuration(prev, Number(e.target.value)))}
            className={selectClass}
          >
            {choicesWith(ENDING_CHOICES, ed).map((sec) => (
              <option key={sec} value={sec}>
                {sec === 0 ? 'なし' : `${sec} 秒`}
              </option>
            ))}
          </select>
        </div>

        {isShorts ? (
          <p className="text-[11px] text-[#94A3B8] leading-relaxed">
            ショートには終了画面がないため、エンディングは短め（3 秒程度）か「なし」がおすすめです。
          </p>
        ) : ed > 0 && ed < END_SCREEN_MIN_SEC ? (
          <div
            role="status"
            className="flex items-start space-x-2 p-2 rounded border border-[#92400E] bg-[#2A1A08] text-[#FCD34D] leading-relaxed"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <p>
                {END_SCREEN_MIN_SEC} 秒未満のため、YouTube
                の終了画面（おすすめ動画・チャンネル登録ボタン）を設定できません。
              </p>
              <button
                type="button"
                onClick={() => onUpdateProject((prev) => setEndingDuration(prev, RECOMMENDED_ENDING_SEC))}
                className="px-2 py-1 rounded bg-[#D4AF37] text-[#0B0D11] font-semibold hover:brightness-110"
              >
                {RECOMMENDED_ENDING_SEC} 秒にする
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-[#94A3B8] leading-relaxed">
            {ed > 0
              ? `この間に YouTube Studio で終了画面（おすすめ動画・チャンネル登録ボタン）を置けます（最後の ${END_SCREEN_MIN_SEC}〜${END_SCREEN_MAX_SEC} 秒）。`
              : `終了画面を置くなら、エンディングは ${RECOMMENDED_ENDING_SEC}〜${END_SCREEN_MAX_SEC} 秒がおすすめです。`}
          </p>
        )}
        {ed > 0 && textFields('ed')}
      </div>
    </section>
  );
};
