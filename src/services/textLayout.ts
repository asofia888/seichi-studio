/**
 * Breaking telop text into lines: Latin text at spaces, Japanese between phrases (a word together
 * with its particles), keeping the kinsoku rules and preferring to end a line after a clause.
 */

// Japanese characters that must not begin a line (kinsoku): they stay at the end of the previous line
const NO_LINE_START = '、。，．,.・：；？！!?ー～〜」』）】〕〉》ゝゞぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ';
// ...and ones that must not end a line: they go to the next line with what they open
const NO_LINE_END = '「『（【〔〈《';
// Punctuation that ends a clause: a good place for a line to end, and where a phrase never continues
const CLAUSE_END = '、。，．！？';
// A line that has to break ends after the last of these, if that keeps it at least half full
const PREFERRED_LINE_END = '、。，．,！？!?;；」』）】';

const HIRAGANA = /^[ぁ-ゟ]+$/u;
const KANJI = /^[一-鿿々〆]+$/u;
const ENDS_WITH_KANJI = /[一-鿿々〆]$/u;

const wordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/**
 * Japanese text as phrases that a line break should not split: each word together with the
 * particles and endings after it (「参道に」「厳かな」「漂わせます。」), kanji compounds whole
 * (「杉並木」「二礼二拍手一礼」), brackets with what they enclose. Without a word segmenter in
 * the browser, every character is its own piece, as before.
 */
function japanesePhrases(run: string): string[] {
  if (!wordSegmenter) return Array.from(run);
  const phrases: string[] = [];
  for (const { segment } of wordSegmenter.segment(run)) {
    const prev = phrases[phrases.length - 1];
    const last = prev?.slice(-1) ?? '';
    const joinsPrevious =
      prev !== undefined &&
      (NO_LINE_END.includes(last) ||
        Array.from(segment).every((ch) => NO_LINE_START.includes(ch)) ||
        (!CLAUSE_END.includes(last) &&
          (HIRAGANA.test(segment) || (KANJI.test(segment) && ENDS_WITH_KANJI.test(prev)))));
    if (joinsPrevious) phrases[phrases.length - 1] = prev + segment;
    else phrases.push(segment);
  }
  return phrases;
}

/**
 * The pieces a line may break between: Latin words with their trailing space, runs of white
 * space, and Japanese phrases
 */
export function lineBreakUnits(text: string): string[] {
  return (text.match(/[^\s　-鿿＀-￯]+\s*|\s+|[　-鿿＀-￯]+/gu) || []).flatMap((t) =>
    /^[　-鿿＀-￯]/u.test(t) && !/^\s/u.test(t) ? japanesePhrases(t) : [t],
  );
}

/**
 * Break text into lines no wider than maxWidth in the current ctx.font.
 * Latin text breaks at spaces and Japanese between phrases, so a word is never cut in two
 * (「厳か｜な」); a line that has to break ends at a comma or 、。 when that keeps it at least
 * half full. Text beyond maxLines is cut off with an ellipsis.
 */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const fits = (s: string) => ctx.measureText(s).width <= maxWidth;
  // A piece wider than a line is split anyway
  const tokens = lineBreakUnits(text).flatMap((t) => (fits(t.trimEnd()) ? [t] : Array.from(t)));

  const lines: string[] = [];
  let line: string[] = []; // the pieces on the line being filled
  const textOf = (pieces: string[]) => pieces.join('');
  const startLine = (pieces: string[]) => (pieces.length > 0 ? [pieces[0].trimStart(), ...pieces.slice(1)] : []);
  // Where to end the line instead, after a clause: the number of pieces it keeps, or 0 for none
  const clauseBreak = (pieces: string[], next: string) => {
    for (let keep = pieces.length - 1; keep > 0; keep--) {
      const kept = textOf(pieces.slice(0, keep)).trimEnd();
      if (!PREFERRED_LINE_END.includes(kept.slice(-1))) continue;
      if (ctx.measureText(kept).width < maxWidth / 2) return 0;
      return fits((textOf(startLine(pieces.slice(keep))) + next).trimEnd()) ? keep : 0;
    }
    return 0;
  };

  for (const token of tokens) {
    if (token.includes('\n')) {
      lines.push(textOf(line).trimEnd());
      line = [];
      continue;
    }
    if (textOf(line).trim() && !fits((textOf(line) + token).trimEnd()) && !NO_LINE_START.includes(token[0])) {
      const keep = clauseBreak(line, token);
      if (keep > 0) {
        lines.push(textOf(line.slice(0, keep)).trimEnd());
        line = [...startLine(line.slice(keep)), token];
      } else {
        lines.push(textOf(line).trimEnd());
        line = startLine([token]);
      }
    } else {
      line.push(token);
    }
  }
  if (textOf(line).trim()) lines.push(textOf(line).trimEnd());

  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = Array.from(kept[maxLines - 1]);
  while (last.length > 0 && !fits(last.join('') + '…')) last.pop();
  kept[maxLines - 1] = last.join('') + '…';
  return kept;
}

/**
 * Draw one line of text, shrinking the font (down to minSize) so it fits maxWidth,
 * then cutting it off with an ellipsis if it still does not fit.
 * `font` is a CSS font string with "{size}" where the pixel size goes.
 */
export function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  font: string,
  size: number,
  minSize: number,
) {
  let px = size;
  ctx.font = font.replace('{size}', String(px));
  while (px > minSize && ctx.measureText(text).width > maxWidth) {
    px -= 1;
    ctx.font = font.replace('{size}', String(px));
  }
  ctx.fillText(wrapText(ctx, text, maxWidth, 1)[0] ?? '', x, y);
}
