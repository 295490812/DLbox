import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Crown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Flame,
  FolderOpen,
  Gamepad2,
  Globe,
  Headphones,
  Heart,
  History,
  Image as ImageIcon,
  Languages,
  Layers,
  Library,
  Loader2,
  Megaphone,
  MessageSquareText,
  Music,
  Plus,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sword,
  Tag,
  ThumbsUp,
  UserCheck,
  Wrench,
  X
} from 'lucide-react';
import type {
  AppLocale,
  ExcludedTagEntry,
  StoreAgeCategory,
  StoreAiFilter,
  StoreAnnouncePageData,
  StoreAnnounceWorkItem,
  StoreCalendarCategory,
  StoreCalendarPageData,
  StoreCampaignBanner,
  StoreCampaignPageData,
  StoreCircleProfile,
  StoreDiscountFilter,
  StoreFeedMode,
  StoreFloor,
  StoreGenreGroup,
  StoreHomeCampaignGroup,
  StoreHomeData,
  StoreHomeMoreAction,
  StoreHomeReleaseGroup,
  StoreHomeSection,
  StorePriceBand,
  StoreReleaseTerm,
  StoreSalesStatus,
  StoreSearchFilters,
  StoreSearchScope,
  StoreSeriesProfile,
  StoreSite,
  StoreSortOrder,
  StoreWorkCategory,
  StoreWorkDetail,
  StoreWorkItem,
  WorkType
} from '../shared/types';

const WORK_TYPE_PICKER_GROUPS: { label: string; items: { code: string; name: string }[] }[] = [
  {
    label: '游戏',
    items: [
      { code: 'ACN', name: '动作' },
      { code: 'PZL', name: '解谜' },
      { code: 'ADV', name: '冒险' },
      { code: 'RPG', name: '角色扮演' },
      { code: 'TBL', name: '桌游' },
      { code: 'DNV', name: '电子小说' },
      { code: 'SLN', name: '模拟' },
      { code: 'TYP', name: '打字' },
      { code: 'STG', name: '射击' },
      { code: 'QIZ', name: '益智' },
      { code: 'ETC', name: '其他游戏' }
    ]
  },
  {
    label: '漫画',
    items: [
      { code: 'MNG', name: '漫画' },
      { code: 'SCM', name: '剧画' },
      { code: 'WPD', name: 'Webtoon' }
    ]
  },
  {
    label: 'CG·插画 / 小说',
    items: [
      { code: 'ICG', name: 'CG·插画' },
      { code: 'NRE', name: '小说' }
    ]
  },
  {
    label: '声音 / 视频',
    items: [
      { code: 'SOU', name: '声音·ASMR' },
      { code: 'MUS', name: '音乐' },
      { code: 'MOV', name: '视频' }
    ]
  },
  {
    label: '制作 / 素材',
    items: [
      { code: 'TOL', name: '工具·软件' },
      { code: 'IMT', name: '图像素材' },
      { code: 'AMT', name: '音频素材' }
    ]
  }
];

const DISCOUNT_OPTIONS: { value: StoreDiscountFilter; label: string }[] = [
  { value: 'none', label: '折扣率 无指定' },
  { value: 'all_sale', label: '所有正在打折的作品' },
  { value: '1_29', label: '1% ~ 29%OFF' },
  { value: '30_plus', label: '30%OFF以上' },
  { value: '50_plus', label: '50%OFF以上' },
  { value: '80_plus', label: '80%OFF以上' }
];

const PRICE_BAND_OPTIONS: { value: StorePriceBand; label: string }[] = [
  { value: '', label: '无指定' },
  { value: 'free', label: '免费作品' },
  { value: 'under_500', label: '500日元以下' },
  { value: '500_1000', label: '500 ~ 1,000日元' },
  { value: '1000_2000', label: '1,000 ~ 2,000日元' },
  { value: '2000_3000', label: '2,000 ~ 3,000日元' },
  { value: '3000_5000', label: '3,000 ~ 5,000日元' },
  { value: '5000_plus', label: '5,000日元以上' }
];

const WORK_CATEGORY_OPTIONS: { value: StoreWorkCategory; label: string }[] = [
  { value: 'doujin', label: '同人作品' },
  { value: 'pc', label: 'PC软件' },
  { value: 'smartphone', label: '手机游戏' },
  { value: 'ai', label: 'AI生成' }
];

const RELEASE_TERM_OPTIONS: { value: StoreReleaseTerm; label: string }[] = [
  { value: '', label: '无指定' },
  { value: 'day', label: '24小时以内' },
  { value: 'week', label: '7天以内' },
  { value: 'month', label: '30天以内' },
  { value: 'half_year', label: '半年以内' },
  { value: 'year', label: '1年以内' }
];

const SALES_STATUS_OPTIONS: { value: StoreSalesStatus; label: string }[] = [
  { value: '', label: '无指定' },
  { value: 'on_sale', label: '发售中' },
  { value: 'reserve', label: '发售预告中' },
  { value: 'all', label: '全部（含已停售）' }
];

const COMMON_GENRE_CHIPS: string[] = [
  '中文化',
  '纯爱',
  '巨乳',
  '贫乳',
  '妹妹',
  '姐姐',
  '人妻',
  '学园',
  '奇幻',
  '兽耳',
  '女仆',
  '催眠',
  'ASMR',
  '双声道',
  '掏耳',
  '像素',
  '全彩',
  '丝袜',
  '百合',
  'NTR'
];

const AGE_CATEGORY_OPTIONS: { value: StoreAgeCategory; label: string }[] = [
  { value: 'general', label: '全年龄' },
  { value: 'r15', label: 'R-15' },
  { value: 'adult', label: 'R-18' }
];

const OPTION_PICKER_ITEMS: { code: string; name: string }[] = [
  { code: 'TRI', name: '有体验版' },
  { code: 'SND', name: '有声音' },
  { code: 'MUS', name: '有音乐' },
  { code: 'MV2', name: '有动画' },
  { code: 'MS2', name: 'Windows' },
  { code: 'MAC', name: 'Mac' },
  { code: 'DLP', name: '手机/平板对应' },
  { code: 'CHI', name: '中文作品' },
  { code: 'REV', name: '有评论' }
];

const LANGUAGE_OPTIONS: { code: string; label: string }[] = [
  { code: 'JPN', label: '日本語' },
  { code: 'CHI_HANS', label: '简体中文' },
  { code: 'CHI_HANT', label: '繁體中文' },
  { code: 'ENG', label: 'English' },
  { code: 'KO_KR', label: '한국어' }
];

const PER_PAGE_OPTIONS: (30 | 50 | 100)[] = [30, 50, 100];

export type StoreRoute =
  | { kind: 'top'; floor?: StoreFloor }
  | {
      kind: 'category';
      floor?: StoreFloor;
      mode: Exclude<StoreFeedMode, 'search'>;
      label: string;
      filters?: StoreSearchFilters;
    }
  | { kind: 'search'; floor?: StoreFloor; query: string; filters?: StoreSearchFilters }
  | { kind: 'campaign'; floor?: StoreFloor; campaignUrl: string; campaign?: StoreCampaignBanner }
  | { kind: 'circle'; floor?: StoreFloor; makerId: string; circleName: string }
  | {
      kind: 'series';
      floor?: StoreFloor;
      seriesId: string;
      seriesName: string;
      circleName?: string;
      makerId?: string;
      coverUrl?: string;
    }
  | { kind: 'work'; floor?: StoreFloor; work: StoreWorkItem };

function getFloorUrlSlug(site: StoreSite, floor: StoreFloor = 'doujin'): string {
  if (floor === 'books') return site === 'maniax' ? 'books' : 'comic';
  if (floor === 'pro') return site === 'maniax' ? 'pro' : 'soft';
  if (floor === 'appx') return site === 'maniax' ? 'appx' : 'app';
  if (floor === 'ai') return site === 'maniax' ? 'aix' : 'ai';
  return site;
}

export function getStoreRouteUrl(site: StoreSite, route: StoreRoute): string {
  const slug = getFloorUrlSlug(site, route.floor || 'doujin');
  const base = `https://www.dlsite.com/${slug}`;
  if (route.kind === 'top') return `${base}/`;
  if (route.kind === 'work') {
    return route.work.productUrl || `${base}/work/=/product_id/${route.work.workId}.html`;
  }
  if (route.kind === 'circle') {
    return `${base}/circle/profile/=/maker_id/${route.makerId}.html`;
  }
  if (route.kind === 'series') {
    return `${base}/fsr/=/title_id/${route.seriesId}`;
  }
  if (route.kind === 'campaign') {
    return route.campaignUrl;
  }
  if (route.kind === 'search') {
    const q = route.query ? `/keyword/${encodeURIComponent(route.query)}` : '';
    return `${base}/fsr/=${q}/order/${route.filters?.order || 'trend'}`;
  }
  switch (route.mode) {
    case 'ranking':
      return `${base}/ranking/day`;
    case 'new':
    case 'calendar':
      return `${base}/new`;
    case 'comic_book':
      return `${base}/works/comic`;
    case 'magazine':
      return `${base}/works/magazine`;
    case 'oneshot':
      return `${base}/works/oneshot`;
    case 'webtoon':
      return `${base}/promo/works/=/key/adult-webtoon`;
    case 'announce':
      return `${base}/announce/list`;
    case 'sale':
      return `${base}/fsr/=/is_sale/1/order/trend`;
    case 'game':
      return `${base}/fsr/=/work_type_category[0]/game/order/trend`;
    case 'video':
      return `${base}/fsr/=/work_type_category[0]/movie/order/trend`;
    case 'voice':
      return `${base}/fsr/=/work_type_category[0]/audio/order/trend`;
    case 'comic':
      return `${base}/fsr/=/work_type_category[0]/manga/order/trend`;
    case 'cg':
      return `${base}/fsr/=/work_type_category[0]/illust/order/trend`;
    case 'cn':
      return `${base}/fsr/=/options[0]/CHI_HANS/order/trend`;
    default:
      return `${base}/`;
  }
}

import { doesWorkMatchExcludedTags } from '../shared/tagFilter';

interface StoreViewProps {
  site: StoreSite;
  locale?: AppLocale;
  r18Enabled?: boolean;
  autoTranslate?: boolean;
  excludedTags?: ExcludedTagEntry[];
  route: StoreRoute;
  reloadToken: number;
  flagsSyncToken?: number;
  ownedWorkIds: Set<string>;
  installedTrialWorkIds?: Set<string>;
  onNavigate: (next: StoreRoute) => void;
  onOpenInLibrary: (workId: string) => void;
  onAddWorkToLibrary: (workId: string) => Promise<void>;
  onOpenCienUrl?: (url: string) => void;
  onChangeLocale?: (next: AppLocale) => void;
  onToggleR18?: (next: boolean) => void;
  onNotify?: (msg: string) => void;
  onWishlistMutated?: () => void;
  onCartMutated?: () => void;
}

interface FloorTabConfig {
  key: StoreFloor;
  label: string;
  color: string;
  soft: string;
}

// Official DLsite R18 (maniax) floor tabs & per-floor theme colors from DLsite common.css
const R18_FLOOR_TABS: FloorTabConfig[] = [
  { key: 'doujin', label: '同人', color: '#4baef3', soft: 'rgba(75, 174, 243, 0.13)' },
  { key: 'books', label: '成人漫画', color: '#4ec04e', soft: 'rgba(78, 192, 78, 0.13)' },
  { key: 'pro', label: '美少女游戏', color: '#f34b9f', soft: 'rgba(243, 75, 159, 0.13)' },
  { key: 'appx', label: '手机游戏', color: '#a87ed6', soft: 'rgba(168, 126, 214, 0.14)' },
  { key: 'tool', label: '制作软件·素材', color: '#6f6358', soft: 'rgba(111, 99, 88, 0.13)' },
  { key: 'ai', label: 'AI生成', color: '#4baef3', soft: 'rgba(75, 174, 243, 0.13)' }
];

// Official DLsite All-Ages (home) floor tabs & per-floor theme colors from DLsite common.css
const ALL_AGES_FLOOR_TABS: FloorTabConfig[] = [
  { key: 'doujin', label: '同人', color: '#5ec117', soft: 'rgba(94, 193, 23, 0.13)' },
  { key: 'pro', label: 'PC软件', color: '#ffa01c', soft: 'rgba(255, 160, 28, 0.14)' },
  { key: 'appx', label: '手机游戏', color: '#3cc8de', soft: 'rgba(60, 200, 222, 0.14)' },
  { key: 'voice', label: '语音·音声', color: '#ffa01c', soft: 'rgba(255, 160, 28, 0.14)' },
  { key: 'tool', label: '制作软件·素材', color: '#6f6358', soft: 'rgba(111, 99, 88, 0.13)' },
  { key: 'ai', label: 'AI生成', color: '#5ec117', soft: 'rgba(94, 193, 23, 0.13)' }
];

type SubTabItem = {
  key: 'top' | Exclude<StoreFeedMode, 'search'>;
  label: string;
  icon?: React.ReactNode;
};

