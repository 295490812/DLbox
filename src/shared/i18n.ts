import type { AppLocale } from './types';

export type I18nTuple = readonly [tw: string, ja: string, en: string];

/**
 * Curated UI dictionary keyed by Simplified Chinese (zh-cn) source string.
 * Tuple order: [zh-tw, ja-jp, en-us]
 */
const DICT: Record<string, I18nTuple> = {
  // === Top Bar & Navigation ===
  '退出登录': ['登出', 'ログアウト', 'Sign Out'],
  '退出登录 / 切换账号': ['登出 / 切換帳號', 'ログアウト / アカウント切替', 'Sign Out / Switch Account'],
  '登录': ['登入', 'ログイン', 'Sign In'],
  '登录 DLsite 账号': ['登入 DLsite 帳號', 'DLsite アカウントでログイン', 'Sign in to DLsite'],
  '设置': ['設定', '設定', 'Settings'],
  '商店': ['商店', 'ストア', 'Store'],
  '库': ['收藏庫', 'ライブラリ', 'Library'],
  '收藏夹': ['願望清單', 'お気に入り', 'Wishlist'],
  '购物车': ['購物車', 'カート', 'Cart'],
  '下载': ['下載', 'ダウンロード', 'Downloads'],
  '下载管理': ['下載管理', 'ダウンロード管理', 'Downloads'],
  '主页': ['主頁', 'マイページ', 'My Page'],
  'DLsite 个人主页': ['DLsite 個人主頁', 'DLsite マイページ', 'DLsite My Page'],
  '账户设置': ['帳號設定', 'アカウント設定', 'Account Settings'],
  '版本更新通知': ['版本更新通知', 'バージョンアップ通知', 'Update Notifications'],
  '购买点数 / 查看点数': ['購買點數 / 查看點數', 'ポイント購入・確認', 'Buy / View Points'],
  '点击返回登录界面': ['點擊返回登入介面', 'クリックしてログイン画面へ', 'Click to return to sign-in'],
  '后退': ['返回', '戻る', 'Back'],
  '前进': ['前進', '進む', 'Forward'],
  '刷新': ['重新整理', '更新', 'Refresh'],
  '刷新页面': ['重新整理頁面', 'ページを更新', 'Refresh Page'],
  '刷新列表': ['重新整理列表', 'リストを更新', 'Refresh List'],
  '刷新点数': ['重新整理點數', 'ポイントを更新', 'Refresh Points'],
  '刷新目录': ['重新整理目錄', 'フォルダを更新', 'Refresh Folder'],
  '最小化': ['最小化', '最小化', 'Minimize'],
  '最大化 / 还原': ['最大化 / 還原', '最大化 / 元に戻す', 'Maximize / Restore'],
  '关闭': ['關閉', '閉じる', 'Close'],
  '关闭 (ESC)': ['關閉 (ESC)', '閉じる (ESC)', 'Close (ESC)'],
  '关闭 (Esc)': ['關閉 (Esc)', '閉じる (Esc)', 'Close (Esc)'],
  '关闭预览 (ESC)': ['關閉預覽 (ESC)', 'プレビューを閉じる (ESC)', 'Close Preview (ESC)'],
  '返回上一级': ['返回上一層', '戻る', 'Go Back'],
  '返回主页': ['返回主頁', 'マイページに戻る', 'Back to My Page'],
  '返回购物车': ['返回購物車', 'カートに戻る', 'Back to Cart'],
  '未登录': ['未登入', '未ログイン', 'Not Signed In'],

  // === Login Gate ===
  '登录 ID': ['登入 ID', 'ログイン ID', 'Login ID'],
  '密码': ['密碼', 'パスワード', 'Password'],
  '记住账号': ['記住帳號', 'IDを記憶する', 'Remember ID'],
  '记住密码': ['記住密碼', 'パスワードを記憶する', 'Remember Password'],
  '正在登录...': ['正在登入...', 'ログイン中...', 'Signing in...'],
  '请输入登录 ID 和密码': ['請輸入登入 ID 和密碼', 'ログイン ID とパスワードを入力してください', 'Please enter your Login ID and password'],
  '忘记登录 ID 或密码？': ['忘記登入 ID 或密碼？', 'ID・パスワードをお忘れですか？', 'Forgot ID or password?'],
  '注册账号': ['註冊帳號', '新規登録', 'Sign Up'],
  '离线进入': ['離線進入', 'オフラインで続行', 'Continue Offline'],
  '通过其他服务登录': ['透過其他服務登入', '他のサービスでログイン', 'Sign in with another service'],
  '用 Google 登录': ['使用 Google 登入', 'Google でログイン', 'Sign in with Google'],
  '用 X 登录': ['使用 X 登入', 'X でログイン', 'Sign in with X'],
  '用 Amazon 登录': ['使用 Amazon 登入', 'Amazon でログイン', 'Sign in with Amazon'],
  '用 LINE 登录': ['使用 LINE 登入', 'LINE でログイン', 'Sign in with LINE'],
  '用 Yahoo! JAPAN ID 登录': ['使用 Yahoo! JAPAN ID 登入', 'Yahoo! JAPAN ID でログイン', 'Sign in with Yahoo! JAPAN ID'],
  '用 Facebook 登录': ['使用 Facebook 登入', 'Facebook でログイン', 'Sign in with Facebook'],
  '用 mixi 登录': ['使用 mixi 登入', 'mixi でログイン', 'Sign in with mixi'],
  '显示密码': ['顯示密碼', 'パスワードを表示', 'Show password'],
  '隐藏密码': ['隱藏密碼', 'パスワードを隠す', 'Hide password'],

  // === Settings Page ===
  '内容分级与语言地区': ['內容分級與語言地區', 'コンテンツ制限と言語・地域', 'Content Rating & Language'],
  '显示 R18 / 成人同人内容（同时作用于商店与 Ci-en）': [
    '顯示 R18 / 成人同人內容（同時套用於商店與 Ci-en）',
    'R18 / 成人向けコンテンツを表示（ストア・Ci-en 共通）',
    'Show R18 / adult content (applies to Store & Ci-en)'
  ],
  '语言与地区': ['語言與地區', '言語と地域', 'Language & Region'],
  '切换显示语言与地区': ['切換顯示語言與地區', '表示言語と地域を切替', 'Switch display language & region'],
  '网络与本地代理': ['網路與本機代理', 'ネットワークとプロキシ', 'Network & Local Proxy'],
  '启用自定义本地代理（关闭时自动跟随系统代理 / 全局梯子）': [
    '啟用自訂本機代理（關閉時自動跟隨系統代理）',
    'カスタムプロキシを有効にする（オフ時はシステムプロキシを使用）',
    'Enable custom local proxy (follows system proxy when disabled)'
  ],
  '代理地址（默认 127.0.0.1:7890）': ['代理位址（預設 127.0.0.1:7890）', 'プロキシURL（既定: 127.0.0.1:7890）', 'Proxy URL (default 127.0.0.1:7890)'],
  '保存': ['儲存', '保存', 'Save'],
  '已保存': ['已儲存', '保存済み', 'Saved'],
  '测试连接': ['測試連線', '接続テスト', 'Test Connection'],
  '目录与独立存档位置': ['目錄與獨立存檔位置', 'フォルダとセーブデータ保存先', 'Directories & Save Vault'],
  '游戏统一安装目录': ['遊戲統一安裝目錄', 'ゲームインストール先フォルダ', 'Games Install Directory'],
  '选择游戏安装目录': ['選擇遊戲安裝目錄', 'ゲームインストール先を選択', 'Select Games Install Folder'],
  '浏览': ['瀏覽', '参照', 'Browse'],
  '扫描入库': ['掃描入庫', 'スキャンして登録', 'Scan Library'],
  '独立存档总仓库（删除游戏默认保留此处存档）': [
    '獨立存檔總倉庫（移除遊戲預設保留此處存檔）',
    'セーブデータ保管庫（ゲーム削除後もここに保持）',
    'Save Vault Directory (preserved by default when uninstalling)'
  ],
  '选择独立存档仓库目录': ['選擇獨立存檔倉庫目錄', 'セーブ保管庫フォルダを選択', 'Select Save Vault Folder'],
  '转区与解压工具': ['轉區與解壓工具', 'ロケール変換と展開ツール', 'Locale Emulator & Archive Tool'],
  'Locale Emulator 路径（可选，留空则使用内置 LEProc.exe）': [
    'Locale Emulator 路徑（選填，留空則使用內建 LEProc.exe）',
    'Locale Emulator パス（任意、空欄で内蔵 LEProc.exe を使用）',
    'Locale Emulator Path (optional, uses built-in LEProc.exe if blank)'
  ],
  '留空默认使用软件内置 Locale Emulator 2.5.0.1': [
    '留空預設使用軟體內建 Locale Emulator 2.5.0.1',
    '空欄の場合は内蔵 Locale Emulator 2.5.0.1 を使用',
    'Leave blank to use built-in Locale Emulator 2.5.0.1'
  ],
  '选择 LEProc.exe': ['選擇 LEProc.exe', 'LEProc.exe を選択', 'Select LEProc.exe'],
  '7-Zip 路径（可选，留空则使用内置 7za）': [
    '7-Zip 路徑（選填，留空則使用內建 7za）',
    '7-Zip パス（任意、空欄で内蔵 7za を使用）',
    '7-Zip Path (optional, uses built-in 7za if blank)'
  ],
  '留空默认使用内置解压程序': ['留空預設使用內建解壓程式', '空欄の場合は内蔵展開ツールを使用', 'Leave blank to use built-in extractor'],
  '选择 7z.exe': ['選擇 7z.exe', '7z.exe を選択', 'Select 7z.exe'],
  'ソフト電池 (SoftDenchi) 运行库': ['ソフト電池 (SoftDenchi) 執行階段', 'ソフト電池 ランタイム', 'SoftDenchi Runtime'],
  '一键安装（内置）': ['一鍵安裝（內建）', 'ワンクリックインストール（内蔵）', 'Install (Bundled)'],
  '一键下载并安装': ['一鍵下載並安裝', 'ダウンロードしてインストール', 'Download & Install'],
  '正在安装...': ['正在安裝...', 'インストール中...', 'Installing...'],
  '打开电池表': ['開啟電池表', 'メーターを開く', 'Open Meter'],
  '重新检测': ['重新偵測', '再確認', 'Re-check'],
  '已刷新运行库状态': ['已重新整理執行階段狀態', 'ランタイム状態を更新しました', 'Runtime status refreshed'],
  '激活码与ソフト電池': ['啟用碼與ソフト電池', 'シリアル・ソフト電池', 'Activation & SoftDenchi'],
  'PlayDRM 密匙': ['PlayDRM 密鑰', 'PlayDRM ライセンスキー', 'PlayDRM License Key'],
  '已激活（启动不再自动复制）': ['已啟用（啟動不再自動複製）', '認証済み（起動時に自動コピーしない）', 'Activated (stop auto-copy on launch)'],
  '输入16位密匙 / 20位充电番号': ['輸入16位密鑰 / 20位充電番號', '16桁ライセンスキー / 充電No.を入力', 'Enter 16-digit key / charge No.'],
  '官网已购页': ['官網已購頁', '購入履歴ページ', 'Purchase History'],
  '从官网获取': ['從官網取得', '公式から取得', 'Fetch from DLsite'],
  '获取中...': ['取得中...', '取得中...', 'Fetching...'],
  '手动填写': ['手動填寫', '手動入力', 'Enter Manually'],
  '修改': ['修改', '編集', 'Edit'],
  '一键安装ソフト電池': ['一鍵安裝ソフト電池', 'ソフト電池をインストール', 'Install SoftDenchi'],
  '已复制激活码': ['已複製啟用碼', 'シリアルキーをコピーしました', 'Activation key copied'],
  '已获取并复制激活码': ['已取得並複製啟用碼', 'シリアルキーを取得してコピーしました', 'Activation key fetched & copied'],
  '未安装 ソフト電池 运行库': ['未安裝 ソフト電池 執行階段', 'ソフト電池ランタイム未インストール', 'SoftDenchi Runtime Not Installed'],
  '该游戏可能需要 ソフト電池 才能激活运行，是否现在安装？': [
    '該遊戲可能需要 ソフト電池 才能啟用執行，是否現在安裝？',
    'このゲームの起動・認証にはソフト電池が必要な場合があります。今すぐインストールしますか？',
    'This game may require SoftDenchi runtime to activate and run. Install it now?'
  ],
  '一键安装': ['一鍵安裝', 'インストール', 'Install Now'],
  '直接启动': ['直接啟動', 'そのまま起動', 'Launch Anyway'],
  '设置已保存并生效': ['設定已儲存並生效', '設定を保存しました', 'Settings saved'],

  // === About & App Update Checker ===
  '关于与更新': ['關於與更新', 'バージョン情報と更新', 'About & Updates'],
  '当前版本': ['目前版本', '現在のバージョン', 'Current Version'],
  '检测更新': ['檢查更新', 'アップデートを確認', 'Check for Updates'],
  '正在检测更新...': ['正在檢查更新...', 'アップデートを確認中...', 'Checking for updates...'],
  '前往 GitHub 仓库': ['前往 GitHub 儲存庫', 'GitHub リポジトリを開く', 'Open GitHub Repo'],
  '前往 GitHub 下载': ['前往 GitHub 下載', 'GitHub でダウンロード', 'Download on GitHub'],
  '当前已是最新版本': ['目前已是最新版本', '最新バージョンです', 'You are up to date'],
  '检测更新失败': ['檢查更新失敗', 'アップデートの確認に失敗しました', 'Update check failed'],
  '立即更新': ['立即更新', '今すぐ更新', 'Update Now'],
  '查看进度': ['查看進度', '進捗を表示', 'View Progress'],
  '正在更新中...': ['正在更新中...', '更新中...', 'Updating...'],
  '正在更新': ['正在更新', '更新中', 'Updating'],
  '是否更新？': ['是否更新？', '今すぐ更新しますか？', 'Update now?'],
  '更新失败': ['更新失敗', '更新に失敗しました', 'Update Failed'],
  '是': ['是', 'はい', 'Yes'],
  '否': ['否', 'いいえ', 'No'],
  '发现新版本，已打开 GitHub 发布页': [
    '發現新版本，已開啟 GitHub 發佈頁',
    '新しいバージョンが見つかりました。GitHub を開きました',
    'New version found — opened GitHub Releases'
  ],

  // === Main Process Tray & Subtitle Context Menu ===
  '显示主窗口': ['顯示主視窗', 'メインウィンドウを表示', 'Show Main Window'],
  '退出客户端': ['結束用戶端', '終了', 'Quit DLbox'],
  '安全验证': ['安全驗證', 'セキュリティ認証', 'Security Verification'],
  '第三方账号授权': ['第三方帳號授權', '外部アカウント認証', 'Third-Party Authorization'],
  '暂停播放': ['暫停播放', '一時停止', 'Pause'],
  '继续播放': ['繼續播放', '再生を再開', 'Resume'],
  '锁定位置': ['鎖定位置', '位置をロック', 'Lock Position'],
  '关闭变色（纯色字幕）': ['關閉變色（純色字幕）', '色変化をオフ（単色字幕）', 'Disable Color Sweep (Solid)'],
  '已唱字幕色（KTV 变色）': ['已唱字幕色（KTV 變色）', '再生済み文字色（KTV）', 'Active Text Color (KTV)'],
  '未唱字幕色（底色）': ['未唱字幕色（底色）', '未再生文字色', 'Base Text Color'],
  '背景颜色': ['背景顏色', '背景色', 'Background Color'],
  '整体透明度': ['整體透明度', '不透明度', 'Opacity'],
  '字体大小': ['字體大小', 'フォントサイズ', 'Font Size'],
  '重置默认样式': ['重設預設樣式', '既定スタイルに戻す', 'Reset Default Style'],
  '关闭桌面字幕': ['關閉桌面字幕', 'デスクトップ字幕を閉じる', 'Close Desktop Subtitles'],
  '晴空蓝': ['晴空藍', 'スカイブルー', 'Sky Blue'],
  '樱花粉': ['櫻花粉', 'サクラピンク', 'Sakura Pink'],
  '暖阳金': ['暖陽金', 'サンゴールド', 'Warm Gold'],
  '翡翠绿': ['翡翠綠', 'エメラルド', 'Emerald Green'],
  '薰衣草': ['薰衣草紫', 'ラベンダー', 'Lavender'],
  '纯白': ['純白', 'ピュアホワイト', 'Pure White'],
  '柔和白': ['柔和白', 'ソフトホワイト', 'Soft White'],
  '浅灰白': ['淺灰白', 'ライトグレー', 'Light Gray'],
  '雾蓝灰': ['霧藍灰', 'スレートグレー', 'Slate Gray'],
  '象牙黄': ['象牙黃', 'アイボリー', 'Ivory'],
  '完全透明': ['完全透明', '完全透明', 'Transparent'],
  '极浅半透明': ['極淺半透明', '極薄ダーク', 'Ultra-Light Dark'],
  '半透明深黑': ['半透明深黑', '半透明ダーク', 'Semi-Transparent Dark'],
  '深色护眼': ['深色護眼', 'ダークモード', 'Deep Slate'],
  '暖夜微醺': ['暖夜微醺', 'ウォームナイト', 'Warm Night'],
  '小 (20px)': ['小 (20px)', '小 (20px)', 'Small (20px)'],
  '标准 (26px)': ['標準 (26px)', '標準 (26px)', 'Medium (26px)'],
  '大 (32px)': ['大 (32px)', '大 (32px)', 'Large (32px)'],
  '特大 (38px)': ['特大 (38px)', '特大 (38px)', 'Extra Large (38px)'],

  // === Library Sidebar & Filters ===
  'DLsite 库存': ['DLsite 收藏庫', 'DLsite ライブラリ', 'DLsite Library'],
  '体验 / Ci-en': ['體驗版 / Ci-en', '体験版 / Ci-en', 'Trial / Ci-en'],
  '体验版 / Ci-en 支援者版': ['體驗版 / Ci-en 支援者版', '体験版 / Ci-en 支援者版', 'Trial / Ci-en Supporter'],
  '本地导入': ['本機匯入', 'ローカル', 'Local Import'],
  '本地导入作品': ['本機匯入作品', 'ローカルインポート作品', 'Local Imported Works'],
  '同步已购': ['同步已購', '購入済みを同期', 'Sync Owned'],
  '同步 DLsite 已购库': ['同步 DLsite 已購庫', 'DLsite 購入済みライブラリを同期', 'Sync Owned DLsite Library'],
  '查全部更新': ['檢查全部更新', 'すべて更新確認', 'Check All Updates'],
  '检查更新': ['檢查更新', '更新を確認', 'Check Updates'],
  '检测中...': ['檢查中...', '確認中...', 'Checking...'],
  '检测未拥有 DLC': ['偵測未擁有 DLC', '未所持 DLC を検索', 'Find Unowned DLCs'],
  '按名称、RJ号或社团筛选...': ['依名稱、RJ號或社團篩選...', 'タイトル・RJ番号・サークルで絞り込み...', 'Filter by title, RJ ID, or circle...'],
  '搜索名称、社团、系列、声优、标签...': [
    '搜尋名稱、社團、系列、聲優、標籤...',
    'タイトル・サークル・シリーズ・声優・タグで検索...',
    'Search title, circle, series, CV, or tag...'
  ],
  '搜索...': ['搜尋...', '検索...', 'Search...'],
  '搜索分类...': ['搜尋分類...', 'ジャンルを検索...', 'Search genres...'],
  '筛选作品名 / RJ号 / 社团...': ['篩選作品名 / RJ號 / 社團...', 'タイトル・RJ番号・サークルで絞り込み...', 'Filter by title, RJ ID, or circle...'],
  '输入 RJ 号入库...': ['輸入 RJ 號入庫...', 'RJ番号で追加...', 'Add by RJ ID...'],
  '全部': ['全部', 'すべて', 'All'],
  '全部作品': ['全部作品', 'すべての作品', 'All Works'],
  '最近': ['最近', '最近', 'Recent'],
  '更早': ['更早', 'それ以前', 'Older'],
  '游戏': ['遊戲', 'ゲーム', 'Games'],
  '语音/ASMR': ['語音/ASMR', 'ボイス/ASMR', 'Voice / ASMR'],
  '音声 / ASMR': ['音聲 / ASMR', 'ボイス / ASMR', 'Voice / ASMR'],
  '音声·ASMR': ['音聲·ASMR', 'ボイス・ASMR', 'Voice & ASMR'],
  '声音·ASMR': ['聲音·ASMR', 'ボイス・ASMR', 'Voice & ASMR'],
  '漫画/CG': ['漫畫/CG', 'マンガ/CG', 'Comics / CG'],
  '漫画 / CG': ['漫畫 / CG', 'マンガ / CG', 'Comics / CG'],
  '漫画 / 图集': ['漫畫 / 圖集', 'マンガ / CG集', 'Comics / Art'],
  '动画': ['動畫', '動画', 'Video'],
  '动画 / 视频': ['動畫 / 影片', '動画', 'Video / Animation'],
  '视频': ['影片', '動画', 'Video'],
  '其他': ['其他', 'その他', 'Other'],
  'DLC/翻译补丁': ['DLC/翻譯補丁', 'DLC/翻訳パッチ', 'DLC / Patches'],
  'DLC / 翻译补丁': ['DLC / 翻譯補丁', 'DLC / 翻訳パッチ', 'DLC / Patches'],
  'DLC 扩展内容': ['DLC 擴充內容', 'DLC 追加コンテンツ', 'DLC & Expansions'],
  '仅显示已安装（准备就绪）': ['僅顯示已安裝（準備就緒）', 'インストール済みのみ表示', 'Installed only (Ready)'],
  '按来源分组': ['依來源分組', 'ソース別にグループ化', 'Group by Source'],
  '按收藏夹分组': ['依收藏夾分組', 'コレクション別にグループ化', 'Group by Collection'],
  '按最近活动排序': ['依最近活動排序', '最近のアクティビティ順', 'Sort by Recent Activity'],
  '新建分类收藏夹': ['新增分類收藏夾', '新規コレクション作成', 'New Collection'],
  '自定义分类收藏夹': ['自訂分類收藏夾', 'カスタムコレクション', 'Custom Collections'],
  '创建自定义分类收藏夹后，在任意作品上点击右键即可快速归类管理。': [
    '建立自訂分類收藏夾後，在任意作品上點擊右鍵即可快速歸類管理。',
    'カスタムコレクションを作成後、作品を右クリックして分類できます。',
    'Create a collection, then right-click any work to organize it.'
  ],
  '从左侧选择一部作品查看详情': ['從左側選擇一部作品查看詳情', '左のリストから作品を選択してください', 'Select a work on the left to view details'],
  '可切换上方筛选类型，或在主页同步已购 / 导入本地作品': [
    '可切換上方篩選類型，或在主頁同步已購 / 匯入本機作品',
    '上のフィルタを切り替えるか、購入済み同期・ローカル追加を行ってください',
    'Try switching filters above, or sync owned works / import local works'
  ],
  '当前筛选下没有 DLsite 库存作品，可点击右上角「同步已购」或调整左侧筛选条件。': [
    '目前篩選下沒有 DLsite 收藏庫作品，可點擊右上角「同步已購」或調整左側篩選條件。',
    '条件に一致する DLsite ライブラリ作品がありません。「購入済みを同期」を押すかフィルタを変更してください。',
    'No DLsite library works match this filter. Click "Sync Owned" or adjust your filters.'
  ],
  '这里用来管理下载的免费体验版以及从 Ci-en 下载的支援者版内容。': [
    '這裡用來管理下載的免費體驗版以及從 Ci-en 下載的支援者版內容。',
    'ダウンロードした体験版や Ci-en 支援者向け作品を管理します。',
    'Manage downloaded free trials and Ci-en supporter builds here.'
  ],
  '这里用来收纳本地导入、不在 DLsite 库存中的游戏、音声或其他作品。': [
    '這裡用來收納本機匯入、不在 DLsite 收藏庫中的遊戲、音聲或其他作品。',
    'DLsite ライブラリ外のローカル作品（ゲーム・音声など）を管理します。',
    'Organize locally imported games, voice works, or other files not in your DLsite library.'
  ],
  '收起部分': ['收起部分', '折りたたむ', 'Collapse'],
  '导入体验版 / Ci-en': ['匯入體驗版 / Ci-en', '体験版 / Ci-en を追加', 'Import Trial / Ci-en'],
  '导入体验版 / Ci-en 支援者版': ['匯入體驗版 / Ci-en 支援者版', '体験版 / Ci-en 支援者版を追加', 'Import Trial / Ci-en Build'],
  '导入本地作品': ['匯入本機作品', 'ローカル作品を追加', 'Import Local Work'],
  '添加体验版 / Ci-en 文件夹': ['新增體驗版 / Ci-en 資料夾', '体験版 / Ci-en フォルダを追加', 'Add Trial / Ci-en Folder'],
  '选择本地文件夹导入': ['選擇本機資料夾匯入', 'ローカルフォルダを選択して追加', 'Import Local Folder'],
  '已安装': ['已安裝', 'インストール済み', 'Installed'],
  '· 已安装': ['· 已安裝', '· インストール済み', '· Installed'],
  '未安装': ['未安裝', '未インストール', 'Not Installed'],
  '下载中': ['下載中', 'ダウンロード中', 'Downloading'],
  '解压中': ['解壓中', '展開中', 'Extracting'],
  '有更新': ['有更新', '更新あり', 'Update'],
  '有可用更新': ['有可用更新', 'アップデートあり', 'Update Available'],
  '检测到新版本': ['偵測到新版本', '新しいバージョンを検出', 'New Version Detected'],
  '当前': ['目前', '現在', 'Current'],
  '本地': ['本機', 'ローカル', 'Local'],

  // === Library Detail View & Context Menu ===
  '开始游戏': ['開始遊戲', 'プレイ', 'Play'],
  '日区转区启动': ['日區轉區啟動', '日本語ロケールで起動', 'Launch (JP Locale)'],
  '使用 Locale Emulator 日区转区启动游戏': [
    '使用 Locale Emulator 日區轉區啟動遊戲',
    'Locale Emulator で日本語ロケール起動',
    'Launch with Locale Emulator (Japanese locale)'
  ],
  '启动本体游戏': ['啟動本體遊戲', '本編ゲームを起動', 'Launch Base Game'],
  '下载并安装': ['下載並安裝', 'ダウンロード＆インストール', 'Download & Install'],
  '重新下载 / 更新': ['重新下載 / 更新', '再ダウンロード / 更新', 'Re-download / Update'],
  '直接更新': ['直接更新', '今すぐ更新', 'Update Now'],
  '下载并合并到本体目录': ['下載並合併到本體目錄', 'ダウンロードして本編へ適用', 'Download & Merge into Base'],
  '下载并安装到本体': ['下載並安裝到本體', 'ダウンロードして本編へ適用', 'Download & Apply to Base'],
  '安装到本体': ['安裝到本體', '本編へ適用', 'Install into Base'],
  '重新安装 DLC 到本体': ['重新安裝 DLC 到本體', 'DLC を本編へ再適用', 'Reinstall DLC into Base'],
  '已合并到本体': ['已合併到本體', '本編に適用済み', 'Merged into Base'],
  '请先安装本体游戏': ['請先安裝本體遊戲', '先に本編ゲームをインストールしてください', 'Install base game first'],
  '安装本地补丁/DLC': ['安裝本機補丁/DLC', 'ローカルパッチ/DLCを適用', 'Apply Local Patch / DLC'],
  '导入本地 DLC 包': ['匯入本機 DLC 包', 'ローカル DLC パッケージを適用', 'Import Local DLC Package'],
  '导入本地压缩包安装/更新': ['匯入本機壓縮檔安裝/更新', 'ローカルアーカイブからインストール/更新', 'Install / Update from Local Archive'],
  '管理': ['管理', '管理', 'Manage'],
  '卸载': ['解除安裝', 'アンインストール', 'Uninstall'],
  '重装': ['重裝', '再インストール', 'Reinstall'],
  '游玩时长': ['遊玩時長', 'プレイ時間', 'Play Time'],
  '游戏时间': ['遊戲時間', 'プレイ時間', 'Play Time'],
  '最后运行日期': ['最後執行日期', '最後にプレイ', 'Last Played'],
  '需要的空间': ['需要的空間', '必要容量', 'Space Required'],
  '从未运行': ['從未執行', '未プレイ', 'Never'],
  '今天': ['今天', '今日', 'Today'],
  '昨天': ['昨天', '昨日', 'Yesterday'],
  '日区转区': ['日區轉區', '日本語ロケール', 'JP Locale'],
  '本地文件与安装': ['本機檔案與安裝', 'ローカルファイルとインストール', 'Local Files & Install'],
  '本地 / 官网版本': ['本機 / 官網版本', 'ローカル / 公式版', 'Local / Remote'],
  '尚未游玩': ['尚未遊玩', '未プレイ', 'Never played'],
  '本地版本 / 官网更新': ['本機版本 / 官網更新', 'ローカル版 / 公式更新', 'Local / Remote Version'],
  '社团：': ['社團：', 'サークル：', 'Circle: '],
  '未知社团': ['未知社團', '不明なサークル', 'Unknown Circle'],
  '创作者支援': ['創作者支援', 'クリエイター支援', 'Creator Support'],
  '系列': ['系列', 'シリーズ', 'Series'],
  '本地文件与启动项': ['本機檔案與啟動項', 'ローカルファイルと起動設定', 'Local Files & Launch'],
  '启动程序、本地目录与存档仓库': ['啟動程式、本機目錄與存檔倉庫', '起動ファイル・フォルダ・セーブ保管庫', 'Executable, Folder & Save Vault'],
  '安装目录': ['安裝目錄', 'インストール先', 'Install Dir'],
  '打开游戏目录': ['開啟遊戲目錄', 'ゲームフォルダを開く', 'Open Game Folder'],
  '打开本地目录': ['開啟本機目錄', 'ローカルフォルダを開く', 'Open Local Folder'],
  '打开目录': ['開啟目錄', 'フォルダを開く', 'Open Folder'],
  '打开目标文件夹': ['開啟目標資料夾', '対象フォルダを開く', 'Open Target Folder'],
  '启动程序': ['啟動程式', '実行ファイル', 'Executable'],
  '指定启动程序 (.exe)': ['指定啟動程式 (.exe)', '実行ファイル (.exe) を指定', 'Set Executable (.exe)'],
  '选择游戏启动程序 (.exe)': ['選擇遊戲啟動程式 (.exe)', 'ゲーム実行ファイル (.exe) を選択', 'Select Game Executable (.exe)'],
  '在桌面创建快捷方式': ['在桌面建立捷徑', 'デスクトップにショートカット作成', 'Create Desktop Shortcut'],
  '更换封面': ['更換封面', 'カバー画像を変更', 'Change Cover'],
  '更换本地图片或通过 RJ 号抓取封面': ['更換本機圖片或透過 RJ 號抓取封面', 'ローカル画像またはRJ番号でカバー変更', 'Pick local image or fetch by RJ ID'],
  '方式一：选择本地图片': ['方式一：選擇本機圖片', '方法1：ローカル画像を選択', 'Option 1: Choose Local Image'],
  '从本地选择图片...': ['從本機選擇圖片...', 'ローカルから画像を選択...', 'Choose Local Image...'],
  '方式二：输入 DLsite 编号抓取官网封面': ['方式二：輸入 DLsite 編號抓取官網封面', '方法2：DLsite 番号から公式カバーを取得', 'Option 2: Fetch Cover by DLsite ID'],
  '抓取封面': ['抓取封面', 'カバー取得', 'Fetch Cover'],
  '抓取中...': ['抓取中...', '取得中...', 'Fetching...'],
  '封面已更新': ['封面已更新', 'カバーを更新しました', 'Cover updated'],
  '已拉取并更新官网封面': ['已拉取並更新官網封面', '公式カバーを取得しました', 'Official cover fetched'],
  '添加其他版本目录': ['新增其他版本目錄', '別バージョンフォルダを追加', 'Add Another Version Folder'],
  '切换已安装的本地版本': ['切換已安裝的本機版本', 'インストール済みバージョンを切替', 'Switch installed local version'],
  '从版本列表移除（不删文件）': ['從版本列表移除（不刪檔案）', 'バージョン一覧から削除（ファイル保持）', 'Remove from version list (keeps files)'],
  '关联为某游戏的 DLC': ['關聯為某遊戲的 DLC', 'ゲームの DLC として紐付け', 'Link as DLC to a Game'],
  '设为 DLC（关联本体）': ['設為 DLC（關聯本體）', 'DLC として本編に紐付け', 'Set as DLC (Link Base)'],
  '取消 DLC 关联': ['取消 DLC 關聯', 'DLC 紐付けを解除', 'Unlink DLC'],
  '前往本体': ['前往本體', '本編へ移動', 'Go to Base Game'],
  '前往商店': ['前往商店', 'ストアへ', 'View in Store'],
  '在库中查看': ['在收藏庫中查看', 'ライブラリで見る', 'View in Library'],
  '在库中查看 / 安装': ['在收藏庫中查看 / 安裝', 'ライブラリで確認 / インストール', 'View / Install in Library'],
  '添加到分类收藏夹': ['加入分類收藏夾', 'コレクションに追加', 'Add to Collection'],
  '新建分类收藏夹并加入...': ['新增分類收藏夾並加入...', '新規コレクションを作成して追加...', 'New Collection & Add...'],
  '添加到播放队列': ['加入播放佇列', '再生キューに追加', 'Add to Play Queue'],
  '从播放队列移除': ['從播放佇列移除', '再生キューから削除', 'Remove from Queue'],
  '从播单移除': ['從播單移除', 'プレイリストから削除', 'Remove from Queue'],
  '从库中移除...': ['從收藏庫移除...', 'ライブラリから削除...', 'Remove from Library...'],
  '确认移除': ['確認移除', '削除する', 'Remove'],
  '同时删除本地已安装文件': ['同時刪除本機已安裝檔案', 'ローカルのインストールファイルも削除する', 'Also delete local installed files'],
  '移除后该作品将不再显示在库列表中。如果以后还想重新下载体验版或已购作品，可再次下载或同步。': [
    '移除後該作品將不再顯示在收藏庫列表中。如果以後還想重新下載體驗版或已購作品，可再次下載或同步。',
    '削除するとライブラリ一覧から非表示になります。後から再ダウンロードや再同期が可能です。',
    'This work will be removed from your library list. You can re-download or re-sync it anytime.'
  ],
  '确认卸载': ['確認解除安裝', 'アンインストール', 'Uninstall'],
  '卸载会删除游戏安装目录中的本体文件，但你在独立存档仓库里的进度默认会安全保留，下次重新下载安装后可直接续玩。': [
    '解除安裝會刪除遊戲安裝目錄中的本體檔案，但你在獨立存檔倉庫裡的進度預設會安全保留，下次重新下載安裝後可直接續玩。',
    'アンインストールするとゲーム本体は削除されますが、セーブデータ保管庫のデータは既定で保護されます。',
    'Uninstalling deletes the game files, while your progress in the Save Vault is safely kept by default.'
  ],
  '同时永久删除独立存档': ['同時永久刪除獨立存檔', 'セーブデータ保管庫のデータも完全削除する', 'Also permanently delete Save Vault data'],
  '独立存档仓库': ['獨立存檔倉庫', 'セーブデータ保管庫', 'Save Vault'],
  '仓库状态': ['倉庫狀態', '保管庫の状態', 'Vault Status'],
  '暂无备份': ['暫無備份', 'バックアップなし', 'No Backup'],
  '识别引擎': ['識別引擎', '検出エンジン', 'Detected Engine'],
  '绑定存档目录': ['綁定存檔目錄', 'セーブフォルダを指定', 'Bind Save Folder'],
  '立即备份': ['立即備份', '今すぐバックアップ', 'Backup Now'],
  '恢复存档': ['還原存檔', 'セーブを復元', 'Restore Saves'],
  '打开仓库': ['開啟倉庫', '保管庫を開く', 'Open Vault'],
  '版本更新信息': ['版本更新資訊', 'アップデート履歴', 'Version History'],
  '更新信息': ['更新資訊', '更新情報', 'Updates'],
  '近期更新': ['近期更新', '最近の更新', 'Recent Updates'],
  '暂无版本更新信息': ['暫無版本更新資訊', 'アップデート情報はありません', 'No version updates yet'],
  '暂无版本更新通知': ['暫無版本更新通知', 'バージョンアップ通知はありません', 'No update notifications'],
  '正在读取版本更新信息...': ['正在讀取版本更新資訊...', '更新情報を読み込み中...', 'Loading update info...'],
  '查看版本更新信息': ['查看版本更新資訊', '更新情報を確認', 'View Update Info'],
  '游戏截图': ['遊戲截圖', 'スクリーンショット', 'Screenshots'],
  '添加截图': ['新增截圖', 'スクショを追加', 'Add Screenshots'],
  '打开截图目录': ['開啟截圖目錄', 'スクショフォルダを開く', 'Open Screenshots Folder'],
  '删除截图': ['刪除截圖', 'スクショを削除', 'Delete Screenshot'],
  '还没有游戏截图': ['還沒有遊戲截圖', 'スクリーンショットはまだありません', 'No screenshots yet'],
  '点击上方「添加截图」导入，或直接把截图放进该游戏的截图目录（也会自动读取游戏目录内的 screenshots 文件夹）': [
    '點擊上方「新增截圖」匯入，或直接把截圖放進該遊戲的截圖目錄（也會自動讀取遊戲目錄內的 screenshots 資料夾）',
    '上の「スクショを追加」から取り込むか、フォルダに直接配置してください（ゲーム内の screenshots も自動読込）。',
    'Click "Add Screenshots" above or drop images into the screenshots folder (also reads the game\'s screenshots folder).'
  ],
  '未拥有': ['未擁有', '未所持', 'Not Owned'],
  '取消': ['取消', 'キャンセル', 'Cancel'],
  '完成': ['完成', '完了', 'Done'],
  '确定': ['確定', 'OK', 'OK'],
  '重试': ['重試', '再試行', 'Retry'],
  '重置': ['重設', 'リセット', 'Reset'],
  '清空': ['清空', 'クリア', 'Clear'],
  '清除': ['清除', 'クリア', 'Clear'],
  '添加': ['新增', '追加', 'Add'],
  '指定': ['指定', '指定', 'Set'],
  '打开': ['開啟', '開く', 'Open'],
  '查看': ['查看', '表示', 'View'],
  '查看 →': ['查看 →', '見る →', 'View →'],
  '查看全部': ['查看全部', 'すべて見る', 'View All'],
  '浏览器打开': ['瀏覽器開啟', 'ブラウザで開く', 'Open in Browser'],
  '处理中...': ['處理中...', '処理中...', 'Processing...'],
  '搜索': ['搜尋', '検索', 'Search'],
  '筛选': ['篩選', '絞り込み', 'Filter'],
  '筛选：': ['篩選：', '絞り込み：', 'Filter: '],
  '排序：': ['排序：', '並び替え：', 'Sort: '],
  '排序方式：': ['排序方式：', '並び順：', 'Sort by: '],
  '按字母顺序': ['按字母順序', 'アルファベット順', 'Alphabetical'],
  '按最后运行日期': ['按最後執行日期', '最後にプレイした日', 'Last Played'],
  '发行日期': ['發行日期', 'リリース日', 'Release Date'],
  '添加至库的日期': ['加入收藏庫的日期', 'ライブラリに追加した日', 'Date Added to Library'],
  '按占用空间大小': ['按佔用空間大小', 'ディスク上のサイズ', 'Size on Disk'],
  'DLsite 评分': ['DLsite 評分', 'DLsite 評価', 'DLsite Rating'],
  '暂无评分': ['暫無評分', '評価なし', 'Unrated'],
  '暂停': ['暫停', '一時停止', 'Pause'],
  '继续': ['繼續', '再開', 'Resume'],
  '重新下载': ['重新下載', '再ダウンロード', 'Re-download'],
  '清空历史记录': ['清空歷史紀錄', '履歴をクリア', 'Clear History'],
  '删除此条记录': ['刪除此條紀錄', 'この履歴を削除', 'Delete Record'],
  '进行中': ['進行中', '進行中', 'In Progress'],
  '已完成': ['已完成', '完了', 'Completed'],
  '失败': ['失敗', '失敗', 'Failed'],
  '当前没有正在进行的下载任务': ['目前沒有正在進行的下載任務', '進行中のダウンロードはありません', 'No active downloads'],
  '暂无下载历史记录': ['暫無下載歷史紀錄', 'ダウンロード履歴はありません', 'No download history'],
  '已清空下载历史记录': ['已清空下載歷史紀錄', 'ダウンロード履歴をクリアしました', 'Download history cleared'],

  // === Import Local Work Modal & Collection Modal ===
  '作品文件夹路径': ['作品資料夾路徑', '作品フォルダパス', 'Work Folder Path'],
  '选择文件夹': ['選擇資料夾', 'フォルダを選択', 'Select Folder'],
  '选择作品所在文件夹': ['選擇作品所在資料夾', '作品のフォルダを選択', 'Select Work Folder'],
  '选择本地文件夹...': ['選擇本機資料夾...', 'ローカルフォルダを選択...', 'Select local folder...'],
  '作品名称（留空则自动使用文件夹名）': ['作品名稱（留空則自動使用資料夾名）', '作品タイトル（空欄時はフォルダ名を使用）', 'Title (uses folder name if blank)'],
  '输入作品标题...': ['輸入作品標題...', '作品タイトルを入力...', 'Enter work title...'],
  '作品类型': ['作品類型', '作品タイプ', 'Work Type'],
  '自动识别（根据文件夹内容）': ['自動識別（根據資料夾內容）', '自動判定（フォルダ内容から判定）', 'Auto-detect (from folder contents)'],
  '关联 RJ / VJ / BJ 号（可选，自动拉取官网封面与社团）': [
    '關聯 RJ / VJ / BJ 號（選填，自動拉取官網封面與社團）',
    'RJ / VJ / BJ 番号（任意・公式カバーとサークルを自動取得）',
    'Link RJ / VJ / BJ ID (optional, auto-fetches official cover & circle)'
  ],
  '留空则尝试从文件夹名自动识别，例如 RJ01234567': [
    '留空則嘗試從資料夾名自動識別，例如 RJ01234567',
    '空欄時はフォルダ名から自動認識（例: RJ01234567）',
    'Auto-detects from folder name if blank, e.g. RJ01234567'
  ],
  '例如 RJ01234567': ['例如 RJ01234567', '例: RJ01234567', 'e.g. RJ01234567'],
  '自定义封面图片（可选，留空则自动扫描目录/内嵌封面）': [
    '自訂封面圖片（選填，留空則自動掃描目錄/內嵌封面）',
    'カスタムカバー画像（任意・空欄時は自動検出）',
    'Custom Cover Image (optional, auto-detected if blank)'
  ],
  '留空自动识别封面...': ['留空自動識別封面...', '空欄で自動検出...', 'Leave blank for auto cover...'],
  '选择图片': ['選擇圖片', '画像を選択', 'Select Image'],
  '选择封面图片': ['選擇封面圖片', 'カバー画像を選択', 'Select Cover Image'],
  '选择本地补丁 / DLC 压缩包': ['選擇本機補丁 / DLC 壓縮檔', 'ローカルパッチ / DLC アーカイブを選択', 'Select Local Patch / DLC Archive'],
  '选择本地 DLC 压缩包': ['選擇本機 DLC 壓縮檔', 'ローカル DLC アーカイブを選択', 'Select Local DLC Archive'],
  '选择本地作品压缩包 (.zip / .7z / .rar / .exe)': ['選擇本機作品壓縮檔 (.zip / .7z / .rar / .exe)', 'ローカル作品アーカイブを選択 (.zip / .7z / .rar / .exe)', 'Select Local Work Archive (.zip / .7z / .rar / .exe)'],
  '选择另一个版本的游戏文件夹': ['選擇另一個版本的遊戲資料夾', '別バージョンのゲームフォルダを選択', 'Select Another Version Folder'],
  '选择该游戏真实的存档文件夹': ['選擇該遊戲真實的存檔資料夾', 'このゲームのセーブフォルダを選択', 'Select Game Save Folder'],
  '检测到库中疑似对应作品：': ['偵測到收藏庫中疑似對應作品：', 'ライブラリ内の一致候補を検出：', 'Possible match found in library:'],
  '直接关联到该库中作品（设为已安装，不重复创建本地条目）': [
    '直接關聯到該收藏庫作品（設為已安裝，不重複建立本機條目）',
    'このライブラリ作品に直接紐付ける（インストール済みに設定）',
    'Link directly to this library work (mark installed instead of creating duplicate)'
  ],
  '确认导入': ['確認匯入', 'インポート', 'Import'],
  '导入中...': ['匯入中...', 'インポート中...', 'Importing...'],
  '请先选择作品所在文件夹': ['請先選擇作品所在資料夾', '先に作品フォルダを選択してください', 'Please select a work folder first'],
  '收藏夹名称': ['收藏夾名稱', 'コレクション名', 'Collection Name'],
  '输入分类名称...': ['輸入分類名稱...', 'コレクション名を入力...', 'Enter collection name...'],
  '给你的库收藏夹起个名字，例如「正在游玩」「精选音声」「待推RPG」。': [
    '給你的收藏庫分類起個名字，例如「正在遊玩」「精選音聲」「待推RPG」。',
    'コレクション名を入力してください（例：「プレイ中」「お気に入り音声」「積みRPG」）。',
    'Name your collection, e.g. "Playing", "Favorite ASMR", or "RPG Backlog".'
  ],
  '确认创建': ['確認建立', '作成', 'Create'],
  '请输入分类收藏夹名称': ['請輸入分類收藏夾名稱', 'コレクション名を入力してください', 'Please enter a collection name'],
  '搜索本体游戏名或 RJ 号...': ['搜尋本體遊戲名或 RJ 號...', '本編タイトルまたはRJ番号で検索...', 'Search base game title or RJ ID...'],
  '没有找到匹配的作品': ['沒有找到匹配的作品', '一致する作品が見つかりません', 'No matching works found'],

  // === StoreView ===
  '三区总览': ['三區總覽', '総合トップ', 'Overview'],
  '同人': ['同人', '同人', 'Doujin'],
  '同人作品': ['同人作品', '同人作品', 'Doujin Works'],
  'PC软件': ['PC軟體', 'PCソフト', 'PC Games'],
  '手机游戏': ['手機遊戲', 'スマホゲーム', 'Mobile Games'],
  '工具/软件': ['工具/軟體', 'ツール/ソフト', 'Tools / Software'],
  '工具·软件': ['工具·軟體', 'ツール・ソフト', 'Tools & Software'],
  '制作 / 素材': ['製作 / 素材', '素材・ツール', 'Assets / Tools'],
  '制作软件·素材': ['製作軟體·素材', '制作ソフト・素材', 'Creation Tools & Assets'],
  '声音 / 视频': ['聲音 / 影片', 'ボイス / 動画', 'Voice / Video'],
  'CG·插画': ['CG·插畫', 'CG・イラスト', 'CG & Illustrations'],
  'CG·插画 / 小说': ['CG·插畫 / 小說', 'CG・イラスト / ノベル', 'CG / Novels'],
  'CG 图集': ['CG 圖集', 'CG集', 'CG Collection'],
  '小说': ['小說', 'ノベル', 'Novels'],
  '小说 / 轻小说': ['小說 / 輕小說', 'ノベル / ライトノベル', 'Novels / Light Novels'],
  '电子小说': ['電子小說', '電子書籍', 'E-Novels'],
  '漫画': ['漫畫', 'マンガ', 'Comics'],
  '剧画': ['劇畫', '劇画', 'Gekiga'],
  '独立游戏': ['獨立遊戲', 'インディーズ', 'Indie Games'],
  '其他游戏': ['其他遊戲', 'その他ゲーム', 'Other Games'],
  '角色扮演': ['角色扮演', 'ロールプレイング', 'RPG'],
  '冒险': ['冒險', 'アドベンチャー', 'Adventure'],
  '动作': ['動作', 'アクション', 'Action'],
  '模拟': ['模擬', 'シミュレーション', 'Simulation'],
  '射击': ['射擊', 'シューティング', 'Shooter'],
  '益智': ['益智', 'パズル', 'Puzzle'],
  '解谜': ['解謎', '謎解き', 'Mystery'],
  '桌游': ['桌遊', 'テーブル', 'Tabletop'],
  '打字': ['打字', 'タイピング', 'Typing'],
  '图像素材': ['圖像素材', '画像素材', 'Image Assets'],
  '图片素材': ['圖片素材', '画像素材', 'Image Assets'],
  '声音素材': ['聲音素材', '音声素材', 'Audio Assets'],
  '音频素材': ['音訊素材', '音声素材', 'Audio Assets'],
  '音乐': ['音樂', '音楽', 'Music'],
  'AI生成': ['AI生成', 'AI生成', 'AI Generated'],
  '全年龄': ['全年齡', '全年齢', 'All-Ages'],
  '切换 R18 或全年龄分区': ['切換 R18 或全年齡分區', 'R18 / 全年齢フロアを切替', 'Switch R18 / All-Ages'],
  '当前为 R18 分区，点击切换为全年龄': ['目前為 R18 分區，點擊切換為全年齡', '現在 R18 フロア（クリックで全年齢へ）', 'R18 mode (click for All-Ages)'],
  '当前为全年龄分区，点击开启 R18': ['目前為全年齡分區，點擊開啟 R18', '現在 全年齢フロア（クリックで R18 へ）', 'All-Ages mode (click for R18)'],
  '排行榜': ['排行榜', 'ランキング', 'Ranking'],
  '今日热销榜': ['今日熱銷榜', 'デイリーランキング', 'Daily Top Sellers'],
  '今日热销 TOP 1': ['今日熱銷 TOP 1', 'デイリー TOP 1', 'Daily #1'],
  '最新发售': ['最新發售', '新着作品', 'New Releases'],
  '特惠折扣': ['特惠折扣', '割引作品', 'On Sale'],
  '打折中': ['特價中', 'セール中', 'On Sale'],
  '正在打折': ['正在特價', 'セール中', 'On Sale'],
  '所有正在打折的作品': ['所有正在特價的作品', 'セール中のすべての作品', 'All works currently on sale'],
  '促销活动': ['促銷活動', 'キャンペーン', 'Campaigns'],
  '立即查看活动': ['立即查看活動', 'キャンペーンを見る', 'View Campaign'],
  '发售预告作品': ['發售預告作品', '予告作品', 'Upcoming'],
  '发售预告': ['發售預告', '発売予告', 'Upcoming'],
  '预定发售日期': ['預定發售日期', '発売予定日', 'Scheduled Release'],
  '预定价格': ['預定價格', '予定価格', 'Scheduled Price'],
  '添加至收藏夹': ['新增至願望清單', 'お気に入りに追加', 'Add to Wishlist'],
  '已添加至收藏夹': ['已新增至願望清單', 'お気に入り追加済み', 'In Wishlist'],
  '按预告开始日期搜索': ['依預告開始日期搜尋', '予告開始日から探す', 'By Announcement Date'],
  '按预定发售日期搜索': ['依預定發售日期搜尋', '発売予定日から探す', 'By Scheduled Release Date'],
  '7日预告排行榜': ['7日預告排行榜', '7日間予告ランキング', '7-Day Upcoming Ranking'],
  '第1～10名': ['第1～10名', '1〜10位', 'Top 1–10'],
  '第11～20名': ['第11～20名', '11〜20位', 'Top 11–20'],
  '第21～30名': ['第21～30名', '21〜30位', 'Top 21–30'],
  '查看完整榜单': ['查看完整榜單', 'ランキングをすべて見る', 'View Full Ranking'],
  '返回发售预告作品': ['返回發售預告作品', '予告作品に戻る', 'Back to Upcoming'],
  '暂无预告排行榜数据': ['暫無預告排行榜資料', '予告ランキングデータがありません', 'No upcoming ranking data'],
  '免费预览': ['免費預覽', '無料サンプル', 'Free Preview'],
  '未定': ['未定', '未定', 'TBD'],
  '预定发售日期是由社团自行决定的，DLsite并不保证准时发售。预定发售日期可能会因社团的开发制作延期、中止等原因发生变更。': [
    '預定發售日期是由社團自行決定的，DLsite並不保證準時發售。預定發售日期可能會因社團的開發製作延期、中止等原因發生變更。',
    '発売予定日はサークルにより設定されたものであり、DLsiteが発売日を保証するものではありません。延期・中止となる場合があります。',
    'Scheduled release dates are set by circles and are not guaranteed by DLsite. Dates may change or releases may be delayed/canceled.'
  ],
  '发售预告中': ['發售預告中', '予告中', 'Upcoming'],
  '发售中': ['發售中', '販売中', 'Available'],
  '发售日历': ['發售日曆', '発売カレンダー', 'Release Calendar'],
  '仅看中文': ['僅看中文', '中国語対応のみ', 'Chinese Only'],
  '仅看中文作品': ['僅看中文作品', '中国語対応作品のみ', 'Chinese Works Only'],
  '中文作品': ['中文作品', '中国語対応作品', 'Chinese Works'],
  '中文': ['中文', '中国語', 'Chinese'],
  '中文化': ['中文化', '中国語化', 'Chinese Localized'],
  '日语': ['日語', '日本語', 'Japanese'],
  '英语': ['英語', '英語', 'English'],
  '简体中文': ['簡體中文', '簡体字中国語', 'Simplified Chinese'],
  '繁体中文': ['繁體中文', '繁体字中国語', 'Traditional Chinese'],
  '全部语言': ['全部語言', 'すべての言語', 'All Languages'],
  '免费': ['免費', '無料', 'Free'],
  '免费作品': ['免費作品', '無料作品', 'Free Works'],
  '免费体验版': ['免費體驗版', '無料体験版', 'Free Trial'],
  '体验版': ['體驗版', '体験版', 'Trial'],
  '打开体验版': ['開啟體驗版', '体験版を開く', 'Open Trial'],
  '有体验版': ['有體驗版', '体験版あり', 'Has Trial'],
  '关键词': ['關鍵字', 'キーワード', 'Keywords'],
  '关键词搜索 分类（可输入中文）、作品名、社团名等': [
    '關鍵字搜尋 分類（可輸入中文）、作品名、社團名等',
    'ジャンル・作品名・サークル名などで検索',
    'Search genres, titles, circles, creators...'
  ],
  '关键词（作品名 / 社团名 / RJ号 / 标签）': [
    '關鍵字（作品名 / 社團名 / RJ號 / 標籤）',
    'キーワード（作品名・サークル・RJ番号・タグ）',
    'Keywords (Title / Circle / RJ ID / Tag)'
  ],
  '作品名, 社团名, 创作者名': ['作品名, 社團名, 創作者名', '作品名・サークル名・クリエイター名', 'Title, circle, or creator'],
  '编辑关键词...': ['編輯關鍵字...', 'キーワードを編集...', 'Edit keywords...'],
  '? 关于搜索关键词': ['? 關於搜尋關鍵字', '? 検索キーワードについて', '? About Search Keywords'],
  '多个关键词用空格分隔（AND 检索）；支持输入中文分类、日文作品名、社团名、声优或创作者名。': [
    '多個關鍵字用空格分隔（AND 檢索）；支援輸入中文分類、日文作品名、社團名、聲優或創作者名。',
    'スペース区切りでAND検索。ジャンル名・作品名・サークル・声優などで検索できます。',
    'Separate multiple keywords with spaces (AND search). Supports genres, titles, circles, and creators.'
  ],
  '指定条件': ['指定條件', '詳細条件', 'Filters'],
  '更多指定条件': ['更多指定條件', '詳細絞り込み', 'More Filters'],
  '已筛选条件': ['已篩選條件', '適用中の条件', 'Active Filters'],
  '暂未设置筛选条件': ['暫未設定篩選條件', '絞り込み条件なし', 'No active filters'],
  '筛选结果': ['篩選結果', '絞り込み結果', 'Filter Results'],
  '继续筛选': ['繼續篩選', 'さらに絞り込む', 'Refine Filters'],
  '以此条件搜索': ['以此條件搜尋', 'この条件で検索', 'Search with Filters'],
  '选择分类': ['選擇分類', 'ジャンルを選択', 'Select Genres'],
  '分类': ['分類', 'ジャンル', 'Genres'],
  '请问您在找什么分类？': ['請問您在找什麼分類？', 'お探しのジャンルは？', 'Search genres...'],
  '暂无分类数据，请稍后重试': ['暫無分類資料，請稍後重試', 'ジャンルデータがありません', 'No genre data, please retry'],
  '作品形式': ['作品形式', '作品形式', 'Work Format'],
  '选择作品形式': ['選擇作品形式', '作品形式を選択', 'Select Format'],
  '年龄指定': ['年齡指定', '年齢指定', 'Age Rating'],
  '价格带': ['價格帶', '価格帯', 'Price Range'],
  '最低日元': ['最低日圓', '最低(円)', 'Min JPY'],
  '最高日元': ['最高日圓', '最高(円)', 'Max JPY'],
  '500日元以下': ['500日圓以下', '500円以下', 'Under ¥500'],
  '500 ~ 1,000日元': ['500 ~ 1,000日圓', '500〜1,000円', '¥500 – ¥1,000'],
  '1,000 ~ 2,000日元': ['1,000 ~ 2,000日圓', '1,000〜2,000円', '¥1,000 – ¥2,000'],
  '2,000 ~ 3,000日元': ['2,000 ~ 3,000日圓', '2,000〜3,000円', '¥2,000 – ¥3,000'],
  '3,000 ~ 5,000日元': ['3,000 ~ 5,000日圓', '3,000〜5,000円', '¥3,000 – ¥5,000'],
  '5,000日元以上': ['5,000日圓以上', '5,000円以上', '¥5,000+'],
  '折扣条件': ['折扣條件', '割引条件', 'Discount'],
  '折扣': ['折扣', '割引', 'Discount'],
  '折扣率 无指定': ['折扣率 無指定', '割引率 指定なし', 'Any Discount'],
  '30%OFF以上': ['30%OFF以上', '30%OFF以上', '30% OFF+'],
  '50%OFF以上': ['50%OFF以上', '50%OFF以上', '50% OFF+'],
  '80%OFF以上': ['80%OFF以上', '80%OFF以上', '80% OFF+'],
  '24h内折扣结束': ['24h內折扣結束', '24時間以内に割引終了', 'Sale ends <24h'],
  '24小时以内打折结束': ['24小時以內特價結束', '24時間以内に割引終了', 'Sale ends within 24h'],
  '24小时以内': ['24小時以內', '24時間以内', 'Within 24h'],
  '7天以内': ['7天以內', '7日以内', 'Within 7 days'],
  '30天以内': ['30天以內', '30日以内', 'Within 30 days'],
  '半年以内': ['半年以內', '半年以内', 'Within 6 months'],
  '1年以内': ['1年以內', '1年以内', 'Within 1 year'],
  '发售日': ['發售日', '発売日', 'Release Date'],
  '发售日期': ['發售日期', '発売日', 'Release Date'],
  '发售日期最新': ['發售日期最新', '発売日が新しい順', 'Newest Release'],
  '销售状态': ['銷售狀態', '販売状態', 'Sales Status'],
  '全部（含已停售）': ['全部（含已停售）', 'すべて（販売終了含む）', 'All (incl. discontinued)'],
  '搜索范围': ['搜尋範圍', '検索対象', 'Search Scope'],
  '支持的语言': ['支援的語言', '対応言語', 'Supported Languages'],
  '选项': ['選項', 'オプション', 'Options'],
  '选项：': ['選項：', 'オプション：', 'Options: '],
  '选择选项': ['選擇選項', 'オプションを選択', 'Select Options'],
  '显示顺序': ['顯示順序', '並び順', 'Sort Order'],
  '显示件数': ['顯示件數', '表示件数', 'Items / Page'],
  '显示件数：': ['顯示件數：', '表示件数：', 'Per page: '],
  '件': ['件', '件', 'items'],
  '共': ['共', '全', 'Total'],
  '人气趋势': ['人氣趨勢', '人気順', 'Popular'],
  '销量最高': ['銷量最高', '販売数が多い順', 'Best Selling'],
  '评分最高': ['評分最高', '評価が高い順', 'Highest Rated'],
  '价格从低到高': ['價格從低到高', '価格が安い順', 'Price: Low to High'],
  '价格从高到低': ['價格從高到低', '価格が高い順', 'Price: High to Low'],
  '折扣力度最高': ['折扣力度最高', '割引率が高い順', 'Biggest Discount'],
  '收藏/关注日期最新': ['收藏/關注日期最新', 'お気に入り追加が新しい順', 'Recently Added'],
  '无指定': ['無指定', '指定なし', 'Any'],
  '不选择': ['不選擇', '選択しない', 'None'],
  '未指定': ['未指定', '指定なし', 'Unspecified'],
  '手机/平板对应': ['手機/平板對應', 'スマホ・タブレット対応', 'Mobile / Tablet'],
  '有动画': ['有動畫', '動画あり', 'Has Video'],
  '有声音': ['有聲音', 'ボイスあり', 'Has Voice'],
  '有音乐': ['有音樂', '音楽あり', 'Has Music'],
  '有评论': ['有評論', 'レビューあり', 'Has Reviews'],
  '有可以使用的优惠券': ['有可以使用的優惠券', 'クーポン利用可能', 'Coupon Eligible'],
  '显示 AI 作品': ['顯示 AI 作品', 'AI作品を表示', 'Show AI Works'],
  '排除 AI 生成作品': ['排除 AI 生成作品', 'AI生成作品を除外', 'Exclude AI-Generated'],
  '排除 AI 生成及部分使用 AI': ['排除 AI 生成及部分使用 AI', 'AI生成・一部AI利用を除外', 'Exclude All AI Works'],
  '全局切换 AI 作品显示模式': ['全域切換 AI 作品顯示模式', 'AI作品の表示モードを切替', 'Toggle global AI work filter'],
  '切换显示或隐藏已购买作品': ['切換顯示或隱藏已購買作品', '購入済み作品の表示/非表示を切替', 'Toggle showing/hiding owned works'],
  '已购买作品：已隐藏（点击显示全部作品）': ['已購買作品：已隱藏（點擊顯示全部作品）', '購入済み：非表示（クリックで表示）', 'Owned works: Hidden (click to show)'],
  '已购买作品：显示中（点击隐藏已购买作品）': ['已購買作品：顯示中（點擊隱藏已購買作品）', '購入済み：表示中（クリックで非表示）', 'Owned works: Shown (click to hide)'],
  '已自动隐藏已购买作品': ['已自動隱藏已購買作品', '購入済み作品を自動非表示中', 'Owned works auto-hidden'],
  '已隐藏已购买作品': ['已隱藏已購買作品', '購入済み作品を非表示にしました', 'Owned works hidden'],
  '已显示已购买作品': ['已顯示已購買作品', '購入済み作品を表示しました', 'Owned works shown'],
  '当前页作品均已购买（已隐藏）': ['目前頁作品均已購買（已隱藏）', 'このページの作品はすべて購入済みです', 'All works on this page are already owned (hidden)'],
  '切换谷歌自动翻译': ['切換 Google 自動翻譯', 'Google 自動翻訳を切替', 'Toggle Google Auto-Translate'],
  '已开启内置谷歌自动翻译': ['已開啟內建 Google 自動翻譯', 'Google 自動翻訳をオンにしました', 'Google Auto-Translate enabled'],
  '已关闭自动翻译（仍可手动点击翻译）': ['已關閉自動翻譯（仍可手動點擊翻譯）', '自動翻訳をオフにしました', 'Auto-Translate disabled'],
  '使用谷歌翻译': ['使用 Google 翻譯', 'Google 翻訳を使う', 'Translate with Google'],
  '谷歌翻译简介': ['Google 翻譯簡介', '概要を Google 翻訳', 'Translate Description'],
  '谷歌翻译中...': ['Google 翻譯中...', 'Google 翻訳中...', 'Translating...'],
  '翻译中...': ['翻譯中...', '翻訳中...', 'Translating...'],
  '已由谷歌翻译 · 切换原文': ['已由 Google 翻譯 · 切換原文', 'Google 翻訳済み・原文を表示', 'Translated · Show Original'],
  '显示原文': ['顯示原文', '原文を表示', 'Show Original'],
  '已开启': ['已開啟', 'オン', 'On'],
  '已关闭': ['已關閉', 'オフ', 'Off'],
  '作品信息': ['作品資訊', '作品情報', 'Work Info'],
  '作品简介': ['作品簡介', '作品内容', 'Description'],
  '作品编号': ['作品編號', '作品ID', 'Work ID'],
  '作品首页': ['作品首頁', '作品ページ', 'Work Page'],
  '社团名': ['社團名', 'サークル名', 'Circle'],
  '社团主页': ['社團主頁', 'サークルページ', 'Circle Page'],
  '查看社团主页': ['查看社團主頁', 'サークルページを見る', 'View Circle Page'],
  '进入社团主页': ['進入社團主頁', 'サークルページへ', 'Open Circle Page'],
  '进入该社团主页': ['進入該社團主頁', 'このサークルページへ', 'Open Circle Page'],
  '关注社团': ['關注社團', 'サークルをフォロー', 'Follow Circle'],
  '已关注社团': ['已關注社團', 'フォロー中', 'Following Circle'],
  '文件容量': ['檔案容量', 'ファイル容量', 'File Size'],
  '销量与评价': ['銷量與評價', '販売数・評価', 'Sales & Rating'],
  '文件更新': ['檔案更新', 'ファイル更新', 'File Updates'],
  '作品文件更新': ['作品檔案更新', '作品ファイル更新', 'Work File Updates'],
  '暂无作品详细介绍': ['暫無作品詳細介紹', '作品の詳細説明はありません', 'No description available'],
  '暂无促销活动作品': ['暫無促銷活動作品', 'キャンペーン対象作品はありません', 'No campaign works available'],
  '该筛选条件下暂无社团作品': ['該篩選條件下暫無社團作品', 'この条件のサークル作品はありません', 'No circle works match this filter'],
  '当前分区暂无数据，请切换其他分区或检查代理连接。': [
    '目前分區暫無資料，請切換其他分區或檢查代理連線。',
    'このフロアのデータがありません。別のフロアに切り替えるかプロキシ接続を確認してください。',
    'No data in this section. Try switching sections or checking your proxy connection.'
  ],
  '当前筛选条件下没有匹配的作品': ['目前篩選條件下沒有匹配的作品', '条件に一致する作品がありません', 'No works match the current filters'],
  '当前筛选条件下没有符合的作品': ['目前篩選條件下沒有符合的作品', '条件に一致する作品がありません', 'No works match the current filters'],
  '没有符合条件的作品': ['沒有符合條件的作品', '条件に一致する作品がありません', 'No matching works'],
  '购买了该作品的用户也购买了这些作品': ['購買了該作品的使用者也購買了這些作品', 'この作品を買った人はこんな作品も買っています', 'Customers who bought this also bought'],
  '最近看过的作品': ['最近看過的作品', '最近チェックした作品', 'Recently Viewed'],
  '加入购物车': ['加入購物車', 'カートに入れる', 'Add to Cart'],
  '移出购物车': ['移出購物車', 'カートから削除', 'Remove from Cart'],
  '已加入购物车': ['已加入購物車', 'カートに追加済み', 'In Cart'],
  '已加入购物车（点击移出）': ['已加入購物車（點擊移出）', 'カート追加済み（クリックで削除）', 'In Cart (click to remove)'],
  '点击移出购物车': ['點擊移出購物車', 'クリックしてカートから削除', 'Click to remove from cart'],
  '加入收藏夹': ['加入願望清單', 'お気に入りに追加', 'Add to Wishlist'],
  '收藏': ['收藏', 'お気に入り', 'Wishlist'],
  '已收藏': ['已收藏', 'お気に入り済み', 'Wishlisted'],
  '取消收藏': ['取消收藏', 'お気に入り解除', 'Remove from Wishlist'],
  '点击取消收藏': ['點擊取消收藏', 'クリックでお気に入り解除', 'Click to remove from wishlist'],
  '已购买': ['已購買', '購入済み', 'Owned'],
  '已购买作品': ['已購買作品', '購入済み作品', 'Owned Works'],
  '已入库': ['已入庫', 'ライブラリ済み', 'In Library'],
  '加载更多作品': ['載入更多作品', 'もっと読み込む', 'Load More'],
  '正在加载更多...': ['正在載入更多...', '読み込み中...', 'Loading more...'],
  '正在从 DLsite 获取最新商店数据...': ['正在從 DLsite 取得最新商店資料...', 'DLsite から最新ストアデータを取得中...', 'Fetching latest store data from DLsite...'],
  '正在从 DLsite 加载完整分类列表...': ['正在從 DLsite 載入完整分類列表...', 'ジャンル一覧を読み込み中...', 'Loading full genre list from DLsite...'],
  '正在加载完整作品简介与信息...': ['正在載入完整作品簡介與資訊...', '作品の詳細情報を読み込み中...', 'Loading full work details...'],
  '正在加载页面...': ['正在載入頁面...', 'ページを読み込み中...', 'Loading page...'],
  '加载商店数据失败': ['載入商店資料失敗', 'ストアデータの読み込みに失敗しました', 'Failed to load store data'],
  '加载更多活动作品失败': ['載入更多活動作品失敗', 'キャンペーン作品の読み込みに失敗しました', 'Failed to load more campaign works'],
  '上一页': ['上一頁', '前のページ', 'Prev'],
  '下一页': ['下一頁', '次のページ', 'Next'],
  '查看完整详情': ['查看完整詳情', '詳細を見る', 'View Full Details'],
  '大图预览': ['大圖預覽', '拡大プレビュー', 'Preview'],
  '点击查看作品详情页': ['點擊查看作品詳情頁', '作品詳細ページを開く', 'Click to view work details'],
  '点击查看社团详情页': ['點擊查看社團詳情頁', 'サークルページを開く', 'Click to view circle page'],
  '点击移除该条件': ['點擊移除該條件', 'クリックでこの条件を削除', 'Click to remove filter'],
  '点击移除': ['點擊移除', 'クリックで削除', 'Click to remove'],
  '该赏析包含剧透内容，点击展开查看': ['該賞析包含劇透內容，點擊展開查看', 'ネタバレを含むレビューです（クリックで表示）', 'Contains spoilers — click to reveal'],
  '暂无封面': ['暫無封面', '画像なし', 'No Cover'],
  '未知': ['未知', '不明', 'Unknown'],

  // === CollectionView (Wishlist & Cart) ===
  '收藏夹与优惠券': ['願望清單與優惠券', 'お気に入り・クーポン', 'Wishlist & Coupons'],
  '打开官方收藏夹': ['開啟官方願望清單', '公式お気に入りを開く', 'Open Official Wishlist'],
  '按关键词筛选': ['依關鍵字篩選', 'キーワードで絞り込み', 'Filter by keyword'],
  '拥有的优惠券：': ['擁有的優惠券：', '所持クーポン：', 'Your Coupons: '],
  '对象作品': ['對象作品', '対象作品', 'Eligible Works'],
  '自选组合特价对象：': ['自選組合特價對象：', 'まとめ買い対象：', 'Bundle Discount: '],
  '收藏夹里暂时没有未购作品': ['願望清單裡暫時沒有未購作品', 'お気に入りに未購入作品はありません', 'No unowned works in your wishlist'],
  '暂无可用的优惠券（请确认已登录 DLsite 账号）': [
    '暫無可用的優惠券（請確認已登入 DLsite 帳號）',
    '利用可能なクーポンがありません（ログイン状態をご確認ください）',
    'No available coupons (please verify you are signed in)'
  ],
  '确认购物车': ['確認購物車', 'カート確認', 'Review Cart'],
  '确认购买内容': ['確認購買內容', '購入内容の確認', 'Confirm Purchase'],
  '前往购买手续': ['前往購買手續', '購入手続きへ', 'Proceed to Checkout'],
  '使用优惠券时预计': ['使用優惠券時預計', 'クーポン適用時予想', 'Est. with Coupon'],
  '购物车目前是空的': ['購物車目前是空的', 'カートは空です', 'Your cart is empty'],
  '请在左侧勾选要购买的作品，选中的作品将同步进入 DLsite 购买结算。': [
    '請在左側勾選要購買的作品，選中的作品將同步進入 DLsite 購買結算。',
    '左側で購入する作品を選択してください。選択内容は DLsite の購入手続きに同期されます。',
    'Select works on the left to include them in DLsite checkout.'
  ],
  '请先在左侧勾选要购买的作品': ['請先在左側勾選要購買的作品', '先に左側で購入する作品を選択してください', 'Please select at least one work on the left'],
  '正在同步勾选状态...': ['正在同步勾選狀態...', '選択状態を同期中...', 'Syncing selection...'],
  '正在进入 DLsite 购买确认页...': ['正在進入 DLsite 購買確認頁...', 'DLsite の購入確認ページを開いています...', 'Opening DLsite checkout...'],
  '购买完成！正在后台同步已购库与点数': [
    '購買完成！正在背景同步已購庫與點數',
    '購入完了！ライブラリとポイントを同期しています',
    'Purchase complete! Syncing library and points...'
  ],

  // === MyPageView ===
  '我的作品与记录': ['我的作品與紀錄', 'マイ作品・履歴', 'My Works & History'],
  '点数与充值': ['點數與儲值', 'ポイント・チャージ', 'Points & Top-Up'],
  '特典与优惠券': ['特典與優惠券', '特典・クーポン', 'Coupons & Gifts'],
  '收藏与关注': ['收藏與關注', 'お気に入り・フォロー', 'Wishlist & Follows'],
  '评价与社区': ['評價與社群', 'レビュー・コミュニティ', 'Reviews & Community'],
  '购买历史': ['購買歷史', '購入履歴', 'Purchase History'],
  '点数查询 / 历史': ['點數查詢 / 歷史', 'ポイント確認・履歴', 'Points / History'],
  '购买点数': ['購買點數', 'ポイント購入', 'Buy Points'],
  '优惠券管理': ['優惠券管理', 'クーポン一覧', 'Coupons'],
  '点数 / 特典兑换码': ['點數 / 特典兌換碼', 'ポイント・特典コード', 'Redeem Code'],
  '礼品券': ['禮品券', 'ギフト券', 'Gift Vouchers'],
  '礼品券管理': ['禮品券管理', 'ギフト券管理', 'Gift Vouchers'],
  '输入礼品券号码': ['輸入禮品券號碼', 'ギフト券番号を入力', 'Enter Gift Code'],
  '关注列表': ['關注列表', 'フォロー一覧', 'Following'],
  '邮件与更新通知': ['郵件與更新通知', 'メール・更新通知', 'Notifications'],
  '作品评价': ['作品評價', '作品レビュー', 'My Reviews'],
  'DL 频道 · 作品赏析': ['DL 頻道 · 作品賞析', 'DLチャンネル・レビュー', 'DL Channel Reviews'],
  '进入本地库浏览、下载与启动作品': ['進入本機收藏庫瀏覽、下載與啟動作品', 'ライブラリで作品の閲覧・ダウンロード・起動', 'Browse, download, and launch works in Library'],
  '查看订单明细、收据与消费记录': ['查看訂單明細、收據與消費紀錄', '注文履歴・領収書を確認', 'View order details and receipts'],
  '查看已购作品的近期更新日志': ['查看已購作品的近期更新日誌', '購入済み作品の更新履歴を確認', 'Check recent updates for owned works'],
  '查看当前点数余额、到期时间与明细': ['查看目前點數餘額、到期時間與明細', 'ポイント残高・有効期限・履歴を確認', 'Check points balance, expiry, and history'],
  '前往官方中文点数站充值 DLsite 点数': ['前往官方中文點數站儲值 DLsite 點數', 'DLsite ポイントチャージページへ', 'Top up DLsite points'],
  '查看账户内可用的折扣与满减券': ['查看帳號內可用的折扣與滿減券', '利用可能な割引クーポンを確認', 'View available discount coupons'],
  '输入 16 位兑换码领取点数或特典': ['輸入 16 位兌換碼領取點數或特典', '16桁のシリアルコードでポイントや特典を受取', 'Redeem 16-digit code for points or bonuses'],
  '查看已购买和发出的作品礼品券': ['查看已購買和發出的作品禮品券', '購入・送付したギフト券を確認', 'Manage purchased and sent gift vouchers'],
  '兑换好友赠送的 DLsite 作品礼品券': ['兌換好友贈送的 DLsite 作品禮品券', 'ギフト券番号を入力して引き換え', 'Redeem a DLsite gift voucher'],
  '管理心愿单，随时留意折扣动态': ['管理願望清單，隨時留意折扣動態', 'お気に入り作品やセール状況を確認', 'Track wishlisted works and discounts'],
  '查看已关注的社团与创作者动态': ['查看已關注的社團與創作者動態', 'フォロー中のサークル・クリエイター新着を確認', 'Check updates from followed circles'],
  '管理作品更新、促销与邮件提醒': ['管理作品更新、促銷與郵件提醒', '更新・セール・メール通知設定', 'Manage update and promo notifications'],
  '为购买过的作品打分并发表评价': ['為購買過的作品打分並發表評價', '購入作品のレビューを投稿・管理', 'Rate and review purchased works'],
  '浏览或分享深度赏析与同好推荐': ['瀏覽或分享深度賞析與同好推薦', 'レビュー記事やおすすめ作品を閲覧', 'Browse and share in-depth reviews'],
  '已刷新账户信息与点数': ['已重新整理帳號資訊與點數', 'アカウント情報とポイントを更新しました', 'Account info & points refreshed'],
  '正在获取更新通知...': ['正在取得更新通知...', '更新通知を取得中...', 'Fetching update notifications...'],

  // === CienView ===
  '我的关注': ['我的關注', 'フォロー中', 'Following'],
  '支援社团': ['支援社團', '支援中のクリエイター', 'Supporting'],
  '热门创作者': ['熱門創作者', '人気クリエイター', 'Popular Creators'],
  '查看热门创作者': ['查看熱門創作者', '人気クリエイターを見る', 'View Popular Creators'],
  '创作者': ['創作者', 'クリエイター', 'Creators'],
  '动态文章': ['動態文章', '記事', 'Articles'],
  '搜索 Ci-en 创作者...': ['搜尋 Ci-en 創作者...', 'Ci-en クリエイターを検索...', 'Search Ci-en creators...'],
  '在浏览器打开 Ci-en': ['在瀏覽器開啟 Ci-en', 'ブラウザで Ci-en を開く', 'Open Ci-en in Browser'],
  '重新连接刷新': ['重新連線重新整理', '再接続して更新', 'Reconnect & Refresh'],
  '正在通过 DLsite 账号连接 Ci-en...': ['正在透過 DLsite 帳號連線 Ci-en...', 'DLsite アカウントで Ci-en に接続中...', 'Connecting to Ci-en via DLsite...'],
  '未连接到 Ci-en 登录态': ['未連線到 Ci-en 登入狀態', 'Ci-en にログインできていません', 'Not connected to Ci-en'],
  '当前列表暂无 Ci-en 动态或关注创作者': ['目前列表暫無 Ci-en 動態或關注創作者', '表示できる Ci-en 記事やクリエイターがありません', 'No Ci-en posts or followed creators here'],

  // === PlayMediaBrowser & AudioPlayer & SubtitleOverlay & MediaViewer ===
  '在线播放': ['線上播放', 'ストリーミング再生', 'Stream'],
  '在线观看': ['線上觀看', 'オンライン視聴', 'Watch'],
  '在线阅读': ['線上閱讀', 'オンライン閲覧', 'Read'],
  '动画播放': ['動畫播放', '動画再生', 'Play Video'],
  'PDF 阅读': ['PDF 閱讀', 'PDF 閲覧', 'Read PDF'],
  '多媒体作品': ['多媒體作品', 'メディア作品', 'Media Work'],
  '用官方在线阅读器打开': ['用官方線上閱讀器開啟', '公式ビューアで開く', 'Open in Official Viewer'],
  '正在从 DLsite Play 获取作品目录...': ['正在從 DLsite Play 取得作品目錄...', 'DLsite Play からファイル一覧を取得中...', 'Loading files from DLsite Play...'],
  '正在载入媒体内容...': ['正在載入媒體內容...', 'メディアを読み込み中...', 'Loading media...'],
  '正在载入台本...': ['正在載入台本...', '台本を読み込み中...', 'Loading script...'],
  '正在读取台本内容...': ['正在讀取台本內容...', '台本を読み込み中...', 'Reading script...'],
  '正在载入 PDF 文档...': ['正在載入 PDF 文件...', 'PDF を読み込み中...', 'Loading PDF...'],
  '正在加载文本...': ['正在載入文字...', 'テキストを読み込み中...', 'Loading text...'],
  '无法加载在线内容目录': ['無法載入線上內容目錄', 'オンラインディレクトリを読み込めません', 'Failed to load online directory'],
  '加载目录失败': ['載入目錄失敗', 'フォルダの読み込みに失敗しました', 'Failed to load directory'],
  '当前目录为空': ['目前目錄為空', 'このフォルダは空です', 'This folder is empty'],
  '台本内容为空': ['台本內容為空', '台本が空です', 'Script is empty'],
  '载入台本失败': ['載入台本失敗', '台本の読み込みに失敗しました', 'Failed to load script'],
  '读取文本内容失败': ['讀取文字內容失敗', 'テキストの読み込みに失敗しました', 'Failed to read text'],
  '无法获取台本文件地址': ['無法取得台本檔案位址', '台本ファイルのURLを取得できません', 'Cannot get script file URL'],
  '无法获取图片地址': ['無法取得圖片位址', '画像URLを取得できません', 'Cannot get image URL'],
  '图片加载失败': ['圖片載入失敗', '画像の読み込みに失敗しました', 'Failed to load image'],
  '选集': ['選集', 'トラック', 'Tracks'],
  '目录': ['目錄', 'フォルダ', 'Files'],
  '封面': ['封面', 'カバー', 'Cover'],
  '台本': ['台本', '台本', 'Script'],
  '阅读': ['閱讀', '閲覧', 'Read'],
  '关闭阅读': ['關閉閱讀', '閲覧を閉じる', 'Close Reader'],
  '全文': ['全文', '全文', 'Full Text'],
  '分段': ['分段', '分割', 'Split'],
  '导入': ['匯入', '読込', 'Import'],
  '导入台本': ['匯入台本', '台本を読込', 'Import Script'],
  '从本地导入外部台本或字幕（支持 .txt / .lrc / .srt / .vtt，可一次多选）': [
    '從本機匯入外部台本或字幕（支援 .txt / .lrc / .srt / .vtt，可一次多選）',
    'ローカルから台本・字幕を読み込み（.txt / .lrc / .srt / .vtt 複数選択可）',
    'Import local script or subtitle files (.txt / .lrc / .srt / .vtt)'
  ],
  '移除当前外部导入的台本': ['移除目前外部匯入的台本', '読み込んだ外部台本を削除', 'Remove imported script'],
  '切换台本文件': ['切換台本檔案', '台本ファイルを切替', 'Switch script file'],
  '切换合集台本分集或查看全文': ['切換合集台本分集或查看全文', '合本台本のチャプター切替・全文表示', 'Switch script section or view full text'],
  '编辑合集章节分段...': ['編輯合集章節分段...', '合本チャプター分割を編集...', 'Edit Script Sections...'],
  '编辑章节分段': ['編輯章節分段', 'チャプター編集', 'Edit Sections'],
  '编辑此 TXT 台本的合集章节分段': ['編輯此 TXT 台本的合集章節分段', 'このTXT台本のチャプター分割を編集', 'Edit chapter sections for this TXT script'],
  '编辑合集台本章节分段（支持正则识别、框选标题与音轨绑定）': [
    '編輯合集台本章節分段（支援正規表示式識別、框選標題與音軌綁定）',
    '合本台本のチャプター分割を編集（正規表現・範囲選択・トラック紐付け対応）',
    'Edit script sections (regex, text selection & track binding)'
  ],
  '设为当前同步台本': ['設為目前同步台本', '同期台本に設定', 'Set as Sync Script'],
  '打开阅读全文': ['開啟閱讀全文', '全文を読む', 'Read Full Text'],
  '左键阅读 · 右键可编辑合集章节分段': ['左鍵閱讀 · 右鍵可編輯合集章節分段', '左クリックで閲覧・右クリックでチャプター分割編集', 'Left-click to read · Right-click to edit sections'],
  '微调': ['微調', '微調整', 'Sync'],
  '微调台本时间偏移与滚动速度': ['微調台本時間偏移與捲動速度', '台本のズレとスクロール速度を微調整', 'Fine-tune script offset & scroll speed'],
  '偏移': ['偏移', 'オフセット', 'Offset'],
  '速度': ['速度', '速度', 'Speed'],
  '对齐当前行': ['對齊目前行', '現在行に同期', 'Align Current Line'],
  '把当前居中的台词对齐到正在播放的秒数': ['把目前居中的台詞對齊到正在播放的秒數', '中央のセリフを現在の再生位置に合わせる', 'Align centered line to current playback time'],
  '有音效': ['有音效', 'SEあり', 'SE On'],
  '无音效': ['無音效', 'SEなし', 'SE Off'],
  '· 有音效': ['· 有音效', '· SEあり', '· SE On'],
  '· 无音效': ['· 無音效', '· SEなし', '· SE Off'],
  '切换有无音效 / SE 版本': ['切換有無音效 / SE 版本', 'SEあり / SEなし を切替', 'Toggle SE On / Off'],
  '当前：有音效（点击切换无音效）': ['目前：有音效（點擊切換無音效）', '現在：SEあり（クリックでSEなしへ）', 'Current: SE On (click for SE Off)'],
  '当前：无音效（点击切换有音效）': ['目前：無音效（點擊切換有音效）', '現在：SEなし（クリックでSEありへ）', 'Current: SE Off (click for SE On)'],
  '切换音质格式': ['切換音質格式', '音質フォーマットを切替', 'Switch audio format'],
  '切换倍速': ['切換倍速', '再生速度を変更', 'Change playback speed'],
  '桌面字幕': ['桌面字幕', 'デスクトップ字幕', 'Subtitles'],
  '打开桌面字幕': ['開啟桌面字幕', 'デスクトップ字幕を表示', 'Show Desktop Subtitles'],
  '呼出 KTV 悬浮桌面字幕窗': ['呼出 KTV 懸浮桌面字幕窗', 'KTV デスクトップ字幕を表示', 'Open KTV desktop subtitle overlay'],
  '关闭 KTV 悬浮桌面字幕窗': ['關閉 KTV 懸浮桌面字幕窗', 'KTV デスクトップ字幕を閉じる', 'Close KTV desktop subtitle overlay'],
  '字': ['字', '字', 'CC'],
  '播放': ['播放', '再生', 'Play'],
  '播放中': ['播放中', '再生中', 'Playing'],
  '正在播放': ['正在播放', '再生中', 'Now Playing'],
  '停止播放': ['停止播放', '停止', 'Stop'],
  '上一首': ['上一首', '前へ', 'Previous'],
  '下一首': ['下一首', '次へ', 'Next'],
  '上一轨': ['上一軌', '前のトラック', 'Previous Track'],
  '下一轨': ['下一軌', '次のトラック', 'Next Track'],
  '后退 10 秒': ['後退 10 秒', '10秒戻る', 'Back 10s'],
  '前进 10 秒': ['前進 10 秒', '10秒進む', 'Forward 10s'],
  '静音': ['靜音', 'ミュート', 'Mute'],
  '取消静音': ['取消靜音', 'ミュート解除', 'Unmute'],
  '双击恢复 100%': ['雙擊恢復 100%', 'ダブルクリックで100%に戻す', 'Double-click to reset to 100%'],
  '已开启音量增益（双击恢复 100%）': ['已開啟音量增益（雙擊恢復 100%）', '音量ブースト中（ダブルクリックで100%）', 'Volume boost active (double-click for 100%)'],
  '播单为空': ['播單為空', '再生キューは空です', 'Queue is empty'],
  '右键库中音声作品可添加到播放队列': ['右鍵收藏庫中音聲作品可加入播放佇列', 'ライブラリの音声作品を右クリックでキューに追加', 'Right-click voice works in Library to add to queue'],
  '· 精确时间轴': ['· 精確時間軸', '· タイムコード同期', '· Exact Timeline'],
  '· 按进度自动滚动（拖动可定位）': ['· 依進度自動捲動（拖曳可定位）', '· 自動スクロール（ドラッグで移動）', '· Auto-scroll (drag to seek)'],
  '等待台本字幕...': ['等待台本字幕...', '字幕待機中...', 'Waiting for subtitles...'],
  '锁定字幕': ['鎖定字幕', '字幕をロック', 'Lock Subtitles'],
  '解锁字幕': ['解鎖字幕', 'ロック解除', 'Unlock Subtitles'],
  '拖动移动位置 · 单击暂停/继续 · 双击跳转到播放页 · 右键设置': [
    '拖曳移動位置 · 單擊暫停/繼續 · 雙擊跳轉到播放頁 · 右鍵設定',
    'ドラッグで移動・クリックで再生/一時停止・ダブルクリックで作品へ・右クリックで設定',
    'Drag to move · Click to play/pause · Double-click to open work · Right-click for settings'
  ],
  '全屏': ['全螢幕', '全画面', 'Fullscreen'],
  '窗口化': ['視窗化', 'ウィンドウ表示', 'Windowed'],
  '上一张': ['上一張', '前へ', 'Prev Page'],
  '下一张': ['下一張', '次へ', 'Next Page'],
  '切换单页': ['切換單頁', '単ページ表示', 'Single Page'],
  '切换滚屏': ['切換捲屏', '縦スクロール', 'Scroll Mode'],
  '拼图解码: 开': ['拼圖解碼: 開', 'スクランブル解除: ON', 'Descramble: ON'],
  '拼图解码: 关': ['拼圖解碼: 關', 'スクランブル解除: OFF', 'Descramble: OFF'],
  'PDF 文档 · 独立窗口': ['PDF 文件 · 獨立視窗', 'PDF・別ウィンドウ', 'PDF · Separate Window'],
  '音频': ['音訊', '音声', 'Audio'],
  '图片': ['圖片', '画像', 'Image'],
  '文件': ['檔案', 'ファイル', 'File'],
  '压缩包': ['壓縮檔', 'アーカイブ', 'Archive'],

  // === ScriptSectionEditorModal ===
  '合集台本章节分段编辑': ['合集台本章節分段編輯', '合本台本チャプター分割エディタ', 'Script Section Editor'],
  '快速识别：': ['快速識別：', 'クイック検出：', 'Quick Detect: '],
  '智能默认': ['智慧預設', '自動検出', 'Auto'],
  '正则匹配': ['正規匹配', '正規表現', 'Regex'],
  '追加': ['追加', '追加', 'Append'],
  '忽略大小写': ['忽略大小寫', '大文字小文字を無視', 'Ignore Case'],
  '忽略字母大小写 (i)': ['忽略字母大小寫 (i)', '大文字小文字を区別しない (i)', 'Case-insensitive (i)'],
  '搜索台本...': ['搜尋台本...', '台本を検索...', 'Search script...'],
  '上一处': ['上一處', '前へ', 'Prev'],
  '下一处': ['下一處', '次へ', 'Next'],
  '框选标题文字，或点击行号旁「+」设为章节起点': [
    '框選標題文字，或點擊行號旁「+」設為章節起點',
    '見出しをドラッグ選択、または行番号横の「+」でチャプター開始に設定',
    'Highlight a heading or click "+" next to a line to mark a chapter start'
  ],
  '同格式正则批量匹配': ['同格式正規批次匹配', '同形式を一括マッチ', 'Match All Similar'],
  '设为章节起点': ['設為章節起點', 'チャプター開始に設定', 'Mark Chapter Start'],
  '将此行设为章节起点': ['將此行設為章節起點', 'この行をチャプター開始に設定', 'Set line as chapter start'],
  '删除此章节起点': ['刪除此章節起點', 'このチャプター開始を削除', 'Remove chapter start'],
  '章节标题': ['章節標題', 'チャプター名', 'Chapter Title'],
  '对应音轨：': ['對應音軌：', '対応トラック：', 'Bound Track: '],
  '自动': ['自動', '自動', 'Auto'],
  '自动匹配音轨': ['自動匹配音軌', 'トラック自動割当', 'Auto-Match Tracks'],
  '按序绑定音轨': ['依序綁定音軌', '順番にトラック割当', 'Bind Tracks in Order'],
  '恢复自动分段': ['恢復自動分段', '自動分割に戻す', 'Reset to Auto'],
  '还没有章节标记': ['還沒有章節標記', 'チャプターがまだありません', 'No chapter markers yet'],
  '可以点上方「智能默认」/ 预设正则，或在左侧拖动鼠标框选任意一集的标题文字。': [
    '可以點上方「智慧預設」/ 預設正規，或在左側拖曳滑鼠框選任意一集的標題文字。',
    '上の「自動検出」やプリセットを使うか、左側で見出し文字を選択してください。',
    'Click "Auto" or a preset above, or highlight any chapter heading on the left.'
  ],
  '已清空所有章节标记': ['已清空所有章節標記', 'すべてのチャプターをクリアしました', 'All chapter markers cleared'],
  '已重置为自动匹配音轨': ['已重設為自動匹配音軌', '自動トラック割当に戻しました', 'Reset to auto track matching'],
  '请输入正则表达式': ['請輸入正規表示式', '正規表現を入力してください', 'Please enter a regex pattern'],
  '当前正则未匹配到任何行，请检查表达式': ['目前正規未匹配到任何行，請檢查運算式', '一致する行がありませんでした', 'Regex matched no lines'],
  '请至少添加 1 个章节起点再保存（或点左下角恢复自动分段）': [
    '請至少新增 1 個章節起點再儲存（或點左下角恢復自動分段）',
    '少なくとも1つのチャプターを追加してください（または自動分割に戻す）',
    'Add at least 1 chapter marker before saving (or reset to auto)'
  ],
  '第N话/集/章': ['第N話/集/章', '第N話/章', 'Ep / Ch N'],
  '01. / 1、 编号': ['01. / 1、 編號', '01. / 1、 番号', '01. / 1. Numbered'],
  '■ / ◆ / ● 标题': ['■ / ◆ / ● 標題', '■ / ◆ / ● 見出し', '■ / ◆ / ● Headings'],

  // === Common Status / Toast / Error Messages ===
  '已安装作品均为最新版本': ['已安裝作品均為最新版本', 'インストール済み作品はすべて最新です', 'All installed works are up to date'],
  '已更新启动程序路径': ['已更新啟動程式路徑', '実行ファイルパスを更新しました', 'Executable path updated'],
  '已绑定自定义存档路径': ['已綁定自訂存檔路徑', 'カスタムセーブ先を設定しました', 'Custom save folder bound'],
  '已取消 DLC 关联': ['已取消 DLC 關聯', 'DLC 紐付けを解除しました', 'DLC unlinked'],
  '已取消 DLC 关联，恢复为独立作品': ['已取消 DLC 關聯，恢復為獨立作品', 'DLC 紐付けを解除し独立作品に戻しました', 'DLC unlinked and restored as standalone'],
  '已添加新版本目录并切换为当前版本': ['已新增新版本目錄並切換為目前版本', '新バージョンを追加して切り替えました', 'Added new version and switched to it'],
  '正在按社团检索未拥有的 DLC...': ['正在依社團檢索未擁有的 DLC...', 'サークル別に未所持 DLC を検索中...', 'Scanning circles for unowned DLCs...'],
  '检索未拥有 DLC 失败': ['檢索未擁有 DLC 失敗', '未所持 DLC の検索に失敗しました', 'Failed to scan for unowned DLCs'],
  '去库中更新': ['去收藏庫更新', 'ライブラリで更新', 'Update in Library'],
  '更新': ['更新', 'アップデート', 'Update'],
  '重新检查更新': ['重新檢查更新', '更新を再確認', 'Re-check Update'],
  '准备下载...': ['準備下載...', 'ダウンロード準備中...', 'Preparing...'],
  '解压中...': ['解壓中...', '展開中...', 'Extracting...'],
  '字幕视频': ['字幕影片', '字幕動画', 'Sub Video'],
  '字幕裁切': ['字幕裁切', '字幕クロップ', 'Subtitle Crop'],
  '切换台本': ['切換台本', '台本を切替', 'Switch Script'],
  '合集章节': ['合集章節', 'チャプター', 'Chapter'],
  '时间轴微调': ['時間軸微調', 'タイミング調整', 'Timing Sync'],
  '移除外部台本': ['移除外部台本', '外部台本を削除', 'Remove Imported Script'],
  '打开当前作品': ['開啟目前作品', '再生中の作品を開く', 'Open Current Work'],

  // === Native Coupons Management ===
  '去购物车使用': ['前往購物車使用', 'カートで使う', 'Use in Cart'],
  '官网页面': ['官網頁面', '公式ページ', 'Official Page'],
  '使用时请从购物车页面里的【使用优惠券】选择使用。': [
    '使用時請從購物車頁面裡的【使用優惠券】選擇使用。',
    'ご利用時はカート画面の【クーポンを使用する】から選択してください。',
    'Select a coupon from [Use Coupon] on the Cart page at checkout.'
  ],
  '折扣幅度最大': ['折扣幅度最大', '割引率・割引額が高い順', 'Highest Discount'],
  '即将到期': ['即將到期', '有効期限が近い順', 'Expiring Soon'],
  '最新获得': ['最新獲得', '新着順', 'Newest'],
  '有效期最长': ['有效期最長', '有効期限が長い順', 'Longest Validity'],
  '筛选优惠券标题 / 条件...': ['篩選優惠券標題 / 條件...', 'クーポン名・条件で絞り込み...', 'Filter coupon title / conditions...'],
  '正在读取持有的优惠券...': ['正在讀取持有的優惠券...', '所持クーポンを読み込み中...', 'Loading your coupons...'],
  '当前账号暂无可用优惠券': ['目前帳號暫無可用優惠券', '現在お持ちのクーポンはありません', 'No available coupons in this account'],
  '当前筛选条件下没有匹配的优惠券': ['目前篩選條件下沒有符合的優惠券', '条件に一致するクーポンがありません', 'No coupons match the current filters'],
  '重置筛选': ['重設篩選', 'フィルターをリセット', 'Reset Filters'],
  '详细内容': ['詳細內容', '詳細内容', 'Details'],
  '查看适用作品': ['查看適用作品', '対象作品を見る', 'View Eligible Works'],
  '适用分类：全品类': ['適用分類：全品類', '対象フロア：全フロア', 'Floors: All'],
  '仅限官方翻译作品': ['僅限官方翻譯作品', '公式翻訳作品限定', 'Official translations only'],
  '不可与折扣作品叠加': ['不可與折扣作品疊加', 'セール作品併用不可', 'Cannot combine with sales'],
  'AI生成作品': ['AI生成作品', 'AI生成作品', 'AI Works'],
  '女性向': ['女性向', '女性向け', 'For Women'],
  '全选': ['全選', 'すべて選択', 'Select All'],
  '对象作品精选！': ['對象作品精選！', '対象作品ピックアップ！', 'Featured Works!'],
  '有效期即将结束': ['有效期即將結束', 'もうすぐ終了', 'Expiring Soon'],
  '翻译': ['翻譯', '翻訳', 'Translate'],
  '已开启内置谷歌翻译（作用于商店与 Ci-en）': [
    '已開啟內建 Google 翻譯（套用於商店與 Ci-en）',
    'Google 自動翻訳をオンにしました（ストア・Ci-en）',
    'Google Translate enabled (Store & Ci-en)'
  ],
  '已关闭内置谷歌翻译': [
    '已關閉內建 Google 翻譯',
    'Google 自動翻訳をオフにしました',
    'Google Translate disabled'
  ],
  '去码': ['去碼', 'モザイク除去', 'Demosaic'],
  'Unity 去马赛克': ['Unity 去馬賽克', 'Unity モザイク除去', 'Unity Demosaic'],
  '动态去码': ['動態去碼', '動的除去', 'Dynamic'],
  '静态去码': ['靜態去碼', '静的パッチ', 'Static Patch'],
  '当前状态': ['目前狀態', '現在の状態', 'Status'],
  '匹配组件': ['符合元件', '対象モジュール', 'Components'],
  '已启用': ['已啟用', '有効', 'Enabled'],
  '已停用': ['已停用', '無効', 'Disabled'],
  '一键安装动态去码': ['一鍵安裝動態去碼', '動的モザイク除去をインストール', 'Install Dynamic Demosaic'],
  '停用动态去码': ['停用動態去碼', '動的除去を無効化', 'Disable Dynamic'],
  '启用动态去码': ['啟用動態去碼', '動的除去を有効化', 'Enable Dynamic'],
  '外部贴图目录': ['外部貼圖目錄', '外部テクスチャフォルダ', 'Textures Folder'],
  '卸载还原': ['解除安裝還原', 'アンインストール', 'Uninstall'],
  '扫描马赛克 Shader': ['掃描馬賽克 Shader', 'モザイク Shader をスキャン', 'Scan Mosaic Shaders'],
  '重新扫描 Shader': ['重新掃描 Shader', 'Shader を再スキャン', 'Rescan Shaders'],
  '还原原始文件': ['還原原始檔案', 'オリジナルに復元', 'Restore Originals'],
  '推荐': ['推薦', '推奨', 'Suggested'],
  '已归零': ['已歸零', '適用済み', 'Patched']
};

