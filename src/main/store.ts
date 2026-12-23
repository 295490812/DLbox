import { net } from 'electron';
import type { StoreFeedMode, StoreSite, StoreWorkItem } from '../shared/types';
import { getWork } from './db';
import { mapDlsiteTypeToWorkType } from './dlsite';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

interface ProductJsonItem {
  workno?: string;
  work_name?: string;
  maker_name?: string;
  work_type?: string;
  image_main?: { url?: string };
  genres?: { name?: string }[];
  price?: number;
  official_price?: number;
  intro_s?: string;
  update_date?: string;
  regist_date?: string;
}

function buildFeedUrl(site: StoreSite, mode: StoreFeedMode, query?: string): string {
  const base = `https://www.dlsite.com/${site}`;
  if (mode === 'search' && query?.trim()) {
    return `${base}/fsr/=/keyword/${encodeURIComponent(query.trim())}/order/trend`;
  }
  if (mode === 'new') {
    return `${base}/new`;
  }
  if (mode === 'sale') {
    return `${base}/fsr/=/is_sale/1/order/trend`;
  }
  return `${base}/ranking/day`;
}

export async function fetchStoreFeed(
  site: StoreSite,
  mode: StoreFeedMode,
  query?: string
): Promise<StoreWorkItem[]> {
  const url = buildFeedUrl(site, mode, query);
  const res = await net.fetch(url, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
    }
  });
  if (!res.ok) {
    throw new Error(`商店加载失败 (HTTP ${res.status})`);
  }

  const html = await res.text();
  // Match real product links only (avoids image directory bucket IDs like RJ01765000)
  const idMatches = html.matchAll(/product_id\/([RVB]J\d{6,8})\.html/gi);
  const workIds: string[] = [];
  const seen = new Set<string>();
  for (const m of idMatches) {
    const id = m[1].toUpperCase();
    if (!seen.has(id)) {
      seen.add(id);
      workIds.push(id);
    }
    if (workIds.length >= 24) break;
  }

  if (workIds.length === 0) {
    return [];
  }

  // Batch hydrate metadata via DLsite product.json (supports comma-separated workno)
  const chunks: string[][] = [];
  for (let i = 0; i < workIds.length; i += 12) {
    chunks.push(workIds.slice(i, i + 12));
  }

  const itemMap = new Map<string, StoreWorkItem>();

  await Promise.all(
    chunks.map(async (chunk) => {
      const apiUrl = `https://www.dlsite.com/${site}/api/=/product.json?workno=${chunk.join(',')}`;
      try {
        const apiRes = await net.fetch(apiUrl, {
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8'
          }
        });
        if (!apiRes.ok) return;
        const json = (await apiRes.json()) as ProductJsonItem[];
        if (!Array.isArray(json)) return;

        for (const p of json) {
          const id = (p.workno || '').toUpperCase();
          if (!id || !p.work_name) continue;
          let coverUrl = p.image_main?.url || '';
          if (coverUrl.startsWith('//')) coverUrl = `https:${coverUrl}`;
          const price = Number(p.price || 0);
          const officialPrice = Number(p.official_price || price);
          const discountRate =
            officialPrice > price && officialPrice > 0
              ? Math.round(((officialPrice - price) / officialPrice) * 100)
              : 0;
          const existing = getWork(id);

          itemMap.set(id, {
            workId: id,
            title: p.work_name,
            circleName: p.maker_name || '',
            workType: mapDlsiteTypeToWorkType(p.work_type || ''),
            dlsiteTypeCode: p.work_type || '',
            coverUrl,
            productUrl: `https://www.dlsite.com/${site}/work/=/product_id/${id}.html`,
            price,
            officialPrice,
            discountRate,
            tags: Array.isArray(p.genres)
              ? p.genres.map((g) => g.name).filter((n): n is string => Boolean(n))
              : [],
            summary: (p.intro_s || '').replace(/<[^>]+>/g, '').trim(),
            remoteUpdatedAt: p.update_date || p.regist_date || '',
            isOwned: Boolean(existing?.isOwned || existing?.status === 'installed')
          });
        }
      } catch {
        // Ignore chunk failure
      }
    })
  );

  // Preserve original ranking/search order
  return workIds.map((id) => itemMap.get(id)).filter((x): x is StoreWorkItem => Boolean(x));
}
