/**
 * The telops and cards drawn over the picture (commentary, sanctuary name, etiquette, access with
 * its map) and the opening and ending titles, in the project's typeface and colours, inside the
 * area YouTube's player never covers.
 */
import { AccessCardItem, MultilingualSubtitleItem, ProjectData, SupportedLanguage } from '../types';
import { SafeRect } from './safeArea';
import { brandTheme, BrandTheme, DEFAULT_LOOK, withAlpha } from './brandTheme';
import { drawFittedText, wrapText } from './textLayout';

/** How long a telop takes to fade in and out (seconds) */
export const TELOP_FADE_SEC = 0.3;
// Telops this close together count as one following the other
const BACK_TO_BACK_SEC = 0.05;

/**
 * How opaque a telop is at `t`: it fades in and out over TELOP_FADE_SEC (at most a third of a
 * short telop). Where another telop of the same kind follows straight on (e.g. one split in two),
 * it changes without fading, so the card does not blink.
 */
export function telopOpacity(subtitles: MultilingualSubtitleItem[], sub: MultilingualSubtitleItem, t: number): number {
  const end = sub.startTime + sub.duration;
  const sameKind = subtitles.filter((s) => s.id !== sub.id && s.category === sub.category);
  const followsOn = sameKind.some((s) => Math.abs(s.startTime + s.duration - sub.startTime) < BACK_TO_BACK_SEC);
  const continues = sameKind.some((s) => Math.abs(s.startTime - end) < BACK_TO_BACK_SEC);
  const fade = Math.min(TELOP_FADE_SEC, sub.duration / 3);
  if (fade <= 0) return 1;
  const fadeIn = followsOn ? 1 : (t - sub.startTime) / fade;
  const fadeOut = continues ? 1 : (end - t) / fade;
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

export class TelopCardPainter {
  /** The typeface and colours of the project being drawn */
  public theme: BrandTheme = brandTheme(DEFAULT_LOOK);

  /** `getLoadedImage` gives a loaded image (a map someone added), or null while it is loading */
  constructor(private readonly getLoadedImage: (url: string) => HTMLImageElement | null) {}

  /** Draw a source scaled to fill the W x H frame (cropping the overflow), centered */
  private drawCover(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    W: number,
    H: number,
  ) {
    const srcRatio = srcW / srcH;
    let dw = W;
    let dh = H;
    if (srcRatio > W / H) {
      dw = H * srcRatio;
    } else {
      dh = W / srcRatio;
    }
    ctx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }

  /**
   * 1. 聖地名カード (Sanctuary Header Card), at the top left of the safe area
   */
  public renderSanctuaryHeaderCard(
    ctx: CanvasRenderingContext2D,
    sub: MultilingualSubtitleItem,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    ctx.save();

    const name = sub.sanctuaryMeta?.name[lang] || sub.text[lang] || sub.text.ja;
    const location = sub.sanctuaryMeta?.location[lang] || sub.sanctuaryMeta?.location.ja || '';
    const deity = sub.sanctuaryMeta?.deity[lang] || sub.sanctuaryMeta?.deity.ja || '';
    const blessing = sub.sanctuaryMeta?.blessing[lang] || sub.sanctuaryMeta?.blessing.ja || '';

    if (isLandscape) {
      // 16:9 Landscape Card: traditional plaque at the top left
      const cardW = 900;
      const cardH = 344;
      const x = area.left;
      const y = area.top;

      // Dark lacquered wood background with gold borders
      ctx.fillStyle = withAlpha(this.theme.dark, 0.88);
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 10);
      ctx.fill();

      // Gold border
      ctx.strokeStyle = this.theme.primary;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Inner thin border
      ctx.strokeStyle = withAlpha(this.theme.primary, 0.35);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 10, y + 10, cardW - 20, cardH - 20);

      // Vermilion accent seal
      ctx.fillStyle = this.theme.accent;
      ctx.fillRect(x + 34, y + 34, 8, 62);

      // Title (Shrine Name)
      const textLeft = x + 62;
      const textRight = x + cardW - 40;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      drawFittedText(
        ctx,
        name,
        textLeft,
        y + 88,
        textRight - textLeft,
        `bold {size}px ${this.theme.displayFont}`,
        64,
        40,
      );

      // Location
      if (location) {
        ctx.fillStyle = this.theme.primary;
        drawFittedText(
          ctx,
          `📍 ${location}`,
          textLeft,
          y + 144,
          textRight - textLeft,
          `500 {size}px 'Noto Serif JP', serif`,
          32,
          24,
        );
      }

      // Divider
      ctx.strokeStyle = withAlpha(this.theme.primary, 0.25);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 36, y + 174);
      ctx.lineTo(x + cardW - 36, y + 174);
      ctx.stroke();

      // Labels and values; values start after the widest label so English labels never overlap them
      const labelFont = `600 30px 'Noto Serif JP', serif`;
      const deityLabel = lang === 'ja' ? '【御祭神】' : '【Deity】';
      const blessingLabel = lang === 'ja' ? '【ご利益】' : '【Blessing】';
      ctx.font = labelFont;
      const valueX =
        x + 36 + Math.max(150, Math.max(ctx.measureText(deityLabel).width, ctx.measureText(blessingLabel).width) + 18);

      // Deity (御祭神)
      if (deity) {
        ctx.fillStyle = 'rgba(247, 246, 242, 0.7)';
        ctx.font = labelFont;
        ctx.fillText(deityLabel, x + 36, y + 236);
        ctx.fillStyle = '#F7F6F2';
        drawFittedText(
          ctx,
          deity,
          valueX,
          y + 236,
          textRight - valueX,
          `500 {size}px ${this.theme.displayFont}`,
          34,
          26,
        );
      }

      // Blessings (ご利益)
      if (blessing) {
        ctx.fillStyle = 'rgba(247, 246, 242, 0.7)';
        ctx.font = labelFont;
        ctx.fillText(blessingLabel, x + 36, y + 298);
        ctx.fillStyle = this.theme.primaryLight;
        drawFittedText(
          ctx,
          blessing,
          valueX,
          y + 298,
          textRight - valueX,
          `500 {size}px ${this.theme.displayFont}`,
          34,
          26,
        );
      }
    } else {
      // 9:16 Shorts Card: shrine badge across the top of the safe area
      const cardW = area.width;
      const cardH = 430;
      const x = area.left;
      const y = area.top;
      const cx = x + cardW / 2;

      ctx.fillStyle = withAlpha(this.theme.dark, 0.9);
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, cardH, 14);
      ctx.fill();

      ctx.strokeStyle = this.theme.primary;
      ctx.lineWidth = 3.5;
      ctx.stroke();

      const textW = cardW - 64;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      drawFittedText(ctx, name, cx, y + 100, textW, `bold {size}px ${this.theme.displayFont}`, 72, 44);

      if (location) {
        ctx.fillStyle = this.theme.primary;
        drawFittedText(ctx, `📍 ${location}`, cx, y + 166, textW, `500 {size}px 'Noto Serif JP', serif`, 40, 28);
      }

      if (deity) {
        ctx.fillStyle = 'rgba(247, 246, 242, 0.7)';
        ctx.font = `600 32px 'Noto Serif JP', serif`;
        ctx.fillText(lang === 'ja' ? '御祭神' : 'Enshrined Deity', cx, y + 246);
        ctx.fillStyle = '#F7F6F2';
        drawFittedText(ctx, deity, cx, y + 310, textW, `500 {size}px ${this.theme.displayFont}`, 46, 30);
      }

      if (blessing) {
        ctx.fillStyle = this.theme.primaryLight;
        drawFittedText(ctx, blessing, cx, y + 384, textW, `500 {size}px 'Noto Serif JP', serif`, 40, 28);
      }
    }

    ctx.restore();
  }

  /**
   * 2. 解説テロップ (Commentary Subtitle), along the bottom of the safe area
   */
  public renderCommentarySubtitle(
    ctx: CanvasRenderingContext2D,
    sub: MultilingualSubtitleItem,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    const text = sub.text[lang] || sub.text.ja || '';
    if (!text) return;

    ctx.save();

    const fontSize = isLandscape ? 60 : 64;
    ctx.font = `600 ${fontSize}px ${this.theme.displayFont}`;
    ctx.textAlign = 'center';

    // Long lines (English translations especially) wrap; the banner grows upward from the bottom of the safe area
    const paddingX = isLandscape ? 48 : 32;
    const paddingY = Math.round(fontSize * 0.4);
    const lines = wrapText(ctx, text, area.width - paddingX * 2, isLandscape ? 3 : 4);
    if (lines.length === 0) {
      ctx.restore();
      return;
    }
    const lineHeight = Math.round(fontSize * 1.35);
    const textWidth = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bannerW = Math.min(area.width, textWidth + paddingX * 2);
    const bannerH = fontSize + paddingY * 2 + (lines.length - 1) * lineHeight;
    const bannerY = area.bottom - bannerH;
    const bannerX = area.centerX - bannerW / 2;

    // Background bar
    ctx.fillStyle = withAlpha(this.theme.dark, 0.85);
    ctx.beginPath();
    ctx.roundRect(bannerX, bannerY, bannerW, bannerH, 8);
    ctx.fill();

    // Gold top line accent
    ctx.strokeStyle = this.theme.primary;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bannerX + 18, bannerY);
    ctx.lineTo(bannerX + bannerW - 18, bannerY);
    ctx.stroke();

    // Text shadow and text
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#FFFFFF';
    lines.forEach((l, i) => {
      ctx.fillText(l, area.centerX, bannerY + paddingY + fontSize * 0.85 + i * lineHeight);
    });

    // If English is selected and different from Japanese, show the Japanese smaller above it
    if (lang !== 'ja' && sub.text.ja && sub.text.ja !== text) {
      ctx.shadowBlur = 6;
      ctx.fillStyle = withAlpha(this.theme.primary, 0.9);
      drawFittedText(
        ctx,
        sub.text.ja,
        area.centerX,
        bannerY - 14,
        area.width,
        `400 {size}px 'Noto Serif JP', serif`,
        Math.round(fontSize * 0.55),
        24,
      );
    }

    ctx.restore();
  }

  /**
   * 3. 参拝のポイント/作法の注釈 (Etiquette Tip Card): top right of the safe area (16:9), across its top (9:16)
   */
  public renderEtiquetteTipCard(
    ctx: CanvasRenderingContext2D,
    sub: MultilingualSubtitleItem,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    ctx.save();

    const title = sub.etiquetteTip?.title[lang] || sub.etiquetteTip?.title.ja || '参拝作法・作法心得';
    const detail = sub.etiquetteTip?.detail[lang] || sub.text[lang] || sub.text.ja;

    const cardW = isLandscape ? 760 : area.width;
    const x = isLandscape ? area.right - cardW : area.left;
    const y = area.top;
    const pad = isLandscape ? 24 : 28;

    // Detail text wraps (up to 3 lines) and the card grows to fit it
    const detailSize = isLandscape ? 36 : 44;
    const detailFont = `600 ${detailSize}px ${this.theme.displayFont}`;
    ctx.font = detailFont;
    const detailLines = wrapText(ctx, detail, cardW - pad * 2 - 8, 3);
    const lineHeight = Math.round(detailSize * 1.45);
    const badgeSize = isLandscape ? 28 : 32;
    const badgeH = Math.round(badgeSize * 1.8);
    const firstBaseline = y + pad + badgeH + pad + Math.round(detailSize * 0.85);
    const cardH =
      firstBaseline - y + Math.max(0, detailLines.length - 1) * lineHeight + Math.round(detailSize * 0.3) + pad;

    // Vermilion and Gold shrine scroll banner
    ctx.fillStyle = withAlpha(this.theme.dark, 0.92);
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 10);
    ctx.fill();

    ctx.strokeStyle = this.theme.accent; // Vermilion border
    ctx.lineWidth = 3;
    ctx.stroke();

    // Header badge sized to its title
    const badgeFont = `bold {size}px 'Noto Serif JP', serif`;
    const badgeText = '⛩️ ' + title;
    ctx.font = badgeFont.replace('{size}', String(badgeSize));
    const badgeW = Math.min(
      cardW - pad * 2,
      Math.max(isLandscape ? 240 : 280, ctx.measureText(badgeText).width + badgeSize * 1.2),
    );
    ctx.fillStyle = this.theme.accent;
    ctx.beginPath();
    ctx.roundRect(x + pad, y + pad, badgeW, badgeH, 6);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    drawFittedText(
      ctx,
      badgeText,
      x + pad + badgeW / 2,
      y + pad + badgeH / 2 + Math.round(badgeSize * 0.36),
      badgeW - 20,
      badgeFont,
      badgeSize,
      Math.round(badgeSize * 0.75),
    );

    // Detail text
    ctx.fillStyle = '#F7F6F2';
    ctx.font = detailFont;
    ctx.textAlign = 'left';
    detailLines.forEach((l, i) => ctx.fillText(l, x + pad + 4, firstBaseline + i * lineHeight));

    ctx.restore();
  }

  /**
   * 4. アクセス案内カード (simple pin map or uploaded map image + shrine directions).
   * 16:9: map on the left, directions on the right. 9:16: the card fills the safe area, with the
   * directions under the map, which takes whatever room they leave.
   */
  public renderAccessCard(
    ctx: CanvasRenderingContext2D,
    card: AccessCardItem,
    currentTime: number,
    area: SafeRect,
    isLandscape: boolean,
    lang: SupportedLanguage,
  ) {
    ctx.save();

    const elapsed = currentTime - card.startTime;
    let alpha = 1.0;
    // Fade in
    if (elapsed < 0.6) alpha = elapsed / 0.6;
    // Fade out
    const remaining = card.startTime + card.duration - currentTime;
    if (remaining < 0.6) alpha = remaining / 0.6;

    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

    const cardW = isLandscape ? 1600 : area.width;
    const cardH = isLandscape ? 880 : area.height;
    const cardX = isLandscape ? area.centerX - cardW / 2 : area.left;
    const cardY = isLandscape ? area.centerY - cardH / 2 : area.top;

    // Card background
    ctx.fillStyle = withAlpha(this.theme.dark, 0.95);
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 18);
    ctx.fill();

    ctx.strokeStyle = this.theme.primary;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Title
    const title = card.sanctuaryName[lang] || card.sanctuaryName.ja;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    const heading = lang === 'ja' ? `⛩️ ${title} 参拝アクセス案内` : `⛩️ Access to ${title}`;
    drawFittedText(
      ctx,
      heading,
      cardX + cardW / 2,
      cardY + (isLandscape ? 84 : 76),
      cardW - 80,
      `bold {size}px ${this.theme.displayFont}`,
      isLandscape ? 56 : 46,
      isLandscape ? 36 : 30,
    );

    // Directions, wrapped first: in 9:16 the map gets the room they leave
    const items = [
      { label: lang === 'ja' ? '【所在地】' : '【Address】', val: card.address[lang] || card.address.ja },
      {
        label: lang === 'ja' ? '【最寄り駅/IC】' : '【Transit】',
        val: card.nearestStation[lang] || card.nearestStation.ja,
      },
      { label: lang === 'ja' ? '【駐車場】' : '【Parking】', val: card.parking[lang] || card.parking.ja },
      { label: lang === 'ja' ? '【参拝時間】' : '【Hours】', val: card.visitingHours[lang] || card.visitingHours.ja },
    ];
    const pad = isLandscape ? 56 : 32;
    const mapW = isLandscape ? 760 : cardW - pad * 2;
    const infoX = isLandscape ? cardX + pad + mapW + pad : cardX + pad;
    const infoW = cardX + cardW - pad - infoX;
    const labelSize = 30;
    const valueSize = isLandscape ? 36 : 38;
    const labelFont = `600 ${labelSize}px 'Noto Serif JP', serif`;
    const valueFont = `500 ${valueSize}px ${this.theme.displayFont}`;
    ctx.font = valueFont;
    const rows = items.map((item) => ({ label: item.label, lines: wrapText(ctx, item.val || '-', infoW, 2) }));
    const labelToValue = valueSize + 14;
    const valueLineHeight = Math.round(valueSize * 1.3);
    const rowSpacing = isLandscape ? 64 : 60;
    // From the first label's baseline to the last value's baseline
    const infoSpan = rows.reduce(
      (h, row, i) =>
        h + labelToValue + (row.lines.length - 1) * valueLineHeight + (i < rows.length - 1 ? rowSpacing : 0),
      0,
    );
    const labelAscent = Math.round(labelSize * 0.88);
    const valueDescent = Math.round(valueSize * 0.25);

    // Map container dimension
    const mapX = cardX + pad;
    const mapY = cardY + (isLandscape ? 128 : 108);
    const mapH = isLandscape ? 700 : cardY + cardH - pad - valueDescent - infoSpan - labelAscent - 40 - mapY;

    // Draw Map (uploaded map image, cropped to fill the frame without stretching, or the stylized map)
    if (mapH >= 100) {
      const mapImg =
        card.mapMode === 'custom_image' && card.customMapDataUrl ? this.getLoadedImage(card.customMapDataUrl) : null;
      if (mapImg) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(mapX, mapY, mapW, mapH);
        ctx.clip();
        ctx.translate(mapX, mapY);
        this.drawCover(ctx, mapImg, mapImg.naturalWidth, mapImg.naturalHeight, mapW, mapH);
        ctx.restore();

        // Credit for the uploaded map (e.g. © OpenStreetMap contributors)
        if (card.attribution) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
          ctx.font = `20px sans-serif`;
          ctx.textAlign = 'right';
          ctx.fillText(card.attribution, mapX + mapW - 12, mapY + mapH - 12);
        }
      } else {
        // Simple decorative map with a pin at the coordinates (no map data, so no map credit)
        this.renderStylizedMapProxy(ctx, mapX, mapY, mapW, mapH, card.latLng);
      }
    }

    // Access Information details: each label with its value under it
    let baseline = isLandscape
      ? mapY + (mapH - (labelAscent + infoSpan + valueDescent)) / 2 + labelAscent // centred beside the map
      : mapY + Math.max(0, mapH) + 40 + labelAscent;
    ctx.textAlign = 'left';
    rows.forEach((row, i) => {
      ctx.fillStyle = this.theme.primary;
      ctx.font = labelFont;
      ctx.fillText(row.label, infoX, baseline);

      // Long addresses wrap onto a second line
      ctx.fillStyle = '#F7F6F2';
      ctx.font = valueFont;
      baseline += labelToValue;
      row.lines.forEach((l, j) => ctx.fillText(l, infoX, baseline + j * valueLineHeight));
      baseline += (row.lines.length - 1) * valueLineHeight + (i < rows.length - 1 ? rowSpacing : 0);
    });

    ctx.restore();
  }

  /**
   * Simple decorative map: grid, a river line, and a pin with the coordinates (not real map data)
   */
  private renderStylizedMapProxy(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    latLng: { lat: number; lng: number },
  ) {
    const s = 1.6; // drawn larger than the map's 1:1 design, so the pin and coordinates read on a phone

    // Stylized cartographic background
    ctx.fillStyle = '#1c242c';
    ctx.fillRect(x, y, w, h);

    // Map contour grid
    ctx.strokeStyle = withAlpha(this.theme.primary, 0.12);
    ctx.lineWidth = 1;
    for (let gx = x; gx < x + w; gx += 40 * s) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }
    for (let gy = y; gy < y + h; gy += 40 * s) {
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.lineTo(x + w, gy);
      ctx.stroke();
    }

    // Stylized river/path curve
    ctx.strokeStyle = 'rgba(70, 130, 180, 0.4)';
    ctx.lineWidth = 6 * s;
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.7);
    ctx.bezierCurveTo(x + w * 0.3, y + h * 0.8, x + w * 0.6, y + h * 0.2, x + w, y + h * 0.4);
    ctx.stroke();

    // Map Pin
    const pinX = x + w / 2;
    const pinY = y + h / 2 - 10 * s;

    // Pin pulse ring
    ctx.strokeStyle = withAlpha(this.theme.accent, 0.5);
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.arc(pinX, pinY, 24 * s, 0, Math.PI * 2);
    ctx.stroke();

    // Pin body
    ctx.fillStyle = this.theme.accent;
    ctx.beginPath();
    ctx.arc(pinX, pinY - 14 * s, 14 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(pinX - 14 * s, pinY - 14 * s);
    ctx.lineTo(pinX, pinY + 8 * s);
    ctx.lineTo(pinX + 14 * s, pinY - 14 * s);
    ctx.fill();

    // Pin inner torii icon
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `${Math.round(14 * s)}px serif`;
    ctx.textAlign = 'center';
    ctx.fillText('⛩️', pinX, pinY - 10 * s);

    // Coordinate tag
    ctx.fillStyle = 'rgba(247, 246, 242, 0.85)';
    ctx.font = `${Math.round(13 * s)}px monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(`${latLng.lat.toFixed(4)}°N, ${latLng.lng.toFixed(4)}°E`, pinX, pinY + 36 * s);
  }

  /**
   * 5. オープニング (Opening Intro Card)
   */
  public renderOpeningCard(
    ctx: CanvasRenderingContext2D,
    project: ProjectData,
    currentTime: number,
    W: number,
    H: number,
    area: SafeRect,
    lang: SupportedLanguage,
  ) {
    const { opDuration, opTitle, opSubtitle } = project.branding;
    const isLandscape = W > H;
    this.renderTitleCard(ctx, W, H, area, Math.sin((currentTime / opDuration) * Math.PI), {
      iconSize: isLandscape ? 110 : 120,
      title: opTitle[lang] || opTitle.ja,
      titleSize: isLandscape ? 84 : 72,
      subtitle: opSubtitle[lang] || opSubtitle.ja,
      subtitleSize: isLandscape ? 42 : 40,
      subtitleColor: this.theme.primary,
    });
  }

  /**
   * 6. エンディング (Ending Outro Card)
   */
  public renderEndingCard(
    ctx: CanvasRenderingContext2D,
    project: ProjectData,
    elapsed: number,
    W: number,
    H: number,
    area: SafeRect,
    lang: SupportedLanguage,
  ) {
    const { edDuration, edTitle, edSubtitle } = project.branding;
    const isLandscape = W > H;
    this.renderTitleCard(ctx, W, H, area, Math.sin((elapsed / edDuration) * Math.PI), {
      iconSize: isLandscape ? 100 : 110,
      title: edTitle[lang] || edTitle.ja,
      titleSize: isLandscape ? 64 : 56,
      subtitle: edSubtitle[lang] || edSubtitle.ja,
      subtitleSize: isLandscape ? 40 : 36,
      subtitleColor: 'rgba(247, 246, 242, 0.75)',
    });
  }

  /**
   * Opening / ending card: the torii, a title and a subtitle on black, centred in the safe area.
   * Long titles wrap onto a second line instead of shrinking, so they stay large on a phone.
   */
  private renderTitleCard(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    area: SafeRect,
    alpha: number,
    card: {
      iconSize: number;
      title: string;
      titleSize: number;
      subtitle: string;
      subtitleSize: number;
      subtitleColor: string;
    },
  ) {
    ctx.save();
    ctx.fillStyle = this.theme.dark;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.textAlign = 'center';

    const maxW = area.width - (W > H ? 120 : 40);
    const titleFont = `bold ${card.titleSize}px ${this.theme.displayFont}`;
    ctx.font = titleFont;
    const titleLines = card.title ? wrapText(ctx, card.title, maxW, 2) : [];
    const subtitleFont = `500 ${card.subtitleSize}px 'Noto Serif JP', serif`;
    ctx.font = subtitleFont;
    const subtitleLines = card.subtitle ? wrapText(ctx, card.subtitle, maxW, 2) : [];

    const titleLineHeight = Math.round(card.titleSize * 1.3);
    const subtitleLineHeight = Math.round(card.subtitleSize * 1.4);
    const titleGap = Math.round(card.titleSize * 0.45);
    const subtitleGap = Math.round(card.subtitleSize * 0.6);
    const height =
      card.iconSize +
      (titleLines.length > 0 ? titleGap + titleLines.length * titleLineHeight : 0) +
      (subtitleLines.length > 0 ? subtitleGap + subtitleLines.length * subtitleLineHeight : 0);
    let top = area.centerY - height / 2;

    // Torii icon
    ctx.fillStyle = this.theme.primary;
    ctx.font = `${card.iconSize}px serif`;
    ctx.fillText('⛩️', area.centerX, top + card.iconSize * 0.85);
    top += card.iconSize;

    // Title (channel name / series title, or the closing words)
    if (titleLines.length > 0) {
      top += titleGap;
      ctx.fillStyle = '#F7F6F2';
      ctx.font = titleFont;
      titleLines.forEach((l, i) => ctx.fillText(l, area.centerX, top + i * titleLineHeight + card.titleSize));
      top += titleLines.length * titleLineHeight;
    }

    // Subtitle
    if (subtitleLines.length > 0) {
      top += subtitleGap;
      ctx.fillStyle = card.subtitleColor;
      ctx.font = subtitleFont;
      subtitleLines.forEach((l, i) =>
        ctx.fillText(l, area.centerX, top + i * subtitleLineHeight + Math.round(card.subtitleSize * 1.05)),
      );
    }

    ctx.restore();
  }
}
