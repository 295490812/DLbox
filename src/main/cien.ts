import { BrowserWindow, session } from 'electron';
import type { CienFeedMode, CienFeedResult, CienItem } from '../shared/types';

function buildCienUrl(mode: CienFeedMode, query?: string): string {
  if (mode === 'search' && query?.trim()) {
    return `https://ci-en.dlsite.com/search/creator?q=${encodeURIComponent(query.trim())}`;
  }
  if (mode === 'ranking') {
    return 'https://ci-en.dlsite.com/creator/ranking';
  }
  // Following / timeline uses the shared DLsite SSO session
  return 'https://ci-en.dlsite.com/mypage/following';
}

/**
 * Loads Ci-en in a hidden offscreen BrowserWindow sharing the same Electron defaultSession
 * (so DLsite SSO cookies carry over automatically) and extracts structured items for our native UI.
 */
export async function fetchCienFeed(mode: CienFeedMode, query?: string): Promise<CienFeedResult> {
  // Ensure R18 age-check cookie is set for ci-en.dlsite.com
  await session.defaultSession.cookies
    .set({
      url: 'https://ci-en.dlsite.com',
      name: 'adult_checked',
      value: '1',
      domain: '.ci-en.dlsite.com',
      path: '/'
    })
    .catch(() => {});

  const targetUrl = buildCienUrl(mode, query);
  const hiddenWin = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  try {
    // First hit Ci-en SSO login bridge quietly if needed so DLsite cookies log into Ci-en
    if (mode === 'following') {
      await hiddenWin.loadURL('https://ci-en.dlsite.com/login').catch(() => {});
      await new Promise((r) => setTimeout(r, 1200));
    }

    await hiddenWin.loadURL(targetUrl);
    // Allow Nuxt client hydration to render cards
    await new Promise((r) => setTimeout(r, 2200));

    const currentUrl = hiddenWin.webContents.getURL();
    const needsLogin = currentUrl.includes('login.dlsite.com');

    const items = (await hiddenWin.webContents.executeJavaScript(`
      (() => {
        const results = [];
        const seen = new Set();
        const anchors = Array.from(document.querySelectorAll('a[href*="/creator/"]'));
        for (const a of anchors) {
          const href = a.href || '';
          const isArticle = /\\/creator\\/\\d+\\/article\\/\\d+/.test(href);
          const isCreator = /\\/creator\\/\\d+\\/?$/.test(href);
          if (!isArticle && !isCreator) continue;
          if (seen.has(href)) continue;

          const card = a.closest('article, li, section, div') || a;
          const img = card.querySelector('img');
          const titleEl = card.querySelector('h1, h2, h3, h4, [class*="title"], [class*="name"]') || a;
          const title = (titleEl.textContent || '').replace(/\\s+/g, ' ').trim();
          if (!title || title.length < 2) continue;

          seen.add(href);
          const idMatch = href.match(/\\/(?:article|creator)\\/(\\d+)/);
          const timeEl = card.querySelector('time');
          const pEl = card.querySelector('p');

          results.push({
            id: (idMatch ? idMatch[1] : String(results.length)) + (isArticle ? '-a' : '-c'),
            kind: isArticle ? 'article' : 'creator',
            title: title.slice(0, 100),
            creatorName: isCreator ? title.slice(0, 60) : '',
            coverUrl: img ? (img.currentSrc || img.src || '') : '',
            url: href,
            publishedAt: timeEl ? (timeEl.textContent || '').trim() : '',
            excerpt: pEl ? (pEl.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120) : ''
          });
          if (results.length >= 24) break;
        }
        return results;
      })();
    `)) as CienItem[];

    return {
      connected: !needsLogin,
      items: Array.isArray(items) ? items : [],
      message: needsLogin
        ? 'Ci-en 需要同步一次 DLsite 登录态'
        : items.length > 0
          ? `已加载 ${items.length} 条 Ci-en 内容`
          : '当前列表暂无内容'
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
