import type { ExcludedTagEntry } from './types';

function normalizeTagToken(raw: string): string {
  return String(raw || '')
    .normalize('NFKC')
    .replace(/[\s\u3000]+/g, '')
    .toLowerCase();
}

export function normalizeGenreId(raw?: string | number | null): string {
  const s = String(raw ?? '').trim();
  if (!/^\d{1,6}$/.test(s)) return '';
  return s.replace(/^0+/, '') || '0';
}

function splitTagSegments(raw: string): string[] {
  return String(raw || '')
    .normalize('NFKC')
    .split(/[/／|｜()（）[\]【】「」『』・、,，\s\u3000]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

function matchesTokenInTag(needleNorm: string, workTagNorm: string, workTagSegs: string[]): boolean {
  if (!needleNorm || !workTagNorm) return false;
  if (workTagNorm === needleNorm) return true;
  if (workTagSegs.includes(needleNorm)) return true;

  // Pure ASCII alphanumeric tags (e.g. "ntr", "sm", "ai", "bl", "tl"):
  // Match with ASCII-letter boundaries so "ntr" hits "ntr(黄毛视角)" & "逆ntr",
  // while "sm" NEVER hits "asmr" and "ai" NEVER hits "maid".
  if (/^[a-z0-9]+$/.test(needleNorm)) {
    if (needleNorm.length < 2) return false;
    let idx = workTagNorm.indexOf(needleNorm);
    while (idx !== -1) {
      const before = idx > 0 ? workTagNorm[idx - 1] : '';
      const after = idx + needleNorm.length < workTagNorm.length ? workTagNorm[idx + needleNorm.length] : '';
      const beforeIsAsciiLetter = /^[a-z]$/.test(before);
      const afterIsAsciiLetter = /^[a-z]$/.test(after);
      if (!beforeIsAsciiLetter && !afterIsAsciiLetter) {
        return true;
      }
      idx = workTagNorm.indexOf(needleNorm, idx + 1);
    }
    return false;
  }

  // CJK / mixed terms of length >= 2 (e.g. "寝取", "触手", "催眠", "扶她"):
  // Allow substring matching across localized variants like "寝取り" / "被寝取/NTR".
  if (needleNorm.length >= 2 && workTagNorm.includes(needleNorm)) {
    return true;
  }

  return false;
}

export function normalizeExcludedTags(input?: ExcludedTagEntry[] | null): ExcludedTagEntry[] {
  if (!Array.isArray(input)) return [];
  const out: ExcludedTagEntry[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const rawId = typeof raw.id === 'string' && /^\d{1,6}$/.test(raw.id.trim()) ? raw.id.trim() : undefined;
    const normId = rawId ? normalizeGenreId(rawId) : '';
    const name = String(raw.name || '').trim();
    if (!name && !rawId) continue;
    const normName = normalizeTagToken(name);
    if (normId) {
      if (seenIds.has(normId)) continue;
      seenIds.add(normId);
    }
    if (normName) {
      if (seenNames.has(normName)) {
        if (rawId) {
          const existing = out.find((x) => normalizeTagToken(x.name) === normName);
          if (existing && !existing.id) existing.id = rawId;
        }
        continue;
      }
      seenNames.add(normName);
    }
    out.push(rawId ? { id: rawId, name: name || rawId } : { name });
  }

  return out;
}

export function doesWorkMatchExcludedTags(
  work: { tags?: string[]; tagIds?: string[]; tagAliases?: string[] } | null | undefined,
  excludedTags?: ExcludedTagEntry[] | null
): boolean {
  if (!work || !Array.isArray(excludedTags) || excludedTags.length === 0) {
    return false;
  }

  const workTagIds = new Set(
    (work.tagIds || []).map((x) => normalizeGenreId(x)).filter(Boolean)
  );
  const allRawTags = [...(work.tags || []), ...(work.tagAliases || [])].filter(Boolean);
  const parsedWorkTags = allRawTags
    .map((raw) => ({
      norm: normalizeTagToken(raw),
      segs: splitTagSegments(raw)
    }))
    .filter((t) => Boolean(t.norm));

  if (workTagIds.size === 0 && parsedWorkTags.length === 0) {
    return false;
  }

  for (const entry of excludedTags) {
    if (!entry) continue;
    const normId = normalizeGenreId(entry.id);
    if (normId && workTagIds.has(normId)) {
      return true;
    }

    const rawName = String(entry.name || '').trim();
    if (!rawName || parsedWorkTags.length === 0) continue;

    const fullNorm = normalizeTagToken(rawName);
    // Also consider meaningful slash/paren parts of compound excluded names like "被寝取/NTR" -> ["被寝取", "ntr"]
    const candidateNeedles = Array.from(
      new Set([fullNorm, ...splitTagSegments(rawName).filter((seg) => seg.length >= 2)])
    ).filter(Boolean);

    for (const needle of candidateNeedles) {
      if (parsedWorkTags.some((wt) => matchesTokenInTag(needle, wt.norm, wt.segs))) {
        return true;
      }
    }
  }

  return false;
}
