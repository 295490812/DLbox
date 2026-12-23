# DLsite Client

A Steam-like desktop client for DLsite built with Electron, React, TypeScript, and SQLite.

## Planned Core Features

- **Store Home**: Embedded DLsite store view with shared session and local proxy support.
- **Library & Click-to-Play**: Full-category library sync (games, voice/ASMR, manga/CG), with games prioritized for download, extraction, and one-click launch.
- **Locale Emulation**: Integrated Locale Emulator (`LEProc.exe`) launch toggle per game.
- **Update Detection**: Compare installed build/update metadata against DLsite to detect and apply updates cleanly.
- **Independent Save Vault**: Unified `Saves/<RJ>/` storage that syncs before launch and backs up after exit; uninstalling a game preserves saves by default and prompts whether to delete them.