type RegexRule = {
  re: RegExp;
  tw: (...m: string[]) => string;
  ja: (...m: string[]) => string;
  en: (...m: string[]) => string;
};

const REGEX_RULES: RegexRule[] = [
  {
    re: /^解压中 \((\d+)%\)$/,
    tw: (_, p) => `解壓中 (${p}%)`,
    ja: (_, p) => `展開中 (${p}%)`,
    en: (_, p) => `Extracting (${p}%)`
  },
  {
    re: /^继续下载 \((\d+)%\)$/,
    tw: (_, p) => `繼續下載 (${p}%)`,
    ja: (_, p) => `再開 (${p}%)`,
    en: (_, p) => `Resume (${p}%)`
  },
  {
    re: /^暂停下载 \((\d+)%\)$/,
    tw: (_, p) => `暫停下載 (${p}%)`,
    ja: (_, p) => `一時停止 (${p}%)`,
    en: (_, p) => `Pause (${p}%)`
  },
  {
    re: /^连接成功 \(HTTP (\d+)\)$/,
    tw: (_, code) => `連線成功 (HTTP ${code})`,
    ja: (_, code) => `接続成功 (HTTP ${code})`,
    en: (_, code) => `Connected (HTTP ${code})`
  },
  {
    re: /^连接失败：(.+)$/,
    tw: (_, msg) => `連線失敗：${msg}`,
    ja: (_, msg) => `接続失敗：${msg}`,
    en: (_, msg) => `Connection failed: ${msg}`
  },
  {
    re: /^发现新版本 v?([^\s（]+)(?:（当前 v?([^）]+)）)?$/,
    tw: (_, latest, cur) => (cur ? `發現新版本 v${latest}（目前 v${cur}）` : `發現新版本 v${latest}`),
    ja: (_, latest, cur) => (cur ? `新バージョン v${latest} が利用可能（現在 v${cur}）` : `新バージョン v${latest}`),
    en: (_, latest, cur) => (cur ? `New version v${latest} available (current v${cur})` : `New version v${latest}`)
  },
  {
    re: /^当前已是最新版本 \(v?([^)]+)\)$/,
    tw: (_, v) => `目前已是最新版本 (v${v})`,
    ja: (_, v) => `最新バージョンです (v${v})`,
    en: (_, v) => `Up to date (v${v})`
  },
  {
    re: /^检测更新失败 \((.+)\)$/,
    tw: (_, err) => `檢查更新失敗 (${err})`,
    ja: (_, err) => `アップデートの確認に失敗しました (${err})`,
    en: (_, err) => `Update check failed (${err})`
  },
  {
    re: /^展开全部 (\d+) 部作品$/,
    tw: (_, n) => `展開全部 ${n} 部作品`,
    ja: (_, n) => `全 ${n} 作品を表示`,
    en: (_, n) => `Show all ${n} works`
  },
  {
    re: /^卸载《(.+)》？$/,
    tw: (_, title) => `解除安裝《${title}》？`,
    ja: (_, title) => `「${title}」をアンインストールしますか？`,
    en: (_, title) => `Uninstall "${title}"?`
  },
  {
    re: /^默认不勾选；勾选后将一并清空 Saves\/(.+) 里的全部存档$/,
    tw: (_, id) => `預設不勾選；勾選後將一併清空 Saves/${id} 裡的全部存檔`,
    ja: (_, id) => `既定はオフ。オンにすると Saves/${id} の全セーブが削除されます`,
    en: (_, id) => `Unchecked by default; checking this permanently clears Saves/${id}`
  },
  {
    re: /^原价 (.+)$/,
    tw: (_, p) => `原價 ${p}`,
    ja: (_, p) => `定価 ${p}`,
    en: (_, p) => `Was ${p}`
  },
  {
    re: /^评分 ([0-9.]+)$/,
    tw: (_, n) => `評分 ${n}`,
    ja: (_, n) => `評価 ${n}`,
    en: (_, n) => `Rating ${n}`
  },
  {
    re: /^· (\d+) 条评论$/,
    tw: (_, n) => `· ${n} 則評論`,
    ja: (_, n) => `· ${n} 件のレビュー`,
    en: (_, n) => `· ${n} reviews`
  },
  {
    re: /^收藏数: (\d+)$/,
    tw: (_, n) => `收藏數: ${n}`,
    ja: (_, n) => `お気に入り数: ${n}`,
    en: (_, n) => `Wishlists: ${n}`
  },
  {
    re: /^更新日期：(.+)$/,
    tw: (_, d) => `更新日期：${d}`,
    ja: (_, d) => `更新日：${d}`,
    en: (_, d) => `Updated: ${d}`
  },
  {
    re: /^([0-9.]+) 小时$/,
    tw: (_, n) => `${n} 小時`,
    ja: (_, n) => `${n} 時間`,
    en: (_, n) => `${n} hrs`
  },
  {
    re: /^(\d+) 分钟$/,
    tw: (_, n) => `${n} 分鐘`,
    ja: (_, n) => `${n} 分`,
    en: (_, n) => `${n} min`
  },
  {
    re: /^(\d+) 秒$/,
    tw: (_, n) => `${n} 秒`,
    ja: (_, n) => `${n} 秒`,
    en: (_, n) => `${n}s`
  },
  {
    re: /^(\d+) 个文件 \((.+)\)$/,
    tw: (_, n, sz) => `${n} 個檔案 (${sz})`,
    ja: (_, n, sz) => `${n} ファイル (${sz})`,
    en: (_, n, sz) => `${n} files (${sz})`
  },
  {
    re: /^· 第 (\d+) \/ (\d+) 轨$/,
    tw: (_, a, b) => `· 第 ${a} / ${b} 軌`,
    ja: (_, a, b) => `· トラック ${a} / ${b}`,
    en: (_, a, b) => `· Track ${a} / ${b}`
  },
  {
    re: /^第 (\d+) 节$/,
    tw: (_, n) => `第 ${n} 節`,
    ja: (_, n) => `第 ${n} 章`,
    en: (_, n) => `Section ${n}`
  },
  {
    re: /^第 (\d+) 行$/,
    tw: (_, n) => `第 ${n} 行`,
    ja: (_, n) => `${n} 行目`,
    en: (_, n) => `Line ${n}`
  },
  {
    re: /^加载更多作品（第 (\d+) 页）$/,
    tw: (_, p) => `載入更多作品（第 ${p} 頁）`,
    ja: (_, p) => `もっと読み込む（${p} ページ目）`,
    en: (_, p) => `Load More (Page ${p})`
  },
  {
    re: /^搜索结果：「(.+)」$/,
    tw: (_, q) => `搜尋結果：「${q}」`,
    ja: (_, q) => `検索結果：「${q}」`,
    en: (_, q) => `Search: "${q}"`
  },
  {
    re: /^关键词: (.+)$/,
    tw: (_, q) => `關鍵字: ${q}`,
    ja: (_, q) => `キーワード: ${q}`,
    en: (_, q) => `Keyword: ${q}`
  },
  {
    re: /^语言与地区：(.+)$/,
    tw: (_, l) => `語言與地區：${l}`,
    ja: (_, l) => `言語と地域：${l}`,
    en: (_, l) => `Language & Region: ${l}`
  },
  {
    re: /^进入 (.+) 的个人主页$/,
    tw: (_, name) => `進入 ${name} 的個人主頁`,
    ja: (_, name) => `${name} のマイページへ`,
    en: (_, name) => `Open ${name}'s My Page`
  },
  {
    re: /^检测到 (\d+) 部作品有可用更新$/,
    tw: (_, n) => `偵測到 ${n} 部作品有可用更新`,
    ja: (_, n) => `${n} 件の作品にアップデートがあります`,
    en: (_, n) => `${n} works have updates available`
  },
  {
    re: /^已导入 (\d+) 张游戏截图$/,
    tw: (_, n) => `已匯入 ${n} 張遊戲截圖`,
    ja: (_, n) => `${n} 枚のスクリーンショットを追加しました`,
    en: (_, n) => `Imported ${n} screenshot(s)`
  },
  {
    re: /^已切换版本：(.+)$/,
    tw: (_, v) => `已切換版本：${v}`,
    ja: (_, v) => `バージョンを切替：${v}`,
    en: (_, v) => `Switched version: ${v}`
  },
  {
    re: /^已导入：(.+)$/,
    tw: (_, t) => `已匯入：${t}`,
    ja: (_, t) => `インポート完了：${t}`,
    en: (_, t) => `Imported: ${t}`
  },
  {
    re: /^已加入库：(.+)$/,
    tw: (_, t) => `已加入收藏庫：${t}`,
    ja: (_, t) => `ライブラリに追加：${t}`,
    en: (_, t) => `Added to library: ${t}`
  },
  {
    re: /^已从库中移除：(.+)$/,
    tw: (_, t) => `已從收藏庫移除：${t}`,
    ja: (_, t) => `ライブラリから削除：${t}`,
    en: (_, t) => `Removed from library: ${t}`
  },
  {
    re: /^已添加到播放队列：(.+)$/,
    tw: (_, t) => `已加入播放佇列：${t}`,
    ja: (_, t) => `再生キューに追加：${t}`,
    en: (_, t) => `Added to queue: ${t}`
  },
  {
    re: /^已从播放队列移除：(.+)$/,
    tw: (_, t) => `已從播放佇列移除：${t}`,
    ja: (_, t) => `再生キューから削除：${t}`,
    en: (_, t) => `Removed from queue: ${t}`
  },
  {
    re: /^正在播放：(.+) · 双击跳转到库中作品$/,
    tw: (_, t) => `正在播放：${t} · 雙擊跳轉到收藏庫作品`,
    ja: (_, t) => `再生中：${t} · ダブルクリックでライブラリへ`,
    en: (_, t) => `Playing: ${t} · Double-click to open in Library`
  },
  {
    re: /^音量 (\d+)%（增益开启，带防破音限幅）$/,
    tw: (_, n) => `音量 ${n}%（增益開啟，含防破音限幅）`,
    ja: (_, n) => `音量 ${n}%（ブーストON・リミッター付）`,
    en: (_, n) => `Volume ${n}% (Boost ON with limiter)`
  },
  {
    re: /^音量 (\d+)%（增益）$/,
    tw: (_, n) => `音量 ${n}%（增益）`,
    ja: (_, n) => `音量 ${n}%（ブースト）`,
    en: (_, n) => `Volume ${n}% (Boost)`
  },
  {
    re: /^音量 (\d+)%$/,
    tw: (_, n) => `音量 ${n}%`,
    ja: (_, n) => `音量 ${n}%`,
    en: (_, n) => `Volume ${n}%`
  },
  {
    re: /^当前音质：(.+)（点击切换下一音质）$/,
    tw: (_, q) => `目前音質：${q}（點擊切換下一音質）`,
    ja: (_, q) => `現在の音質：${q}（クリックで切替）`,
    en: (_, q) => `Quality: ${q} (click to cycle)`
  },
  {
    re: /^当前音质：(.+)$/,
    tw: (_, q) => `目前音質：${q}`,
    ja: (_, q) => `現在の音質：${q}`,
    en: (_, q) => `Quality: ${q}`
  },
  {
    re: /^页面列表 \((\d+)\)$/,
    tw: (_, n) => `頁面列表 (${n})`,
    ja: (_, n) => `ページ一覧 (${n})`,
    en: (_, n) => `Pages (${n})`
  },
  {
    re: /^选集列表 \((\d+)\)$/,
    tw: (_, n) => `選集列表 (${n})`,
    ja: (_, n) => `トラック一覧 (${n})`,
    en: (_, n) => `Tracks (${n})`
  },
  {
    re: /^内置谷歌翻译：(已开启|已关闭)（点击切换）$/,
    tw: (_, s) => `內建 Google 翻譯：${s === '已开启' ? '已開啟' : '已關閉'}（點擊切換）`,
    ja: (_, s) => `Google 自動翻訳：${s === '已开启' ? 'ON' : 'OFF'}（クリックで切替）`,
    en: (_, s) => `Google Auto-Translate: ${s === '已开启' ? 'ON' : 'OFF'} (click to toggle)`
  },
  {
    re: /^全局 AI 筛选：(.+)$/,
    tw: (_, rest) => `全域 AI 篩選：${translateUiString(rest, 'zh-tw')}`,
    ja: (_, rest) => `AI フィルタ：${translateUiString(rest, 'ja-jp')}`,
    en: (_, rest) => `AI Filter: ${translateUiString(rest, 'en-us')}`
  },
  {
    re: /^查看社团「(.+)」主页$/,
    tw: (_, c) => `查看社團「${c}」主頁`,
    ja: (_, c) => `サークル「${c}」ページを見る`,
    en: (_, c) => `View circle "${c}"`
  },
  {
    re: /^正在打开作品 (.+)\.\.\.$/,
    tw: (_, id) => `正在開啟作品 ${id}...`,
    ja: (_, id) => `作品 ${id} を開いています...`,
    en: (_, id) => `Opening work ${id}...`
  },
  {
    re: /^正在打开社团 (.+)\.\.\.$/,
    tw: (_, c) => `正在開啟社團 ${c}...`,
    ja: (_, c) => `サークル ${c} を開いています...`,
    en: (_, c) => `Opening circle ${c}...`
  },
  {
    re: /^已创建分类收藏夹「(.+)」$/,
    tw: (_, n) => `已建立分類收藏夾「${n}」`,
    ja: (_, n) => `コレクション「${n}」を作成しました`,
    en: (_, n) => `Created collection "${n}"`
  },
  {
    re: /^已删除分类收藏夹「(.+)」$/,
    tw: (_, n) => `已刪除分類收藏夾「${n}」`,
    ja: (_, n) => `コレクション「${n}」を削除しました`,
    en: (_, n) => `Deleted collection "${n}"`
  },
  {
    re: /^已加入收藏夹「(.+)」$/,
    tw: (_, n) => `已加入收藏夾「${n}」`,
    ja: (_, n) => `「${n}」に追加しました`,
    en: (_, n) => `Added to "${n}"`
  },
  {
    re: /^已从「(.+)」移出$/,
    tw: (_, n) => `已從「${n}」移出`,
    ja: (_, n) => `「${n}」から削除しました`,
    en: (_, n) => `Removed from "${n}"`
  },
  {
    re: /^已自定义 (\d+) 集分段$/,
    tw: (_, n) => `已自訂 ${n} 集分段`,
    ja: (_, n) => `${n} チャプター設定済み`,
    en: (_, n) => `${n} custom sections`
  },
  {
    re: /^· 偏移 ([+-]?[0-9.]+s) \/ 速度 (\d+%)$/,
    tw: (_, off, spd) => `· 偏移 ${off} / 速度 ${spd}`,
    ja: (_, off, spd) => `· オフセット ${off} / 速度 ${spd}`,
    en: (_, off, spd) => `· Offset ${off} / Speed ${spd}`
  },
  {
    re: /^共 (\d+) 张$/,
    tw: (_, n) => `共 ${n} 張`,
    ja: (_, n) => `全 ${n} 枚`,
    en: (_, n) => `${n} total`
  },
  {
    re: /^(\d+) \/ (\d+) 张$/,
    tw: (_, a, b) => `${a} / ${b} 張`,
    ja: (_, a, b) => `${a} / ${b} 枚`,
    en: (_, a, b) => `${a} / ${b}`
  }
];

