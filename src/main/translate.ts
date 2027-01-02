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

  // Deduplicate identical strings and fill already-cached items immediately
  const uncachedByText = new Map<string, number[]>();
  for (let i = 0; i < texts.length; i++) {
    const raw = texts[i] ?? '';
    if (!raw || !raw.trim()) {
      results[i] = raw;
      continue;
    }
    const cacheKey = `${targetLang}::${raw}`;
    const cached = translationCache.get(cacheKey);
    if (cached !== undefined) {
      results[i] = cached;
      continue;
    }
    const list = uncachedByText.get(raw);
    if (list) list.push(i);
    else uncachedByText.set(raw, [i]);
  }

  if (uncachedByText.size === 0) return results;

  // Separate short single-line items (pack up to 25 per HTTP request for fast webpage translation)
  // from multi-line or long paragraphs (translated individually with chunking).
  const shortBatches: string[][] = [];
  const longItems: string[] = [];
  let currentBatch: string[] = [];
  let currentChars = 0;

  for (const text of uncachedByText.keys()) {
    if (text.length <= 300 && !text.includes('\n') && !text.includes('\r')) {
      if (currentBatch.length >= 25 || (currentBatch.length > 0 && currentChars + text.length + 1 > 1200)) {
        shortBatches.push(currentBatch);
        currentBatch = [];
        currentChars = 0;
      }
      currentBatch.push(text);
      currentChars += text.length + 1;
    } else {
      longItems.push(text);
    }
  }
  if (currentBatch.length > 0) shortBatches.push(currentBatch);

  const assignResult = (source: string, translated: string) => {
    translationCache.set(`${targetLang}::${source}`, translated);
    const indices = uncachedByText.get(source);
    if (indices) {
      for (const idx of indices) results[idx] = translated;
    }
  };

  type Task = { kind: 'batch'; items: string[] } | { kind: 'single'; text: string };
  const tasks: Task[] = [
    ...shortBatches.map((items): Task => ({ kind: 'batch', items })),
    ...longItems.map((text): Task => ({ kind: 'single', text }))
  ];

  let cursor = 0;
  const worker = async () => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++];
      if (task.kind === 'single') {
        try {
          const translated = await translateOne(task.text, targetLang);
          assignResult(task.text, translated);
        } catch {
          assignResult(task.text, task.text);
        }
      } else if (task.items.length === 1) {
        const only = task.items[0];
        try {
          const translated = await translateOne(only, targetLang);
          assignResult(only, translated);
        } catch {
          assignResult(only, only);
        }
      } else {
        try {
          const joined = task.items.join('\n');
          const translatedJoined = await translateSingleChunk(joined, targetLang);
          const parts = translatedJoined.split(/\r?\n/);
          if (parts.length === task.items.length) {
            for (let i = 0; i < task.items.length; i++) {
              assignResult(task.items[i], parts[i] || task.items[i]);
            }
            continue;
          }
        } catch {
          // Fallback to individual translation below
        }
        for (const item of task.items) {
          try {
            const translated = await translateOne(item, targetLang);
            assignResult(item, translated);
          } catch {
            assignResult(item, item);
          }
        }
      }
    }
  };

  const concurrency = Math.min(4, tasks.length);
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results;
}