function getFloorSubTabs(site: StoreSite, floor: StoreFloor): SubTabItem[] {
  const isR18 = site === 'maniax';
  switch (floor) {
    case 'books':
      return [
        { key: 'top', label: 'TOP' },
        { key: 'comic_book', label: '单行本', icon: <BookOpen size={13} /> },
        { key: 'magazine', label: '杂志·选集', icon: <Layers size={13} /> },
        { key: 'oneshot', label: '单篇·短篇', icon: <ImageIcon size={13} /> },
        { key: 'webtoon', label: 'Webtoon', icon: <Sparkles size={13} /> },
        { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
        { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
        { key: 'new', label: '最新发售', icon: <Calendar size={13} /> }
      ];
    case 'pro':
      return isR18
        ? [
            { key: 'top', label: 'TOP' },
            { key: 'game', label: '游戏', icon: <Gamepad2 size={13} /> },
            { key: 'video', label: '视频', icon: <Film size={13} /> },
            { key: 'voice', label: '音声·ASMR', icon: <Headphones size={13} /> },
            { key: 'music', label: '音乐', icon: <Music size={13} /> },
            { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
            { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
            { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> }
          ]
        : [
            { key: 'top', label: 'TOP' },
            { key: 'game', label: '游戏', icon: <Gamepad2 size={13} /> },
            { key: 'voice', label: '音声·ASMR', icon: <Headphones size={13} /> },
            { key: 'music', label: '音乐', icon: <Music size={13} /> },
            { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
            { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
            { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> }
          ];
    case 'appx':
      return [
        { key: 'top', label: 'TOP' },
        { key: 'indie', label: '独立游戏', icon: <Gamepad2 size={13} /> },
        { key: 'adv', label: '冒险', icon: <Heart size={13} /> },
        { key: 'rpg', label: '角色扮演', icon: <Sword size={13} /> },
        { key: 'sln', label: '模拟', icon: <SlidersHorizontal size={13} /> },
        { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> }
      ];
    case 'voice':
      return [
        { key: 'top', label: 'TOP' },
        { key: 'voice', label: '音声·ASMR', icon: <Headphones size={13} /> },
        { key: 'music', label: '音乐', icon: <Music size={13} /> },
        { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
        { key: 'announce', label: '发售预告作品', icon: <Megaphone size={13} /> },
        { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
        { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
      ];
    case 'tool':
      return [
        { key: 'top', label: 'TOP' },
        { key: 'software', label: '工具/软件', icon: <Wrench size={13} /> },
        { key: 'material', label: '图片素材', icon: <ImageIcon size={13} /> },
        { key: 'sound_material', label: '声音素材', icon: <Headphones size={13} /> },
        { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
        { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
        { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> }
      ];
    case 'ai':
      return isR18
        ? [
            { key: 'top', label: 'TOP' },
            { key: 'cg', label: 'CG·插画', icon: <ImageIcon size={13} /> },
            { key: 'comic', label: '漫画', icon: <BookOpen size={13} /> },
            { key: 'game', label: '游戏', icon: <Gamepad2 size={13} /> },
            { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
            { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> },
            { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> }
          ]
        : [
            { key: 'top', label: 'TOP' },
            { key: 'cg', label: 'CG·插画', icon: <ImageIcon size={13} /> },
            { key: 'software', label: '工具/软件', icon: <Wrench size={13} /> },
            { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
            { key: 'sale', label: '特惠折扣', icon: <Tag size={13} /> }
          ];
    case 'netgame':
      return [
        { key: 'top', label: 'TOP' },
        { key: 'rpg', label: '角色扮演', icon: <Sword size={13} /> },
        { key: 'sln', label: '模拟', icon: <Gamepad2 size={13} /> },
        { key: 'adv', label: '冒险', icon: <Heart size={13} /> },
        { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
        { key: 'new', label: '最新发售', icon: <Sparkles size={13} /> }
      ];
    case 'doujin':
    default:
      return [
        { key: 'top', label: 'TOP' },
        { key: 'game', label: '游戏', icon: <Gamepad2 size={13} /> },
        { key: 'video', label: '视频', icon: <Film size={13} /> },
        { key: 'voice', label: '音声·ASMR', icon: <Headphones size={13} /> },
        { key: 'comic', label: '漫画', icon: <BookOpen size={13} /> },
        { key: 'cg', label: 'CG·插画', icon: <ImageIcon size={13} /> },
        { key: 'ranking', label: '排行榜', icon: <Flame size={13} /> },
        { key: 'announce', label: '发售预告作品', icon: <Megaphone size={13} /> },
        { key: 'calendar', label: '发售日历', icon: <Calendar size={13} /> },
        { key: 'cn', label: '中文作品', icon: <Languages size={13} /> }
      ];
  }
}

const R18_SCOPE_OPTIONS: { value: StoreSearchScope; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'books', label: '成人漫画' },
  { value: 'pro', label: '美少女游戏' },
  { value: 'appx', label: '手机游戏' },
  { value: 'tool', label: '制作软件·素材' },
  { value: 'ai', label: 'AI生成' },
  { value: 'game', label: '游戏' },
  { value: 'video', label: '视频' },
  { value: 'voice', label: '音声·ASMR' },
  { value: 'comic', label: '漫画' },
  { value: 'cg', label: 'CG·插画' }
];

const ALL_AGES_SCOPE_OPTIONS: { value: StoreSearchScope; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'pro', label: 'PC软件' },
  { value: 'appx', label: '手机游戏' },
  { value: 'voice', label: '语音·音声' },
  { value: 'tool', label: '制作软件·素材' },
  { value: 'ai', label: 'AI生成' },
  { value: 'game', label: '游戏' },
  { value: 'video', label: '视频' },
  { value: 'comic', label: '漫画' },
  { value: 'cg', label: 'CG·插画' }
];

const FLOOR_TO_DEFAULT_SCOPE: Record<StoreFloor, StoreSearchScope> = {
  doujin: 'all',
  books: 'books',
  pro: 'pro',
  appx: 'appx',
  voice: 'voice',
  tool: 'tool',
  ai: 'ai',
  netgame: 'all'
};

const SCOPE_TO_FLOOR: Partial<Record<StoreSearchScope, StoreFloor>> = {
  all: 'doujin',
  books: 'books',
  pro: 'pro',
  appx: 'appx',
  voice: 'voice',
  tool: 'tool',
  ai: 'ai'
};

const ORDER_OPTIONS: { value: StoreSortOrder; label: string }[] = [
  { value: 'trend', label: '人气趋势' },
  { value: 'dl_d', label: '销量最高' },
  { value: 'release_d', label: '最新发售' },
  { value: 'rate_d', label: '评分最高' },
  { value: 'price_a', label: '价格从低到高' },
  { value: 'price_d', label: '价格从高到低' }
];

const TYPE_BADGE: Record<WorkType, string> = {
  game: '游戏',
  voice: '语音',
  video: '动画',
  comic: '漫画/CG',
  other: '作品'
};

function formatPrice(item: StoreWorkItem, locale?: AppLocale): { current: string; original: string } {
  const useRmb = (!locale || locale === 'zh-cn') && item.priceCny && item.priceCny > 0;
  if (useRmb) {
    const current = `${item.priceCny!.toFixed(2)} RMB`;
    const original =
      item.discountRate > 0 && item.officialPriceCny && item.officialPriceCny > item.priceCny!
        ? `${item.officialPriceCny.toFixed(2)} RMB`
        : '';
    return { current, original };
  }
  const current = !item.price || item.price <= 0 ? '免费' : `¥${item.price.toLocaleString('ja-JP')}`;
  const original =
    item.discountRate > 0 && item.officialPrice > item.price
      ? `¥${item.officialPrice.toLocaleString('ja-JP')}`
      : '';
  return { current, original };
}

function renderStars(avg = 0) {
  const filled = Math.round(avg);
  return (
    <span className="dl-stars" aria-label={`评分 ${avg.toFixed(2)}`}>
      {[1, 2, 3, 4, 5].map((idx) => (
        <Star
          key={idx}
          size={13}
          className={idx <= filled ? 'dl-star-filled' : 'dl-star-empty'}
          fill={idx <= filled ? '#fbc600' : 'none'}
        />
      ))}
    </span>
  );
}

const LOCALE_LABELS: Record<AppLocale, string> = {
  'zh-cn': '简体中文 (RMB)',
  'zh-tw': '繁體中文',
  'ja-jp': '日本語',
  'en-us': 'English'
};

interface TranslatedDetailState {
  locale: AppLocale;
  title: string;
  sections: { heading?: string; text: string }[];
  specs: { label: string; value: string }[];
  reviews: { title: string; text: string }[];
}

const RECENT_WORKS_KEY = 'dlsite_recent_works_v1';

function loadRecentWorks(): StoreWorkItem[] {
  try {
    const raw = localStorage.getItem(RECENT_WORKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 16) : [];
  } catch {
    return [];
  }
}

function saveRecentWork(work: StoreWorkItem): StoreWorkItem[] {
  const prev = loadRecentWorks();
  const next = [work, ...prev.filter((w) => w.workId !== work.workId)].slice(0, 16);
  try {
    localStorage.setItem(RECENT_WORKS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota
  }
  return next;
}

interface StoreHorizontalShelfProps {
  resetKey: string;
  children: React.ReactNode;
  className?: string;
}

function StoreHorizontalShelf({ resetKey, children, className = '' }: StoreHorizontalShelfProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const updateBounds = () => {
    const el = trackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollLeft = 0;
    const raf = window.requestAnimationFrame(updateBounds);
    const ro = new ResizeObserver(updateBounds);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [resetKey]);

  const scrollByPage = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(360, Math.floor(el.clientWidth * 0.82));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = trackRef.current;
    if (!el) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select')) return;

    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const startScrollLeft = el.scrollLeft;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.15) {
          cleanup();
          return;
        }
        moved = true;
        setIsDragging(true);
      }
      el.scrollLeft = startScrollLeft - dx;
      updateBounds();
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (moved) {
        setIsDragging(false);
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div className={`dl-shelf-wrap ${isDragging ? 'is-dragging' : ''} ${className}`}>
      {canScrollLeft && (
        <button
          type="button"
          className="dl-shelf-arrow left"
          aria-label="向左滑动"
          onClick={() => scrollByPage(-1)}
        >
          <ChevronLeft size={18} />
        </button>
      )}
      <div
        ref={trackRef}
        className="dl-shelf-track"
        onScroll={updateBounds}
        onPointerDown={handlePointerDown}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
      </div>
      {canScrollRight && (
        <button
          type="button"
          className="dl-shelf-arrow right"
          aria-label="向右滑动"
          onClick={() => scrollByPage(1)}
        >
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}

export default function StoreView({
  site,
  locale = 'zh-cn',
  r18Enabled = true,
  autoTranslate = false,
  excludedTags = [],
  route,
  reloadToken,
  flagsSyncToken = 0,
  ownedWorkIds,
  installedTrialWorkIds,
  onNavigate,
  onOpenInLibrary,
  onAddWorkToLibrary,
  onOpenCienUrl,
  onChangeLocale,
  onToggleR18,
  onNotify,
  onWishlistMutated,
  onCartMutated
}: StoreViewProps) {
  const floorTabs = site === 'maniax' ? R18_FLOOR_TABS : ALL_AGES_FLOOR_TABS;
  const scopeOptions = site === 'maniax' ? R18_SCOPE_OPTIONS : ALL_AGES_SCOPE_OPTIONS;
  const rawFloor: StoreFloor = route.floor || 'doujin';
  const activeFloorTab = floorTabs.find((f) => f.key === rawFloor) || floorTabs[0];
  const activeFloor: StoreFloor = activeFloorTab.key;
  const currentSubTabs = getFloorSubTabs(site, activeFloor);

  // Automatically fall back to doujin TOP when toggling R18/All-Ages leaves a mode-only floor (e.g. books or voice)
  useEffect(() => {
    if (!floorTabs.some((f) => f.key === rawFloor) && (route.kind === 'top' || route.kind === 'category')) {
      onNavigate({ kind: 'top', floor: 'doujin' });
    }
  }, [site, rawFloor, route.kind]);

  // Search & Advanced filter state ("指定条件" matching DLsite)
  const [searchInput, setSearchInput] = useState('');
  const [scope, setScope] = useState<StoreSearchScope>(FLOOR_TO_DEFAULT_SCOPE[activeFloor] || 'all');
  const [order, setOrder] = useState<StoreSortOrder>('trend');
  const [perPage, setPerPage] = useState<30 | 50 | 100>(30);
  const [isSale, setIsSale] = useState(false);
  const [discountRate, setDiscountRate] = useState<StoreDiscountFilter>('none');
  const [discountEndSoon, setDiscountEndSoon] = useState(false);
  const [priceBand, setPriceBand] = useState<StorePriceBand>('');
  const [workTypes, setWorkTypes] = useState<string[]>([]);
  const [genres, setGenres] = useState<string[]>([]);
  const [genreGroups, setGenreGroups] = useState<StoreGenreGroup[]>([]);
  const [genreLoading, setGenreLoading] = useState(false);
  const [genreSearch, setGenreSearch] = useState('');
  const [draftGenres, setDraftGenres] = useState<string[]>([]);
  const [workCategories, setWorkCategories] = useState<StoreWorkCategory[]>([]);
  const [ageCategories, setAgeCategories] = useState<StoreAgeCategory[]>([]);
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [excludeAi, setExcludeAi] = useState(false);
  const [excludePartialAi, setExcludePartialAi] = useState(false);
  const [releaseTerm, setReleaseTerm] = useState<StoreReleaseTerm>('');
  const [salesStatus, setSalesStatus] = useState<StoreSalesStatus>('');
  const [workTypePickerOpen, setWorkTypePickerOpen] = useState(false);
  const [genrePickerOpen, setGenrePickerOpen] = useState(false);
  const [optionPickerOpen, setOptionPickerOpen] = useState(false);
  const [keywordHelpOpen, setKeywordHelpOpen] = useState(false);
  const [localeMenuOpen, setLocaleMenuOpen] = useState(false);
  const localeMenuRef = useRef<HTMLDivElement | null>(null);
  const [aiDisplayMode, setAiDisplayMode] = useState<'all' | 'exclude_ai' | 'exclude_partial_ai'>(
    () => {
      try {
        const saved = localStorage.getItem('dlsite_global_ai_mode');
        if (saved === 'exclude_ai' || saved === 'exclude_partial_ai') return saved;
      } catch {
        // Ignore
      }
      return 'all';
    }
  );
  const [cnOnly, setCnOnly] = useState(false);
  const [aiFilter, setAiFilter] = useState<StoreAiFilter>('all');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);

  // Feed & pagination state
  const [homeData, setHomeData] = useState<StoreHomeData | null>(null);
  const [sectionActiveTabs, setSectionActiveTabs] = useState<Record<string, string>>({});
  const [latestTypeFilter, setLatestTypeFilter] = useState<
    'all' | 'comic' | 'cg' | 'game_video' | 'voice' | 'other'
  >('all');
  const [latestAgeFilter, setLatestAgeFilter] = useState<'all' | 'general' | 'adult'>('all');
  const [latestExcludePartialAi, setLatestExcludePartialAi] = useState(false);
  const [releaseGroupVisibleCounts, setReleaseGroupVisibleCounts] = useState<
    Record<string, number>
  >({});
  const [extraReleaseGroups, setExtraReleaseGroups] = useState<
    Record<string, StoreHomeReleaseGroup[]>
  >({});
  const [loadingMoreReleaseSec, setLoadingMoreReleaseSec] = useState<string>('');
  const [noMoreReleaseSec, setNoMoreReleaseSec] = useState<Record<string, boolean>>({});
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [announceData, setAnnounceData] = useState<StoreAnnouncePageData | null>(null);
  const [announceMode, setAnnounceMode] = useState<'day' | 'release'>('day');
  const [announcePageUrl, setAnnouncePageUrl] = useState<string>('');
  const [announceRankTab, setAnnounceRankTab] = useState<0 | 1 | 2>(0);
  const todayJstStr = useMemo(() => {
    const jst = new Date(Date.now() + 9 * 3600 * 1000);
    const y = jst.getUTCFullYear();
    const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
    const d = String(jst.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);
  const [calendarDate, setCalendarDate] = useState<string>(() => {
    const jst = new Date(Date.now() + 9 * 3600 * 1000);
    const y = jst.getUTCFullYear();
    const m = String(jst.getUTCMonth() + 1).padStart(2, '0');
    const d = String(jst.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  });
  const [calendarViewYm, setCalendarViewYm] = useState<{ year: number; month: number }>(() => {
    const jst = new Date(Date.now() + 9 * 3600 * 1000);
    return { year: jst.getUTCFullYear(), month: jst.getUTCMonth() + 1 };
  });
  const [calendarCategory, setCalendarCategory] = useState<StoreCalendarCategory>('all');
  const [calendarData, setCalendarData] = useState<StoreCalendarPageData | null>(null);
  const [categoryRanking, setCategoryRanking] = useState<StoreWorkItem[]>([]);
  const categoryRankTrackRef = useRef<HTMLDivElement | null>(null);
  const storeRouteCacheRef = useRef<Map<string, { ts: number; payload: any }>>(new Map());
  const lastReloadTokenRef = useRef<number>(reloadToken);
  const [campaignTrackIdx, setCampaignTrackIdx] = useState(1);
  const [campaignInstantJump, setCampaignInstantJump] = useState(false);
  const [campaignHovered, setCampaignHovered] = useState(false);
  const [campaignDragOffset, setCampaignDragOffset] = useState(0);
  const [campaignDragging, setCampaignDragging] = useState(false);
  const campaignCarouselRef = useRef<HTMLDivElement | null>(null);
  const campaignSuppressClickRef = useRef(false);
  const campaignLastWheelTsRef = useRef(0);
  const campaignTrackIdxRef = useRef(1);
  campaignTrackIdxRef.current = campaignTrackIdx;

  const homeCampaigns = useMemo(() => {
    if (homeData?.campaigns && homeData.campaigns.length > 0) return homeData.campaigns;
    return homeData?.campaign ? [homeData.campaign] : [];
  }, [homeData]);

  const campaignCount = homeCampaigns.length;

  useEffect(() => {
    setSectionActiveTabs({});
    setLatestTypeFilter('all');
    setLatestAgeFilter('all');
    setLatestExcludePartialAi(false);
    setReleaseGroupVisibleCounts({});
    setExtraReleaseGroups({});
    setNoMoreReleaseSec({});
    setCampaignInstantJump(true);
    setCampaignTrackIdx(campaignCount > 1 ? 1 : 0);
    setCampaignDragOffset(0);
    setCampaignDragging(false);
    const raf = window.requestAnimationFrame(() => setCampaignInstantJump(false));
    return () => window.cancelAnimationFrame(raf);
  }, [site, activeFloor, campaignCount]);

  const stepCampaignSlide = (delta: 1 | -1) => {
    if (campaignCount <= 1) return;
    setCampaignInstantJump(false);
    setCampaignTrackIdx((prev) => {
      // Clamp cleanly if user clicks rapidly while sitting on a clone slot
      let base = prev;
      if (base <= 0) base = campaignCount;
      else if (base >= campaignCount + 1) base = 1;
      const next = base + delta;
      return Math.max(0, Math.min(campaignCount + 1, next));
    });
  };

  const jumpCampaignToDot = (dotIdx: number) => {
    if (campaignCount <= 1) return;
    setCampaignInstantJump(false);
    setCampaignTrackIdx(dotIdx + 1);
  };

  const handleCampaignTransitionEnd = (e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.propertyName !== 'transform') return;
    if (campaignCount <= 1) return;
    const cur = campaignTrackIdxRef.current;
    if (cur === 0) {
      setCampaignInstantJump(true);
      setCampaignTrackIdx(campaignCount);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setCampaignInstantJump(false));
      });
    } else if (cur === campaignCount + 1) {
      setCampaignInstantJump(true);
      setCampaignTrackIdx(1);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setCampaignInstantJump(false));
      });
    }
  };

  useEffect(() => {
    if (
      route.kind !== 'top' ||
      activeFloor !== 'doujin' ||
      campaignCount <= 1 ||
      campaignHovered ||
      campaignDragging
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      stepCampaignSlide(1);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [route.kind, activeFloor, campaignCount, campaignHovered, campaignDragging]);

  // Reset announce sub-URL when switching between maniax (R18) and home (All-Ages)
  useEffect(() => {
    setAnnouncePageUrl('');
  }, [site]);
  const [campaignData, setCampaignData] = useState<StoreCampaignPageData | null>(null);
  const [campaignOrder, setCampaignOrder] = useState<StoreSortOrder>('trend');
  const [campaignPage, setCampaignPage] = useState(1);
  const [campaignLoadingMore, setCampaignLoadingMore] = useState(false);
  const [campKeyword, setCampKeyword] = useState('');
  const [campAppliedKeyword, setCampAppliedKeyword] = useState('');
  const [campWorkTypes, setCampWorkTypes] = useState<
    ('game' | 'voice' | 'comic' | 'cg' | 'video' | 'other')[]
  >([]);
  const [campTypeDropdownOpen, setCampTypeDropdownOpen] = useState(false);
  const [campMinDiscount, setCampMinDiscount] = useState(0);
  const [campMaxPrice, setCampMaxPrice] = useState(0);
  const [campCnOnly, setCampCnOnly] = useState(false);
  const [campWishedOnly, setCampWishedOnly] = useState(false);
  const [campGenres, setCampGenres] = useState<string[]>([]);
  const [campGenreModalOpen, setCampGenreModalOpen] = useState(false);
  const [campGenreDraft, setCampGenreDraft] = useState<string[]>([]);
  const [campGenreSearch, setCampGenreSearch] = useState('');
  const [campServerTypeCounts, setCampServerTypeCounts] = useState<Record<string, number> | null>(null);
  const [campCountsLoading, setCampCountsLoading] = useState(false);

  const campaignRouteUrl = route.kind === 'campaign' ? route.campaignUrl : '';
  const isBulkbuyCampaign = /\/campaign\/bulkbuy\//i.test(campaignRouteUrl);
  const isServerFilteredCampaign = /\/campaign\/(?:sale|bulkbuy)\b|\/fsr\/=\//i.test(campaignRouteUrl);
  useEffect(() => {
    setCampKeyword('');
    setCampAppliedKeyword('');
    setCampWorkTypes([]);
    setCampTypeDropdownOpen(false);
    setCampMinDiscount(0);
    setCampMaxPrice(0);
    setCampCnOnly(false);
    setCampWishedOnly(false);
    setCampGenres([]);
    setCampServerTypeCounts(null);
  }, [campaignRouteUrl]);

  useEffect(() => {
    if (route.kind !== 'campaign' || !campaignRouteUrl) return;
    let cancelled = false;
    setCampCountsLoading(true);
    window.dlsiteApi
      .fetchStoreCampaignTypeCounts(site, campaignRouteUrl, {
        keyword: campAppliedKeyword || undefined,
        minDiscount: campMinDiscount || undefined,
        cnOnly: campCnOnly || undefined,
        genres: campGenres.length > 0 ? campGenres : undefined
      })
      .then((counts) => {
        if (!cancelled && counts && Object.keys(counts).length > 0) {
          setCampServerTypeCounts((prev) => ({ ...(prev || {}), ...counts }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCampCountsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [route.kind, site, campaignRouteUrl, campAppliedKeyword, campMinDiscount, campCnOnly, campGenres]);

  const hasCampFilter =
    Boolean(campKeyword.trim()) ||
    campWorkTypes.length > 0 ||
    campGenres.length > 0 ||
    campMinDiscount > 0 ||
    campMaxPrice > 0 ||
    campCnOnly ||
    campWishedOnly;

  const resetCampFilters = () => {
    setCampKeyword('');
    setCampAppliedKeyword('');
    setCampWorkTypes([]);
    setCampGenres([]);
    setCampMinDiscount(0);
    setCampMaxPrice(0);
    setCampCnOnly(false);
    setCampWishedOnly(false);
  };

  const getCampCategory = (w: StoreWorkItem): 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other' => {
    if (/^(ICG|CG)$/i.test(w.dlsiteTypeCode || '')) return 'cg';
    return w.workType;
  };

  const applyCampaignFilters = (works: StoreWorkItem[]) => {
    const kw = campKeyword.trim().toLowerCase();
    return works.filter((w) => {
      if (
        !isServerFilteredCampaign &&
        campWorkTypes.length > 0 &&
        !campWorkTypes.includes(getCampCategory(w))
      ) {
        return false;
      }
      if (!isServerFilteredCampaign && campGenres.length > 0) {
        const workTags = (w.tags || []).map((t) => t.toLowerCase());
        const matched = campGenres.some((gid) => {
          const gName = (genreNameMap.get(gid) || gid).toLowerCase();
          return workTags.some((t) => t.includes(gName));
        });
        if (!matched) return false;
      }
      if (campMinDiscount > 0 && (w.discountRate || 0) < campMinDiscount) return false;
      if (campMaxPrice > 0 && w.price > campMaxPrice) return false;
      if (campCnOnly && !isServerFilteredCampaign) {
        const hasCn =
          Boolean(w.isTranslated) ||
          /中文|簡体|繁体|漢化|汉化|简体|繁體/i.test(
            `${w.title} ${(w.tags || []).join(' ')} ${w.summary || ''}`
          );
        if (!hasCn) return false;
      }
      if (campWishedOnly && !wishedIds.has(w.workId)) return false;
      if (kw && (!isServerFilteredCampaign || kw !== campAppliedKeyword.trim().toLowerCase())) {
        const hay = `${w.title} ${w.circleName} ${w.workId} ${(w.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  };
  const [listItems, setListItems] = useState<StoreWorkItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState('');
  const [cartedIds, setCartedIds] = useState<Set<string>>(() => new Set());
  const [wishedIds, setWishedIds] = useState<Set<string>>(() => new Set());
  const [busyActionKey, setBusyActionKey] = useState('');
  const [activeImage, setActiveImage] = useState('');

  // Rich Work Detail + Built-in Google Translate state
  const [workDetail, setWorkDetail] = useState<StoreWorkDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [lightboxImg, setLightboxImg] = useState('');
  const [hideOwned, setHideOwned] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('dlsite_hide_owned_works') === '1';
    } catch {
      return false;
    }
  });
  const toggleHideOwned = () => {
    setHideOwned((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('dlsite_hide_owned_works', next ? '1' : '0');
      } catch {
        // ignore
      }
      onNotify?.(next ? '已隐藏已购买作品' : '已显示已购买作品');
      return next;
    });
  };
  const filterVisibleWorks = (items: StoreWorkItem[]) =>
    items.filter((item) => {
      if (hideOwned && (item.isOwned || ownedWorkIds.has(item.workId))) {
        return false;
      }
      if (activeFloor !== 'ai') {
        if (aiDisplayMode === 'exclude_ai') {
          if (item.aiType === 'full' || item.siteId === 'ai' || item.siteId === 'aix') return false;
        } else if (aiDisplayMode === 'exclude_partial_ai') {
          if (
            item.aiType === 'full' ||
            item.aiType === 'partial' ||
            item.siteId === 'ai' ||
            item.siteId === 'aix'
          ) {
            return false;
          }
        }
      }
      if (excludedTags.length > 0 && doesWorkMatchExcludedTags(item, excludedTags)) {
        return false;
      }
      return true;
    });

  const [showTranslated, setShowTranslated] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translatedDetail, setTranslatedDetail] = useState<TranslatedDetailState | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Set<string>>(() => new Set());

  // Recently viewed works
  const [recentWorks, setRecentWorks] = useState<StoreWorkItem[]>(() => loadRecentWorks());
  const mainRef = useRef<HTMLDivElement | null>(null);

  // Circle Profile Page state
  const [circleProfile, setCircleProfile] = useState<StoreCircleProfile | null>(null);
  const [circleOrder, setCircleOrder] = useState<StoreSortOrder>('release_d');
  const [circleLang, setCircleLang] = useState<string>('all');
  const [circlePage, setCirclePage] = useState(1);
  const [circleLoadingMore, setCircleLoadingMore] = useState(false);
  const [circleHasMore, setCircleHasMore] = useState(false);
  const [followingCircle, setFollowingCircle] = useState(false);
  const [followedCircles, setFollowedCircles] = useState<Set<string>>(() => new Set());

  // Series Completion (补票) Page state
  const [seriesProfile, setSeriesProfile] = useState<StoreSeriesProfile | null>(null);
  const [seriesTab, setSeriesTab] = useState<'all' | 'owned' | 'unowned'>('all');
  const [seriesSort, setSeriesSort] = useState<'default' | 'price_asc' | 'discount'>('default');
  const [seriesPage, setSeriesPage] = useState(1);
  const [seriesLoadingMore, setSeriesLoadingMore] = useState(false);

  // Fetch rich DLsite work detail when viewing a work
  useEffect(() => {
    if (route.kind !== 'work') {
      setWorkDetail(null);
      setTranslatedDetail(null);
      setShowTranslated(false);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setWorkDetail(null);
    setTranslatedDetail(null);
    setShowTranslated(false);

    window.dlsiteApi
      .fetchStoreWorkDetail(site, route.work.workId)
      .then((detail) => {
        if (!cancelled) setWorkDetail(detail);
      })
      .catch(() => {
        // Fallback to route.work summary
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [site, route, locale, reloadToken]);

  const runGoogleTranslateDetail = async (detail: StoreWorkDetail | null, fallbackWork: StoreWorkItem) => {
    if (translating) return;
    setTranslating(true);
    try {
      const baseTitle = detail?.title || fallbackWork.title;
      const baseSections =
        detail && detail.sections.length > 0
          ? detail.sections
          : fallbackWork.summary
            ? [{ images: [], text: fallbackWork.summary }]
            : [];
      const baseSpecs = detail?.specs || [];
      const baseReviews = detail?.reviews || [];

      const textsToTranslate: string[] = [baseTitle];
      for (const sec of baseSections) {
        textsToTranslate.push(sec.heading || '');
        textsToTranslate.push(sec.text || '');
      }
      for (const sp of baseSpecs) {
        textsToTranslate.push(sp.value || '');
      }
      for (const rv of baseReviews) {
        textsToTranslate.push(rv.title || '');
        textsToTranslate.push(rv.text || '');
      }

      const translated = await window.dlsiteApi.translateTexts(textsToTranslate, locale);
      let idx = 0;
      const tTitle = translated[idx++] || baseTitle;
      const tSections = baseSections.map((sec) => {
        const h = translated[idx++];
        const t = translated[idx++];
        return {
          heading: sec.heading ? h || sec.heading : undefined,
          text: sec.text ? t || sec.text : ''
        };
      });
      const tSpecs = baseSpecs.map((sp) => {
        const v = translated[idx++];
        return { label: sp.label, value: v || sp.value };
      });
      const tReviews = baseReviews.map((rv) => {
        const rt = translated[idx++];
        const rx = translated[idx++];
        return { title: rv.title ? rt || rv.title : '', text: rv.text ? rx || rv.text : '' };
      });

      setTranslatedDetail({
        locale,
        title: tTitle,
        sections: tSections,
        specs: tSpecs,
        reviews: tReviews
      });
      setShowTranslated(true);
    } catch (err) {
      onNotify?.(`谷歌翻译失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTranslating(false);
    }
  };

  // Auto-translate work detail when autoTranslate is enabled (or revert to original when disabled)
  useEffect(() => {
    if (route.kind !== 'work') return;
    if (!autoTranslate) {
      setShowTranslated(false);
      return;
    }
    if (detailLoading || !workDetail || locale === 'ja-jp') {
      return;
    }
    if (translatedDetail && translatedDetail.locale === locale) {
      setShowTranslated(true);
      return;
    }
    void runGoogleTranslateDetail(workDetail, route.work);
  }, [autoTranslate, detailLoading, workDetail, locale, route]);

  // Hydrate initial cart & wishlist states from real DLsite account
  useEffect(() => {
    let cancelled = false;
    window.dlsiteApi
      .getCartAndWishlistIds()
      .then(({ cartIds, wishlistIds }) => {
        if (cancelled) return;
        setCartedIds(new Set(cartIds.map((id) => id.toUpperCase())));
        setWishedIds(new Set(wishlistIds.map((id) => id.toUpperCase())));
      })
      .catch(() => {
        // Ignore if offline or not logged in
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken, flagsSyncToken]);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
    setShowBackToTop(false);
    if (route.kind === 'search') {
      setSearchInput(route.query);
      setScope(route.filters?.scope || FLOOR_TO_DEFAULT_SCOPE[route.floor || 'doujin'] || 'all');
      setOrder(route.filters?.order || 'trend');
      setPerPage(route.filters?.perPage || 30);
      setIsSale(Boolean(route.filters?.isSale));
      setDiscountRate(
        route.filters?.discountRate || (route.filters?.isSale ? 'all_sale' : 'none')
      );
      setDiscountEndSoon(Boolean(route.filters?.discountEndSoon));
      setPriceBand(route.filters?.priceBand || '');
      setWorkTypes(route.filters?.workTypes || []);
      setGenres(route.filters?.genres || []);
      setWorkCategories(route.filters?.workCategories || []);
      setAgeCategories(route.filters?.ageCategories || []);
      setSelectedOptions(route.filters?.options || []);
      setSelectedLanguages(route.filters?.languages || []);
      setExcludeAi(false);
      setExcludePartialAi(false);
      setReleaseTerm(route.filters?.releaseTerm || '');
      setSalesStatus(route.filters?.salesStatus || '');
      setCnOnly(Boolean(route.filters?.cnOnly));
      setAiFilter(route.filters?.aiFilter || 'all');
      setPriceMin(route.filters?.priceMin ? String(route.filters.priceMin) : '');
      setPriceMax(route.filters?.priceMax ? String(route.filters.priceMax) : '');
    } else {
      setScope(FLOOR_TO_DEFAULT_SCOPE[route.floor || 'doujin'] || 'all');
      if (route.kind === 'category' && route.filters) {
        setOrder(route.filters.order || 'trend');
      }
    }
    if (route.kind === 'work') {
      setActiveImage(route.work.coverUrl);
      setRevealedSpoilers(new Set());
      setRecentWorks(saveRecentWork(route.work));
    }
    if (route.kind === 'circle') {
      setCircleOrder('release_d');
      setCircleLang('all');
      setCirclePage(1);
    }
  }, [route]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (scope !== (FLOOR_TO_DEFAULT_SCOPE[activeFloor] || 'all')) count++;
    if (order !== 'trend') count++;
    if (perPage !== 30) count++;
    if (discountRate !== 'none' || isSale) count++;
    if (discountEndSoon) count++;
    if (priceBand) count++;
    if (workTypes.length > 0) count++;
    if (genres.length > 0) count++;
    if (workCategories.length > 0) count++;
    if (ageCategories.length > 0) count++;
    if (selectedOptions.length > 0) count++;
    if (selectedLanguages.length > 0) count++;
    if (releaseTerm) count++;
    if (salesStatus) count++;
    if (cnOnly) count++;
    if (aiFilter === 'only_ai') count++;
    if (priceMin.trim()) count++;
    if (priceMax.trim()) count++;
    return count;
  }, [
    activeFloor,
    scope,
    order,
    perPage,
    isSale,
    discountRate,
    discountEndSoon,
    priceBand,
    workTypes,
    genres,
    workCategories,
    ageCategories,
    selectedOptions,
    selectedLanguages,
    excludeAi,
    excludePartialAi,
    releaseTerm,
    salesStatus,
    cnOnly,
    aiFilter,
    priceMin,
    priceMax
  ]);

  useEffect(() => {
    let cancelled = false;
    if (route.kind === 'work') {
      setLoading(false);
      setError('');
      return;
    }

    setPage(1);
    setHasMore(true);

    const isForcedReload = reloadToken !== lastReloadTokenRef.current;
    if (isForcedReload) {
      lastReloadTokenRef.current = reloadToken;
    }

    const cacheKey = JSON.stringify({
      site,
      activeFloor,
      locale,
      route,
      aiDisplayMode,
      announceMode: route.kind === 'category' && route.mode === 'announce' ? announceMode : undefined,
      announcePageUrl: route.kind === 'category' && route.mode === 'announce' ? announcePageUrl : undefined,
      calendarDate: route.kind === 'category' && route.mode === 'calendar' ? calendarDate : undefined,
      calendarCategory: route.kind === 'category' && route.mode === 'calendar' ? calendarCategory : undefined
    });

    const CACHE_TTL_MS = 5 * 60 * 1000;
    const cacheableKind =
      route.kind === 'top' || route.kind === 'category';

    if (cacheableKind && !isForcedReload) {
      const cached = storeRouteCacheRef.current.get(cacheKey);
      if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
        setError('');
        setLoading(false);
        if (route.kind === 'top') {
          setHomeData(cached.payload);
        } else if (route.kind === 'category') {
          if (route.mode === 'announce' || route.mode === 'announce_ranking') {
            setAnnounceData(cached.payload);
          } else if (route.mode === 'calendar') {
            setCalendarData(cached.payload);
          } else {
            setListItems(cached.payload.items);
            setCategoryRanking(cached.payload.rankItems);
            setHasMore(cached.payload.items.length >= 20);
          }
        }
        return;
      }
    }

    const saveCache = (payload: any) => {
      const map = storeRouteCacheRef.current;
      if (map.size >= 40) {
        const oldestKey = map.keys().next().value;
        if (oldestKey) map.delete(oldestKey);
      }
      map.set(cacheKey, { ts: Date.now(), payload });
    };

    (async () => {
      setLoading(true);
      setError('');
      try {
        if (route.kind === 'top') {
          const data = await window.dlsiteApi.fetchStoreHome(site, activeFloor);
          if (!cancelled) {
            setHomeData(data);
            saveCache(data);
          }
        } else if (route.kind === 'category') {
          if (route.mode === 'announce' || route.mode === 'announce_ranking') {
            const data = await window.dlsiteApi.fetchStoreAnnounce(
              site,
              route.mode === 'announce_ranking' ? 'day' : announceMode,
              route.mode === 'announce_ranking' ? undefined : announcePageUrl || undefined
            );
            if (!cancelled) {
              setAnnounceData(data);
              saveCache(data);
            }
          } else if (route.mode === 'calendar') {
            const data = await window.dlsiteApi.fetchStoreReleaseCalendar(
              site,
              calendarDate,
              calendarCategory
            );
            if (!cancelled) {
              setCalendarData(data);
              saveCache(data);
            }
          } else {
            const isRankableCategory =
              activeFloor === 'doujin' &&
              (route.mode === 'game' ||
                route.mode === 'video' ||
                route.mode === 'voice' ||
                route.mode === 'comic' ||
                route.mode === 'cg');
            const applyGlobalExcludeAi = activeFloor !== 'ai';
            const [items, rankItems] = await Promise.all([
              window.dlsiteApi.fetchStoreFeed(site, route.mode, undefined, {
                ...route.filters,
                floor: activeFloor,
                excludeAi: applyGlobalExcludeAi && aiDisplayMode !== 'all',
                excludePartialAi: applyGlobalExcludeAi && aiDisplayMode === 'exclude_partial_ai',
                aiFilter: applyGlobalExcludeAi && aiDisplayMode !== 'all' ? 'exclude_ai' : 'all',
                page: 1
              }),
              isRankableCategory
                ? window.dlsiteApi
                    .fetchStoreCategoryRanking(
                      site,
                      route.mode as 'game' | 'video' | 'voice' | 'comic' | 'cg',
                      20
                    )
                    .catch(() => [] as StoreWorkItem[])
                : Promise.resolve([] as StoreWorkItem[])
            ]);
            if (!cancelled) {
              setListItems(items);
              setCategoryRanking(rankItems);
              setHasMore(items.length >= 20);
              saveCache({ items, rankItems });
            }
          }
        } else if (route.kind === 'search') {
          const applyGlobalExcludeAi = activeFloor !== 'ai';
          const items = await window.dlsiteApi.fetchStoreFeed(site, 'search', route.query, {
            ...route.filters,
            floor: activeFloor,
            excludeAi: applyGlobalExcludeAi && aiDisplayMode !== 'all',
            excludePartialAi: applyGlobalExcludeAi && aiDisplayMode === 'exclude_partial_ai',
            aiFilter: applyGlobalExcludeAi && aiDisplayMode !== 'all' ? 'exclude_ai' : 'all',
            page: 1
          });
          if (!cancelled) {
            setListItems(items);
            setHasMore(items.length >= 20);
          }
        } else if (route.kind === 'campaign') {
          const data = await window.dlsiteApi.fetchStoreCampaign(
            site,
            route.campaignUrl,
            1,
            campaignOrder,
            {
              workTypes: campWorkTypes.length > 0 ? campWorkTypes : undefined,
              genres: campGenres.length > 0 ? campGenres : undefined,
              keyword: campAppliedKeyword || undefined,
              minDiscount: campMinDiscount || undefined,
              cnOnly: campCnOnly || undefined
            }
          );
          if (!cancelled) {
            setCampaignData({
              ...data,
              campaign: {
                ...(route.campaign || {}),
                ...data.campaign
              }
            });
            setCampaignPage(1);
            if (typeof data.totalCount === 'number') {
              const countKey =
                campWorkTypes.length === 0
                  ? 'all'
                  : campWorkTypes.length === 1
                    ? campWorkTypes[0]
                    : '';
              if (countKey) {
              setCampServerTypeCounts((prev) => ({
                ...(prev || {}),
                [countKey]: data.totalCount!
              }));
              }
            }
          }
        } else if (route.kind === 'circle') {
          const profile = await window.dlsiteApi.fetchCircleProfile(
            site,
            route.makerId,
            circleOrder,
            1,
            circleLang
          );
          if (!cancelled) {
            setCircleProfile(profile);
            setCirclePage(1);
            setCircleHasMore(profile.works.length >= 24);
          }
        } else if (route.kind === 'series') {
          setSeriesTab('all');
          setSeriesSort('default');
          const profile = await window.dlsiteApi.fetchSeriesProfile(
            site,
            route.seriesId,
            route.seriesName,
            1
          );
          if (!cancelled) {
            setSeriesProfile(profile);
            setSeriesPage(1);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '加载商店数据失败');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    site,
    route,
    locale,
    reloadToken,
    circleOrder,
    circleLang,
    campaignOrder,
    aiDisplayMode,
    announceMode,
    announcePageUrl,
    calendarDate,
    calendarCategory,
    campWorkTypes,
    campGenres,
    campAppliedKeyword,
    campMinDiscount,
    campCnOnly
  ]);

  const handleLoadMoreCampaign = async () => {
    if (route.kind !== 'campaign' || !campaignData || campaignLoadingMore || !campaignData.hasMore) {
      return;
    }
    const nextPage = campaignPage + 1;
    setCampaignLoadingMore(true);
    try {
      const more = await window.dlsiteApi.fetchStoreCampaign(
        site,
        route.campaignUrl,
        nextPage,
        campaignOrder,
        {
          workTypes: campWorkTypes.length > 0 ? campWorkTypes : undefined,
          genres: campGenres.length > 0 ? campGenres : undefined,
          keyword: campAppliedKeyword || undefined,
          minDiscount: campMinDiscount || undefined,
          cnOnly: campCnOnly || undefined
        }
      );
      setCampaignData((prev) => {
        if (!prev) return more;
        const existing = new Set(prev.works.map((w) => w.workId));
        const merged = [...prev.works, ...more.works.filter((w) => !existing.has(w.workId))];
        return {
          ...prev,
          works: merged,
          hasMore: more.hasMore && more.works.length > 0,
          totalCount: more.totalCount ?? prev.totalCount
        };
      });
      setCampaignPage(nextPage);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '加载更多活动作品失败');
    } finally {
      setCampaignLoadingMore(false);
    }
  };

  const activeSubKey = useMemo(() => {
    if (route.kind === 'top') return 'top';
    if (route.kind === 'category') return route.mode;
    return '';
  }, [route]);

  const toggleWorkTypeGroup = (codes: string[]) => {
    setWorkTypes((prev) => {
      const allSelected = codes.every((c) => prev.includes(c));
      if (allSelected) {
        return prev.filter((c) => !codes.includes(c));
      }
      const next = new Set(prev);
      for (const c of codes) next.add(c);
      return Array.from(next);
    });
  };

  const toggleWorkType = (code: string) => {
    setWorkTypes((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  };

  const toggleGenre = (tag: string) => {
    const clean = tag.trim();
    if (!clean) return;
    setGenres((prev) =>
      prev.includes(clean) ? prev.filter((item) => item !== clean) : [...prev, clean]
    );
  };

  const toggleWorkCategory = (cat: StoreWorkCategory) => {
    setWorkCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const toggleAgeCategory = (age: StoreAgeCategory) => {
    setAgeCategories((prev) =>
      prev.includes(age) ? prev.filter((item) => item !== age) : [...prev, age]
    );
  };

  const toggleOptionCode = (code: string) => {
    setSelectedOptions((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  };

  const toggleLanguageCode = (code: string) => {
    setSelectedLanguages((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  };

  useEffect(() => {
    if (!filterPanelOpen && !genrePickerOpen && !campGenreModalOpen) return;
    if (genreGroups.length > 0 || genreLoading) return;
    let cancelled = false;
    setGenreLoading(true);
    window.dlsiteApi
      .fetchGenreList(site)
      .then((groups) => {
        if (!cancelled) setGenreGroups(groups);
      })
      .catch(() => {
        // Keep empty on error
      })
      .finally(() => {
        if (!cancelled) setGenreLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filterPanelOpen, genrePickerOpen, campGenreModalOpen, site, locale]);

  useEffect(() => {
    setGenreGroups([]);
  }, [site, locale]);

  const genreNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const grp of genreGroups) {
      for (const item of grp.items) {
        map.set(item.id, item.name);
      }
    }
    return map;
  }, [genreGroups]);

  const filteredGenreGroups = useMemo(() => {
    const q = genreSearch.trim().toLowerCase();
    if (!q) return genreGroups;
    return genreGroups
      .map((grp) => ({
        title: grp.title,
        items: grp.items.filter(
          (item) => item.name.toLowerCase().includes(q) || item.id.includes(q)
        )
      }))
      .filter((grp) => grp.items.length > 0);
  }, [genreGroups, genreSearch]);

  const openGenrePickerModal = () => {
    setDraftGenres(genres);
    setGenreSearch('');
    setGenrePickerOpen(true);
  };

  const toggleDraftGenre = (id: string) => {
    setDraftGenres((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  useEffect(() => {
    if (!filterPanelOpen && !genrePickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (genrePickerOpen) {
          setGenrePickerOpen(false);
        } else {
          setFilterPanelOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filterPanelOpen, genrePickerOpen]);

  const buildCurrentFilters = (): StoreSearchFilters => ({
    floor: activeFloor,
    scope,
    order,
    perPage,
    isSale: discountRate !== 'none' || discountEndSoon || isSale,
    discountRate,
    discountEndSoon,
    priceBand,
    workTypes: workTypes.length > 0 ? workTypes : undefined,
    genres: genres.length > 0 ? genres : undefined,
    workCategories: workCategories.length > 0 ? workCategories : undefined,
    ageCategories: ageCategories.length > 0 ? ageCategories : undefined,
    options: selectedOptions.length > 0 ? selectedOptions : undefined,
    languages: selectedLanguages.length > 0 ? selectedLanguages : undefined,
    excludeAi,
    excludePartialAi,
    releaseTerm: releaseTerm || undefined,
    salesStatus: salesStatus || undefined,
    cnOnly,
    aiFilter: excludeAi ? 'exclude_ai' : aiFilter,
    priceMin: !priceBand && priceMin.trim() ? Number(priceMin) : undefined,
    priceMax: !priceBand && priceMax.trim() ? Number(priceMax) : undefined
  });

  const handleSearchSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    setFilterPanelOpen(false);
    const q = searchInput.trim();
    const targetFloor = SCOPE_TO_FLOOR[scope] || activeFloor;
    const filters = buildCurrentFilters();
    onNavigate({ kind: 'search', floor: targetFloor, query: q, filters });
  };

  const handleResetFilters = () => {
    setScope(FLOOR_TO_DEFAULT_SCOPE[activeFloor] || 'all');
    setOrder('trend');
    setPerPage(30);
    setIsSale(false);
    setDiscountRate('none');
    setDiscountEndSoon(false);
    setPriceBand('');
    setWorkTypes([]);
    setGenres([]);
    setDraftGenres([]);
    setGenreSearch('');
    setWorkCategories([]);
    setAgeCategories([]);
    setSelectedOptions([]);
    setSelectedLanguages([]);
    setExcludeAi(false);
    setExcludePartialAi(false);
    setReleaseTerm('');
    setSalesStatus('');
    setCnOnly(false);
    setAiFilter('all');
    setPriceMin('');
    setPriceMax('');
  };

  const cycleGlobalAiMode = () => {
    setAiDisplayMode((prev) => {
      const next =
        prev === 'all' ? 'exclude_ai' : prev === 'exclude_ai' ? 'exclude_partial_ai' : 'all';
      try {
        localStorage.setItem('dlsite_global_ai_mode', next);
      } catch {
        // Ignore
      }
      const label =
        next === 'all'
          ? '全部作品'
          : next === 'exclude_ai'
            ? '部分 AI'
            : '无 AI';
      onNotify?.(`AI：${label}`);
      return next;
    });
  };

  useEffect(() => {
    if (!localeMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (localeMenuRef.current && !localeMenuRef.current.contains(e.target as Node)) {
        setLocaleMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [localeMenuOpen]);

  const navigateWithFilters = (overrides: Partial<StoreSearchFilters>, nextQuery?: string) => {
    const q = (nextQuery !== undefined ? nextQuery : searchInput).trim();
    const base = buildCurrentFilters();
    const merged: StoreSearchFilters = { ...base, ...overrides };
    const hasFilter =
      merged.scope !== 'all' ||
      merged.order !== 'trend' ||
      (merged.perPage && merged.perPage !== 30) ||
      merged.isSale ||
      (merged.discountRate && merged.discountRate !== 'none') ||
      merged.discountEndSoon ||
      Boolean(merged.priceBand) ||
      Boolean(merged.workTypes && merged.workTypes.length > 0) ||
      Boolean(merged.genres && merged.genres.length > 0) ||
      Boolean(merged.workCategories && merged.workCategories.length > 0) ||
      Boolean(merged.ageCategories && merged.ageCategories.length > 0) ||
      Boolean(merged.options && merged.options.length > 0) ||
      Boolean(merged.languages && merged.languages.length > 0) ||
      merged.excludeAi ||
      merged.excludePartialAi ||
      Boolean(merged.releaseTerm) ||
      Boolean(merged.salesStatus) ||
      merged.cnOnly ||
      (merged.aiFilter && merged.aiFilter !== 'all') ||
      Boolean(merged.priceMin) ||
      Boolean(merged.priceMax);

    if (!q && !hasFilter) {
      onNavigate({ kind: 'top', floor: activeFloor });
      return;
    }
    onNavigate({ kind: 'search', floor: activeFloor, query: q, filters: merged });
  };

  const activeFilterChips = useMemo(() => {
    const chips: { key: string; label: string; onRemove: () => void }[] = [];
    if (route.kind === 'search' && route.query.trim()) {
      chips.push({
        key: 'q',
        label: `关键词: ${route.query.trim()}`,
        onRemove: () => {
          setSearchInput('');
          navigateWithFilters({}, '');
        }
      });
    }
    const defaultScope = FLOOR_TO_DEFAULT_SCOPE[activeFloor] || 'all';
    if (scope !== defaultScope) {
      const s = scopeOptions.find((o) => o.value === scope);
      chips.push({
        key: 'scope',
        label: `范围: ${s?.label || scope}`,
        onRemove: () => {
          setScope(defaultScope);
          navigateWithFilters({ scope: defaultScope });
        }
      });
    }
    workTypes.forEach((code) => {
      chips.push({
        key: `wt:${code}`,
        label: `形式: ${code}`,
        onRemove: () => {
          const next = workTypes.filter((w) => w !== code);
          setWorkTypes(next);
          navigateWithFilters({ workTypes: next.length > 0 ? next : undefined });
        }
      });
    });
    genres.forEach((g) => {
      chips.push({
        key: `g:${g}`,
        label: genreNameMap.get(g) || g,
        onRemove: () => {
          const next = genres.filter((x) => x !== g);
          setGenres(next);
          navigateWithFilters({ genres: next.length > 0 ? next : undefined });
        }
      });
    });
    if (discountRate !== 'none') {
      const d = DISCOUNT_OPTIONS.find((o) => o.value === discountRate);
      chips.push({
        key: 'disc',
        label: d?.label || discountRate,
        onRemove: () => {
          setDiscountRate('none');
          setIsSale(false);
          navigateWithFilters({ discountRate: 'none', isSale: discountEndSoon });
        }
      });
    } else if (isSale) {
      chips.push({
        key: 'sale',
        label: '正在打折',
        onRemove: () => {
          setIsSale(false);
          navigateWithFilters({ isSale: false });
        }
      });
    }
    if (discountEndSoon) {
      chips.push({
        key: 'endsoon',
        label: '24h内折扣结束',
        onRemove: () => {
          setDiscountEndSoon(false);
          navigateWithFilters({ discountEndSoon: false, isSale: discountRate !== 'none' });
        }
      });
    }
    if (priceBand) {
      const p = PRICE_BAND_OPTIONS.find((o) => o.value === priceBand);
      chips.push({
        key: 'pb',
        label: `价格: ${p?.label || priceBand}`,
        onRemove: () => {
          setPriceBand('');
          navigateWithFilters({ priceBand: '' });
        }
      });
    } else if (priceMin.trim() || priceMax.trim()) {
      chips.push({
        key: 'pr',
        label: `价格: ${priceMin || '0'}~${priceMax || '∞'}日元`,
        onRemove: () => {
          setPriceMin('');
          setPriceMax('');
          navigateWithFilters({ priceMin: undefined, priceMax: undefined });
        }
      });
    }
    workCategories.forEach((wc) => {
      const found = WORK_CATEGORY_OPTIONS.find((o) => o.value === wc);
      chips.push({
        key: `wc:${wc}`,
        label: found?.label || wc,
        onRemove: () => {
          const next = workCategories.filter((x) => x !== wc);
          setWorkCategories(next);
          navigateWithFilters({ workCategories: next.length > 0 ? next : undefined });
        }
      });
    });
    ageCategories.forEach((ac) => {
      const found = AGE_CATEGORY_OPTIONS.find((o) => o.value === ac);
      chips.push({
        key: `ac:${ac}`,
        label: found?.label || ac,
        onRemove: () => {
          const next = ageCategories.filter((x) => x !== ac);
          setAgeCategories(next);
          navigateWithFilters({ ageCategories: next.length > 0 ? next : undefined });
        }
      });
    });
    if (releaseTerm) {
      const r = RELEASE_TERM_OPTIONS.find((o) => o.value === releaseTerm);
      chips.push({
        key: 'rel',
        label: `发售: ${r?.label || releaseTerm}`,
        onRemove: () => {
          setReleaseTerm('');
          navigateWithFilters({ releaseTerm: undefined });
        }
      });
    }
    if (salesStatus) {
      const s = SALES_STATUS_OPTIONS.find((o) => o.value === salesStatus);
      chips.push({
        key: 'st',
        label: `状态: ${s?.label || salesStatus}`,
        onRemove: () => {
          setSalesStatus('');
          navigateWithFilters({ salesStatus: undefined });
        }
      });
    }
    selectedOptions.forEach((opt) => {
      const found = OPTION_PICKER_ITEMS.find((o) => o.code === opt);
      chips.push({
        key: `opt:${opt}`,
        label: found?.name || opt,
        onRemove: () => {
          const next = selectedOptions.filter((x) => x !== opt);
          setSelectedOptions(next);
          navigateWithFilters({ options: next.length > 0 ? next : undefined });
        }
      });
    });
    selectedLanguages.forEach((lang) => {
      const found = LANGUAGE_OPTIONS.find((o) => o.code === lang);
      chips.push({
        key: `lang:${lang}`,
        label: found?.label || lang,
        onRemove: () => {
          const next = selectedLanguages.filter((x) => x !== lang);
          setSelectedLanguages(next);
          navigateWithFilters({ languages: next.length > 0 ? next : undefined });
        }
      });
    });
    if (cnOnly) {
      chips.push({
        key: 'cn',
        label: '仅看中文',
        onRemove: () => {
          setCnOnly(false);
          navigateWithFilters({ cnOnly: false });
        }
      });
    }
    return chips;
  }, [
    route,
    searchInput,
    scope,
    workTypes,
    genres,
    genreNameMap,
    discountRate,
    isSale,
    discountEndSoon,
    priceBand,
    priceMin,
    priceMax,
    workCategories,
    ageCategories,
    excludeAi,
    excludePartialAi,
    aiFilter,
    releaseTerm,
    salesStatus,
    selectedOptions,
    selectedLanguages,
    cnOnly
  ]);

  const handleLoadMore = async () => {
    if (
      loadingMore ||
      route.kind === 'top' ||
      route.kind === 'work' ||
      route.kind === 'circle' ||
      route.kind === 'series' ||
      route.kind === 'campaign'
    ) {
      return;
    }
    const nextPage = page + 1;
    setLoadingMore(true);
    try {
      const applyGlobalExcludeAi = activeFloor !== 'ai';
      const more =
        route.kind === 'category'
          ? await window.dlsiteApi.fetchStoreFeed(site, route.mode, undefined, {
              ...route.filters,
              floor: activeFloor,
              excludeAi: applyGlobalExcludeAi && aiDisplayMode !== 'all',
              excludePartialAi: applyGlobalExcludeAi && aiDisplayMode === 'exclude_partial_ai',
              aiFilter: applyGlobalExcludeAi && aiDisplayMode !== 'all' ? 'exclude_ai' : 'all',
              page: nextPage
            })
          : await window.dlsiteApi.fetchStoreFeed(site, 'search', route.query, {
              ...route.filters,
              floor: activeFloor,
              excludeAi: applyGlobalExcludeAi && aiDisplayMode !== 'all',
              excludePartialAi: applyGlobalExcludeAi && aiDisplayMode === 'exclude_partial_ai',
              aiFilter: applyGlobalExcludeAi && aiDisplayMode !== 'all' ? 'exclude_ai' : 'all',
              page: nextPage
            });

      setListItems((prev) => {
        const seen = new Set(prev.map((i) => i.workId));
        const deduped = more.filter((m) => !seen.has(m.workId));
        if (deduped.length === 0) setHasMore(false);
        return [...prev, ...deduped];
      });
      setPage(nextPage);
      if (more.length < 15) setHasMore(false);
    } finally {
      setLoadingMore(false);
    }
  };

  const handleAdd = async (workId: string) => {
    setAddingId(workId);
    try {
      await onAddWorkToLibrary(workId);
    } finally {
      setAddingId('');
    }
  };

  const handleToggleCart = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    const id = workId.toUpperCase();
    const key = `cart:${id}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    const alreadyInCart = cartedIds.has(id);
    try {
      const res = alreadyInCart
        ? await window.dlsiteApi.removeFromCart(id, site)
        : await window.dlsiteApi.addToCart(id, site);
      if (res.ok) {
        setCartedIds((prev) => {
          const next = new Set(prev);
          if (alreadyInCart) next.delete(id);
          else next.add(id);
          return next;
        });
        onCartMutated?.();
      }
      onNotify?.(res.message);
    } finally {
      setBusyActionKey('');
    }
  };

  const handleToggleWishlist = async (e: React.MouseEvent, workId: string) => {
    e.stopPropagation();
    const id = workId.toUpperCase();
    const key = `wish:${id}`;
    if (busyActionKey === key) return;
    setBusyActionKey(key);
    const alreadyWished = wishedIds.has(id);
    try {
      const res = alreadyWished
        ? await window.dlsiteApi.removeFromWishlist(id, site)
        : await window.dlsiteApi.addToWishlist(id, site);
      if (res.ok) {
        setWishedIds((prev) => {
          const next = new Set(prev);
          if (alreadyWished) next.delete(id);
          else next.add(id);
          return next;
        });
        onWishlistMutated?.();
      }
      onNotify?.(res.message);
    } finally {
      setBusyActionKey('');
    }
  };

  const handleLoadMoreCircle = async () => {
    if (circleLoadingMore || route.kind !== 'circle' || !circleProfile) return;
    const nextPage = circlePage + 1;
    setCircleLoadingMore(true);
    try {
      const more = await window.dlsiteApi.fetchCircleProfile(
        site,
        route.makerId,
        circleOrder,
        nextPage,
        circleLang
      );
      setCircleProfile((prev) => {
        if (!prev) return more;
        const seen = new Set(prev.works.map((w) => w.workId));
        const deduped = more.works.filter((w) => !seen.has(w.workId));
        if (deduped.length === 0) setCircleHasMore(false);
        return { ...prev, works: [...prev.works, ...deduped] };
      });
      setCirclePage(nextPage);
      if (more.works.length < 20) setCircleHasMore(false);
    } finally {
      setCircleLoadingMore(false);
    }
  };

  const handleFollowCircle = async (makerId: string) => {
    if (followingCircle) return;
    setFollowingCircle(true);
    try {
      const res = await window.dlsiteApi.followCircle(site, makerId);
      if (res.ok) {
        setFollowedCircles((prev) => new Set(prev).add(makerId));
      }
      onNotify?.(res.message);
    } finally {
      setFollowingCircle(false);
    }
  };

  const openCirclePage = (makerId: string | undefined, circleName: string) => {
    if (makerId) {
      onNavigate({ kind: 'circle', floor: activeFloor, makerId, circleName });
    } else if (circleName) {
      onNavigate({ kind: 'search', floor: activeFloor, query: circleName });
    }
  };

  const handleHomeMoreAction = (action?: StoreHomeMoreAction) => {
    if (!action) return;
    if (action.kind === 'campaign') {
      onNavigate({
        kind: 'campaign',
        floor: action.floor || activeFloor,
        campaignUrl: action.campaignUrl,
        campaign: action.title
          ? { url: action.campaignUrl, bannerImageUrl: '', title: action.title }
          : undefined
      });
      return;
    }
    onNavigate({
      kind: 'category',
      floor: action.floor || activeFloor,
      mode: action.mode,
      label: action.label,
      filters: action.filters
    });
  };

  const handleOpenCampaignGroup = (group: StoreHomeCampaignGroup) => {
    const workMatch = group.url.match(/\/work\/=\/product_id\/([RVB]J\d{6,8})\.html/i);
    if (workMatch?.[1]) {
      const targetId = workMatch[1].toUpperCase();
      const found = group.items.find((it) => it.workId === targetId) || group.items[0];
      if (found) {
        onNavigate({ kind: 'work', floor: activeFloor, work: found });
        return;
      }
    }
    const circleMatch = group.url.match(/\/circle\/profile\/=\/maker_id\/([RVB]G\d{4,10})\.html/i);
    if (circleMatch?.[1]) {
      onNavigate({
        kind: 'circle',
        floor: activeFloor,
        makerId: circleMatch[1].toUpperCase(),
        circleName: group.title
      });
      return;
    }
    onNavigate({
      kind: 'campaign',
      floor: activeFloor,
      campaignUrl: group.url,
      campaign: {
        url: group.url,
        bannerImageUrl: group.items[0]?.coverUrl || '',
        title: group.title,
        subcopy: group.label,
        periodText: group.periodText
      }
    });
  };

  const renderHomeSectionIcon = (icon?: StoreHomeSection['icon'], isPink?: boolean) => {
    const color = isPink ? '#ffffff' : 'var(--floor-accent, #4baef3)';
    switch (icon) {
      case 'star':
        return <Star size={16} fill={isPink ? '#fde047' : color} color={isPink ? '#fde047' : color} />;
      case 'translate':
        return <Languages size={16} color={color} />;
      case 'crown':
        return <Crown size={16} color={isPink ? '#fde047' : '#f59e0b'} />;
      case 'tag':
        return <Tag size={16} color={isPink ? '#ffffff' : '#e54d2e'} />;
      case 'flame':
        return <Flame size={16} color={isPink ? '#ffffff' : '#f97316'} />;
      case 'book':
        return <BookOpen size={16} color={color} />;
      case 'gamepad':
        return <Gamepad2 size={16} color={color} />;
      case 'headphones':
        return <Headphones size={16} color={color} />;
      case 'wrench':
        return <Wrench size={16} color={color} />;
      case 'clock':
        return <Clock size={16} color={color} />;
      default:
        return <Sparkles size={16} color={color} />;
    }
  };

  const renderHomeSliderCard = (item: StoreWorkItem, rankIndex?: number) => {
    const upperId = item.workId.toUpperCase();
    const owned = item.isOwned || ownedWorkIds.has(item.workId);
    const inCart = cartedIds.has(upperId);
    const inWish = wishedIds.has(upperId);
    const { current, original } = formatPrice(item, locale);
    const catPill = item.categoryLabel || TYPE_BADGE[item.workType] || '';
    const isPortraitFloor = activeFloor === 'books';

    return (
      <div
        key={item.workId}
        className={`dl-hcard ${isPortraitFloor ? 'is-portrait' : ''}`}
        onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: item })}
      >
        <div className="dl-hcard-cover-wrap">
          {item.coverUrl ? (
            <img
              className="dl-hcard-cover"
              src={item.coverUrl}
              alt={item.title}
              loading="lazy"
              draggable={false}
            />
          ) : (
            <div className="dl-hcard-cover dl-card-cover-empty">{item.workId}</div>
          )}

          {/* Top-left rank badge OR official DLsite diagonal corner ribbon (Discount Red / Exclusive Yellow) */}
          {rankIndex !== undefined ? (
            <>
              <span
                className={`dl-hcard-rank ${
                  rankIndex === 0
                    ? 'rank-1'
                    : rankIndex === 1
                      ? 'rank-2'
                      : rankIndex === 2
                        ? 'rank-3'
                        : ''
                }`}
              >
                {rankIndex < 3 && <Crown size={11} />}
                <span>{rankIndex + 1}</span>
              </span>
              {item.discountRate > 0 && (
                <span className="dl-hcard-off-pill">{item.discountRate}%OFF</span>
              )}
            </>
          ) : item.discountRate > 0 ? (
            <span className="dl-hcard-ribbon is-sale">{item.discountRate}%OFF</span>
          ) : item.isExclusive ? (
            <span className="dl-hcard-ribbon is-exclusive">专卖</span>
          ) : null}

          {owned && <span className="dl-hcard-owned">已入库</span>}

          {/* Quick hover actions (wishlist & cart) */}
          <div className="dl-hcard-quick-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={`dl-hcard-qbtn ${inWish ? 'active-wish' : ''}`}
              disabled={busyActionKey === `wish:${upperId}`}
              onClick={(e) => void handleToggleWishlist(e, upperId)}
              title={inWish ? '取消收藏' : '加入收藏夹'}
            >
              <Star size={13} fill={inWish ? '#fbc600' : 'none'} />
            </button>
            <button
              type="button"
              className={`dl-hcard-qbtn ${inCart ? 'active-cart' : ''}`}
              disabled={busyActionKey === `cart:${upperId}`}
              onClick={(e) => void handleToggleCart(e, upperId)}
              title={inCart ? '移出购物车' : '加入购物车'}
            >
              {busyActionKey === `cart:${upperId}` ? (
                <Loader2 size={12} className="spin" />
              ) : inCart ? (
                <Check size={13} />
              ) : (
                <ShoppingCart size={12} />
              )}
            </button>
          </div>
        </div>

        {/* DLsite official light-gray category strip directly under cover (e.g. # 动作 / # 角色扮演) */}
        {catPill && <div className="dl-hcard-cat-strip"># {catPill}</div>}

        <div className="dl-hcard-body">
          <div className="dl-hcard-title" title={item.title}>
            {item.title}
          </div>
          {item.circleName && (
            <button
              type="button"
              className="dl-hcard-circle"
              title={`查看社团「${item.circleName}」主页`}
              onClick={(e) => {
                e.stopPropagation();
                openCirclePage(item.makerId, item.circleName);
              }}
            >
              {item.circleName}
            </button>
          )}

          <div className="dl-hcard-price-row">
            <span className="dl-hcard-price">{current}</span>
            {original && <span className="dl-hcard-orig">{original}</span>}
          </div>

          {(item.rateCount ?? 0) > 0 ? (
            <div className="dl-hcard-rating">
              {renderStars(item.rateAverage || 0)}
              <span className="dl-hcard-rate-cnt">
                ({(item.rateCount ?? 0).toLocaleString('en-US')})
              </span>
            </div>
          ) : typeof item.dlCount === 'number' && item.dlCount > 0 ? (
            <div className="dl-hcard-sales">售出数: {item.dlCount.toLocaleString('en-US')}</div>
          ) : null}
        </div>
      </div>
    );
  };

  const matchesLatestTypeFilter = (
    item: StoreWorkItem,
    filter: 'all' | 'comic' | 'cg' | 'game_video' | 'voice' | 'other'
  ): boolean => {
    if (filter === 'all') return true;
    const code = (item.dlsiteTypeCode || '').toUpperCase();
    const isComic = ['MNG', 'SCM', 'WBT', 'WPD'].includes(code) || (item.workType === 'comic' && code !== 'ICG');
    const isCg = code === 'ICG';
    const isGameVideo =
      item.workType === 'game' ||
      item.workType === 'video' ||
      ['MOV', 'ACN', 'ADV', 'RPG', 'SLN', 'DNV', 'PZL', 'QIZ', 'STG', 'TBL', 'TYP', 'ETC'].includes(code);
    const isVoice = item.workType === 'voice' || ['SOU', 'MUS', 'KSV'].includes(code);
    if (filter === 'comic') return isComic;
    if (filter === 'cg') return isCg;
    if (filter === 'game_video') return isGameVideo;
    if (filter === 'voice') return isVoice;
    return !isComic && !isCg && !isGameVideo && !isVoice;
  };

  const getLatestCategoryTone = (item: StoreWorkItem): string => {
    const code = (item.dlsiteTypeCode || '').toUpperCase();
    if (['MNG', 'SCM', 'WBT', 'WPD'].includes(code) || (item.workType === 'comic' && code !== 'ICG')) {
      return 'tone-comic';
    }
    if (code === 'ICG') return 'tone-cg';
    if (item.workType === 'voice' || ['SOU', 'MUS', 'KSV'].includes(code)) return 'tone-voice';
    if (item.workType === 'video' || code === 'MOV') return 'tone-video';
    if (
      item.workType === 'game' ||
      ['ACN', 'ADV', 'RPG', 'SLN', 'DNV', 'PZL', 'QIZ', 'STG', 'TBL', 'TYP', 'ETC'].includes(code)
    ) {
      return 'tone-game';
    }
    return 'tone-other';
  };

  const renderHomeDetailedCard = (item: StoreWorkItem, showAllAgesBadge = false) => {
    const upperId = item.workId.toUpperCase();
    const owned = item.isOwned || ownedWorkIds.has(item.workId);
    const inCart = cartedIds.has(upperId);
    const inWish = wishedIds.has(upperId);
    const { current, original } = formatPrice(item, locale);
    const catPill = item.categoryLabel || TYPE_BADGE[item.workType] || '';
    const toneClass = getLatestCategoryTone(item);
    const isPortraitFloor = activeFloor === 'books';

    return (
      <div
        key={item.workId}
        className={`dl-latest-card ${isPortraitFloor ? 'is-portrait' : ''}`}
        onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: item })}
      >
        <div className="dl-latest-card-left">
          <div className="dl-latest-thumb-wrap">
            {item.coverUrl ? (
              <img
                className="dl-latest-thumb"
                src={item.coverUrl}
                alt={item.title}
                loading="lazy"
                draggable={false}
              />
            ) : (
              <div className="dl-latest-thumb dl-card-cover-empty">{item.workId}</div>
            )}
            {owned && <span className="dl-hcard-owned">已入库</span>}
            <div className="dl-hcard-quick-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className={`dl-hcard-qbtn ${inWish ? 'active-wish' : ''}`}
                disabled={busyActionKey === `wish:${upperId}`}
                onClick={(e) => void handleToggleWishlist(e, upperId)}
                title={inWish ? '取消收藏' : '加入收藏夹'}
              >
                <Star size={13} fill={inWish ? '#fbc600' : 'none'} />
              </button>
              <button
                type="button"
                className={`dl-hcard-qbtn ${inCart ? 'active-cart' : ''}`}
                disabled={busyActionKey === `cart:${upperId}`}
                onClick={(e) => void handleToggleCart(e, upperId)}
                title={inCart ? '移出购物车' : '加入购物车'}
              >
                {busyActionKey === `cart:${upperId}` ? (
                  <Loader2 size={12} className="spin" />
                ) : inCart ? (
                  <Check size={13} />
                ) : (
                  <ShoppingCart size={12} />
                )}
              </button>
            </div>
          </div>
          {catPill && <div className={`dl-latest-cat-pill ${toneClass}`}># {catPill}</div>}
        </div>

        <div className="dl-latest-card-right">
          {item.saleEndDate && <div className="dl-latest-sale-end">{item.saleEndDate}</div>}
          {item.isExclusive && (
            <div className="dl-latest-badges">
              <span className="dl-latest-exclusive-pill">DLsite专卖</span>
            </div>
          )}
          <div className="dl-latest-title" title={item.title}>
            {item.title}
          </div>
          {item.circleName && (
            <div className="dl-latest-maker-row">
              <button
                type="button"
                className="dl-latest-circle"
                onClick={(e) => {
                  e.stopPropagation();
                  openCirclePage(item.makerId, item.circleName);
                }}
              >
                {item.circleName}
              </button>
              {item.authorNote && item.authorNote !== item.circleName && (
                <span className="dl-latest-author"> / {item.authorNote}</span>
              )}
            </div>
          )}

          <div className="dl-latest-price-row">
            <span className="dl-latest-price">{current}</span>
            {original && <span className="dl-latest-orig">{original}</span>}
            {item.discountRate > 0 && (
              <span className="dl-latest-off-badge">{item.discountRate}%OFF</span>
            )}
          </div>

          {item.summary && <p className="dl-latest-summary">{item.summary}</p>}

          {showAllAgesBadge && item.ageRating === 'all' && (
            <div className="dl-latest-age-row">
              <span className="dl-latest-allages-pill">全年龄</span>
            </div>
          )}

          {item.tags.length > 0 && (
            <div className="dl-latest-tags" onClick={(e) => e.stopPropagation()}>
              {item.tags.slice(0, 9).map((tg) => (
                <button
                  key={tg}
                  type="button"
                  className="dl-latest-tag"
                  onClick={() =>
                    onNavigate({
                      kind: 'search',
                      floor: activeFloor,
                      query: '',
                      filters: { floor: activeFloor, genres: [tg], order: 'trend' }
                    })
                  }
                >
                  # {tg}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderCard = (item: StoreWorkItem, rankIndex?: number) => {
    const upperId = item.workId.toUpperCase();
    const owned = item.isOwned || ownedWorkIds.has(item.workId);
    const inCart = cartedIds.has(upperId);
    const inWish = wishedIds.has(upperId);
    const { current, original } = formatPrice(item, locale);
    const hasStats = (item.rateCount ?? 0) > 0 || (item.reviewCount ?? 0) > 0;

    return (
      <div
        key={item.workId}
        className="dl-card"
        onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: item })}
      >
        <div className="dl-card-cover-wrap">
          {item.coverUrl ? (
            <img className="dl-card-cover" src={item.coverUrl} alt={item.title} loading="lazy" />
          ) : (
            <div className="dl-card-cover dl-card-cover-empty">{item.workId}</div>
          )}
          {rankIndex !== undefined && (
            <span className={`dl-rank-badge ${rankIndex < 3 ? `top-${rankIndex + 1}` : ''}`}>
              #{rankIndex + 1}
            </span>
          )}
          {owned && <span className="dl-owned-badge">已入库</span>}
        </div>

        <div className="dl-card-body">
          <div className="dl-card-title" title={item.title}>
            {item.title}
          </div>
          <div
            className="dl-card-circle dl-card-circle-link"
            title={item.circleName ? `查看社团「${item.circleName}」主页` : item.workId}
            onClick={(e) => {
              if (!item.circleName) return;
              e.stopPropagation();
              openCirclePage(item.makerId, item.circleName);
            }}
          >
            {item.circleName || item.workId}
          </div>

          <div className="dl-card-price-row">
            <span className="dl-card-price-red">{current}</span>
            {original && <span className="dl-card-old-price">{original}</span>}
          </div>

          {typeof item.dlCount === 'number' && item.dlCount > 0 && (
            <div className="dl-card-sales">售出数: {item.dlCount.toLocaleString('en-US')}</div>
          )}

          {hasStats && (
            <div className="dl-card-rating-row">
              {renderStars(item.rateAverage || 0)}
              <span className="dl-card-rate-num">({item.rateCount ?? 0})</span>
              {(item.reviewCount ?? 0) > 0 && (
                <span className="dl-card-review-num">
                  <MessageSquareText size={12} /> ({item.reviewCount})
                </span>
              )}
            </div>
          )}

          {item.discountRate > 0 && (
            <div className="dl-card-discount-bar">{item.discountRate}%OFF</div>
          )}
        </div>

        {/* Hover footer: Add to Cart + Wishlist Star */}
        <div className="dl-card-hover-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`dl-hover-cart-btn ${inCart ? 'done' : ''}`}
            disabled={busyActionKey === `cart:${upperId}`}
            onClick={(e) => void handleToggleCart(e, upperId)}
            title={inCart ? '点击移出购物车' : '加入购物车'}
          >
            {busyActionKey === `cart:${upperId}` ? (
              <Loader2 size={13} className="spin" />
            ) : inCart ? (
              <Check size={13} />
            ) : (
              <ShoppingCart size={13} />
            )}
            <span>{inCart ? '已加入购物车' : '加入购物车'}</span>
          </button>
          <button
            type="button"
            className={`dl-hover-wish-btn ${inWish ? 'done' : ''}`}
            disabled={busyActionKey === `wish:${upperId}`}
            onClick={(e) => void handleToggleWishlist(e, upperId)}
            title={inWish ? '点击取消收藏' : '加入收藏夹'}
          >
            <Star size={15} fill={inWish ? '#fbc600' : 'none'} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="dl-store-shell"
      style={
        {
          '--floor-accent': activeFloorTab.color,
          '--floor-accent-soft': activeFloorTab.soft
        } as React.CSSProperties
      }
    >
      {/* DLsite-style Search Bar + Dual-Tab Top Bar */}
      <div className="dl-store-topbar">
        {/* Search Row: centered search box + "指定条件", 3 circular icon buttons on far right */}
        <div className="dl-store-search-row">
          <div className="dl-search-left-spacer" aria-hidden="true" />
          <div className="dl-search-center-group">
            <form className="dl-store-search-box" onSubmit={handleSearchSubmit}>
              <select
                className="dl-scope-select"
                value={scope}
                onChange={(e) => setScope(e.target.value as StoreSearchScope)}
                title="搜索范围"
              >
                {scopeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <input
                className="dl-store-search-input"
                placeholder="关键词搜索 分类（可输入中文）、作品名、社团名等"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <button type="submit" className="dl-store-search-btn" title="搜索">
                <Search size={15} />
              </button>
            </form>

            <button
              type="button"
              className={`dl-filter-toggle-btn ${filterPanelOpen || activeFilterCount > 0 ? 'active' : ''}`}
              onClick={() => setFilterPanelOpen((v) => !v)}
            >
              <SlidersHorizontal size={13} />
              <span>指定条件</span>
              {activeFilterCount > 0 && <span className="dl-filter-count">{activeFilterCount}</span>}
            </button>
          </div>

          {/* Right-side Circular Icon Buttons: Hide Owned / Locale / AI / R18 */}
          <div className="dl-search-right-controls">
            <button
              type="button"
              className={`dl-icon-circle-btn ${hideOwned ? 'active-blue' : ''}`}
              onClick={toggleHideOwned}
              title={
                hideOwned
                  ? '已购买作品：已隐藏（点击显示全部作品）'
                  : '已购买作品：显示中（点击隐藏已购买作品）'
              }
              aria-label="切换显示或隐藏已购买作品"
            >
              {hideOwned ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>

            <div className="dl-locale-circle-wrap" ref={localeMenuRef}>
              <button
                type="button"
                className={`dl-icon-circle-btn ${localeMenuOpen ? 'active-blue' : ''}`}
                onClick={() => setLocaleMenuOpen((v) => !v)}
                title={`语言与地区：${LOCALE_LABELS[locale]}`}
                aria-label="切换显示语言与地区"
              >
                <Globe size={15} />
              </button>
              {localeMenuOpen && (
                <div className="dl-locale-popover">
                  {(Object.keys(LOCALE_LABELS) as AppLocale[]).map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      className={`dl-locale-option ${locale === loc ? 'active' : ''}`}
                      onClick={() => {
                        onChangeLocale?.(loc);
                        setLocaleMenuOpen(false);
                      }}
                    >
                      <span>{LOCALE_LABELS[loc]}</span>
                      {locale === loc && <Check size={13} />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              className={`dl-icon-circle-btn dl-icon-ai-btn ${
                aiDisplayMode === 'exclude_ai'
                  ? 'active-ai-no'
                  : aiDisplayMode === 'exclude_partial_ai'
                    ? 'active-ai-nopart'
                    : ''
              }`}
              onClick={cycleGlobalAiMode}
              title={
                aiDisplayMode === 'all'
                  ? 'AI：全部作品'
                  : aiDisplayMode === 'exclude_ai'
                    ? 'AI：部分 AI'
                    : 'AI：无 AI'
              }
              aria-label="全局切换 AI 作品显示模式"
            >
              {aiDisplayMode === 'exclude_ai' ? (
                <svg
                  className="dl-ai-split-svg"
                  viewBox="0 0 32 32"
                  width="32"
                  height="32"
                  aria-hidden="true"
                >
                  <defs>
                    <clipPath id="dl-ai-tl">
                      <polygon points="0,0 32,0 0,32" />
                    </clipPath>
                    <clipPath id="dl-ai-br">
                      <polygon points="32,0 32,32 0,32" />
                    </clipPath>
                  </defs>
                  <circle cx="16" cy="16" r="15" fill="#ffffff" />
                  <circle cx="16" cy="16" r="15" fill="#f47272" clipPath="url(#dl-ai-tl)" />
                  <text
                    x="16"
                    y="20.5"
                    textAnchor="middle"
                    fontSize="12.5"
                    fontWeight="800"
                    fontFamily="system-ui, -apple-system, sans-serif"
                    fill="#ffffff"
                    clipPath="url(#dl-ai-tl)"
                  >
                    AI
                  </text>
                  <text
                    x="16"
                    y="20.5"
                    textAnchor="middle"
                    fontSize="12.5"
                    fontWeight="800"
                    fontFamily="system-ui, -apple-system, sans-serif"
                    fill="#e05a5a"
                    clipPath="url(#dl-ai-br)"
                  >
                    AI
                  </text>
                  <line x1="5" y1="27" x2="27" y2="5" stroke="#f47272" strokeWidth="1.5" />
                  <circle cx="16" cy="16" r="15" fill="none" stroke="#e86868" strokeWidth="1.2" />
                </svg>
              ) : (
                <span>AI</span>
              )}
            </button>

            <button
              type="button"
              className={`dl-icon-circle-btn dl-icon-r18-btn ${r18Enabled ? 'active-r18' : 'active-safe'}`}
              onClick={() => onToggleR18?.(!r18Enabled)}
              title={r18Enabled ? 'R18（点击切全年龄）' : '全年龄（点击切 R18）'}
              aria-label="切换 R18 或全年龄分区"
            >
              <span>{r18Enabled ? '18' : '全'}</span>
            </button>
          </div>
        </div>

        {/* DLsite /home/fs "指定条件" Modal Popup */}
        {filterPanelOpen && (
          <div className="dl-spec-overlay" onClick={() => setFilterPanelOpen(false)}>
            <div
              className="dl-spec-modal"
              role="dialog"
              aria-modal="true"
              aria-label="指定条件"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="dl-spec-header">
                <div className="dl-spec-header-title">
                  <span className="dl-spec-header-badge">▶</span>
                  <span>指定条件</span>
                </div>
                <button
                  type="button"
                  className="dl-spec-close-btn"
                  onClick={() => setFilterPanelOpen(false)}
                  title="关闭 (Esc)"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="dl-spec-body">
                <div className="dl-spec-table">
                  {/* 1. 关键词 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">关键词</div>
                    <div className="dl-spec-content">
                      <div className="dl-spec-keyword-wrap">
                        <input
                          type="text"
                          className="dl-spec-input"
                          placeholder="作品名, 社团名, 创作者名"
                          value={searchInput}
                          onChange={(e) => setSearchInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSearchSubmit(e);
                          }}
                        />
                        <button
                          type="button"
                          className="dl-spec-help-link"
                          onClick={() => setKeywordHelpOpen((v) => !v)}
                        >
                          ? 关于搜索关键词
                        </button>
                      </div>
                      {keywordHelpOpen && (
                        <div className="dl-spec-help-tip">
                          多个关键词用空格分隔（AND 检索）；支持输入中文分类、日文作品名、社团名、声优或创作者名。
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 2. 作品形式 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">作品形式</div>
                    <div className="dl-spec-content">
                      <div className="dl-spec-inline-selected">
                        <button
                          type="button"
                          className="dl-spec-add-btn"
                          onClick={() => setWorkTypePickerOpen((v) => !v)}
                        >
                          <Plus size={13} />
                          <span>选择作品形式</span>
                        </button>
                        {workTypes.map((code) => (
                          <button
                            key={code}
                            type="button"
                            className="dl-spec-selected-chip"
                            onClick={() => toggleWorkType(code)}
                            title="点击移除"
                          >
                            {code} <X size={11} />
                          </button>
                        ))}
                        {workTypes.length > 0 && (
                          <button
                            type="button"
                            className="dl-spec-clear-link"
                            onClick={() => setWorkTypes([])}
                          >
                            清空
                          </button>
                        )}
                      </div>
                      {workTypePickerOpen && (
                        <div className="dl-wt-groups">
                          {WORK_TYPE_PICKER_GROUPS.map((grp) => {
                            const codes = grp.items.map((i) => i.code);
                            const selectedInGroup = codes.filter((c) => workTypes.includes(c)).length;
                            const allChecked = selectedInGroup === codes.length && codes.length > 0;
                            const someChecked = selectedInGroup > 0 && !allChecked;
                            return (
                              <div key={grp.label} className="dl-wt-group-card">
                                <label className="dl-wt-group-header">
                                  <input
                                    type="checkbox"
                                    checked={allChecked}
                                    ref={(el) => {
                                      if (el) el.indeterminate = someChecked;
                                    }}
                                    onChange={() => toggleWorkTypeGroup(codes)}
                                  />
                                  <span>{grp.label}</span>
                                </label>
                                <div className="dl-wt-group-grid">
                                  {grp.items.map((item) => {
                                    const active = workTypes.includes(item.code);
                                    return (
                                      <label key={item.code} className="dl-wt-item">
                                        <input
                                          type="checkbox"
                                          checked={active}
                                          onChange={() => toggleWorkType(item.code)}
                                        />
                                        <span>{item.name}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 3. 分类 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">分类</div>
                    <div className="dl-spec-content">
                      <div className="dl-spec-inline-selected">
                        <button
                          type="button"
                          className="dl-spec-add-btn"
                          onClick={openGenrePickerModal}
                        >
                          <Plus size={13} />
                          <span>选择分类</span>
                        </button>
                        {genres.map((g) => (
                          <button
                            key={g}
                            type="button"
                            className="dl-spec-selected-chip"
                            onClick={() => toggleGenre(g)}
                            title="点击移除"
                          >
                            {genreNameMap.get(g) || g} <X size={11} />
                          </button>
                        ))}
                        {genres.length > 0 && (
                          <button
                            type="button"
                            className="dl-spec-clear-link"
                            onClick={() => setGenres([])}
                          >
                            清空
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 4. 折扣条件 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">折扣条件</div>
                    <div className="dl-spec-content dl-spec-stack">
                      <div className="dl-spec-radio-group">
                        {DISCOUNT_OPTIONS.map((opt) => (
                          <label key={opt.value} className="dl-spec-radio-label">
                            <input
                              type="radio"
                              name="dl-spec-discount"
                              checked={discountRate === opt.value}
                              onChange={() => {
                                setDiscountRate(opt.value);
                                setIsSale(opt.value !== 'none');
                              }}
                            />
                            <span>{opt.label}</span>
                          </label>
                        ))}
                      </div>
                      <div className="dl-spec-subdivider">
                        <label className="dl-check-label">
                          <input
                            type="checkbox"
                            checked={discountEndSoon}
                            onChange={(e) => setDiscountEndSoon(e.target.checked)}
                          />
                          <span>24小时以内打折结束</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* 5. 价格带 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">价格带</div>
                    <div className="dl-spec-content dl-spec-inline-row">
                      <select
                        className="dl-filter-select dl-spec-select"
                        value={priceBand}
                        onChange={(e) => {
                          const val = e.target.value as StorePriceBand;
                          setPriceBand(val);
                          if (val) {
                            setPriceMin('');
                            setPriceMax('');
                          }
                        }}
                      >
                        {PRICE_BAND_OPTIONS.map((opt) => (
                          <option key={opt.value || 'none'} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      {!priceBand && (
                        <div className="dl-price-range">
                          <input
                            type="number"
                            min={0}
                            placeholder="最低日元"
                            value={priceMin}
                            onChange={(e) => setPriceMin(e.target.value)}
                          />
                          <span>~</span>
                          <input
                            type="number"
                            min={0}
                            placeholder="最高日元"
                            value={priceMax}
                            onChange={(e) => setPriceMax(e.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 6. 对象作品 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">对象作品</div>
                    <div className="dl-spec-content dl-spec-check-group">
                      {WORK_CATEGORY_OPTIONS.map((opt) => (
                        <label key={opt.value} className="dl-check-label">
                          <input
                            type="checkbox"
                            checked={workCategories.includes(opt.value)}
                            onChange={() => toggleWorkCategory(opt.value)}
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* 7. 年龄指定 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">年龄指定</div>
                    <div className="dl-spec-content dl-spec-check-group">
                      {AGE_CATEGORY_OPTIONS.map((opt) => (
                        <label key={opt.value} className="dl-check-label">
                          <input
                            type="checkbox"
                            checked={ageCategories.includes(opt.value)}
                            onChange={() => toggleAgeCategory(opt.value)}
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* 8. 发售日期 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">发售日期</div>
                    <div className="dl-spec-content">
                      <select
                        className="dl-filter-select dl-spec-select"
                        value={releaseTerm}
                        onChange={(e) => setReleaseTerm(e.target.value as StoreReleaseTerm)}
                      >
                        {RELEASE_TERM_OPTIONS.map((opt) => (
                          <option key={opt.value || 'none'} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 10. 销售状态 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">销售状态</div>
                    <div className="dl-spec-content">
                      <select
                        className="dl-filter-select dl-spec-select"
                        value={salesStatus}
                        onChange={(e) => setSalesStatus(e.target.value as StoreSalesStatus)}
                      >
                        {SALES_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value || 'none'} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 11. 选项 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">选项</div>
                    <div className="dl-spec-content">
                      <div className="dl-spec-inline-selected">
                        <button
                          type="button"
                          className="dl-spec-add-btn"
                          onClick={() => setOptionPickerOpen((v) => !v)}
                        >
                          <Plus size={13} />
                          <span>选择选项</span>
                        </button>
                        {selectedOptions.map((code) => {
                          const found = OPTION_PICKER_ITEMS.find((i) => i.code === code);
                          return (
                            <button
                              key={code}
                              type="button"
                              className="dl-spec-selected-chip"
                              onClick={() => toggleOptionCode(code)}
                              title="点击移除"
                            >
                              {found?.name || code} <X size={11} />
                            </button>
                          );
                        })}
                        {selectedOptions.length > 0 && (
                          <button
                            type="button"
                            className="dl-spec-clear-link"
                            onClick={() => setSelectedOptions([])}
                          >
                            清空
                          </button>
                        )}
                      </div>
                      {optionPickerOpen && (
                        <div className="dl-spec-picker">
                          <div className="dl-spec-chip-grid">
                            {OPTION_PICKER_ITEMS.map((item) => {
                              const active = selectedOptions.includes(item.code);
                              return (
                                <button
                                  key={item.code}
                                  type="button"
                                  className={`dl-spec-chip ${active ? 'active' : ''}`}
                                  onClick={() => toggleOptionCode(item.code)}
                                >
                                  {item.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 12. 支持的语言 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">支持的语言</div>
                    <div className="dl-spec-content dl-spec-check-group">
                      {LANGUAGE_OPTIONS.map((lang) => (
                        <label key={lang.code} className="dl-check-label">
                          <input
                            type="checkbox"
                            checked={selectedLanguages.includes(lang.code)}
                            onChange={() => toggleLanguageCode(lang.code)}
                          />
                          <span>{lang.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* 13. 显示顺序 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">显示顺序</div>
                    <div className="dl-spec-content">
                      <select
                        className="dl-filter-select dl-spec-select"
                        value={order}
                        onChange={(e) => setOrder(e.target.value as StoreSortOrder)}
                      >
                        {ORDER_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 14. 显示件数 */}
                  <div className="dl-spec-row">
                    <div className="dl-spec-label">显示件数</div>
                    <div className="dl-spec-content">
                      <select
                        className="dl-filter-select dl-spec-select"
                        value={perPage}
                        onChange={(e) => setPerPage(Number(e.target.value) as 30 | 50 | 100)}
                      >
                        {PER_PAGE_OPTIONS.map((n) => (
                          <option key={n} value={n}>
                            {n}件
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="dl-spec-footer">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleResetFilters}
                >
                  重置
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleSearchSubmit()}
                >
                  以此条件搜索
                </button>
              </div>
            </div>
          </div>
        )}

        {/* DLsite-style Full Genre Picker Modal ("选择分类") */}
        {genrePickerOpen && (
          <div className="dl-genre-overlay" onClick={() => setGenrePickerOpen(false)}>
            <div
              className="dl-genre-modal"
              role="dialog"
              aria-modal="true"
              aria-label="选择分类"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="dl-genre-close-btn"
                onClick={() => setGenrePickerOpen(false)}
                title="关闭 (Esc)"
              >
                <X size={20} />
              </button>

              <div className="dl-genre-head">
                <div className="dl-genre-title">
                  选择分类
                  {draftGenres.length > 0 && (
                    <span className="dl-genre-count">已选 {draftGenres.length}</span>
                  )}
                </div>
                <div className="dl-genre-search-wrap">
                  <Search size={15} className="dl-genre-search-icon" />
                  <input
                    type="text"
                    className="dl-genre-search-input"
                    placeholder="请问您在找什么分类？"
                    value={genreSearch}
                    onChange={(e) => setGenreSearch(e.target.value)}
                    autoFocus
                  />
                  {genreSearch && (
                    <button
                      type="button"
                      className="dl-genre-search-clear"
                      onClick={() => setGenreSearch('')}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="dl-genre-body">
                {genreLoading ? (
                  <div className="dl-genre-loading">
                    <Loader2 size={20} className="spin" />
                    <span>正在从 DLsite 加载完整分类列表...</span>
                  </div>
                ) : filteredGenreGroups.length === 0 ? (
                  <div className="dl-genre-empty">
                    {genreSearch.trim()
                      ? `未找到匹配「${genreSearch.trim()}」的分类`
                      : '暂无分类数据，请稍后重试'}
                  </div>
                ) : (
                  <div className="dl-genre-groups-box">
                    {filteredGenreGroups.map((grp) => (
                      <section key={grp.title} className="dl-genre-group">
                        <h3 className="dl-genre-group-title">{grp.title}</h3>
                        <div className="dl-genre-grid">
                          {grp.items.map((item) => {
                            const checked = draftGenres.includes(item.id);
                            return (
                              <label key={item.id} className="dl-genre-item">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleDraftGenre(item.id)}
                                />
                                <span className="dl-genre-item-name">{item.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </div>

              <div className="dl-genre-footer">
                <button
                  type="button"
                  className="dl-genre-btn-reset"
                  onClick={() => setDraftGenres([])}
                >
                  重置
                </button>
                <button
                  type="button"
                  className="dl-genre-btn-apply"
                  onClick={() => {
                    setGenres(draftGenres);
                    setGenrePickerOpen(false);
                  }}
                >
                  指定
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Dual Tab Row 1: Primary Floor Tabs (R18 vs All-Ages official layout & colors) */}
        <nav className="dl-floor-bar">
          {floorTabs.map((f) => (
            <button
              key={`${site}-${f.key}`}
              className={`dl-floor-tab ${activeFloor === f.key ? 'active' : ''}`}
              style={
                {
                  '--tab-accent': f.color,
                  '--tab-accent-soft': f.soft
                } as React.CSSProperties
              }
              onClick={() => onNavigate({ kind: 'top', floor: f.key })}
            >
              {f.label}
            </button>
          ))}
        </nav>

        {/* Dual Tab Row 2: Per-Floor Dynamic Sub-category Tabs */}
        <nav className="dl-store-catbar">
          {currentSubTabs.map((tab) => (
            <button
              key={`${activeFloor}-${tab.key}`}
              className={`dl-store-cat-btn ${activeSubKey === tab.key ? 'active' : ''}`}
              onClick={() => {
                if (tab.key === 'top') {
                  onNavigate({ kind: 'top', floor: activeFloor });
                } else {
                  onNavigate({
                    kind: 'category',
                    floor: activeFloor,
                    mode: tab.key,
                    label: tab.label
                  });
                }
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </div>

      {/* Main body: show left filter sidebar only on search/filter result pages */}
      <div className="dl-store-layout">
        {route.kind === 'search' && (
        <aside className="dl-store-sidebar">
          <div className="dl-side-filter-header">筛选</div>

          {/* Active Filters */}
          <div className="dl-side-box">
            <div className="dl-side-title-row">
              <div className="dl-side-title">已筛选条件</div>
              {activeFilterChips.length > 0 && (
                <button
                  type="button"
                  className="dl-side-clear-btn"
                  onClick={() => {
                    handleResetFilters();
                    setSearchInput('');
                    onNavigate({ kind: 'top', floor: activeFloor });
                  }}
                >
                  清空
                </button>
              )}
            </div>
            <form
              className="dl-side-keyword-form"
              onSubmit={handleSearchSubmit}
            >
              <input
                type="text"
                className="dl-side-keyword-input"
                placeholder="编辑关键词..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <button type="submit" className="dl-side-keyword-btn" title="按关键词筛选">
                <Search size={13} />
              </button>
            </form>
            {activeFilterChips.length === 0 ? (
              <div className="dl-side-empty">暂未设置筛选条件</div>
            ) : (
              <div className="dl-side-active-chips">
                {activeFilterChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    className="dl-side-active-chip"
                    onClick={chip.onRemove}
                    title="点击移除该条件"
                  >
                    <span className="dl-side-active-chip-text">{chip.label}</span>
                    <X size={11} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quick Continue Filtering */}
          <div className="dl-side-box">
            <div className="dl-side-title">继续筛选</div>

            <div className="dl-side-field">
              <label className="dl-side-field-label">折扣</label>
              <select
                className="dl-side-select"
                value={discountRate}
                onChange={(e) => {
                  const val = e.target.value as StoreDiscountFilter;
                  setDiscountRate(val);
                  setIsSale(val !== 'none' || discountEndSoon);
                  navigateWithFilters({
                    discountRate: val,
                    isSale: val !== 'none' || discountEndSoon
                  });
                }}
              >
                {DISCOUNT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="dl-side-field">
              <label className="dl-side-field-label">价格带</label>
              <select
                className="dl-side-select"
                value={priceBand}
                onChange={(e) => {
                  const val = e.target.value as StorePriceBand;
                  setPriceBand(val);
                  if (val) {
                    setPriceMin('');
                    setPriceMax('');
                  }
                  navigateWithFilters({
                    priceBand: val,
                    priceMin: undefined,
                    priceMax: undefined
                  });
                }}
              >
                {PRICE_BAND_OPTIONS.map((opt) => (
                  <option key={opt.value || 'none'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="dl-side-field">
              <label className="dl-side-field-label">发售日期</label>
              <select
                className="dl-side-select"
                value={releaseTerm}
                onChange={(e) => {
                  const val = e.target.value as StoreReleaseTerm;
                  setReleaseTerm(val);
                  navigateWithFilters({ releaseTerm: val || undefined });
                }}
              >
                {RELEASE_TERM_OPTIONS.map((opt) => (
                  <option key={opt.value || 'none'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="dl-side-field">
              <label className="dl-side-field-label">销售状态</label>
              <select
                className="dl-side-select"
                value={salesStatus}
                onChange={(e) => {
                  const val = e.target.value as StoreSalesStatus;
                  setSalesStatus(val);
                  navigateWithFilters({ salesStatus: val || undefined });
                }}
              >
                {SALES_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value || 'none'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="dl-side-checks">
              <label className="dl-check-label dl-side-check">
                <input
                  type="checkbox"
                  checked={cnOnly}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setCnOnly(checked);
                    navigateWithFilters({ cnOnly: checked });
                  }}
                />
                <span>仅看中文作品</span>
              </label>
            </div>

            <div className="dl-side-action-btns">
              <button
                type="button"
                className="dl-side-action-btn"
                onClick={openGenrePickerModal}
              >
                <Plus size={13} />
                <span>选择分类</span>
              </button>
              <button
                type="button"
                className="dl-side-action-btn primary"
                onClick={() => setFilterPanelOpen(true)}
              >
                <SlidersHorizontal size={12} />
                <span>更多指定条件</span>
              </button>
            </div>
          </div>
        </aside>
        )}

        {route.kind === 'campaign' && (() => {
          const baseCampWorks = filterVisibleWorks(campaignData?.works || []);
          const typeCounts: Record<string, number> = {
            all: baseCampWorks.length,
            game: 0,
            voice: 0,
            comic: 0,
            cg: 0,
            video: 0,
            other: 0
          };
          for (const w of baseCampWorks) {
            const cat = getCampCategory(w);
            if (typeCounts[cat] !== undefined) {
              typeCounts[cat] += 1;
            }
          }
          const typeOptions: {
            key: 'game' | 'voice' | 'comic' | 'cg' | 'video' | 'other';
            label: string;
          }[] = isBulkbuyCampaign
            ? [
                { key: 'game', label: '游戏・视频' },
                { key: 'voice', label: '音声·ASMR' },
                { key: 'comic', label: '漫画' },
                { key: 'cg', label: 'CG·插画' },
                { key: 'other', label: '其他' }
              ]
            : [
                { key: 'game', label: '游戏' },
                { key: 'voice', label: '音声·ASMR' },
                { key: 'comic', label: '漫画' },
                { key: 'cg', label: 'CG·插画' },
                { key: 'video', label: '视频' },
                { key: 'other', label: '其他' }
              ];
          const allCount = campServerTypeCounts?.all;
          const allCountLabel =
            typeof allCount === 'number'
              ? ` (${allCount.toLocaleString()})`
              : campCountsLoading
                ? ' (...)'
                : '';
          const typeTriggerLabel =
            campWorkTypes.length === 0
              ? `全部作品${allCountLabel}`
              : campWorkTypes
                  .map((k) => typeOptions.find((o) => o.key === k)?.label || k)
                  .join('、');
          return (
            <aside className="dl-store-sidebar">
              <div className="dl-side-filter-header">
                <span>活动筛选</span>
                {hasCampFilter && (
                  <button
                    type="button"
                    className="dl-side-clear-btn"
                    onClick={resetCampFilters}
                  >
                    重置
                  </button>
                )}
              </div>

              <div className="dl-side-box">
                <div className="dl-side-title">关键词</div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setCampAppliedKeyword(campKeyword.trim());
                  }}
                >
                  <input
                    type="text"
                    className="dl-camp-input"
                    placeholder="输入关键词按回车筛选..."
                    value={campKeyword}
                    onChange={(e) => {
                      setCampKeyword(e.target.value);
                      if (!e.target.value.trim() && campAppliedKeyword) {
                        setCampAppliedKeyword('');
                      }
                    }}
                  />
                </form>
              </div>

              <div className="dl-side-box">
                <div className="dl-side-title">作品类型</div>
                <button
                  type="button"
                  className={`dl-camp-multi-trigger ${campTypeDropdownOpen ? 'open' : ''}`}
                  onClick={() => setCampTypeDropdownOpen((v) => !v)}
                >
                  <span className="dl-camp-multi-trigger-text">{typeTriggerLabel}</span>
                  <span className="dl-camp-multi-arrow">{campTypeDropdownOpen ? '▴' : '▾'}</span>
                </button>
                {campTypeDropdownOpen && (
                  <div className="dl-camp-multi-panel">
                    <label className="dl-camp-multi-row">
                      <input
                        type="checkbox"
                        checked={campWorkTypes.length === 0}
                        onChange={() => setCampWorkTypes([])}
                      />
                      <span className="dl-camp-multi-name">全部作品</span>
                      {typeof allCount === 'number' && (
                        <span className="dl-camp-type-count">{allCount.toLocaleString()}</span>
                      )}
                    </label>
                    {typeOptions.map((opt) => {
                      const checked = campWorkTypes.includes(opt.key);
                      const serverCount = campServerTypeCounts?.[opt.key];
                      const isFullyLoadedAll =
                        campWorkTypes.length === 0 &&
                        !campaignData?.hasMore &&
                        !campCountsLoading &&
                        !campServerTypeCounts;
                      const countStr =
                        typeof serverCount === 'number'
                          ? serverCount.toLocaleString()
                          : isFullyLoadedAll
                            ? String(typeCounts[opt.key] || 0)
                            : campCountsLoading
                              ? '...'
                              : '';
                      return (
                        <label key={opt.key} className="dl-camp-multi-row">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setCampWorkTypes((prev) =>
                                prev.includes(opt.key)
                                  ? prev.filter((k) => k !== opt.key)
                                  : [...prev, opt.key]
                              )
                            }
                          />
                          <span className="dl-camp-multi-name">{opt.label}</span>
                          {countStr && <span className="dl-camp-type-count">{countStr}</span>}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="dl-side-box">
                <div className="dl-side-title">分类</div>
                <button
                  type="button"
                  className="dl-side-action-btn"
                  onClick={() => {
                    setCampGenreDraft(campGenres);
                    setCampGenreSearch('');
                    setCampGenreModalOpen(true);
                  }}
                >
                  <Plus size={13} />
                  <span>
                    {campGenres.length > 0 ? `选择分类 (${campGenres.length})` : '选择分类'}
                  </span>
                </button>
                {campGenres.length > 0 && (
                  <div className="dl-camp-wt-chips">
                    {campGenres.map((gid) => (
                      <button
                        key={gid}
                        type="button"
                        className="dl-spec-selected-chip"
                        onClick={() =>
                          setCampGenres((prev) => prev.filter((g) => g !== gid))
                        }
                        title="点击移除"
                      >
                        {genreNameMap.get(gid) || gid} <X size={11} />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="dl-side-box">
                <div className="dl-side-title">折扣力度</div>
                <select
                  className="dl-camp-select"
                  value={campMinDiscount}
                  onChange={(e) => setCampMinDiscount(Number(e.target.value))}
                >
                  <option value={0}>不限折扣</option>
                  <option value={30}>30% OFF 以上</option>
                  <option value={50}>50% OFF 以上</option>
                  <option value={70}>70% OFF 以上</option>
                  <option value={80}>80% OFF 以上</option>
                </select>
              </div>

              <div className="dl-side-box">
                <div className="dl-side-title">价格上限</div>
                <select
                  className="dl-camp-select"
                  value={campMaxPrice}
                  onChange={(e) => setCampMaxPrice(Number(e.target.value))}
                >
                  <option value={0}>不限价格</option>
                  <option value={500}>¥500 以下</option>
                  <option value={1000}>¥1,000 以下</option>
                  <option value={2000}>¥2,000 以下</option>
                  <option value={3000}>¥3,000 以下</option>
                </select>
              </div>

              <div className="dl-side-box">
                <div className="dl-side-title">快捷条件</div>
                <label className="dl-camp-check">
                  <input
                    type="checkbox"
                    checked={campCnOnly}
                    onChange={(e) => setCampCnOnly(e.target.checked)}
                  />
                  <span>仅看中文作品</span>
                </label>
                <label className="dl-camp-check">
                  <input
                    type="checkbox"
                    checked={hideOwned}
                    onChange={(e) => setHideOwned(e.target.checked)}
                  />
                  <span>隐藏已购买作品</span>
                </label>
                <label className="dl-camp-check">
                  <input
                    type="checkbox"
                    checked={campWishedOnly}
                    onChange={(e) => setCampWishedOnly(e.target.checked)}
                  />
                  <span>仅看已收藏作品</span>
                </label>
              </div>
            </aside>
          );
        })()}

        <div
          className="dl-store-main"
          ref={mainRef}
          onScroll={(e) => {
            const next = e.currentTarget.scrollTop > 300;
            setShowBackToTop((prev) => (prev === next ? prev : next));
          }}
        >
          {loading ? (
            <div className="dl-store-loading">
              <Loader2 size={22} className="spin" />
              <span>正在从 DLsite 获取最新商店数据...</span>
            </div>
          ) : error ? (
            <div className="dl-store-empty">
              <p>{error}</p>
              <button className="btn btn-primary" onClick={() => onNavigate({ ...route })}>
                重试
              </button>
            </div>
          ) : route.kind === 'work' ? (
            /* Native Work Detail Page */
            <div className="dl-detail">
              <div className="dl-detail-breadcrumb">
                <button
                  className="dl-crumb-btn"
                  onClick={() => onNavigate({ kind: 'top', floor: activeFloor })}
                >
                  TOP
                </button>
                <ChevronRight size={12} />
                <span>{TYPE_BADGE[route.work.workType]}</span>
                <ChevronRight size={12} />
                <span>{route.work.workId}</span>
              </div>

              {(() => {
                const isAnnounceWork = Boolean(
                  workDetail?.isAnnounce || route.work.productUrl.includes('/announce/')
                );
                const resolvedCover = activeImage || workDetail?.coverUrl || route.work.coverUrl;
                const resolvedSamples =
                  (workDetail?.sampleImages?.length
                    ? workDetail.sampleImages
                    : route.work.sampleImages) || [];
                const resolvedTitle =
                  (workDetail?.title && workDetail.title !== route.work.workId
                    ? workDetail.title
                    : '') ||
                  route.work.title ||
                  route.work.workId;
                return (
              <div className="dl-detail-header">
                <div className="dl-detail-media">
                  <div className="dl-detail-main-img-wrap">
                    <img
                      className="dl-detail-main-img"
                      src={resolvedCover}
                      alt={resolvedTitle}
                    />
                  </div>
                  {resolvedSamples.length > 0 && (
                    <div className="dl-detail-thumbs">
                      {[workDetail?.coverUrl || route.work.coverUrl, ...resolvedSamples]
                        .filter(Boolean)
                        .slice(0, 8)
                        .map((imgUrl, idx) => (
                          <button
                            key={`${imgUrl}-${idx}`}
                            className={`dl-thumb-btn ${resolvedCover === imgUrl ? 'active' : ''}`}
                            onClick={() => setActiveImage(imgUrl)}
                          >
                            <img src={imgUrl} alt={`预览 ${idx + 1}`} />
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                <div className="dl-detail-info">
                  <div className="dl-detail-badges">
                    <span className="dl-detail-id">{route.work.workId}</span>
                    <span className="dl-detail-type">{TYPE_BADGE[route.work.workType]}</span>
                    {isAnnounceWork && (
                      <span className="dl-detail-announce-badge">发售预告</span>
                    )}
                    {route.work.discountRate > 0 && (
                      <span className="dl-detail-off">{route.work.discountRate}% OFF</span>
                    )}
                  </div>

                  <h1 className="dl-detail-title">
                    {showTranslated && translatedDetail?.title
                      ? translatedDetail.title
                      : resolvedTitle}
                  </h1>
                  {showTranslated &&
                    translatedDetail?.title &&
                    translatedDetail.title !== resolvedTitle && (
                      <div className="dl-detail-orig-title">
                        原文：{resolvedTitle}
                      </div>
                    )}

                  {(workDetail?.circleName || route.work.circleName) && (
                    <div className="dl-detail-circle-series-row">
                      <button
                        className="dl-detail-circle"
                        onClick={() =>
                          openCirclePage(
                            workDetail?.makerId || route.work.makerId,
                            workDetail?.circleName || route.work.circleName
                          )
                        }
                        title="进入该社团主页"
                      >
                        社团：{workDetail?.circleName || route.work.circleName} →
                      </button>
                      {workDetail?.seriesId && (
                        <button
                          type="button"
                          className="dl-detail-series-pill"
                          onClick={() =>
                            onNavigate({
                              kind: 'series',
                              floor: activeFloor,
                              seriesId: workDetail.seriesId!,
                              seriesName: workDetail.seriesName || workDetail.seriesId!,
                              circleName: workDetail.circleName || route.work.circleName,
                              makerId: workDetail.makerId || route.work.makerId,
                              coverUrl: workDetail.coverUrl || route.work.coverUrl
                            })
                          }
                        >
                          <Layers size={13} />
                          <span>系列 · {workDetail.seriesName || workDetail.seriesId}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {isAnnounceWork ? (
                    <div className="dl-detail-price-box dl-detail-announce-box">
                      <div className="dl-detail-announce-rows">
                        <div className="dl-detail-announce-row">
                          <span className="dl-detail-announce-key">预定发售日期</span>
                          <span className="dl-detail-announce-date">
                            {workDetail?.expectedReleaseDate ||
                              route.work.remoteUpdatedAt ||
                              '未定'}
                          </span>
                        </div>
                        <div className="dl-detail-announce-row">
                          <span className="dl-detail-announce-key">预定价格</span>
                          <span className="dl-detail-announce-price">
                            {workDetail?.expectedPriceText ||
                              (route.work.price > 0
                                ? formatPrice(route.work, locale).current
                                : '未定')}
                          </span>
                        </div>
                      </div>
                      {typeof workDetail?.wishlistCount === 'number' && (
                        <div className="dl-detail-announce-stat">
                          收藏数：{workDetail.wishlistCount.toLocaleString()}
                        </div>
                      )}
                    </div>
                  ) : (
                    (() => {
                      const effectivePriceWork: StoreWorkItem =
                        workDetail && workDetail.price !== undefined
                          ? {
                              ...route.work,
                              price: workDetail.price,
                              officialPrice: workDetail.officialPrice ?? workDetail.price,
                              priceCny: workDetail.priceCny ?? route.work.priceCny,
                              officialPriceCny:
                                workDetail.officialPriceCny ?? route.work.officialPriceCny,
                              discountRate: workDetail.discountRate ?? route.work.discountRate
                            }
                          : route.work;
                      const waitingForRealPrice =
                        detailLoading && !workDetail && (!route.work.price || route.work.price <= 0);
                      const priceInfo = formatPrice(effectivePriceWork, locale);
                      return (
                        <div className="dl-detail-price-box">
                          <div className="dl-detail-price-main">
                            {waitingForRealPrice ? '加载价格...' : priceInfo.current}
                          </div>
                          {!waitingForRealPrice && priceInfo.original && (
                            <div className="dl-detail-price-old">
                              原价 {priceInfo.original}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}

                  <div className="dl-detail-actions">
                    {route.work.isOwned || ownedWorkIds.has(route.work.workId) ? (
                      <button
                        className="btn btn-green"
                        onClick={() => onOpenInLibrary(route.work.workId)}
                      >
                        <Library size={15} /> 在库中查看 / 安装
                      </button>
                    ) : isAnnounceWork ? (
                      <button
                        className="btn dl-detail-wish-primary-btn"
                        disabled={busyActionKey === `wish:${route.work.workId.toUpperCase()}`}
                        onClick={(e) => void handleToggleWishlist(e, route.work.workId)}
                        title={
                          wishedIds.has(route.work.workId.toUpperCase())
                            ? '点击取消收藏'
                            : '添加至收藏夹'
                        }
                      >
                        <Star
                          size={15}
                          fill={
                            wishedIds.has(route.work.workId.toUpperCase()) ? '#fbc600' : 'none'
                          }
                        />
                        {wishedIds.has(route.work.workId.toUpperCase())
                          ? '已添加至收藏夹'
                          : '添加至收藏夹'}
                      </button>
                    ) : (
                      <>
                        <button
                          className="btn dl-detail-cart-btn"
                          disabled={busyActionKey === `cart:${route.work.workId.toUpperCase()}`}
                          onClick={(e) => void handleToggleCart(e, route.work.workId)}
                          title={
                            cartedIds.has(route.work.workId.toUpperCase())
                              ? '点击移出购物车'
                              : '加入购物车'
                          }
                        >
                          <ShoppingCart size={15} />
                          {cartedIds.has(route.work.workId.toUpperCase())
                            ? '已加入购物车（点击移出）'
                            : '加入购物车'}
                        </button>
                        <button
                          className="btn btn-secondary"
                          disabled={busyActionKey === `wish:${route.work.workId.toUpperCase()}`}
                          onClick={(e) => void handleToggleWishlist(e, route.work.workId)}
                          title={
                            wishedIds.has(route.work.workId.toUpperCase())
                              ? '点击取消收藏'
                              : '加入收藏夹'
                          }
                        >
                          <Star
                            size={14}
                            fill={
                              wishedIds.has(route.work.workId.toUpperCase()) ? '#fbc600' : 'none'
                            }
                          />
                          {wishedIds.has(route.work.workId.toUpperCase()) ? '已收藏' : '收藏'}
                        </button>
                      </>
                    )}

                    {workDetail?.trialUrl && (() => {
                      const cleanId = workDetail.workId.toUpperCase();
                      const hasInstalledTrial = Boolean(installedTrialWorkIds?.has(cleanId));
                      if (hasInstalledTrial) {
                        return (
                          <button
                            type="button"
                            className="btn btn-secondary trial-installed-btn"
                            onClick={() => onOpenInLibrary(`TRIAL_${cleanId}`)}
                          >
                            <FolderOpen size={14} />
                            打开体验版
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={async () => {
                            try {
                              const res = await window.dlsiteApi.downloadTrialWork({
                                workId: workDetail.workId,
                                title: workDetail.title,
                                circleName: workDetail.circleName,
                                workType: route.kind === 'work' ? route.work.workType : 'game',
                                coverUrl: workDetail.coverUrl,
                                productUrl: workDetail.productUrl,
                                trialUrl: workDetail.trialUrl!
                              });
                              onNotify?.(res.message);
                            } catch (err) {
                              onNotify?.(
                                `下载体验版失败：${err instanceof Error ? err.message : String(err)}`
                              );
                            }
                          }}
                        >
                          <Download size={14} />
                          下载体验版{workDetail.trialSize ? ` (${workDetail.trialSize})` : ''}
                        </button>
                      );
                    })()}

                    <button
                      type="button"
                      className={`btn ${showTranslated ? 'btn-primary' : 'btn-secondary'}`}
                      disabled={translating || detailLoading}
                      onClick={() => {
                        if (showTranslated) {
                          setShowTranslated(false);
                        } else if (translatedDetail && translatedDetail.locale === locale) {
                          setShowTranslated(true);
                        } else {
                          void runGoogleTranslateDetail(workDetail, route.work);
                        }
                      }}
                    >
                      {translating ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <Languages size={14} />
                      )}
                      {translating
                        ? '谷歌翻译中...'
                        : showTranslated
                          ? '显示原文'
                          : '谷歌翻译简介'}
                    </button>
                  </div>

                  {route.work.tags.length > 0 && (
                    <div className="dl-detail-tags">
                      {route.work.tags.map((tag) => (
                        <button
                          key={tag}
                          className="dl-side-tag"
                          onClick={() =>
                            onNavigate({ kind: 'search', floor: activeFloor, query: tag })
                          }
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
                );
              })()}

              {/* DLsite-style 2-Column Rich Detail Body */}
              <div className="dl-detail-body-grid">
                {/* Left Column: Rich Work Introduction (headings, promo images, multi-line text) */}
                <div className="dl-detail-content-col">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">作品简介</h2>
                    <button
                      type="button"
                      className={`dl-inline-translate-btn ${showTranslated ? 'active' : ''}`}
                      disabled={translating || detailLoading}
                      onClick={() => {
                        if (showTranslated) {
                          setShowTranslated(false);
                        } else if (translatedDetail && translatedDetail.locale === locale) {
                          setShowTranslated(true);
                        } else {
                          void runGoogleTranslateDetail(workDetail, route.work);
                        }
                      }}
                    >
                      {translating ? (
                        <Loader2 size={12} className="spin" />
                      ) : (
                        <Languages size={12} />
                      )}
                      <span>
                        {translating
                          ? '翻译中...'
                          : showTranslated
                            ? '已由谷歌翻译 · 切换原文'
                            : '使用谷歌翻译'}
                      </span>
                    </button>
                  </div>

                  {detailLoading ? (
                    <div className="dl-detail-loading-box">
                      <Loader2 size={20} className="spin" />
                      <span>正在加载完整作品简介与信息...</span>
                    </div>
                  ) : (
                    (() => {
                      const rawSections =
                        workDetail && workDetail.sections.length > 0
                          ? workDetail.sections
                          : route.work.summary
                            ? [{ images: [], text: route.work.summary }]
                            : [];
                      if (rawSections.length === 0) {
                        return <div className="dl-detail-empty-desc">暂无作品详细介绍</div>;
                      }
                      return (
                        <div className="dl-detail-sections">
                          {rawSections.map((sec, sIdx) => {
                            const tSec =
                              showTranslated && translatedDetail?.sections[sIdx]
                                ? translatedDetail.sections[sIdx]
                                : null;
                            const displayHeading = tSec?.heading ?? sec.heading;
                            const displayText = tSec?.text ?? sec.text;
                            return (
                              <section key={sIdx} className="dl-rich-section">
                                {displayHeading && (
                                  <h3 className="dl-rich-heading">{displayHeading}</h3>
                                )}
                                {sec.images.length > 0 && (
                                  <div className="dl-rich-images">
                                    {sec.images.map((imgUrl, iIdx) => (
                                      <img
                                        key={`${imgUrl}-${iIdx}`}
                                        className="dl-rich-img"
                                        src={imgUrl}
                                        alt={`${route.work.title} 介绍图 ${iIdx + 1}`}
                                        loading="lazy"
                                        onClick={() => setLightboxImg(imgUrl)}
                                      />
                                    ))}
                                  </div>
                                )}
                                {displayText && (
                                  <div className="dl-rich-text">{displayText}</div>
                                )}
                              </section>
                            );
                          })}
                        </div>
                      );
                    })()
                  )}
                </div>

                {/* Right Column: DLsite Spec Table + Rating Breakdown + Trial Download */}
                <aside className="dl-detail-spec-col">
                  {/* Spec Table */}
                  <div className="dl-spec-card">
                    <div className="dl-spec-card-title">作品信息</div>
                    <dl className="dl-spec-table">
                      {(showTranslated && translatedDetail?.specs.length
                        ? translatedDetail.specs
                        : workDetail?.specs || []
                      ).length > 0 ? (
                        (workDetail?.specs || []).map((origRow, rIdx) => {
                          const displayVal =
                            showTranslated && translatedDetail?.specs[rIdx]
                              ? translatedDetail.specs[rIdx].value
                              : origRow.value;
                          return (
                            <div key={origRow.label} className="dl-spec-row">
                              <dt className="dl-spec-key">{origRow.label}</dt>
                              <dd className="dl-spec-val">
                                {origRow.linkType === 'circle' ? (
                                  <button
                                    type="button"
                                    className="dl-spec-link"
                                    onClick={() =>
                                      openCirclePage(
                                        workDetail?.makerId || route.work.makerId,
                                        workDetail?.circleName || origRow.value
                                      )
                                    }
                                    title="进入社团主页"
                                  >
                                    {displayVal}
                                  </button>
                                ) : origRow.linkType === 'series' && workDetail?.seriesId ? (
                                  <button
                                    type="button"
                                    className="dl-spec-link"
                                    onClick={() =>
                                      onNavigate({
                                        kind: 'series',
                                        floor: activeFloor,
                                        seriesId: workDetail.seriesId!,
                                        seriesName:
                                          workDetail.seriesName || origRow.items?.[0] || origRow.value,
                                        circleName: workDetail.circleName || route.work.circleName,
                                        makerId: workDetail.makerId || route.work.makerId,
                                        coverUrl: workDetail.coverUrl || route.work.coverUrl
                                      })
                                    }
                                  >
                                    {displayVal}
                                  </button>
                                ) : origRow.linkType === 'search' &&
                                  origRow.items &&
                                  origRow.items.length > 0 ? (
                                  <div className="dl-spec-chips">
                                    {origRow.items.map((itemName) => (
                                      <button
                                        key={itemName}
                                        type="button"
                                        className="dl-spec-chip"
                                        onClick={() =>
                                          onNavigate({
                                            kind: 'search',
                                            floor: activeFloor,
                                            query: itemName
                                          })
                                        }
                                      >
                                        {itemName}
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  displayVal
                                )}
                              </dd>
                            </div>
                          );
                        })
                      ) : (
                        <>
                          <div className="dl-spec-row">
                            <dt className="dl-spec-key">作品编号</dt>
                            <dd className="dl-spec-val">{route.work.workId}</dd>
                          </div>
                          {route.work.circleName && (
                            <div className="dl-spec-row">
                              <dt className="dl-spec-key">社团名</dt>
                              <dd className="dl-spec-val">{route.work.circleName}</dd>
                            </div>
                          )}
                          {workDetail?.releaseDate && (
                            <div className="dl-spec-row">
                              <dt className="dl-spec-key">发售日</dt>
                              <dd className="dl-spec-val">{workDetail.releaseDate}</dd>
                            </div>
                          )}
                          {workDetail?.fileSize && (
                            <div className="dl-spec-row">
                              <dt className="dl-spec-key">文件容量</dt>
                              <dd className="dl-spec-val">{workDetail.fileSize}</dd>
                            </div>
                          )}
                        </>
                      )}
                    </dl>
                  </div>

                  {/* Sales & 5-Star Rating Breakdown */}
                  {((workDetail?.dlCount ?? route.work.dlCount ?? 0) > 0 ||
                    (workDetail?.rateCount ?? route.work.rateCount ?? 0) > 0) && (
                    <div className="dl-spec-card">
                      <div className="dl-spec-card-title">销量与评价</div>
                      <div className="dl-stats-summary">
                        <div className="dl-stats-score">
                          {(workDetail?.rateAverage ?? route.work.rateAverage ?? 0).toFixed(2)}
                        </div>
                        <div className="dl-stats-meta">
                          {renderStars(workDetail?.rateAverage ?? route.work.rateAverage ?? 0)}
                          <div className="dl-stats-sub">
                            {(workDetail?.rateCount ?? route.work.rateCount ?? 0).toLocaleString()} 人评分
                            {(workDetail?.reviewCount ?? route.work.reviewCount ?? 0) > 0
                              ? ` · ${workDetail?.reviewCount ?? route.work.reviewCount} 条评论`
                              : ''}
                          </div>
                          {(workDetail?.dlCount ?? route.work.dlCount ?? 0) > 0 && (
                            <div className="dl-stats-sub">
                              总售出：{(workDetail?.dlCount ?? route.work.dlCount ?? 0).toLocaleString()} 份
                            </div>
                          )}
                        </div>
                      </div>
                      {workDetail?.ratingBreakdown && (
                        <div className="dl-rating-bars">
                          {['5', '4', '3', '2', '1'].map((star) => {
                            const count = Number(workDetail.ratingBreakdown?.[star] || 0);
                            const total = Object.values(workDetail.ratingBreakdown || {}).reduce(
                              (a, b) => a + Number(b || 0),
                              0
                            );
                            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                            return (
                              <div key={star} className="dl-rating-bar-row">
                                <span className="dl-rating-bar-label">★{star}</span>
                                <div className="dl-rating-bar-track">
                                  <div
                                    className="dl-rating-bar-fill"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="dl-rating-bar-count">{count}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Trial Download Card */}
                  {workDetail?.trialUrl && (() => {
                    const cleanId = workDetail.workId.toUpperCase();
                    const hasInstalledTrial = Boolean(installedTrialWorkIds?.has(cleanId));
                    return (
                      <div className="dl-spec-card">
                        <div className="dl-spec-card-title">免费体验版</div>
                        {hasInstalledTrial ? (
                          <button
                            type="button"
                            className="btn btn-secondary trial-installed-btn"
                            style={{ width: '100%', justifyContent: 'center' }}
                            onClick={() => onOpenInLibrary(`TRIAL_${cleanId}`)}
                          >
                            <FolderOpen size={14} />
                            打开体验版
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ width: '100%', justifyContent: 'center' }}
                            onClick={async () => {
                              try {
                                const res = await window.dlsiteApi.downloadTrialWork({
                                  workId: workDetail.workId,
                                  title: workDetail.title,
                                  circleName: workDetail.circleName,
                                  workType: route.kind === 'work' ? route.work.workType : 'game',
                                  coverUrl: workDetail.coverUrl,
                                  productUrl: workDetail.productUrl,
                                  trialUrl: workDetail.trialUrl!
                                });
                                onNotify?.(res.message);
                              } catch (err) {
                                onNotify?.(`下载体验版失败：${err instanceof Error ? err.message : String(err)}`);
                              }
                            }}
                          >
                            <Download size={14} />
                            下载体验版到库{workDetail.trialSize ? ` (${workDetail.trialSize})` : ''}
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </aside>
              </div>

              {/* Extra Native Sections below Intro: Updates, User Reviews, Circle Other Works, Also Bought, Recently Viewed */}
              {workDetail?.updates && workDetail.updates.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      <Clock size={15} /> 更新信息
                    </h2>
                  </div>
                  <div className="dl-update-list">
                    {workDetail.updates.map((upd, uIdx) => (
                      <div key={uIdx} className="dl-update-row">
                        <span className="dl-update-date">{upd.date}</span>
                        <span className="dl-update-note">
                          {upd.note || '文件更新'}
                          {upd.fileName ? ` · ${upd.fileName}` : ''}
                        </span>
                        {upd.fileSize && <span className="dl-update-size">{upd.fileSize}</span>}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* User Reviews (用户赏析) */}
              {workDetail?.reviews && workDetail.reviews.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      <MessageSquareText size={15} /> 用户赏析 ({workDetail.reviews.length})
                    </h2>
                  </div>
                  <div className="dl-review-list">
                    {workDetail.reviews.map((rv, rIdx) => {
                      const tRev =
                        showTranslated && translatedDetail?.reviews?.[rIdx]
                          ? translatedDetail.reviews[rIdx]
                          : null;
                      const rvTitle = tRev?.title ?? rv.title;
                      const rvText = tRev?.text ?? rv.text;
                      const isSpoilerHidden = rv.spoiler && !revealedSpoilers.has(rv.id);
                      return (
                        <article key={rv.id} className="dl-review-card">
                          <div className="dl-review-top">
                            <div className="dl-review-author-row">
                              <span className="dl-review-author">{rv.author}</span>
                              {rv.isPurchased && (
                                <span className="dl-review-verified">已购买</span>
                              )}
                              {rv.rating > 0 && renderStars(rv.rating)}
                            </div>
                            <span className="dl-review-date">{rv.date}</span>
                          </div>
                          {rvTitle && <div className="dl-review-title">{rvTitle}</div>}
                          {isSpoilerHidden ? (
                            <button
                              type="button"
                              className="dl-spoiler-btn"
                              onClick={() =>
                                setRevealedSpoilers((prev) => new Set(prev).add(rv.id))
                              }
                            >
                              该赏析包含剧透内容，点击展开查看
                            </button>
                          ) : (
                            <div className="dl-review-text">{rvText}</div>
                          )}
                          <div className="dl-review-footer">
                            <span className="dl-review-good">
                              <ThumbsUp size={12} /> 有帮助 ({rv.goodCount})
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Other Works by Same Circle (社团的其他作品) */}
              {workDetail?.circleWorks && workDetail.circleWorks.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      社团「{workDetail.circleName || route.work.circleName}」的其他作品
                    </h2>
                    <button
                      type="button"
                      className="dl-more-link"
                      onClick={() =>
                        openCirclePage(
                          workDetail.makerId || route.work.makerId,
                          workDetail.circleName || route.work.circleName
                        )
                      }
                    >
                      查看社团主页 <ChevronRight size={13} />
                    </button>
                  </div>
                  <div className="dl-grid dl-grid-compact">
                    {filterVisibleWorks(workDetail.circleWorks).slice(0, 8).map((cw) => renderCard(cw))}
                  </div>
                </section>
              )}

              {/* Also Bought (购买了该作品的用户也购买了这些作品) */}
              {workDetail?.alsoBoughtWorks && workDetail.alsoBoughtWorks.length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">购买了该作品的用户也购买了这些作品</h2>
                  </div>
                  <div className="dl-grid dl-grid-compact">
                    {filterVisibleWorks(workDetail.alsoBoughtWorks).slice(0, 8).map((ab) => renderCard(ab))}
                  </div>
                </section>
              )}

              {/* Recently Viewed (最近看过的作品) */}
              {filterVisibleWorks(recentWorks).filter((rw) => rw.workId !== route.work.workId).length > 0 && (
                <section className="dl-detail-extra-block">
                  <div className="dl-detail-block-header">
                    <h2 className="dl-detail-block-title">
                      <History size={15} /> 最近看过的作品
                    </h2>
                  </div>
                  <div className="dl-grid dl-grid-compact">
                    {filterVisibleWorks(recentWorks)
                      .filter((rw) => rw.workId !== route.work.workId)
                      .slice(0, 8)
                      .map((rw) => renderCard(rw))}
                  </div>
                </section>
              )}

              {/* Lightbox for clicking promotional images */}
              {lightboxImg && (
                <div className="dl-lightbox" onClick={() => setLightboxImg('')}>
                  <button
                    type="button"
                    className="dl-lightbox-close"
                    onClick={() => setLightboxImg('')}
                  >
                    <X size={20} />
                  </button>
                  <img
                    src={lightboxImg}
                    alt="大图预览"
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              )}
            </div>
          ) : route.kind === 'series' ? (
            /* Native Series Completion (系列补票) Page */
            (() => {
              const allWorks = filterVisibleWorks(seriesProfile?.works || []);
              const isWorkOwned = (w: StoreWorkItem) =>
                Boolean(w.isOwned || ownedWorkIds.has(w.workId) || ownedWorkIds.has(w.workId.toUpperCase()));
              const ownedList = allWorks.filter(isWorkOwned);
              const unownedList = allWorks.filter((w) => !isWorkOwned(w));
              const baseList =
                seriesTab === 'owned'
                  ? ownedList
                  : seriesTab === 'unowned'
                    ? unownedList
                    : allWorks;
              const sortedList =
                seriesSort === 'price_asc'
                  ? [...baseList].sort((a, b) => (a.price || 0) - (b.price || 0))
                  : seriesSort === 'discount'
                    ? [...baseList].sort((a, b) => (b.discountRate || 0) - (a.discountRate || 0))
                    : baseList;
              const sCover = seriesProfile?.coverUrl || route.coverUrl || allWorks[0]?.coverUrl || '';
              const sName = seriesProfile?.seriesName || route.seriesName || route.seriesId;
              const sCircle = seriesProfile?.circleName || route.circleName || '';
              const sMakerId = seriesProfile?.makerId || route.makerId;
              const canLoadMore =
                Boolean(seriesProfile) &&
                (seriesProfile?.works.length || 0) < (seriesProfile?.totalWorks || 0);

              const handleLoadMoreSeries = async () => {
                if (!seriesProfile || seriesLoadingMore) return;
                setSeriesLoadingMore(true);
                try {
                  const nextPage = seriesPage + 1;
                  const more = await window.dlsiteApi.fetchSeriesProfile(
                    seriesProfile.site,
                    route.seriesId,
                    sName,
                    nextPage
                  );
                  const seen = new Set(seriesProfile.works.map((w) => w.workId.toUpperCase()));
                  const appended = more.works.filter((w) => !seen.has(w.workId.toUpperCase()));
                  setSeriesProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          totalWorks: Math.max(prev.totalWorks, more.totalWorks),
                          works: [...prev.works, ...appended]
                        }
                      : prev
                  );
                  setSeriesPage(nextPage);
                } finally {
                  setSeriesLoadingMore(false);
                }
              };

              const totalCount = Math.max(seriesProfile?.totalWorks ?? allWorks.length, allWorks.length);
              const ownedPct = totalCount > 0 ? Math.min(100, Math.round((ownedList.length / totalCount) * 100)) : 0;

              return (
                <div className="dl-circle-page dl-series-page">
                  <div className="dl-series-breadcrumb">
                    <button
                      type="button"
                      className="dl-series-crumb-btn"
                      onClick={() => onNavigate({ kind: 'top', floor: activeFloor })}
                    >
                      商店首页
                    </button>
                    <ChevronRight size={13} className="dl-series-crumb-sep" />
                    <span className="dl-series-crumb-muted">系列</span>
                    <ChevronRight size={13} className="dl-series-crumb-sep" />
                    <span className="dl-series-crumb-cur">{sName}</span>
                  </div>

                  <div className="dl-series-header-card">
                    {sCover && (
                      <div
                        className="dl-series-header-bg"
                        style={{ backgroundImage: `url(${sCover})` }}
                        aria-hidden="true"
                      />
                    )}
                    <div className="dl-series-header-inner">
                      {sCover ? (
                        <img className="dl-series-cover" src={sCover} alt={sName} />
                      ) : (
                        <div className="dl-series-cover is-empty">
                          <Layers size={28} />
                        </div>
                      )}
                      <div className="dl-series-header-info">
                        <div className="dl-series-eyebrow">
                          <Layers size={12} />
                          <span>系列 · {route.seriesId}</span>
                        </div>
                        <h1 className="dl-series-title">{sName}</h1>
                        {sCircle && (
                          <button
                            type="button"
                            className="dl-series-circle-btn"
                            onClick={() => openCirclePage(sMakerId, sCircle)}
                          >
                            <span>{sCircle}</span>
                            <ChevronRight size={13} />
                          </button>
                        )}
                        <div className="dl-series-progress-row">
                          <div className="dl-series-progress-track">
                            <div
                              className="dl-series-progress-fill"
                              style={{ width: `${ownedPct}%` }}
                            />
                          </div>
                          <span className="dl-series-progress-text">
                            已购 <strong>{ownedList.length}</strong> / {totalCount}
                            {unownedList.length > 0 ? ` · 未购 ${unownedList.length}` : ' · 已集齐'}
                          </span>
                        </div>
                      </div>
                      {unownedList.length > 0 && seriesTab !== 'unowned' && (
                        <button
                          type="button"
                          className="dl-series-unowned-cta"
                          onClick={() => setSeriesTab('unowned')}
                        >
                          查看未购 ({unownedList.length})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="dl-series-bar">
                    <div className="dl-series-tabs">
                      <button
                        type="button"
                        className={`dl-series-tab ${seriesTab === 'all' ? 'active' : ''}`}
                        onClick={() => setSeriesTab('all')}
                      >
                        <span>所有作品</span>
                        <span className="dl-series-tab-num">{allWorks.length}</span>
                      </button>
                      <button
                        type="button"
                        className={`dl-series-tab ${seriesTab === 'owned' ? 'active' : ''}`}
                        onClick={() => setSeriesTab('owned')}
                      >
                        <span>已购买</span>
                        <span className="dl-series-tab-num">{ownedList.length}</span>
                      </button>
                      <button
                        type="button"
                        className={`dl-series-tab ${seriesTab === 'unowned' ? 'active' : ''}`}
                        onClick={() => setSeriesTab('unowned')}
                      >
                        <span>未购买</span>
                        <span className="dl-series-tab-num">{unownedList.length}</span>
                      </button>
                    </div>

                    <div className="dl-circle-sort">
                      <span>排序：</span>
                      <select
                        className="dl-filter-select"
                        value={seriesSort}
                        onChange={(e) =>
                          setSeriesSort(e.target.value as 'default' | 'price_asc' | 'discount')
                        }
                      >
                        <option value="default">系列默认</option>
                        <option value="discount">折扣优先</option>
                        <option value="price_asc">价格从低到高</option>
                      </select>
                    </div>
                  </div>

                  {sortedList.length > 0 ? (
                    <>
                      <div className="dl-grid">
                        {sortedList.map((w) => {
                          const owned = isWorkOwned(w);
                          const upperId = w.workId.toUpperCase();
                          const inCart = cartedIds.has(upperId);
                          const inWish = wishedIds.has(upperId);
                          const { current, original } = formatPrice(w, locale);
                          return (
                            <div
                              key={w.workId}
                              className={`dl-card dl-series-card ${owned ? 'is-owned' : 'is-unowned'}`}
                              onClick={() => {
                                if (owned) {
                                  onOpenInLibrary(w.workId);
                                } else {
                                  onNavigate({ kind: 'work', floor: activeFloor, work: w });
                                }
                              }}
                            >
                              <div className="dl-card-cover-wrap">
                                {w.coverUrl ? (
                                  <img
                                    className="dl-card-cover"
                                    src={w.coverUrl}
                                    alt={w.title}
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="dl-card-cover dl-card-cover-empty">
                                    {w.workId}
                                  </div>
                                )}
                                <span
                                  className={`dl-series-own-pill ${owned ? 'owned' : 'unowned'}`}
                                >
                                  {owned ? '已购买' : '未购买'}
                                </span>
                              </div>

                              <div className="dl-card-body">
                                <div className="dl-card-title" title={w.title}>
                                  {w.title}
                                </div>
                                <div className="dl-card-circle">{w.workId}</div>
                                {!owned ? (
                                  <>
                                    <div className="dl-card-price-row">
                                      <span className="dl-card-price-red">{current}</span>
                                      {original && (
                                        <span className="dl-card-old-price">{original}</span>
                                      )}
                                    </div>
                                    {w.discountRate > 0 && (
                                      <div className="dl-card-discount-bar">
                                        {w.discountRate}%OFF
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  <div className="dl-series-owned-hint">点击在作品库打开</div>
                                )}
                              </div>

                              <div
                                className="dl-card-hover-actions"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {owned ? (
                                  <>
                                    <button
                                      type="button"
                                      className="dl-hover-cart-btn done"
                                      onClick={() => onOpenInLibrary(w.workId)}
                                    >
                                      <Library size={13} />
                                      <span>在库中打开</span>
                                    </button>
                                    <button
                                      type="button"
                                      className="dl-hover-wish-btn"
                                      title="查看商店详情"
                                      onClick={() =>
                                        onNavigate({ kind: 'work', floor: activeFloor, work: w })
                                      }
                                    >
                                      <ExternalLink size={14} />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      className={`dl-hover-cart-btn ${inCart ? 'done' : ''}`}
                                      disabled={busyActionKey === `cart:${upperId}`}
                                      onClick={(e) => void handleToggleCart(e, upperId)}
                                    >
                                      {busyActionKey === `cart:${upperId}` ? (
                                        <Loader2 size={13} className="spin" />
                                      ) : inCart ? (
                                        <Check size={13} />
                                      ) : (
                                        <ShoppingCart size={13} />
                                      )}
                                      <span>{inCart ? '已加购物车' : '加入购物车'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      className={`dl-hover-wish-btn ${inWish ? 'done' : ''}`}
                                      disabled={busyActionKey === `wish:${upperId}`}
                                      onClick={(e) => void handleToggleWishlist(e, upperId)}
                                      title={inWish ? '取消收藏' : '加入收藏'}
                                    >
                                      <Star size={15} fill={inWish ? '#fbc600' : 'none'} />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      {canLoadMore && (
                        <div className="dl-load-more-wrap">
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={seriesLoadingMore}
                            onClick={() => void handleLoadMoreSeries()}
                          >
                            {seriesLoadingMore ? (
                              <>
                                <Loader2 size={14} className="spin" /> 正在加载更多...
                              </>
                            ) : (
                              '加载更多系列作品'
                            )}
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="dl-store-empty">
                      {seriesTab === 'owned'
                        ? '暂未购买该系列作品'
                        : seriesTab === 'unowned'
                          ? '该系列已全部集齐'
                          : '未找到该系列作品'}
                    </div>
                  )}
                </div>
              );
            })()
          ) : route.kind === 'circle' ? (
            /* Native Circle Profile Page (社团主页) */
            <div className="dl-circle-page">
              <div className="dl-detail-breadcrumb">
                <button
                  className="dl-crumb-btn"
                  onClick={() => onNavigate({ kind: 'top', floor: activeFloor })}
                >
                  TOP
                </button>
                <ChevronRight size={12} />
                <span>社团主页</span>
                <ChevronRight size={12} />
                <span>{circleProfile?.circleName || route.circleName}</span>
              </div>

              <div className="dl-circle-header-card">
                <div className="dl-circle-header-main">
                  <h1 className="dl-circle-title">
                    「{circleProfile?.circleName || route.circleName}」的档案
                  </h1>
                  <div className="dl-circle-meta-row">
                    <span className="dl-detail-id">{route.makerId}</span>
                    <span>共 {circleProfile?.totalWorks ?? 0} 件在售作品</span>
                  </div>
                </div>
                <div className="dl-circle-header-actions">
                  <button
                    type="button"
                    className={`btn ${followedCircles.has(route.makerId) ? 'btn-green' : 'btn-primary'}`}
                    disabled={followingCircle}
                    onClick={() => void handleFollowCircle(route.makerId)}
                  >
                    {followingCircle ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <UserCheck size={14} />
                    )}
                    {followedCircles.has(route.makerId) ? '已关注社团' : '关注社团'}
                  </button>
                  {circleProfile?.cienUrl && onOpenCienUrl && (
                    <button
                      type="button"
                      className="btn"
                      style={{
                        background: '#e84c7c',
                        color: '#fff',
                        border: 'none'
                      }}
                      onClick={() => onOpenCienUrl(circleProfile.cienUrl!)}
                    >
                      <Heart size={14} /> 支援社团
                    </button>
                  )}
                </div>
              </div>

              {/* Circle Works Toolbar (Language Filters + Sort) */}
              <div className="dl-circle-toolbar">
                <div className="dl-circle-lang-pills">
                  {[
                    { value: 'all', label: '全部语言' },
                    { value: 'JPN', label: '日语' },
                    { value: 'CHI_HANS', label: '简体中文' },
                    { value: 'CHI_HANT', label: '繁体中文' },
                    { value: 'ENG', label: '英语' }
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`dl-circle-lang-btn ${circleLang === opt.value ? 'active' : ''}`}
                      onClick={() => setCircleLang(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="dl-circle-sort">
                  <span>排序：</span>
                  <select
                    className="dl-filter-select"
                    value={circleOrder}
                    onChange={(e) => setCircleOrder(e.target.value as StoreSortOrder)}
                  >
                    {ORDER_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {circleProfile && filterVisibleWorks(circleProfile.works).length > 0 ? (
                <>
                  <div className="dl-grid">
                    {filterVisibleWorks(circleProfile.works).map((w) => renderCard(w))}
                  </div>
                  {circleHasMore && (
                    <div className="dl-load-more-wrap">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={circleLoadingMore}
                        onClick={() => void handleLoadMoreCircle()}
                      >
                        {circleLoadingMore ? (
                          <>
                            <Loader2 size={14} className="spin" /> 正在加载更多...
                          </>
                        ) : (
                          '加载更多作品'
                        )}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="dl-store-empty">该筛选条件下暂无社团作品</div>
              )}
            </div>
          ) : route.kind === 'campaign' ? (
            /* Live DLsite Campaign Sale Page */
            <div className="dl-campaign-page">
              <div className="dl-campaign-breadcrumb">
                <button
                  type="button"
                  className="dl-campaign-crumb-link"
                  onClick={() => onNavigate({ kind: 'top', floor: 'doujin' })}
                >
                  同人
                </button>
                <ChevronRight size={13} />
                <span>{campaignData?.campaign.title || route.campaign?.title || '促销活动'}</span>
              </div>

              {(campaignData?.campaign || route.campaign) && (
                <div
                  className="dl-campaign-hero-card"
                  style={{
                    backgroundColor:
                      (campaignData?.campaign || route.campaign)?.bgColor || '#4d0a35'
                  }}
                >
                  {((campaignData?.campaign || route.campaign)?.heroImageUrl ||
                    (campaignData?.campaign || route.campaign)?.bannerImageUrl) && (
                    <img
                      className="dl-campaign-hero-bg"
                      src={
                        (campaignData?.campaign || route.campaign)?.heroImageUrl ||
                        (campaignData?.campaign || route.campaign)?.bannerImageUrl
                      }
                      alt={(campaignData?.campaign || route.campaign)?.title || '促销活动'}
                    />
                  )}
                  <div className="dl-campaign-hero-scrim" />
                  <div className="dl-campaign-hero-content">
                    {(campaignData?.campaign || route.campaign)?.subcopy && (
                      <div className="dl-campaign-hero-subcopy">
                        {(campaignData?.campaign || route.campaign)?.subcopy}
                      </div>
                    )}
                    <h1 className="dl-campaign-hero-title">
                      {(campaignData?.campaign || route.campaign)?.title}
                    </h1>
                    {((campaignData?.campaign || route.campaign)?.periodText ||
                      (campaignData?.campaign || route.campaign)?.limitText) && (
                      <div className="dl-campaign-hero-period">
                        {(campaignData?.campaign || route.campaign)?.periodText ||
                          (campaignData?.campaign || route.campaign)?.limitText}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {(campaignData?.campaign || route.campaign)?.noticeText && (
                <div className="dl-campaign-notice">
                  {(campaignData?.campaign || route.campaign)?.noticeText}
                </div>
              )}

              <div className="dl-list-header">
                <div className="dl-list-title">
                  <span>对象作品</span>
                  <span className="dl-list-count">
                    {(() => {
                      const baseLen = filterVisibleWorks(campaignData?.works || []).length;
                      const filteredLen = applyCampaignFilters(
                        filterVisibleWorks(campaignData?.works || [])
                      ).length;
                      const total = campaignData?.totalCount;
                      const totalText =
                        typeof total === 'number' && total > 0
                          ? total > baseLen
                            ? `共 ${total.toLocaleString()} 部 · 已加载 ${baseLen} 部`
                            : `共 ${total.toLocaleString()} 部`
                          : `已加载 ${baseLen} 部`;
                      const hasLocalNarrow = filteredLen !== baseLen;
                      return hasLocalNarrow
                        ? `（筛选出 ${filteredLen} 部 · ${totalText}）`
                        : `（${totalText}）`;
                    })()}
                  </span>
                </div>
                <div className="dl-list-controls">
                  <select
                    className="dl-sort-select"
                    value={campaignOrder}
                    onChange={(e) => setCampaignOrder(e.target.value as StoreSortOrder)}
                  >
                    {ORDER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(() => {
                const visibleCampWorks = applyCampaignFilters(
                  filterVisibleWorks(campaignData?.works || [])
                );
                if (campaignData && visibleCampWorks.length > 0) {
                  return (
                    <>
                      <div className="dl-grid">
                        {visibleCampWorks.map((w) => renderCard(w))}
                      </div>
                      {campaignData.hasMore && (
                    <div className="dl-load-more-wrap">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={campaignLoadingMore}
                        onClick={() => void handleLoadMoreCampaign()}
                      >
                        {campaignLoadingMore ? (
                          <>
                            <Loader2 size={14} className="spin" /> 正在加载更多...
                          </>
                        ) : (
                          '加载更多作品'
                        )}
                      </button>
                    </div>
                      )}
                    </>
                  );
                }
                return (
                  <div className="dl-store-empty">
                    {hasCampFilter ? (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                        <span>当前已加载作品中没有符合筛选条件的结果</span>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={resetCampFilters}>
                            重置筛选条件
                          </button>
                          {campaignData?.hasMore && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={campaignLoadingMore}
                              onClick={() => void handleLoadMoreCampaign()}
                            >
                              {campaignLoadingMore ? '加载中...' : '加载更多活动作品'}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      '暂无促销活动作品'
                    )}
                  </div>
                );
              })()}
            </div>
          ) : route.kind === 'top' ? (
            /* Native DLsite TOP Homepage */
            <div className="dl-home-sections">
              {activeFloor === 'doujin' && homeCampaigns.length > 0 && (() => {
                const canSlide = homeCampaigns.length > 1;
                // Seamless infinite loop track: [clone(last), ...realSlides, clone(first)]
                const renderedSlides = canSlide
                  ? [
                      { camp: homeCampaigns[homeCampaigns.length - 1], key: `clone-prev-${homeCampaigns[homeCampaigns.length - 1].url}` },
                      ...homeCampaigns.map((camp, i) => ({ camp, key: `real-${i}-${camp.url}` })),
                      { camp: homeCampaigns[0], key: `clone-next-${homeCampaigns[0].url}` }
                    ]
                  : [{ camp: homeCampaigns[0], key: `single-${homeCampaigns[0].url}` }];
                const safeTrackIdx = canSlide
                  ? Math.max(0, Math.min(renderedSlides.length - 1, campaignTrackIdx))
                  : 0;
                const activeDotIdx = canSlide
                  ? (((safeTrackIdx - 1) % homeCampaigns.length) + homeCampaigns.length) %
                    homeCampaigns.length
                  : 0;

                const handleCarouselPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
                  if (!canSlide || e.button !== 0) return;
                  const targetEl = e.target as HTMLElement | null;
                  if (targetEl?.closest('.dl-campaign-nav-btn, .dl-campaign-dots')) return;

                  // If pointer starts while sitting on a clone boundary, snap cleanly first
                  if (campaignTrackIdxRef.current === 0) {
                    setCampaignInstantJump(true);
                    setCampaignTrackIdx(homeCampaigns.length);
                  } else if (campaignTrackIdxRef.current === homeCampaigns.length + 1) {
                    setCampaignInstantJump(true);
                    setCampaignTrackIdx(1);
                  }

                  const pointerId = e.pointerId;
                  const startX = e.clientX;
                  const startY = e.clientY;
                  let deltaX = 0;
                  let moved = false;

                  const onMove = (ev: PointerEvent) => {
                    if (ev.pointerId !== pointerId) return;
                    const dx = ev.clientX - startX;
                    const dy = ev.clientY - startY;
                    if (!moved) {
                      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
                      if (Math.abs(dy) > Math.abs(dx) * 1.2) {
                        cleanup();
                        return;
                      }
                      moved = true;
                      setCampaignDragging(true);
                    }
                    deltaX = dx;
                    setCampaignDragOffset(dx);
                  };

                  const cleanup = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                    window.removeEventListener('pointercancel', onUp);
                  };

                  const onUp = (ev: PointerEvent) => {
                    if (ev.pointerId !== pointerId) return;
                    cleanup();
                    if (moved) {
                      const width = campaignCarouselRef.current?.clientWidth || 720;
                      const threshold = Math.max(44, Math.min(110, width * 0.14));
                      setCampaignDragging(false);
                      setCampaignDragOffset(0);
                      setCampaignInstantJump(false);
                      if (Math.abs(deltaX) >= threshold) {
                        stepCampaignSlide(deltaX < 0 ? 1 : -1);
                      }
                      campaignSuppressClickRef.current = true;
                      window.setTimeout(() => {
                        campaignSuppressClickRef.current = false;
                      }, 120);
                    } else {
                      setCampaignInstantJump(false);
                    }
                  };

                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                  window.addEventListener('pointercancel', onUp);
                };

                return (
                  <div
                    ref={campaignCarouselRef}
                    className={`dl-campaign-carousel ${canSlide ? 'has-multi' : ''} ${campaignDragging ? 'is-dragging' : ''} ${campaignInstantJump ? 'is-instant' : ''}`}
                    onMouseEnter={() => setCampaignHovered(true)}
                    onMouseLeave={() => setCampaignHovered(false)}
                    onPointerDown={handleCarouselPointerDown}
                    onWheel={(e) => {
                      if (!canSlide) return;
                      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 18) {
                        const now = Date.now();
                        if (now - campaignLastWheelTsRef.current < 420) return;
                        campaignLastWheelTsRef.current = now;
                        stepCampaignSlide(e.deltaX > 0 ? 1 : -1);
                      }
                    }}
                  >
                    <div
                      className="dl-campaign-carousel-track"
                      style={{
                        transform: campaignDragOffset
                          ? `translateX(calc(-${safeTrackIdx * 100}% + ${campaignDragOffset}px))`
                          : `translateX(-${safeTrackIdx * 100}%)`
                      }}
                      onTransitionEnd={handleCampaignTransitionEnd}
                    >
                      {renderedSlides.map(({ camp, key }) => (
                        <div
                          key={key}
                          className="dl-campaign-steam-banner dl-campaign-carousel-slide"
                          style={{ backgroundColor: camp.bgColor || '#4d0a35' }}
                          onClick={() => {
                            if (campaignSuppressClickRef.current) return;
                            onNavigate({
                              kind: 'campaign',
                              floor: activeFloor,
                              campaignUrl: camp.url,
                              campaign: camp
                            });
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onNavigate({
                                kind: 'campaign',
                                floor: activeFloor,
                                campaignUrl: camp.url,
                                campaign: camp
                              });
                            }
                          }}
                        >
                          {(camp.heroImageUrl || camp.bannerImageUrl) && (
                            <img
                              className="dl-campaign-steam-bg"
                              src={camp.heroImageUrl || camp.bannerImageUrl}
                              alt={camp.title}
                              draggable={false}
                            />
                          )}
                          <div className="dl-campaign-steam-scrim" />
                          <div className="dl-campaign-steam-content">
                            <div className="dl-campaign-steam-text">
                              {camp.subcopy && (
                                <div className="dl-campaign-steam-sub">{camp.subcopy}</div>
                              )}
                              <div className="dl-campaign-steam-title">{camp.title}</div>
                              {(camp.periodText || camp.limitText) && (
                                <div className="dl-campaign-steam-period">
                                  {camp.periodText || camp.limitText}
                                </div>
                              )}
                            </div>
                            <span className="dl-campaign-steam-cta">
                              立即查看活动 <ChevronRight size={15} />
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                    {canSlide && (
                      <>
                        <button
                          type="button"
                          className="dl-campaign-nav-btn left"
                          aria-label="上一个活动"
                          onClick={(e) => {
                            e.stopPropagation();
                            stepCampaignSlide(-1);
                          }}
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <button
                          type="button"
                          className="dl-campaign-nav-btn right"
                          aria-label="下一个活动"
                          onClick={(e) => {
                            e.stopPropagation();
                            stepCampaignSlide(1);
                          }}
                        >
                          <ChevronRight size={16} />
                        </button>
                        <div
                          className="dl-campaign-dots"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {homeCampaigns.map((c, idx) => (
                            <button
                              key={c.url}
                              type="button"
                              className={`dl-campaign-dot ${idx === activeDotIdx ? 'active' : ''}`}
                              aria-label={c.title}
                              onClick={() => jumpCampaignToDot(idx)}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}
              {homeData && homeData.sections && homeData.sections.length > 0 ? (
                homeData.sections.map((section) => {
                  const isPink = section.headerStyle === 'pink';
                  if (section.kind === 'campaign_groups') {
                    const groups = (section.campaignGroups || [])
                      .map((cg) => ({
                        ...cg,
                        items: filterVisibleWorks(cg.items)
                      }))
                      .filter((cg) => cg.items.length > 0);
                    if (groups.length === 0) return null;
                    return (
                      <section key={section.id} className="dl-home-sec">
                        <div className={`dl-home-sec-head ${isPink ? 'is-pink' : ''}`}>
                          <div className="dl-home-sec-title-wrap">
                            {!isPink && <span className="dl-home-sec-bar" />}
                            {renderHomeSectionIcon(section.icon, isPink)}
                            <h3 className="dl-home-sec-title">{section.title}</h3>
                          </div>
                          {section.moreAction && (
                            <button
                              type="button"
                              className={`dl-home-sec-more ${isPink ? 'is-pink' : ''}`}
                              onClick={() => handleHomeMoreAction(section.moreAction)}
                            >
                              <span>{section.moreLabel || '查看全部'}</span>
                              <ChevronRight size={14} />
                            </button>
                          )}
                        </div>
                        <StoreHorizontalShelf
                          resetKey={`${site}-${activeFloor}-${section.id}`}
                          className="dl-camp-group-shelf"
                        >
                          {groups.map((cg) => (
                            <div key={cg.id} className="dl-camp-group-card">
                              <div
                                className="dl-camp-group-head"
                                role="button"
                                tabIndex={0}
                                onClick={() => handleOpenCampaignGroup(cg)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleOpenCampaignGroup(cg);
                                  }
                                }}
                              >
                                <div className="dl-camp-group-meta">
                                  {cg.label && <span className="dl-camp-group-badge">{cg.label}</span>}
                                  {cg.periodText && (
                                    <span className="dl-camp-group-period">{cg.periodText}</span>
                                  )}
                                </div>
                                <div className="dl-camp-group-title" title={cg.title}>
                                  {cg.title}
                                </div>
                              </div>
                              <div className="dl-camp-group-works">
                                {cg.items.slice(0, 3).map((w) => {
                                  const pf = formatPrice(w, locale);
                                  return (
                                    <div
                                      key={w.workId}
                                      className="dl-camp-mini-work"
                                      onClick={() =>
                                        onNavigate({ kind: 'work', floor: activeFloor, work: w })
                                      }
                                    >
                                      <div className="dl-camp-mini-cover-wrap">
                                        {w.coverUrl ? (
                                          <img
                                            src={w.coverUrl}
                                            alt={w.title}
                                            loading="lazy"
                                            draggable={false}
                                          />
                                        ) : (
                                          <div className="dl-card-cover-empty">{w.workId}</div>
                                        )}
                                        {w.discountRate > 0 && (
                                          <span className="dl-camp-mini-off">
                                            {w.discountRate}%OFF
                                          </span>
                                        )}
                                      </div>
                                      <div className="dl-camp-mini-title" title={w.title}>
                                        {w.title}
                                      </div>
                                      <div className="dl-camp-mini-price">{pf.current}</div>
                                    </div>
                                  );
                                })}
                              </div>
                              <button
                                type="button"
                                className="dl-camp-group-foot-btn"
                                onClick={() => handleOpenCampaignGroup(cg)}
                              >
                                <span>查看活动专题</span>
                                <ChevronRight size={13} />
                              </button>
                            </div>
                          ))}
                        </StoreHorizontalShelf>
                      </section>
                    );
                  }

                  if (section.kind === 'latest_feed') {
                    const typeFilterOpts: Array<{
                      key: 'all' | 'comic' | 'cg' | 'game_video' | 'voice' | 'other';
                      label: string;
                    }> = [
                      { key: 'all', label: '全部' },
                      { key: 'comic', label: '漫画' },
                      { key: 'cg', label: 'CG・插画' },
                      { key: 'game_video', label: '游戏・视频' },
                      { key: 'voice', label: '音声・ASMR・音乐' },
                      { key: 'other', label: '其他' }
                    ];
                    const ageFilterOpts: Array<{
                      key: 'all' | 'general' | 'adult';
                      label: string;
                    }> = [
                      { key: 'all', label: '全部' },
                      { key: 'general', label: '全年龄' },
                      { key: 'adult', label: '成人向' }
                    ];

                    const hasAnyFilter =
                      latestTypeFilter !== 'all' ||
                      (section.showAgeFilter && latestAgeFilter !== 'all') ||
                      latestExcludePartialAi;

                    const mergedBaseGroups: StoreHomeReleaseGroup[] = [];
                    const seenGroupIds = new Set<string>();
                    for (const rg of [
                      ...(section.releaseGroups || []),
                      ...(extraReleaseGroups[section.id] || [])
                    ]) {
                      if (seenGroupIds.has(rg.id)) continue;
                      seenGroupIds.add(rg.id);
                      mergedBaseGroups.push(rg);
                    }

                    const oldestJstDate = mergedBaseGroups
                      .map((rg) => rg.jstDate)
                      .filter((d): d is string => Boolean(d))
                      .sort()[0];

                    const handleLoadOlderReleaseGroups = async () => {
                      if (!oldestJstDate || loadingMoreReleaseSec === section.id) return;
                      setLoadingMoreReleaseSec(section.id);
                      try {
                        const older = await window.dlsiteApi.fetchStoreLatestReleaseGroups(
                          site,
                          activeFloor,
                          oldestJstDate,
                          2
                        );
                        if (older.length === 0) {
                          setNoMoreReleaseSec((prev) => ({ ...prev, [section.id]: true }));
                          onNotify?.('已加载全部近期发售批次');
                        } else {
                          setExtraReleaseGroups((prev) => {
                            const existing = prev[section.id] || [];
                            const seen = new Set([
                              ...(section.releaseGroups || []).map((g) => g.id),
                              ...existing.map((g) => g.id)
                            ]);
                            const appended = older.filter((g) => !seen.has(g.id));
                            if (appended.length === 0) {
                              setNoMoreReleaseSec((nm) => ({ ...nm, [section.id]: true }));
                              return prev;
                            }
                            return { ...prev, [section.id]: [...existing, ...appended] };
                          });
                        }
                      } catch (err) {
                        onNotify?.(
                          `加载更多发售作品失败：${err instanceof Error ? err.message : String(err)}`
                        );
                      } finally {
                        setLoadingMoreReleaseSec('');
                      }
                    };

                    const filteredGroups = mergedBaseGroups
                      .map((rg) => {
                        const baseVisible = filterVisibleWorks(rg.items);
                        const filtered = baseVisible.filter((w) => {
                          if (!matchesLatestTypeFilter(w, latestTypeFilter)) return false;
                          if (section.showAgeFilter && latestAgeFilter !== 'all') {
                            const age = w.ageRating || (w.siteId === 'home' ? 'all' : 'r18');
                            if (latestAgeFilter === 'general' && age !== 'all') return false;
                            if (latestAgeFilter === 'adult' && age === 'all') return false;
                          }
                          if (latestExcludePartialAi && w.aiType === 'partial') return false;
                          return true;
                        });
                        return {
                          ...rg,
                          items: filtered,
                          displayCount: hasAnyFilter
                            ? filtered.length
                            : rg.totalCount && rg.totalCount > filtered.length
                              ? rg.totalCount
                              : filtered.length
                        };
                      })
                      .filter((rg) => rg.items.length > 0);

                    const isFetchingMore = loadingMoreReleaseSec === section.id;
                    const reachedEnd = Boolean(noMoreReleaseSec[section.id]);

                    return (
                      <section key={section.id} className="dl-home-sec dl-latest-feed-sec">
                        <div className="dl-latest-sec-head">
                          <h3 className="dl-latest-sec-title">{section.title}</h3>
                          {section.moreAction && (
                            <button
                              type="button"
                              className="dl-home-sec-more"
                              onClick={() => handleHomeMoreAction(section.moreAction)}
                            >
                              <span>{section.moreLabel || '查看发售日历'}</span>
                              <ChevronRight size={14} />
                            </button>
                          )}
                        </div>

                        <div className="dl-latest-filter-bar">
                          <div className="dl-latest-filter-group">
                            <span className="dl-latest-filter-label">作品形式：</span>
                            {typeFilterOpts.map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                className={`dl-latest-filter-btn ${
                                  latestTypeFilter === opt.key ? 'active' : ''
                                }`}
                                onClick={() => setLatestTypeFilter(opt.key)}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>

                          {section.showAgeFilter && (
                            <div className="dl-latest-filter-group">
                              <span className="dl-latest-filter-label">对象年龄：</span>
                              {ageFilterOpts.map((opt) => (
                                <button
                                  key={opt.key}
                                  type="button"
                                  className={`dl-latest-filter-btn ${
                                    latestAgeFilter === opt.key ? 'active' : ''
                                  }`}
                                  onClick={() => setLatestAgeFilter(opt.key)}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}

                          <label className="dl-latest-ai-check">
                            <input
                              type="checkbox"
                              checked={latestExcludePartialAi}
                              onChange={(e) => setLatestExcludePartialAi(e.target.checked)}
                            />
                            <span>排除部分使用AI的作品</span>
                          </label>
                        </div>

                        {filteredGroups.length === 0 ? (
                          <div className="dl-latest-empty">
                            <span>当前筛选条件下暂无最新发售作品</span>
                            {hasAnyFilter && (
                              <button
                                type="button"
                                className="dl-latest-reset-btn"
                                onClick={() => {
                                  setLatestTypeFilter('all');
                                  setLatestAgeFilter('all');
                                  setLatestExcludePartialAi(false);
                                }}
                              >
                                重置筛选
                              </button>
                            )}
                          </div>
                        ) : (
                          filteredGroups.map((rg) => {
                            const visibleLimit = releaseGroupVisibleCounts[rg.id] || 12;
                            const visibleSlice = rg.items.slice(0, visibleLimit);
                            const remainingLoaded = rg.items.length - visibleSlice.length;
                            const hasMoreOnCalendar =
                              !hasAnyFilter &&
                              remainingLoaded <= 0 &&
                              rg.displayCount > rg.items.length &&
                              Boolean(rg.jstDate) &&
                              activeFloor === 'doujin';
                            const shortLabel = rg.batchShortLabel || rg.jstDate || '该时段';

                            return (
                              <div key={rg.id} className="dl-latest-batch">
                                <div className="dl-latest-batch-bar">
                                  {rg.title} ({rg.displayCount}件)
                                </div>
                                <div className="dl-latest-grid">
                                  {visibleSlice.map((item) =>
                                    renderHomeDetailedCard(item, Boolean(section.showAgeFilter))
                                  )}
                                </div>
                                {(remainingLoaded > 0 || hasMoreOnCalendar) && (
                                  <div className="dl-latest-batch-more-wrap">
                                    {remainingLoaded > 0 ? (
                                      <button
                                        type="button"
                                        className="dl-latest-batch-more-btn"
                                        onClick={() =>
                                          setReleaseGroupVisibleCounts((prev) => ({
                                            ...prev,
                                            [rg.id]: (prev[rg.id] || 12) + 24
                                          }))
                                        }
                                      >
                                        显示更多{shortLabel}发售的作品
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="dl-latest-batch-more-btn"
                                        onClick={() => {
                                          if (rg.jstDate) {
                                            setCalendarDate(rg.jstDate);
                                            const [cy, cm] = rg.jstDate.split('-').map(Number);
                                            if (cy && cm) setCalendarViewYm({ year: cy, month: cm });
                                          }
                                          onNavigate({
                                            kind: 'category',
                                            floor: activeFloor,
                                            mode: 'calendar',
                                            label: '发售日历'
                                          });
                                        }}
                                      >
                                        在发售日历查看{shortLabel}全部 {rg.displayCount} 件作品
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}

                        {oldestJstDate && !reachedEnd && (
                          <div className="dl-latest-more-footer">
                            <button
                              type="button"
                              className="dl-latest-more-wide-btn"
                              disabled={isFetchingMore}
                              onClick={() => void handleLoadOlderReleaseGroups()}
                            >
                              {isFetchingMore ? (
                                <>
                                  <Loader2 size={15} className="spin" />
                                  <span>正在加载更早日期的作品...</span>
                                </>
                              ) : (
                                <>
                                  <span>查看更多{section.title}</span>
                                  <ChevronDown size={15} className="dl-latest-more-wide-icon" />
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        <div className="dl-latest-backtop-row">
                          <button
                            type="button"
                            className="dl-latest-backtop-btn"
                            onClick={() =>
                              mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
                            }
                          >
                            <span className="dl-latest-backtop-circle">
                              <ChevronUp size={11} />
                            </span>
                            <span>返回页面顶部</span>
                          </button>
                        </div>
                      </section>
                    );
                  }

                  if (section.kind === 'detailed_tabs') {
                    const visibleTabs = (section.tabs || [])
                      .map((t) => ({
                        ...t,
                        items: filterVisibleWorks(t.items)
                      }))
                      .filter((t) => t.items.length > 0);
                    if (visibleTabs.length === 0) return null;
                    const chosenKey = sectionActiveTabs[section.id];
                    const activeTab =
                      visibleTabs.find((t) => t.key === chosenKey) || visibleTabs[0];
                    const effectiveMore = activeTab.moreAction || section.moreAction;

                    return (
                      <section key={section.id} className="dl-home-sec dl-latest-feed-sec">
                        <div className="dl-latest-sec-head">
                          <h3 className="dl-latest-sec-title">{section.title}</h3>
                          {effectiveMore && (
                            <button
                              type="button"
                              className="dl-home-sec-more"
                              onClick={() => handleHomeMoreAction(effectiveMore)}
                            >
                              <span>{section.moreLabel || '查看全部'}</span>
                              <ChevronRight size={14} />
                            </button>
                          )}
                        </div>
                        {visibleTabs.length > 1 && (
                          <div className="dl-latest-filter-bar">
                            <div className="dl-latest-filter-group">
                              <span className="dl-latest-filter-label">分类：</span>
                              {visibleTabs.map((tab) => (
                                <button
                                  key={tab.key}
                                  type="button"
                                  className={`dl-latest-filter-btn ${
                                    tab.key === activeTab.key ? 'active' : ''
                                  }`}
                                  onClick={() =>
                                    setSectionActiveTabs((prev) => ({
                                      ...prev,
                                      [section.id]: tab.key
                                    }))
                                  }
                                >
                                  {tab.label} ({tab.items.length})
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="dl-latest-grid">
                          {activeTab.items.map((item) => renderHomeDetailedCard(item))}
                        </div>
                      </section>
                    );
                  }

                  if (section.kind === 'tabs') {
                    const visibleTabs = (section.tabs || [])
                      .map((t) => ({
                        ...t,
                        items: filterVisibleWorks(t.items)
                      }))
                      .filter((t) => t.items.length > 0);
                    if (visibleTabs.length === 0) return null;
                    const chosenKey = sectionActiveTabs[section.id];
                    const activeTab =
                      visibleTabs.find((t) => t.key === chosenKey) || visibleTabs[0];
                    const effectiveMore = activeTab.moreAction || section.moreAction;

                    return (
                      <section key={section.id} className="dl-home-sec">
                        <div className={`dl-home-sec-head ${isPink ? 'is-pink' : ''}`}>
                          <div className="dl-home-sec-title-wrap">
                            {!isPink && <span className="dl-home-sec-bar" />}
                            {renderHomeSectionIcon(section.icon, isPink)}
                            <h3 className="dl-home-sec-title">{section.title}</h3>
                          </div>
                          {effectiveMore && (
                            <button
                              type="button"
                              className={`dl-home-sec-more ${isPink ? 'is-pink' : ''}`}
                              onClick={() => handleHomeMoreAction(effectiveMore)}
                            >
                              <span>{section.moreLabel || '查看全部'}</span>
                              <ChevronRight size={14} />
                            </button>
                          )}
                        </div>
                        {visibleTabs.length > 1 && (
                          <div className="dl-home-sec-tabs" role="tablist">
                            {visibleTabs.map((tab) => (
                              <button
                                key={tab.key}
                                type="button"
                                role="tab"
                                aria-selected={tab.key === activeTab.key}
                                className={`dl-home-sec-tab ${
                                  tab.key === activeTab.key ? 'active' : ''
                                }`}
                                onClick={() =>
                                  setSectionActiveTabs((prev) => ({
                                    ...prev,
                                    [section.id]: tab.key
                                  }))
                                }
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>
                        )}
                        <StoreHorizontalShelf
                          resetKey={`${site}-${activeFloor}-${section.id}-${activeTab.key}`}
                        >
                          {activeTab.items.map((item, idx) =>
                            renderHomeSliderCard(
                              item,
                              activeTab.showRankBadge ?? section.showRankBadge ? idx : undefined
                            )
                          )}
                        </StoreHorizontalShelf>
                      </section>
                    );
                  }

                  const visibleItems = filterVisibleWorks(section.items || []);
                  if (visibleItems.length === 0) return null;
                  return (
                    <section key={section.id} className="dl-home-sec">
                      <div className={`dl-home-sec-head ${isPink ? 'is-pink' : ''}`}>
                        <div className="dl-home-sec-title-wrap">
                          {!isPink && <span className="dl-home-sec-bar" />}
                          {renderHomeSectionIcon(section.icon, isPink)}
                          <h3 className="dl-home-sec-title">{section.title}</h3>
                        </div>
                        {section.moreAction && (
                          <button
                            type="button"
                            className={`dl-home-sec-more ${isPink ? 'is-pink' : ''}`}
                            onClick={() => handleHomeMoreAction(section.moreAction)}
                          >
                            <span>{section.moreLabel || '查看全部'}</span>
                            <ChevronRight size={14} />
                          </button>
                        )}
                      </div>
                      <StoreHorizontalShelf resetKey={`${site}-${activeFloor}-${section.id}`}>
                        {visibleItems.map((item, idx) =>
                          renderHomeSliderCard(item, section.showRankBadge ? idx : undefined)
                        )}
                      </StoreHorizontalShelf>
                    </section>
                  );
                })
              ) : homeData ? (
                <div className="dl-store-empty">
                  <p>当前分区暂无数据，请切换其他分区或检查代理连接。</p>
                </div>
              ) : null}
            </div>
          ) : route.kind === 'category' && route.mode === 'announce' ? (
            /* Dedicated DLsite Announce / Upcoming Page (left 7-day ranking + right date tabs & 2-col cards) */
            <div className="dl-announce-layout">
              {/* Left column: 7-Day Upcoming Ranking */}
              <aside className="dl-announce-rank-aside">
                <div className="dl-announce-rank-header">
                  <Crown size={15} className="dl-announce-rank-header-icon" />
                  <span>7日预告排行榜</span>
                </div>
                <div className="dl-announce-rank-tabs">
                  {(['第1～10名', '第11～20名', '第21～30名'] as const).map((label, idx) => (
                    <button
                      key={label}
                      type="button"
                      className={`dl-announce-rank-tab ${announceRankTab === idx ? 'active' : ''}`}
                      onClick={() => setAnnounceRankTab(idx as 0 | 1 | 2)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="dl-announce-rank-list">
                  {(announceData?.ranking || [])
                    .slice(announceRankTab * 10, announceRankTab * 10 + 10)
                    .map((rk) => (
                      <div key={`${rk.rank}-${rk.workId}`} className="dl-announce-rank-row">
                        <div
                          className="dl-announce-rank-thumb-wrap"
                          onClick={() =>
                            onNavigate({
                              kind: 'work',
                              floor: activeFloor,
                              work: {
                                workId: rk.workId,
                                title: rk.title,
                                circleName: rk.circleName,
                                makerId: rk.makerId,
                                workType: 'other',
                                dlsiteTypeCode: '',
                                siteId: rk.siteId,
                                coverUrl: rk.coverUrl,
                                productUrl: rk.productUrl,
                                price: 0,
                                officialPrice: 0,
                                discountRate: 0,
                                tags: [],
                                sampleImages: [],
                                summary: '',
                                remoteUpdatedAt: '',
                                isOwned: false
                              }
                            })
                          }
                        >
                          {rk.coverUrl ? (
                            <img
                              className="dl-announce-rank-thumb"
                              src={rk.coverUrl}
                              alt={rk.title}
                              loading="lazy"
                            />
                          ) : (
                            <div className="dl-announce-rank-thumb-empty" />
                          )}
                        </div>
                        <div className="dl-announce-rank-info">
                          <span
                            className={`dl-announce-rank-badge ${
                              rk.rank === 1
                                ? 'gold'
                                : rk.rank === 2
                                  ? 'silver'
                                  : rk.rank === 3
                                    ? 'bronze'
                                    : ''
                            }`}
                          >
                            {rk.rank}
                          </span>
                          <button
                            type="button"
                            className="dl-announce-rank-title"
                            onClick={() =>
                              onNavigate({
                                kind: 'work',
                                floor: activeFloor,
                                work: {
                                  workId: rk.workId,
                                  title: rk.title,
                                  circleName: rk.circleName,
                                  makerId: rk.makerId,
                                  workType: 'other',
                                  dlsiteTypeCode: '',
                                  siteId: rk.siteId,
                                  coverUrl: rk.coverUrl,
                                  productUrl: rk.productUrl,
                                  price: 0,
                                  officialPrice: 0,
                                  discountRate: 0,
                                  tags: [],
                                  sampleImages: [],
                                  summary: '',
                                  remoteUpdatedAt: '',
                                  isOwned: false
                                }
                              })
                            }
                            title={rk.title}
                          >
                            {rk.title}
                          </button>
                          {rk.circleName && (
                            <button
                              type="button"
                              className="dl-announce-rank-circle"
                              onClick={() => {
                                if (rk.makerId) {
                                  onNavigate({
                                    kind: 'circle',
                                    floor: activeFloor,
                                    makerId: rk.makerId,
                                    circleName: rk.circleName
                                  });
                                }
                              }}
                            >
                              {rk.circleName}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
                {(announceData?.ranking?.length || 0) > 0 && (
                  <div className="dl-announce-rank-footer">
                    <button
                      type="button"
                      className="dl-announce-rank-more-btn"
                      onClick={() =>
                        onNavigate({
                          kind: 'category',
                          floor: activeFloor,
                          mode: 'announce_ranking',
                          label: '7日预告排行榜'
                        })
                      }
                    >
                      <span>查看完整榜单</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </aside>

              {/* Right main area: Announce tabs, dates & 2-col cards */}
              <div className="dl-announce-main">
                <div className="dl-announce-header">
                  <h2 className="dl-announce-heading">
                    <span className="dl-announce-heading-mark" />
                    发售预告作品
                  </h2>
                  <p className="dl-announce-disclaimer">
                    预定发售日期是由社团自行决定的，DLsite并不保证准时发售。预定发售日期可能会因社团的开发制作延期、中止等原因发生变更。
                  </p>
                </div>

                <div className="dl-announce-tabs">
                  <button
                    type="button"
                    className={`dl-announce-tab ${announceMode === 'day' ? 'active' : ''}`}
                    onClick={() => {
                      setAnnounceMode('day');
                      setAnnouncePageUrl('');
                    }}
                  >
                    按预告开始日期搜索
                  </button>
                  <button
                    type="button"
                    className={`dl-announce-tab ${announceMode === 'release' ? 'active' : ''}`}
                    onClick={() => {
                      setAnnounceMode('release');
                      setAnnouncePageUrl('');
                    }}
                  >
                    按预定发售日期搜索
                  </button>
                </div>

                {announceData && announceData.dateOptions.length > 0 && (
                  <div className="dl-announce-datebar">
                    {announceData.dateOptions.map((opt, idx) => (
                      <button
                        key={`${opt.url}-${idx}`}
                        type="button"
                        className={`dl-announce-date-pill ${opt.active ? 'active' : ''}`}
                        onClick={() => {
                          if (!opt.active && opt.url) {
                            setAnnouncePageUrl(opt.url);
                          }
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}

                {announceData?.subDateOptions && announceData.subDateOptions.length > 0 && (
                  <div className="dl-announce-subdatebar">
                    {announceData.subDateOptions.map((opt, idx) => (
                      <button
                        key={`${opt.url}-${idx}`}
                        type="button"
                        className={`dl-announce-date-pill ${opt.active ? 'active' : ''}`}
                        onClick={() => {
                          if (!opt.active && opt.url) {
                            setAnnouncePageUrl(opt.url);
                          }
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}

                {announceData?.sectionTitle && (
                  <div className="dl-announce-section-bar">
                    <span className="dl-announce-section-dot" />
                    <span>{announceData.sectionTitle}</span>
                  </div>
                )}

                {announceData &&
                announceData.works.filter((aw) => !doesWorkMatchExcludedTags(aw, excludedTags)).length > 0 ? (
                  <div className="dl-announce-grid">
                    {announceData.works
                      .filter((aw) => !doesWorkMatchExcludedTags(aw, excludedTags))
                      .map((aw: StoreAnnounceWorkItem) => {
                      const isWished = wishedIds.has(aw.workId);
                      const asStoreWork: StoreWorkItem = {
                        workId: aw.workId,
                        title: aw.title,
                        circleName: aw.circleName,
                        makerId: aw.makerId,
                        workType: aw.workType,
                        dlsiteTypeCode: '',
                        siteId: aw.siteId,
                        coverUrl: aw.coverUrl,
                        productUrl: aw.productUrl,
                        price: 0,
                        officialPrice: 0,
                        discountRate: 0,
                        tags: aw.tags,
                        sampleImages: [],
                        summary: aw.description || '',
                        remoteUpdatedAt: aw.expectedDate || '',
                        isOwned: false
                      };
                      return (
                        <div key={aw.workId} className="dl-announce-card">
                          <div className="dl-announce-card-left">
                            <div
                              className="dl-announce-thumb-wrap"
                              onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: asStoreWork })}
                              role="button"
                              tabIndex={0}
                            >
                              {aw.coverUrl ? (
                                <img
                                  className="dl-announce-thumb"
                                  src={aw.coverUrl}
                                  alt={aw.title}
                                  loading="lazy"
                                />
                              ) : (
                                <div className="dl-announce-thumb-empty">暂无封面</div>
                              )}
                            </div>
                            {aw.categoryLabel && (
                              <div className="dl-announce-cat-pill">{aw.categoryLabel}</div>
                            )}
                          </div>

                          <div className="dl-announce-card-body">
                            {aw.expectedDate && (
                              <div className="dl-announce-expected">{aw.expectedDate}</div>
                            )}
                            {aw.badges.length > 0 && (
                              <div className="dl-announce-badges">
                                {aw.badges.map((b) => (
                                  <span key={b} className="dl-announce-badge">
                                    {b}
                                  </span>
                                ))}
                              </div>
                            )}
                            <button
                              type="button"
                              className="dl-announce-title"
                              onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: asStoreWork })}
                              title={aw.title}
                            >
                              {aw.title}
                            </button>
                            {aw.circleName && (
                              <button
                                type="button"
                                className="dl-announce-circle"
                                onClick={() => {
                                  if (aw.makerId) {
                                    onNavigate({
                                      kind: 'circle',
                                      floor: activeFloor,
                                      makerId: aw.makerId,
                                      circleName: aw.circleName
                                    });
                                  }
                                }}
                              >
                                {aw.circleName}
                              </button>
                            )}
                            <div className="dl-announce-price">
                              {aw.priceText || '未定'}
                            </div>
                            {aw.description && (
                              <p className="dl-announce-desc">{aw.description}</p>
                            )}
                            {aw.tags.length > 0 && (
                              <div className="dl-announce-tags">
                                {aw.tags.slice(0, 6).map((tg) => (
                                  <span key={tg} className="dl-announce-tag">
                                    {tg}
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="dl-announce-footer">
                              <span className="dl-announce-wishcount">
                                {typeof aw.wishlistCount === 'number'
                                  ? `收藏数: ${aw.wishlistCount}`
                                  : ''}
                              </span>
                              <div className="dl-announce-actions">
                                {aw.hasTrial && (
                                  <button
                                    type="button"
                                    className="dl-announce-preview-btn"
                                    onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: asStoreWork })}
                                  >
                                    免费预览
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={`dl-announce-star-btn ${isWished ? 'active' : ''}`}
                                  title={isWished ? '取消收藏' : '加入收藏夹'}
                                  disabled={busyActionKey === `wish:${aw.workId}`}
                                  onClick={(e) => void handleToggleWishlist(e, aw.workId)}
                                >
                                  <Star size={14} fill={isWished ? 'currentColor' : 'none'} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="dl-store-empty">当前筛选条件下没有符合的作品</div>
                )}
              </div>
            </div>
          ) : route.kind === 'category' && route.mode === 'announce_ranking' ? (
            /* Full 7-Day Upcoming Ranking View */
            <div className="dl-home-sections">
              <div className="dl-section-head">
                <h3>
                  <Crown size={16} color="#d97706" /> 7日预告排行榜
                  <span className="dl-section-count">
                    （共 {announceData?.ranking?.length || 0} 部）
                  </span>
                </h3>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    onNavigate({
                      kind: 'category',
                      floor: activeFloor,
                      mode: 'announce',
                      label: '发售预告作品'
                    })
                  }
                >
                  <ChevronLeft size={14} /> 返回发售预告作品
                </button>
              </div>
              {announceData && announceData.ranking.length > 0 ? (
                <div className="dl-announce-full-grid">
                  {announceData.ranking.map((rk) => {
                    const isWished = wishedIds.has(rk.workId);
                    const asStoreWork: StoreWorkItem = {
                      workId: rk.workId,
                      title: rk.title,
                      circleName: rk.circleName,
                      makerId: rk.makerId,
                      workType: 'other',
                      dlsiteTypeCode: '',
                      siteId: rk.siteId,
                      coverUrl: rk.coverUrl,
                      productUrl: rk.productUrl,
                      price: 0,
                      officialPrice: 0,
                      discountRate: 0,
                      tags: [],
                      sampleImages: [],
                      summary: '',
                      remoteUpdatedAt: '',
                      isOwned: false
                    };
                    return (
                      <div key={`${rk.rank}-${rk.workId}`} className="dl-announce-full-card">
                        <div className="dl-announce-full-top">
                          <span
                            className={`dl-announce-rank-badge ${
                              rk.rank === 1
                                ? 'gold'
                                : rk.rank === 2
                                  ? 'silver'
                                  : rk.rank === 3
                                    ? 'bronze'
                                    : ''
                            }`}
                          >
                            {rk.rank}
                          </span>
                          <button
                            type="button"
                            className={`dl-announce-star-btn ${isWished ? 'active' : ''}`}
                            title={isWished ? '取消收藏' : '加入收藏夹'}
                            disabled={busyActionKey === `wish:${rk.workId}`}
                            onClick={(e) => void handleToggleWishlist(e, rk.workId)}
                          >
                            <Star size={14} fill={isWished ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                        <div
                          className="dl-announce-full-cover-wrap"
                          onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: asStoreWork })}
                        >
                          {rk.coverUrl ? (
                            <img
                              className="dl-announce-full-cover"
                              src={rk.coverUrl}
                              alt={rk.title}
                              loading="lazy"
                            />
                          ) : (
                            <div className="dl-announce-thumb-empty">暂无封面</div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="dl-announce-full-title"
                          onClick={() => onNavigate({ kind: 'work', floor: activeFloor, work: asStoreWork })}
                          title={rk.title}
                        >
                          {rk.title}
                        </button>
                        {rk.circleName && (
                          <button
                            type="button"
                            className="dl-announce-rank-circle"
                            onClick={() => {
                              if (rk.makerId) {
                                onNavigate({
                                  kind: 'circle',
                                  floor: activeFloor,
                                  makerId: rk.makerId,
                                  circleName: rk.circleName
                                });
                              }
                            }}
                          >
                            {rk.circleName}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="dl-store-empty">暂无预告排行榜数据</div>
              )}
            </div>
          ) : route.kind === 'category' && route.mode === 'calendar' ? (
            (() => {
              const { year, month } = calendarViewYm;
              const firstDayOfWeek = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
              const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
              const cells: Array<number | null> = [];
              for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
              for (let d = 1; d <= daysInMonth; d++) cells.push(d);
              while (cells.length % 7 !== 0) cells.push(null);

              const [todayY, todayM] = todayJstStr.split('-').map(Number);
              const canGoNextMonth = year < todayY || (year === todayY && month < todayM);

              const shiftCalendarMonth = (delta: number) => {
                const next = new Date(Date.UTC(year, month - 1 + delta, 1));
                const ny = next.getUTCFullYear();
                const nm = next.getUTCMonth() + 1;
                if (ny > todayY || (ny === todayY && nm > todayM)) return;
                setCalendarViewYm({ year: ny, month: nm });
              };

              const shiftCalendarDay = (delta: number) => {
                const [cy, cm, cd] = calendarDate.split('-').map(Number);
                const next = new Date(Date.UTC(cy, cm - 1, cd + delta));
                const ny = next.getUTCFullYear();
                const nm = next.getUTCMonth() + 1;
                const nd = next.getUTCDate();
                const nextStr = `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
                if (nextStr > todayJstStr) return;
                setCalendarDate(nextStr);
                setCalendarViewYm({ year: ny, month: nm });
              };

              const calCats: Array<{ key: StoreCalendarCategory; label: string }> = [
                { key: 'all', label: '全部' },
                { key: 'comic', label: '漫画' },
                { key: 'illust', label: 'CG・插画' },
                { key: 'game', label: '游戏・视频' },
                { key: 'voice', label: '音声・ASMR・音乐' },
                { key: 'etc', label: '其他' }
              ];

              const visibleCalWorks = filterVisibleWorks(calendarData?.works || []);
              const [selY, selM, selD] = calendarDate.split('-').map(Number);
              const headerLabel =
                calendarData?.sectionTitle ||
                `${selY}年 ${selM}月${selD}日 (${visibleCalWorks.length}部)`;

              return (
                <div className="dl-cal-layout">
                  {/* Left Calendar Sidebar */}
                  <aside className="dl-cal-sidebar">
                    <div className="dl-cal-box">
                      <div className="dl-cal-box-head">日历</div>
                      <div className="dl-cal-month-bar">
                        <button
                          type="button"
                          className="dl-cal-month-btn"
                          onClick={() => shiftCalendarMonth(-1)}
                          title="上个月"
                        >
                          &laquo;
                        </button>
                        <span className="dl-cal-month-label">
                          {year}年{month}月
                        </span>
                        <button
                          type="button"
                          className="dl-cal-month-btn"
                          disabled={!canGoNextMonth}
                          onClick={() => shiftCalendarMonth(1)}
                          title="下个月"
                        >
                          &raquo;
                        </button>
                      </div>
                      <div className="dl-cal-weekdays">
                        <span className="sun">日</span>
                        <span>一</span>
                        <span>二</span>
                        <span>三</span>
                        <span>四</span>
                        <span>五</span>
                        <span className="sat">六</span>
                      </div>
                      <div className="dl-cal-days">
                        {cells.map((day, idx) => {
                          if (!day) {
                            return <span key={`empty-${idx}`} className="dl-cal-day empty" />;
                          }
                          const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                          const isFuture = dateStr > todayJstStr;
                          const isSelected = dateStr === calendarDate;
                          const isToday = dateStr === todayJstStr;
                          const col = idx % 7;
                          return (
                            <button
                              key={dateStr}
                              type="button"
                              disabled={isFuture}
                              className={`dl-cal-day ${col === 0 ? 'sun' : col === 6 ? 'sat' : ''} ${
                                isSelected ? 'selected' : ''
                              } ${isToday ? 'today' : ''} ${isFuture ? 'future' : ''}`}
                              onClick={() => setCalendarDate(dateStr)}
                              title={dateStr}
                            >
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </aside>

                  {/* Right Main Calendar Content */}
                  <div className="dl-cal-main">
                    <div className="dl-cal-cat-tabs">
                      {calCats.map((cat) => (
                        <button
                          key={cat.key}
                          type="button"
                          className={`dl-cal-cat-tab ${calendarCategory === cat.key ? 'active' : ''}`}
                          onClick={() => setCalendarCategory(cat.key)}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>

                    <div className="dl-announce-section-bar dl-cal-date-bar">
                      <div className="dl-cal-date-bar-left">
                        <span className="dl-announce-section-dot" />
                        <span>{headerLabel}</span>
                      </div>
                      <div className="dl-cal-day-nav">
                        <button
                          type="button"
                          className="dl-cal-day-nav-btn"
                          onClick={() => shiftCalendarDay(-1)}
                        >
                          &laquo; 上一天
                        </button>
                        <button
                          type="button"
                          className="dl-cal-day-nav-btn"
                          disabled={calendarDate >= todayJstStr}
                          onClick={() => shiftCalendarDay(1)}
                        >
                          下一天 &raquo;
                        </button>
                      </div>
                    </div>

                    {visibleCalWorks.length > 0 ? (
                      <div className="dl-announce-grid">
                        {visibleCalWorks.map((cw) => {
                          const priceInfo = formatPrice(cw, locale);
                          return (
                            <div key={cw.workId} className="dl-announce-card dl-cal-card">
                              <div className="dl-announce-card-left">
                                <button
                                  type="button"
                                  className="dl-announce-thumb-wrap"
                                  onClick={() => onNavigate({ kind: 'work', work: cw })}
                                >
                                  {cw.coverUrl ? (
                                    <img
                                      src={cw.coverUrl}
                                      alt={cw.title}
                                      className="dl-announce-thumb"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <div className="dl-announce-thumb-empty">暂无封面</div>
                                  )}
                                </button>
                                {cw.categoryLabel && (
                                  <div className="dl-announce-cat-pill">{cw.categoryLabel}</div>
                                )}
                              </div>

                              <div className="dl-announce-card-body">
                                {cw.saleEndDate && (
                                  <div className="dl-cal-sale-end">{cw.saleEndDate}</div>
                                )}
                                {cw.isExclusive && (
                                  <div className="dl-announce-badges">
                                    <span className="dl-cal-exclusive-badge">专卖</span>
                                  </div>
                                )}
                                <button
                                  type="button"
                                  className="dl-announce-title"
                                  onClick={() => onNavigate({ kind: 'work', work: cw })}
                                >
                                  {cw.title}
                                </button>
                                {cw.circleName && (
                                  <button
                                    type="button"
                                    className="dl-announce-circle"
                                    onClick={() => {
                                      if (cw.makerId) {
                                        onNavigate({
                                          kind: 'circle',
                                          makerId: cw.makerId,
                                          circleName: cw.circleName
                                        });
                                      } else {
                                        onNavigate({
                                          kind: 'search',
                                          query: cw.circleName,
                                          filters: { scope: 'all' }
                                        });
                                      }
                                    }}
                                  >
                                    {cw.circleName}
                                  </button>
                                )}
                                <div className="dl-cal-price-row">
                                  <span className="dl-cal-price-now">{priceInfo.current}</span>
                                  {priceInfo.original && (
                                    <span className="dl-cal-price-orig">{priceInfo.original}</span>
                                  )}
                                  {cw.discountRate > 0 && (
                                    <span className="dl-cal-off-badge">{cw.discountRate}%OFF</span>
                                  )}
                                </div>
                                {cw.summary && <p className="dl-announce-desc">{cw.summary}</p>}
                                {cw.tags.length > 0 && (
                                  <div className="dl-announce-tags">
                                    {cw.tags.slice(0, 6).map((tg) => (
                                      <span key={tg} className="dl-announce-tag">
                                        {tg}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <div className="dl-cal-card-meta">
                                  {typeof cw.dlCount === 'number' && cw.dlCount > 0 && (
                                    <span className="dl-cal-sales">
                                      售出数: {cw.dlCount.toLocaleString('en-US')}
                                    </span>
                                  )}
                                  {typeof cw.rateAverage === 'number' && cw.rateAverage > 0 && (
                                    <span className="dl-cal-rating">
                                      <Star size={12} fill="#f59e0b" color="#f59e0b" />
                                      <span>{cw.rateAverage.toFixed(1)}</span>
                                      {typeof cw.rateCount === 'number' && cw.rateCount > 0 && (
                                        <span className="dl-cal-rating-cnt">({cw.rateCount})</span>
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="dl-store-empty">该日期暂无符合条件的发售作品</div>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            /* Category or Search Grid with inline Sort + Pagination */
            <div className="dl-home-sections">
              {route.kind === 'category' &&
                activeFloor === 'doujin' &&
                (route.mode === 'game' ||
                  route.mode === 'video' ||
                  route.mode === 'voice' ||
                  route.mode === 'comic' ||
                  route.mode === 'cg') &&
                filterVisibleWorks(categoryRanking).length > 0 && (() => {
                  const catLabelMap: Record<string, string> = {
                    game: '游戏',
                    video: '视频',
                    voice: '音声・ASMR',
                    comic: '漫画',
                    cg: 'CG・插画'
                  };
                  const catLabel = catLabelMap[route.mode] || route.label;
                  const visibleCatRank = filterVisibleWorks(categoryRanking);
                  return (
                    <section className="dl-cat-rank-box">
                      <div className="dl-cat-rank-head">
                        <div className="dl-cat-rank-title-wrap">
                          <span className="dl-announce-heading-mark" />
                          <h3 className="dl-cat-rank-title">
                            同人 {catLabel} 人气排行榜 (7日)
                          </h3>
                        </div>
                        <button
                          type="button"
                          className="dl-cat-rank-all-btn"
                          onClick={() =>
                            onNavigate({
                              kind: 'category',
                              floor: activeFloor,
                              mode: 'ranking',
                              label: `${catLabel} 人气排行榜 (7日)`,
                              filters: {
                                rankingCategory: route.mode as
                                  | 'game'
                                  | 'video'
                                  | 'voice'
                                  | 'comic'
                                  | 'cg'
                              }
                            })
                          }
                        >
                          <ChevronRight size={13} /> {catLabel} 查看所有排行
                        </button>
                      </div>
                      <div className="dl-cat-rank-carousel">
                        <button
                          type="button"
                          className="dl-cat-rank-arrow left"
                          aria-label="向左滚动"
                          onClick={() =>
                            categoryRankTrackRef.current?.scrollBy({
                              left: -620,
                              behavior: 'smooth'
                            })
                          }
                        >
                          <ChevronLeft size={18} />
                        </button>
                        <div className="dl-cat-rank-track" ref={categoryRankTrackRef}>
                          {visibleCatRank.map((item, idx) => {
                            const rankNo = idx + 1;
                            const pf = formatPrice(item, locale);
                            return (
                              <div key={`cat-rk-${item.workId}`} className="dl-cat-rank-card">
                                <div
                                  className={`dl-cat-rank-crown ${
                                    rankNo === 1
                                      ? 'gold'
                                      : rankNo === 2
                                        ? 'silver'
                                        : rankNo === 3
                                          ? 'bronze'
                                          : 'plain'
                                  }`}
                                >
                                  {rankNo <= 3 ? (
                                    <>
                                      <Crown size={14} />
                                      <span>{rankNo}</span>
                                    </>
                                  ) : (
                                    <span>{rankNo}</span>
                                  )}
                                </div>
                                <div
                                  className="dl-cat-rank-cover-wrap"
                                  onClick={() =>
                                    onNavigate({ kind: 'work', floor: activeFloor, work: item })
                                  }
                                >
                                  <img
                                    className="dl-cat-rank-cover"
                                    src={item.coverUrl}
                                    alt={item.title}
                                    loading="lazy"
                                  />
                                </div>
                                <div className="dl-cat-rank-type-pill">
                                  {TYPE_BADGE[item.workType] || catLabel}
                                </div>
                                <button
                                  type="button"
                                  className="dl-cat-rank-work-title"
                                  onClick={() =>
                                    onNavigate({ kind: 'work', floor: activeFloor, work: item })
                                  }
                                  title={item.title}
                                >
                                  {item.title}
                                </button>
                                {item.circleName && (
                                  <button
                                    type="button"
                                    className="dl-cat-rank-circle"
                                    onClick={() =>
                                      openCirclePage(item.makerId, item.circleName)
                                    }
                                    title={item.circleName}
                                  >
                                    {item.circleName}
                                  </button>
                                )}
                                <div className="dl-cat-rank-price-row">
                                  <span className="dl-cat-rank-price">{pf.current}</span>
                                  {pf.original && (
                                    <span className="dl-cat-rank-old-price">{pf.original}</span>
                                  )}
                                </div>
                                {typeof item.dlCount === 'number' && item.dlCount > 0 && (
                                  <div className="dl-cat-rank-sales">
                                    售出数: {item.dlCount.toLocaleString()}
                                  </div>
                                )}
                                {item.discountRate > 0 && (
                                  <span className="dl-cat-rank-off">
                                    {item.discountRate}%OFF
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          className="dl-cat-rank-arrow right"
                          aria-label="向右滚动"
                          onClick={() =>
                            categoryRankTrackRef.current?.scrollBy({
                              left: 620,
                              behavior: 'smooth'
                            })
                          }
                        >
                          <ChevronRight size={18} />
                        </button>
                      </div>
                    </section>
                  );
                })()}
              <div className="dl-section-head">
                <h3>
                  {route.kind === 'search'
                    ? route.query
                      ? `搜索结果：「${route.query}」`
                      : '筛选结果'
                    : route.label}
                  <span className="dl-section-count">
                    （已加载 {filterVisibleWorks(listItems).length} 部）
                  </span>
                </h3>

                <select
                  className="dl-filter-select"
                  value={route.filters?.order || order}
                  onChange={(e) => {
                    const nextOrder = e.target.value as StoreSortOrder;
                    setOrder(nextOrder);
                    if (route.kind === 'category') {
                      onNavigate({
                        ...route,
                        filters: { ...route.filters, order: nextOrder }
                      });
                    } else if (route.kind === 'search') {
                      onNavigate({
                        ...route,
                        filters: { ...route.filters, order: nextOrder }
                      });
                    }
                  }}
                >
                  {ORDER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              {filterVisibleWorks(listItems).length === 0 ? (
                <div className="dl-store-empty">
                  <p>{hideOwned && listItems.length > 0 ? '当前页作品均已购买（已隐藏）' : '没有找到匹配的作品'}</p>
                </div>
              ) : (
                <>
                  <div className="dl-grid">
                    {filterVisibleWorks(listItems).map((item, i) =>
                      renderCard(
                        item,
                        route.kind === 'category' && route.mode === 'ranking' ? i : undefined
                      )
                    )}
                  </div>

                  {hasMore && (
                    <div className="dl-load-more-wrap">
                      <button
                        className="btn btn-secondary dl-load-more-btn"
                        disabled={loadingMore}
                        onClick={() => void handleLoadMore()}
                      >
                        {loadingMore ? (
                          <>
                            <Loader2 size={14} className="spin" /> 正在加载第 {page + 1} 页...
                          </>
                        ) : (
                          `加载更多作品（第 ${page + 1} 页）`
                        )}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        className={`dl-floating-backtop ${showBackToTop ? 'visible' : ''}`}
        onClick={() => mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
        title="回到顶部"
        aria-label="回到顶部"
        tabIndex={showBackToTop ? 0 : -1}
      >
        <ChevronUp size={18} />
        <span>顶部</span>
      </button>

      {campGenreModalOpen && (
        <div
          className="dl-camp-wt-overlay"
          onClick={() => setCampGenreModalOpen(false)}
        >
          <div
            className="dl-camp-wt-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dl-camp-wt-head">
              <h3>选择分类</h3>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setCampGenreModalOpen(false)}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="dl-camp-genre-search-wrap">
              <Search size={14} />
              <input
                type="text"
                className="dl-camp-genre-search"
                placeholder="请问您在找什么分类?"
                value={campGenreSearch}
                onChange={(e) => setCampGenreSearch(e.target.value)}
              />
            </div>
            <div className="dl-camp-wt-body">
              {genreLoading ? (
                <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  <Loader2 size={20} className="spin" /> 正在加载分类列表...
                </div>
              ) : (
                <div className="dl-wt-groups">
                  {genreGroups
                    .map((grp) => {
                      const q = campGenreSearch.trim().toLowerCase();
                      const items = q
                        ? grp.items.filter(
                            (it) =>
                              it.name.toLowerCase().includes(q) ||
                              it.id.toLowerCase().includes(q)
                          )
                        : grp.items;
                      return { ...grp, items };
                    })
                    .filter((grp) => grp.items.length > 0)
                    .map((grp) => (
                      <div key={grp.title} className="dl-wt-group-card">
                        <div className="dl-wt-group-header" style={{ cursor: 'default' }}>
                          <span>{grp.title}</span>
                        </div>
                        <div className="dl-wt-group-grid">
                          {grp.items.map((item) => {
                            const active = campGenreDraft.includes(item.id);
                            return (
                              <label key={item.id} className="dl-wt-item">
                                <input
                                  type="checkbox"
                                  checked={active}
                                  onChange={() =>
                                    setCampGenreDraft((prev) =>
                                      prev.includes(item.id)
                                        ? prev.filter((id) => id !== item.id)
                                        : [...prev, item.id]
                                    )
                                  }
                                />
                                <span>{item.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
            <div className="dl-camp-wt-foot">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setCampGenreDraft([])}
              >
                重置
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setCampGenres(campGenreDraft);
                  setCampGenreModalOpen(false);
                }}
              >
                指定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
