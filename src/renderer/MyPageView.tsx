import React from 'react';
import {
  Award,
  Coins,
  Download,
  ExternalLink,
  Gift,
  Heart,
  History,
  MessageSquareHeart,
  PiggyBank,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Ticket,
  User
} from 'lucide-react';
import type { UserProfile } from '../shared/types';

interface MyPageViewProps {
  profile: UserProfile;
  onOpenLibrary: () => void;
  onOpenWishlist: () => void;
  onOpenUpgrades: () => void;
  onOpenPointsPage: (url?: string) => void;
  onRefreshProfile: () => void;
}

interface MyPageCardItem {
  title: string;
  desc: string;
  tone: string;
  icon: React.ReactNode;
  onClick: () => void;
}

export default function MyPageView({
  profile,
  onOpenLibrary,
  onOpenWishlist,
  onOpenUpgrades,
  onOpenPointsPage,
  onRefreshProfile
}: MyPageViewProps) {
  const leftSections: { title: string; items: MyPageCardItem[] }[] = [
    {
      title: '查看购买的作品吧',
      items: [
        {
          title: '已购买作品',
          desc: '浏览和下载请看这里！',
          tone: 'blue',
          icon: <Download size={26} />,
          onClick: onOpenLibrary
        },
        {
          title: '版本更新信息',
          desc: '查看作品的更新信息！',
          tone: 'sky',
          icon: <RefreshCw size={26} />,
          onClick: onOpenUpgrades
        },
        {
          title: '购买历史',
          desc: '查看购买作品·礼物券！',
          tone: 'green',
          icon: <History size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/buy/history')
        }
      ]
    },
    {
      title: '查找喜欢的作品吧',
      items: [
        {
          title: '收藏夹',
          desc: '你想要的作品没准在打折呢！',
          tone: 'amber',
          icon: <Star size={26} fill="currentColor" />,
          onClick: onOpenWishlist
        },
        {
          title: '关注列表',
          desc: '关注喜欢的社团吧！',
          tone: 'pink',
          icon: <Heart size={26} fill="currentColor" />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/followlist')
        },
        {
          title: '已保存的搜索条件',
          desc: '将经常使用的搜索条件保存下来会很方便！',
          tone: 'gold',
          icon: <Search size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/search_condition')
        }
      ]
    },
    {
      title: '查看点数',
      items: [
        {
          title: '点数查询/历史',
          desc: '可以查看点数余额和使用历史！',
          tone: 'olive',
          icon: <Coins size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/point')
        },
        {
          title: '购买点数',
          desc: '购买点数并用于支付吧！',
          tone: 'peach',
          icon: <PiggyBank size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/user/buy/point')
        }
      ]
    }
  ];

  const rightSections: { title: string; items: MyPageCardItem[] }[] = [
    {
      title: '对作品进行评价·赏析',
      items: [
        {
          title: '作品评价',
          desc: '打分评价作品吧！',
          tone: 'yellow',
          icon: <Award size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/review/list')
        },
        {
          title: '作品赏析',
          desc: '发表赏析来传达你的「热爱」吧！',
          tone: 'orange',
          icon: <MessageSquareHeart size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/review/list')
        }
      ]
    },
    {
      title: '查看特典和优惠券',
      items: [
        {
          title: '特典码',
          desc: '查看已获得的特典码！',
          tone: 'rose',
          icon: <Sparkles size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/serial')
        },
        {
          title: '优惠券管理',
          desc: '活用实惠优惠券吧！',
          tone: 'coral',
          icon: <Ticket size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/coupon')
        }
      ]
    },
    {
      title: '把喜欢的作品当礼物送出吧',
      items: [
        {
          title: '输入礼品券号码',
          desc: '接受作品！',
          tone: 'magenta',
          icon: <Gift size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/gift/receive')
        },
        {
          title: '礼品券管理',
          desc: '把喜欢的作品当礼物送出吧！',
          tone: 'berry',
          icon: <Gift size={26} />,
          onClick: () => onOpenPointsPage('https://www.dlsite.com/home/mypage/gift/list')
        }
      ]
    }
  ];

  const renderSection = (sec: { title: string; items: MyPageCardItem[] }) => (
    <div key={sec.title} className="mypage-section">
      <div className="mypage-section-title">{sec.title}</div>
      <div className={`mypage-card-row cols-${sec.items.length}`}>
        {sec.items.map((item) => (
          <button key={item.title} className="mypage-card" onClick={item.onClick}>
            <div className={`mypage-card-banner tone-${item.tone}`}>
              <span className="mypage-card-icon">{item.icon}</span>
            </div>
            <div className="mypage-card-body">
              <div className="mypage-card-title">{item.title}</div>
              <div className="mypage-card-desc">{item.desc}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );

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
              <div className="mypage-username">{profile.displayName}</div>
              <div className="mypage-sub">
                <span>DLsite 个人主页</span>
                <button
                  className="mypage-point-pill"
                  onClick={() => onOpenPointsPage('https://www.dlsite.com/home/mypage/user/buy/point')}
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
            <button className="btn btn-secondary btn-sm" onClick={onRefreshProfile}>
              <RefreshCw size={13} /> 刷新点数
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => window.dlsiteApi.openExternal('https://www.dlsite.com/home/mypage')}
            >
              <ExternalLink size={13} /> 浏览器打开主页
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