const CJK_RE = /[\u4e00-\u9fff]/;

function pickTuple(tuple: I18nTuple, locale: AppLocale): string {
  if (locale === 'zh-tw') return tuple[0];
  if (locale === 'ja-jp') return tuple[1];
  return tuple[2];
}

/**
 * Translates a UI string from zh-cn to the target AppLocale.
 * Preserves leading/trailing whitespace. Returns the original string if no match exists
 * (so non-UI content like work titles, circle names, and user text are never altered).
 */
export function translateUiString(raw: string, locale: AppLocale): string {
  if (!raw || locale === 'zh-cn' || !CJK_RE.test(raw)) return raw;

  const matchWs = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
  if (!matchWs) return raw;
  const [, lead, core, trail] = matchWs;
  if (!core) return raw;

  const normalized = core.replace(/\s+/g, ' ');
  const exact = DICT[normalized];
  if (exact) {
    return `${lead}${pickTuple(exact, locale)}${trail}`;
  }

  for (const rule of REGEX_RULES) {
    const m = rule.re.exec(normalized);
    if (m) {
      const translated =
        locale === 'zh-tw' ? rule.tw(...m) : locale === 'ja-jp' ? rule.ja(...m) : rule.en(...m);
      return `${lead}${translated}${trail}`;
    }
  }

  return raw;
}

export function t(
  locale: AppLocale,
  text: string,
  vars?: Record<string, string | number>
): string {
  let out = translateUiString(text, locale);
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
}
