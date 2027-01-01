import PinyinMatch from 'pinyin-match/es/traditional.js';
import type { WorkRecord } from '../shared/types';

function katakanaToHiragana(str: string): string {
  return str.replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function normalizeText(raw: string): string {
  return katakanaToHiragana((raw || '').normalize('NFKC').toLowerCase());
}

const HAS_LATIN_RE = /[a-z]/i;
const HAS_CJK_RE = /[\u3400-\u9fff]/;

function matchSingleFieldPinyin(field: string, term: string): boolean {
  if (field.includes(term)) return true;
  if (!HAS_LATIN_RE.test(term) || !HAS_CJK_RE.test(field)) return false;
  if (PinyinMatch.match(field, term)) return true;
  // Support compact pinyin+number queries like "lansi10" matching "兰斯10"
  const subTokens = term.match(/[a-z]+|\d+|[^a-z\d]+/gi);
  if (subTokens && subTokens.length > 1) {
    return subTokens.every((sub) =>
      field.includes(sub) || (HAS_LATIN_RE.test(sub) && Boolean(PinyinMatch.match(field, sub)))
    );
  }
  return false;
}

export function matchesTextWithPinyin(rawText: string, rawTerm: string): boolean {
  const term = normalizeText(rawTerm).trim();
  if (!term) return true;
  const text = normalizeText(rawText);
  if (!text) return false;
  return matchSingleFieldPinyin(text, term);
}

interface PreparedWorkSearch {
  haystack: string;
  cjkFields: string[];
}

const preparedCache = new WeakMap<WorkRecord, PreparedWorkSearch>();

function getPreparedWorkSearch(w: WorkRecord): PreparedWorkSearch {
  const cached = preparedCache.get(w);
  if (cached) return cached;

  const rawParts: string[] = [w.workId, w.title, w.circleName];
  const meta = w.detailMeta;
  if (meta) {
    if (meta.seriesName) rawParts.push(meta.seriesName);
    if (meta.seriesId) rawParts.push(meta.seriesId);
    if (Array.isArray(meta.creators)) {
      for (const grp of meta.creators) {
        if (grp.role) rawParts.push(grp.role);
        if (Array.isArray(grp.names)) {
          for (const n of grp.names) {
            if (n) rawParts.push(n);
          }
        }
      }
    }
    if (Array.isArray(meta.detailedTags)) {
      for (const t of meta.detailedTags) {
        if (t?.name) rawParts.push(t.name);
      }
    }
  }
  if (Array.isArray(w.tags)) {
    for (const t of w.tags) {
      if (t) rawParts.push(t);
    }
  }

  const normalizedParts: string[] = [];
  const cjkFields: string[] = [];
  const seenCjk = new Set<string>();
  for (const p of rawParts) {
    if (!p) continue;
    const norm = normalizeText(p).trim();
    if (!norm) continue;
    normalizedParts.push(norm);
    if (HAS_CJK_RE.test(norm) && !seenCjk.has(norm)) {
      seenCjk.add(norm);
      cjkFields.push(norm);
    }
  }

  const prepared: PreparedWorkSearch = {
    haystack: normalizedParts.join(' '),
    cjkFields
  };
  preparedCache.set(w, prepared);
  return prepared;
}

/**
 * Multi-field work search matching title, workId, circle, series, creators (author/scenario/illust/CV/music), and tags.
 * Supports space-separated multi-keyword AND matching, katakana/hiragana/full-width normalization,
 * and Simplified/Traditional Chinese & kanji pinyin matching (full pinyin, partial prefix like "duo", initials like "dndn").
 */
export function matchesWorkSearchQuery(w: WorkRecord, rawQuery: string): boolean {
  const normalizedQuery = normalizeText(rawQuery).trim();
  if (!normalizedQuery) return true;
  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;

  const { haystack, cjkFields } = getPreparedWorkSearch(w);
  return terms.every((term) => {
    if (haystack.includes(term)) return true;
    if (HAS_LATIN_RE.test(term) && cjkFields.length > 0) {
      return cjkFields.some((field) => matchSingleFieldPinyin(field, term));
    }
    return false;
  });
}
