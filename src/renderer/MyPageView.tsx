import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bell,
  CheckCircle2,
  ChevronRight,
  Coins,
  Download,
  ExternalLink,
  Gift,
  Heart,
  History,
  Loader2,
  MessageSquareHeart,
  PiggyBank,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Ticket,
  User
} from 'lucide-react';
import type { OwnedCoupon, UpgradeNotification, UserProfile } from '../shared/types';
import CouponsView from './CouponsView';

interface MyPageViewProps {
  profile: UserProfile;
  subView: 'home' | 'upgrade' | 'coupons';
  onChangeSubView: (view: 'home' | 'upgrade' | 'coupons') => void;
  upgrades: UpgradeNotification[];
  loadingUpgrades: boolean;
  onRefreshUpgrades: () => void;
  coupons: OwnedCoupon[];
  loadingCoupons: boolean;
  onRefreshCoupons: () => void;
  onOpenLibrary: () => void;
  onOpenLibraryWork: (workId: string) => void;
  onOpenWishlist: () => void;
  onOpenCart: () => void;
  onOpenFollowList: () => void;
  onOpenUpgrades: () => void;
  onOpenCoupons: () => void;
  onOpenCouponTargetUrl: (url: string) => void;
  onOpenPointsPage: (url?: string) => void;
  onRefreshProfile: () => void;
}

interface MyPageCardItem {
  title: string;
  desc: string;
  tone: string;
  icon: React.ReactNode;
  badge?: string;
  isWeb?: boolean;
  onClick: () => void;
}

