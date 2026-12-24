import { session } from 'electron';
import type { AppLocale } from '../shared/types';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

const translationCache = new Map<string, string>();

function mapLocaleToGoogleLang(locale: AppLocale): string {
  switch (locale) {
    case 'zh-cn':
      return 'zh-CN';
    case 'zh-tw':
      return 'zh-TW';
    case 'ja-jp':
      return 'ja';
    case 'en-us':
      return 'en';
    default:
      return 'zh-CN';
  }
}

function splitIntoChunks(text: string, maxLen = 1400): string[] {
  if (text.length <= maxLen) return [text];
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';

  for (const line of lines) {
    if (line.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < line.length; i += maxLen) {
        chunks.push(line.slice(i, i + maxLen));
      }
      continue;
    }
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLen) {
      chunks.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function translateSingleChunk(chunk: string, targetLang: string): Promise<string> {
  const trimmed = chunk.trim();
  if (!trimmed) return chunk;

  const cacheKey = `${targetLang}::${chunk}`;
  const cached = translationCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
    targetLang
  )}&dt=t&q=${encodeURIComponent(chunk)}`;

  const res = await session.defaultSession.fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'application/json,text/plain,*/*'
    }
  });

  if (!res.ok) {
    throw new Error(`Google Translate HTTP ${res.status}`);
  }

  const data = (await res.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    return chunk;
  }

  const translated = (data[0] as unknown[])
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('');

  const output = translated || chunk;
  translationCache.set(cacheKey, output);
  return output;
}

async function translateOne(text: string, targetLang: string): Promise<string> {
  if (!text || !text.trim()) return text;
  const cacheKey = `${targetLang}::${text}`;
  const cached = translationCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const chunks = splitIntoChunks(text, 1400);
  const translatedChunks: string[] = [];
  for (const ch of chunks) {
    translatedChunks.push(await translateSingleChunk(ch, targetLang));
  }
  const result = translatedChunks.join('\n');
  translationCache.set(cacheKey, result);
  return result;
}

export async function translateTexts(
  texts: string[],
  targetLocale: AppLocale = 'zh-cn'
): Promise<string[]> {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const targetLang = mapLocaleToGoogleLang(targetLocale);
  const results = new Array<string>(texts.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < texts.length) {
      const idx = cursor++;
      try {
        results[idx] = await translateOne(texts[idx], targetLang);
      } catch {
        results[idx] = texts[idx];
      }
    }
  };

  const concurrency = Math.min(4, texts.length);
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results;
}
