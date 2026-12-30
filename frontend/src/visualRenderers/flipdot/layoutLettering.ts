import { GLYPH_GAP, GLYPH_W } from "./constants";

/** Discs across that `text` takes in the lettering font. */
export function letteringWidth(text: string): number {
  return text.length === 0 ? 0 : text.length * (GLYPH_W + GLYPH_GAP) - GLYPH_GAP;
}

const TRAILING_SEPARATORS = /[-_.]+$/;

/**
 * Breaks `name` into at most `maxLines` lines of at most `maxCols` discs each: after a hyphen, underscore or dot where
 * it can, and evenly through a word too long for one line. A separator that ends a line is left out, since the line
 * break stands in for it. A name too long for even that ends its last line in "..". Returns no lines when not one
 * glyph fits.
 */
export function layoutLettering(name: string, maxCols: number, maxLines: number): string[] {
  const perLine = Math.floor((maxCols + GLYPH_GAP) / (GLYPH_W + GLYPH_GAP));
  if (perLine < 1 || maxLines < 1 || name.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const token of name.match(/[^-_.]+[-_.]*|[-_.]+/g) ?? []) {
    const word = token.replace(TRAILING_SEPARATORS, "");
    const piece = token.length > perLine && word.length > 0 ? word : token;
    if (current.length > 0 && current.length + piece.replace(TRAILING_SEPARATORS, "").length > perLine) {
      lines.push(current);
      current = "";
    }
    if (piece.length <= perLine - current.length) {
      current += piece;
      continue;
    }
    const bare = piece.replace(TRAILING_SEPARATORS, "");
    if (bare.length > 0 && bare.length <= perLine - current.length) {
      // Only its separators overflow: the word ends this line, and the break stands in for them.
      lines.push(current + bare);
      current = "";
      continue;
    }
    // Too long for a line of its own: split it into equal parts, so no line is left with a letter or two.
    const parts = Math.ceil(piece.length / perLine);
    const size = Math.ceil(piece.length / parts);
    for (let start = 0; start < piece.length; start += size) {
      if (current.length > 0) lines.push(current);
      current = piece.slice(start, start + size);
    }
  }
  if (current.length > 0) lines.push(current);
  const trimmed = lines.map((line) => line.replace(TRAILING_SEPARATORS, "") || line);
  if (trimmed.length <= maxLines) return trimmed;
  const kept = trimmed.slice(0, maxLines);
  const last = kept[maxLines - 1];
  kept[maxLines - 1] = perLine > 2 ? `${last.slice(0, perLine - 2)}..` : last;
  return kept;
}