export default function MyPageView({
  profile,
  subView,
  onChangeSubView,
  upgrades,
  loadingUpgrades,
  onRefreshUpgrades,
  coupons,
  loadingCoupons,
  onRefreshCoupons,
  onOpenLibrary,
  onOpenLibraryWork,
  onOpenWishlist,
  onOpenCart,
  onOpenFollowList,
  onOpenUpgrades,
  onOpenCoupons,
  onOpenCouponTargetUrl,
  onOpenPointsPage,
  onRefreshProfile
}: MyPageViewProps) {
  const [upgradeQuery, setUpgradeQuery] = useState('');
  const [upgradeFilter, setUpgradeFilter] = useState<'all' | 'installed' | 'uninstalled'>('all');

  const filteredUpgrades = useMemo(() => {
    const q = upgradeQuery.trim().toLowerCase();
    return upgrades.filter((u) => {
      if (upgradeFilter === 'installed' && !u.isInstalled) return false;
      if (upgradeFilter === 'uninstalled' && u.isInstalled) return false;
      if (q) {
        const hay = `${u.title} ${u.workId} ${u.circleName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [upgrades, upgradeQuery, upgradeFilter]);
  const leftSections: { title: string; items: MyPageCardItem[] }[] = [
    {
      title: '我的作品与记录',
      items: [
        {
          title: '已购买作品',
          desc: '进入本地库浏览、下载与启动作品',
          tone: 'blue',
          icon: <Download size={20} />,
          onClick: onOpenLibrary
        },
        {
          title: '版本更新信息',
          desc: '查看已购作品的近期更新日志',
          tone: 'sky',
          icon: <RefreshCw size={20} />,
          badge: upgrades.length > 0 ? `${upgrades.length}` : undefined,
          onClick: onOpenUpgrades
        },
        {
          title: '购买历史',
          desc: '查看订单明细、收据与消费记录',
          tone: 'emerald',
          icon: <History size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/purchasestatement')
        }
      ]
    },
    {
      title: '收藏与关注',
      items: [
        {
          title: '收藏夹',
          desc: '管理心愿单，随时留意折扣动态',
          tone: 'amber',
          icon: <Star size={20} />,
          onClick: onOpenWishlist
        },
        {
          title: '关注列表',
          desc: '查看已关注的社团与创作者动态',
          tone: 'rose',
          icon: <Heart size={20} />,
          onClick: onOpenFollowList
        },
        {
          title: '邮件与更新通知',
          desc: '管理作品更新、促销与邮件提醒',
          tone: 'indigo',
          icon: <Bell size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/setting/mail')
        }
      ]
    },
    {
      title: '点数与充值',
      items: [
        {
          title: '点数查询 / 历史',
          desc: '查看当前点数余额、到期时间与明细',
          tone: 'gold',
          icon: <Coins size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/point')
        },
        {
          title: '购买点数',
          desc: '前往官方中文点数站充值 DLsite 点数',
          tone: 'orange',
          icon: <PiggyBank size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.ptpt-dianshu.com/')
        }
      ]
    }
  ];

  const rightSections: { title: string; items: MyPageCardItem[] }[] = [
    {
      title: '评价与社区',
      items: [
        {
          title: '作品评价',
          desc: '为购买过的作品打分并发表评价',
          tone: 'amber',
          icon: <Award size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/short-review')
        },
        {
          title: 'DL 频道 · 作品赏析',
          desc: '浏览或分享深度赏析与同好推荐',
          tone: 'orange',
          icon: <MessageSquareHeart size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://ch.dlsite.com/')
        }
      ]
    },
    {
      title: '特典与优惠券',
      items: [
        {
          title: '点数 / 特典兑换码',
          desc: '输入 16 位兑换码领取点数或特典',
          tone: 'violet',
          icon: <Sparkles size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/user/serial/point')
        },
        {
          title: '优惠券管理',
          desc: '查看账户内可用的折扣与满减券',
          tone: 'rose',
          icon: <Ticket size={20} />,
          badge: coupons.length > 0 ? `${coupons.length}` : undefined,
          onClick: onOpenCoupons
        }
      ]
    },
    {
      title: '礼品券',
      items: [
        {
          title: '输入礼品券号码',
          desc: '兑换好友赠送的 DLsite 作品礼品券',
          tone: 'pink',
          icon: <Gift size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/gift/code')
        },
        {
          title: '礼品券管理',
          desc: '查看已购买和发出的作品礼品券',
          tone: 'violet',
          icon: <Gift size={20} />,
          isWeb: true,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/gift_code')
        }
      ]
    }
  ];

  const renderSection = (sec: { title: string; items: MyPageCardItem[] }) => (
    <div key={sec.title} className="mypage-section">
      <div className="mypage-section-title">{sec.title}</div>
      <div className={`mypage-card-row cols-${sec.items.length}`}>
        {sec.items.map((item) => (
          <button key={item.title} type="button" className="mypage-card" onClick={item.onClick}>
            <div className={`mypage-card-icon tone-${item.tone}`}>{item.icon}</div>
            <div className="mypage-card-body">
              <div className="mypage-card-title-row">
                <span className="mypage-card-title">{item.title}</span>
                {item.badge && <span className="mypage-card-badge">{item.badge}</span>}
              </div>
              <div className="mypage-card-desc">{item.desc}</div>
            </div>
            <span className="mypage-card-arrow" aria-hidden="true">
              {item.isWeb ? <ExternalLink size={14} /> : <ChevronRight size={16} />}
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  if (subView === 'coupons') {
    return (
      <CouponsView
        coupons={coupons}
        loading={loadingCoupons}
        onRefresh={onRefreshCoupons}
        onBackToMyPage={() => onChangeSubView('home')}
        onOpenCart={onOpenCart}
        onOpenTargetUrl={onOpenCouponTargetUrl}
        onOpenOfficialPage={() =>
          onOpenPointsPage('https://www.dlsite.com/maniax/mypage/coupon/list')
        }
      />
    );
  }

  if (subView === 'upgrade') {
    const installedCount = upgrades.filter((u) => u.isInstalled).length;
    return (
      <div className="mypage-shell">
        <div className="mypage-inner">
          <div className="upgrade-page-head">
            <div className="upgrade-breadcrumb">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onChangeSubView('home')}
              >
                <ArrowLeft size={14} /> 返回主页
              </button>
              <span className="upgrade-crumb-sep">/</span>
              <h2 className="upgrade-page-title">版本更新信息</h2>
              <span className="upgrade-count-pill">共 {upgrades.length} 部作品</span>
            </div>
            <div className="mypage-header-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={loadingUpgrades}
                onClick={onRefreshUpgrades}
              >
                <RefreshCw size={13} className={loadingUpgrades ? 'spin' : ''} /> 刷新列表
              </button>
            </div>
          </div>

          <div className="upgrade-toolbar">
            <div className="upgrade-filter-chips">
              <button
                type="button"
                className={`upgrade-chip ${upgradeFilter === 'all' ? 'active' : ''}`}
                onClick={() => setUpgradeFilter('all')}
              >
                全部 ({upgrades.length})
              </button>
              <button
                type="button"
                className={`upgrade-chip ${upgradeFilter === 'installed' ? 'active' : ''}`}
                onClick={() => setUpgradeFilter('installed')}
              >
                已安装 ({installedCount})
              </button>
              <button
                type="button"
                className={`upgrade-chip ${upgradeFilter === 'uninstalled' ? 'active' : ''}`}
                onClick={() => setUpgradeFilter('uninstalled')}
              >
                未安装 ({upgrades.length - installedCount})
              </button>
            </div>
            <div className="upgrade-search-box">
              <Search size={14} />
              <input
                type="text"
                value={upgradeQuery}
                onChange={(e) => setUpgradeQuery(e.target.value)}
                placeholder="筛选作品名 / RJ号 / 社团..."
              />
            </div>
          </div>

          {loadingUpgrades && upgrades.length === 0 ? (
            <div className="empty-state" style={{ padding: '56px 0' }}>
              <Loader2 size={28} className="spin" />
              <div>正在读取版本更新信息...</div>
            </div>
          ) : filteredUpgrades.length === 0 ? (
            <div className="empty-state" style={{ padding: '56px 0' }}>
              <RefreshCw size={28} />
              <div>{upgrades.length === 0 ? '暂无版本更新信息' : '当前筛选条件下没有匹配的作品'}</div>
            </div>
          ) : (
            <div className="upgrade-list">
              {filteredUpgrades.map((u) => (
                <div
                  key={u.workId}
                  className="upgrade-row"
                  onClick={() => onOpenLibraryWork(u.workId)}
                >
                  {u.coverUrl ? (
                    <img className="upgrade-row-thumb" src={u.coverUrl} alt={u.title} loading="lazy" />
                  ) : (
                    <div className="upgrade-row-thumb upgrade-row-thumb-empty">{u.workId}</div>
                  )}
                  <div className="upgrade-row-info">
                    <div className="upgrade-row-badges">
                      <span className="upgrade-workid-badge">{u.workId}</span>
                      {u.isInstalled ? (
                        <span className="upgrade-status-badge installed">
                          <CheckCircle2 size={11} /> 已安装
                        </span>
                      ) : (
                        <span className="upgrade-status-badge">未安装</span>
                      )}
                      {u.updatedAt && (
                        <span className="upgrade-date-badge">更新日期：{u.updatedAt.slice(0, 10)}</span>
                      )}
                    </div>
                    <div className="upgrade-row-title">{u.title}</div>
                    {u.circleName && <div className="upgrade-row-circle">{u.circleName}</div>}
                    {u.updateTags && u.updateTags.length > 0 && (
                      <div className="upgrade-row-tags">
                        {u.updateTags.map((tag) => (
                          <span key={tag} className="upgrade-tag-pill">
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    {u.updateComment && (
                      <div className="upgrade-row-comment">{u.updateComment}</div>
                    )}
                  </div>
                  <div className="upgrade-row-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenLibraryWork(u.workId);
                      }}
                    >
                      <Download size={13} /> {u.isInstalled ? '去库中更新' : '在库中查看'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mypage-shell">
      <div className="mypage-inner">
        <div className="mypage-header-bar">
          <div className="mypage-user-meta">
            {profile.avatarUrl ? (
              <img className="mypage-avatar" src={profile.avatarUrl} alt={profile.displayName} />
            ) : (
              <div className="mypage-avatar-fallback">
                <User size={20} />
              </div>
            )}
            <div>
              <div
                className="mypage-username"
                data-no-i18n={
                  profile.loggedIn && profile.displayName !== 'DLsite 用户' ? 'true' : undefined
                }
              >
                {profile.displayName}
              </div>
              <div className="mypage-sub">
                <span>DLsite 个人主页</span>
                <button
                  className="mypage-point-pill"
                  onClick={() => onOpenPointsPage('https://www.ptpt-dianshu.com/')}
                >
                  <Coins size={13} />
                  <span>
                    点数：{profile.points !== undefined ? `${profile.points.toLocaleString('en-US')} pt` : '-- pt'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          <div className="mypage-header-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onRefreshProfile}>
              <RefreshCw size={13} /> 刷新点数
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenPointsPage('https://www.dlsite.com/home/mypage/user')}
            >
              <Settings size={13} /> 账户设置
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => window.dlsiteApi.openExternal('https://www.dlsite.com/home/mypage')}
            >
              <ExternalLink size={13} /> 浏览器打开
            </button>
          </div>
        </div>

        <div className="mypage-columns">
          <div className="mypage-col">{leftSections.map(renderSection)}</div>
          <div className="mypage-col">{rightSections.map(renderSection)}</div>
        </div>
      </div>
    </div>
  );
}
