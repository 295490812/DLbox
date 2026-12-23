import { BrowserWindow, session } from 'electron';
import type { CienFeedMode, CienFeedResult, CienItem } from '../shared/types';
import { getSettings } from './db';

function getCienOrigin(): string {
  const { r18Enabled } = getSettings();
  return r18Enabled ? 'https://ci-en.dlsite.com' : 'https://ci-en.net';
}

function buildCienUrl(origin: string, mode: CienFeedMode, query?: string): string {
  if (mode === 'search' && query?.trim()) {
    return `${origin}/search/top?keyword=${encodeURIComponent(query.trim())}`;
  }
  if (mode === 'ranking') {
    return `${origin}/ranking/articles/daily`;
  }
  return `${origin}/mypage/following`;
}

const EXTRACT_CIEN_SCRIPT = `
  (() => {
    // Auto-dismiss R18 age gate button if present
    const buttons = Array.from(document.querySelectorAll('button, a'));
    for (const btn of buttons) {
      const txt = (btn.textContent || '').trim();
      if (/^(はい|18歳以上|Yes|是|已满18岁)$/i.test(txt)) {
        btn.click();
        break;
      }
    }

    const results = [];
    const seen = new Set();
    const anchors = Array.from(document.querySelectorAll('a[href*="/creator/"]'));
    for (const a of anchors) {
      const href = a.href || '';
      const isArticle = /\\/creator\\/\\d+\\/article\\/\\d+/.test(href);
      const isCreator = /\\/creator\\/\\d+(?:\\/?|\\?.*)$/.test(href);
      if (!isArticle && !isCreator) continue;
      const cleanHref = href.split('#')[0];
      if (seen.has(cleanHref)) continue;

      const card = a.closest('article, li, [class*="card"], [class*="item"], section, div') || a;
      const img = card.querySelector('img');
      const titleEl = card.querySelector('h1, h2, h3, h4, [class*="title"], [class*="name"]') || a;
      const title = (titleEl.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!title || title.length < 2) continue;

      seen.add(cleanHref);
      const idMatch = cleanHref.match(/\\/(?:article|creator)\\/(\\d+)/);
      const timeEl = card.querySelector('time');
      const pEl = card.querySelector('p');

      results.push({
        id: (idMatch ? idMatch[1] : String(results.length)) + (isArticle ? '-a' : '-c'),
        kind: isArticle ? 'article' : 'creator',
        title: title.slice(0, 100),
        creatorName: isCreator ? title.slice(0, 60) : '',
        coverUrl: img ? (img.currentSrc || img.src || '') : '',
        url: cleanHref,
        publishedAt: timeEl ? (timeEl.textContent || '').trim() : '',
        excerpt: pEl ? (pEl.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120) : ''
      });
      if (results.length >= 24) break;
    }
    return {
      url: location.href,
      title: document.title,
      items: results
    };
  })();
`;

async function waitAndExtract(win: BrowserWindow, maxMs = 6000): Promise<{ url: string; title: string; items: CienItem[] }> {
  const start = Date.now();
  let last = { url: '', title: '', items: [] as CienItem[] };
  while (Date.now() - start < maxMs) {
    try {
      const res = (await win.webContents.executeJavaScript(EXTRACT_CIEN_SCRIPT)) as {
        url: string;
        title: string;
        items: CienItem[];
      };
      last = res;
      if (Array.isArray(res.items) && res.items.length > 0) {
        return res;
      }
    } catch {
      // Page still loading
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return last;
}

export async function fetchCienFeed(mode: CienFeedMode, query?: string): Promise<CienFeedResult> {
  const origin = getCienOrigin();

  await session.defaultSession.cookies
    .set({
      url: origin,
      name: 'adult_checked',
      value: '1',
      domain: origin.includes('dlsite.com') ? '.ci-en.dlsite.com' : '.ci-en.net',
      path: '/'
    })
    .catch(() => {});

  const hiddenWin = new BrowserWindow({
    width: 1280,
    height: 860,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  try {
    // Sync DLsite SSO session into Ci-en when loading following feed
    if (mode === 'following') {
      await hiddenWin.loadURL(`${origin}/login`).catch(() => {});
      await new Promise((r) => setTimeout(r, 1500));
    }

    const targetUrl = buildCienUrl(origin, mode, query);
    await hiddenWin.loadURL(targetUrl).catch(() => {});
    let extracted = await waitAndExtract(hiddenWin, 6500);

    // If following is empty (e.g. user hasn't followed anyone on Ci-en yet), fall back cleanly with clear message
    if (mode === 'following' && extracted.items.length === 0 && !extracted.url.includes('login.dlsite.com')) {
      await hiddenWin.loadURL(`${origin}/`).catch(() => {});
      extracted = await waitAndExtract(hiddenWin, 5000);
    }

    const needsLogin = extracted.url.includes('login.dlsite.com');
    const items = Array.isArray(extracted.items) ? extracted.items : [];

    return {
      connected: !needsLogin,
      items,
      message: needsLogin
        ? 'Ci-en 未获取到登录态，请先确认已登录 DLsite'
        : items.length > 0
          ? `已加载 ${items.length} 条 Ci-en 内容`
          : `未解析到内容（${extracted.title || extracted.url}）`
    };
  } catch (err) {
    return {
      connected: false,
      items: [],
      message: `Ci-en 加载失败：${err instanceof Error ? err.message : String(err)}`
    };
  } finally {
    if (!hiddenWin.isDestroyed()) {
      hiddenWin.destroy();
    }
  }
}
