import React from 'react';
import { BrandingSettings, ProjectData } from '../../types';
import type { ProjectUpdate } from '../../services/projectHistory';
import { BrandLook, DEFAULT_LOOK, DISPLAY_FONTS, luminance } from '../../services/brandTheme';
import { Palette, AlertTriangle } from 'lucide-react';

// White text on a card background lighter than this is hard to read
const MAX_CARD_LUMINANCE = 0.2;

const COLORS: { key: 'primaryColor' | 'accentColor' | 'darkColor'; label: string; hint: string }[] = [
  { key: 'primaryColor', label: 'メインの色', hint: '枠線・見出し・OP の副題' },
  { key: 'accentColor', label: 'アクセントの色', hint: '作法カード・地図のピン' },
  { key: 'darkColor', label: 'カードの背景', hint: '白い文字が読める暗い色に' },
];

interface BrandingSectionProps {
  project: ProjectData;
  onUpdateProject: (update: ProjectUpdate) => void;
}

/** The typeface and colours of the telops, cards and opening / ending, for the channel's own look */
export const BrandingSection: React.FC<BrandingSectionProps> = ({ project, onUpdateProject }) => {
  const { branding } = project;
  const isDefault = (Object.keys(DEFAULT_LOOK) as (keyof BrandLook)[]).every(
    (key) => branding[key].toLowerCase() === DEFAULT_LOOK[key].toLowerCase(),
  );

  const update = (patch: Partial<BrandingSettings>) =>
    onUpdateProject((prev) => ({
      ...prev,
      branding: { ...prev.branding, ...patch },
      updatedAt: new Date().toISOString(),
    }));

  return (
    <section
      aria-labelledby="branding-heading"
      className="border border-[#293548] rounded-lg p-3 bg-[#131924] space-y-3 text-xs"
    >
      <div className="flex items-center justify-between">
        <h3
          id="branding-heading"
          className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider flex items-center space-x-1.5"
        >
          <Palette className="w-4 h-4" aria-hidden="true" />
          <span>テロップの書体と色</span>
        </h3>
        <button
          type="button"
          onClick={() => update({ ...DEFAULT_LOOK })}
          disabled={isDefault}
          className="text-[11px] text-[#94A3B8] hover:text-white disabled:opacity-40 disabled:cursor-default cursor-pointer"
        >
          最初の設定に戻す
        </button>
      </div>

      <div className="space-y-1">
        <label htmlFor="display-font" className="text-[#8A99AD] block">
          名前・タイトルの書体
        </label>
        <select
          id="display-font"
          value={branding.fontFamily}
          onChange={(e) => update({ fontFamily: e.target.value as BrandingSettings['fontFamily'] })}
          className="w-full bg-[#1b2330] border border-[#2b3749] rounded px-2 py-1.5 text-white cursor-pointer"
          style={{ fontFamily: `'${branding.fontFamily}', serif` }}
        >
          {DISPLAY_FONTS.map(({ family, label }) => (
            <option key={family} value={family} style={{ fontFamily: `'${family}', serif` }}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {COLORS.map(({ key, label, hint }) => (
          <label key={key} className="flex flex-col items-center space-y-1 cursor-pointer text-center">
            <input
              type="color"
              value={branding[key]}
              onChange={(e) => update({ [key]: e.target.value.toUpperCase() })}
              className="w-10 h-8 rounded border border-[#2b3749] bg-transparent cursor-pointer"
            />
            <span className="text-[#E2E8F0]">{label}</span>
            <span className="text-[10px] text-[#64748B] leading-tight">{hint}</span>
          </label>
        ))}
      </div>

      {luminance(branding.darkColor) > MAX_CARD_LUMINANCE && (
        <p role="status" className="flex items-start space-x-1.5 text-[#FCD34D] leading-relaxed">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>カードの背景が明るいため、白い文字が読みにくくなります。暗めの色を選んでください。</span>
        </p>
      )}
    </section>
  );
};
