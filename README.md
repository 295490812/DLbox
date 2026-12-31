# DLbox

[中文](#中文) | [日本語](#日本語) | [English](#english)

---

## 中文

**DLbox** 是一款类 Steam 体验的 DLsite Windows 桌面端客户端（Electron + React + TypeScript）。

**QQ：**

![QQ: 281383154](https://count.getloli.com/@DLbox-qq?theme=moebooru&padding=1&num=281383154)

### 基础功能
- **原生商店与作品库**：浏览 DLsite 商店、收藏夹与购物车，一键同步已购作品并按类型分类管理。
- **下载管理与转区启动**：支持下载暂停/继续、自动解压、历史重下，内置 Locale Emulator 日区转区启动。
- **DLC / 翻译补丁与多版本**：自动关联本体与 DLC/补丁并支持一键合并安装，支持同一作品多版本共存与切换。
- **本地导入**：支持游戏、音声、动画、漫画本地导入，自动识别封面与模糊匹配库中作品。
- **原生多媒体播放**：内置 DLsite Play 音声 / 动画 / 漫画 / PDF 播放器，支持 300% 音量增益、台本同步与 KTV 桌面悬浮字幕。

### 下载使用
前往右侧 **[Releases](https://github.com/295490812/DLbox/releases)** 下载最新版本：
- 安装版：`DLbox-Setup-0.2.0.exe`
- 便携版：`DLbox-Portable-0.2.0.zip`（解压后运行 `DLbox.exe`）

---

## 日本語

**DLbox** は、Steam 風の操作感を目指した DLsite 向け Windows デスクトップクライアントです（Electron + React + TypeScript）。

### 主な機能
- **ストア閲覧 & ライブラリ同期**：DLsite ストア、お気に入り、カートを直接操作でき、購入済み作品をカテゴリ別に整理できます。
- **ダウンロード管理 & ロケール起動**：一時停止・再開、自動解凍、再ダウンロードに対応。Locale Emulator による日本語ロケール起動を内蔵しています。
- **DLC・翻訳パッチ & 複数バージョン管理**：本体と DLC / Append / 翻訳パッチを自動紐付けし、ワンクリックで本体フォルダへ導入可能。複数バージョンの切り替えにも対応します。
- **ローカルインポート**：ゲーム・音声・動画・コミックのローカル登録、カバー自動取得、ライブラリ作品とのあいまい一致に対応します。
- **ネイティブメディア再生**：DLsite Play の音声・動画・コミック・PDF を内蔵プレイヤーで再生可能。最大 300% 音量ブースト、台本同期、KTV デスクトップ字幕に対応しています。

### ダウンロード
**[Releases](https://github.com/295490812/DLbox/releases)** から最新版を取得できます：
- インストーラー版：`DLbox-Setup-0.2.0.exe`
- ポータブル版：`DLbox-Portable-0.2.0.zip`（展開して `DLbox.exe` を起動）

---

## English

**DLbox** is a Steam-like Windows desktop client for DLsite built with Electron, React, and TypeScript.

### Core Features
- **Store & Library Sync**: Browse DLsite store, wishlist, and cart natively, and sync your owned library with category filters.
- **Downloads & Locale Launch**: Pause/resume downloads, auto-extract archives, re-download from history, and launch Japanese games via built-in Locale Emulator.
- **DLC / Patch & Multi-Version**: Automatically link DLCs, Appends, and translation patches to base games with one-click merge install, plus multi-version switching.
- **Local Import**: Import local games, audio, videos, and comics with automatic cover detection and fuzzy matching against your library.
- **Built-in Media Player**: Native DLsite Play viewer for audio, video, comics, and PDFs, featuring up to 300% audio boost, script sync, and KTV desktop overlay subtitles.

### Download
Grab the latest Windows build from **[Releases](https://github.com/295490812/DLbox/releases)**:
- Installer: `DLbox-Setup-0.2.0.exe`
- Portable: `DLbox-Portable-0.2.0.zip` (extract and run `DLbox.exe`)

---

## Development

```bash
npm install
npm run typecheck
npm run build
npm start
# Build Windows installer & portable zip (output: release/)
npm run dist
```
