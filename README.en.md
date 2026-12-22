<p align="center">
  <img src="https://raw.githubusercontent.com/AlanWanco/PomChat/refs/heads/main/podchat-icon.png" alt="PomChat logo" width="200" />
</p>

<h1 align="center">PomChat Studio</h1>

<p align="center">
  <img src="https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=111827" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Electron-191970?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/Remotion-0F172A?style=flat-square&logo=remotion&logoColor=white" alt="Remotion" />
  <img src="https://img.shields.io/badge/WaveSurfer.js-0EA5E9?style=flat-square&logoColor=white" alt="WaveSurfer.js" />
</p>

PomChat Studio turns podcasts, radio shows, and conversations into chat videos. Import audio and ASS, SRT, or LRC subtitles, assign avatars and bubble styles to speakers, then preview the conversation in sync with the audio. Export a video or save selected bubbles as one image.

[Download the desktop app](https://github.com/AlanWanco/PomChat/releases/latest) · [Online demo](https://alanwanco.github.io/PomChat/) · [简体中文](./README.md)

## Screenshots

**Dark mode · Akari Kito on her trip to Nagoya**

![PomChat in dark mode with a compact subtitle list, a radio preview, and speaker settings](./docs/screenshots/editor-dark.webp)

**Light mode · Hinaki Yano shares backstage stories from 15fes**

![PomChat in light mode with subtitle cards, a HINATUNE radio preview, and bubble settings](./docs/screenshots/editor-light.webp)

## Download and Install

Open **Assets** on [GitHub Releases](https://github.com/AlanWanco/PomChat/releases) and choose the file for your system and processor. The web app supports importing, editing, and previewing projects. Use the desktop app to export video.

| System | Processor | Download |
| --- | --- | --- |
| Windows | x64 or ARM64 | `.exe` installer or portable `.zip` |
| macOS | Apple silicon (ARM64) | Open the `.dmg` or extract the `.zip`, then drag the app to Applications |
| Linux | x64 (x86_64) or ARM64 | `.AppImage` or `.tar.gz` |

The macOS builds of [v0.7.1](https://github.com/AlanWanco/PomChat/releases/tag/v0.7.1) are ad hoc signed and have not been notarized by Apple. Opening **About PomChat** in the desktop app checks for updates automatically.

## What It Is Good For

PomChat Studio works well for cases like:

- Turning podcasts or spoken dialogue into chat-style videos
- Reusing existing ASS subtitles for character-based visual conversations
- Creating vertical or horizontal chat layouts with avatars and speaker names
- Fine-tuning subtitle timing, spacing, and speaker presentation before export

If you already have audio and subtitles, PomChat Studio is designed to handle the visualization part of that workflow in one place.

## Core Capabilities

- Import audio from a local file or URL and load ASS, SRT, or LRC subtitles
- Detect ASS Name/Style on import, with optional style-to-bubble mapping (outline color -> bubble color, shadow/back color -> border color, primary color -> text color, Outline -> border width), including font name import/preview and select-all/select-none controls
- Edit subtitle text, start and end time, and speaker assignment; subtitle panel includes a lightweight compact mode (read-only with auto-follow for large subtitle sets)
- Configure avatars, names, bubble colors, fonts, borders, shadows, and animation
- Support image / GIF / video as background media, with fit modes (Cover/Contain/Fill) and alignment controls
- Support inserted image / text layers with per-layer ordering, timing, scale, rotation, offset, animation, text stroke, and shadow controls
- Support an inserted audio visualization layer that follows the project audio, using either a scrolling energy history or a bouncing spectrum; it covers the whole audio by default and sits below the chat, with the same ordering, timing, position, size, color, opacity, and animation controls as other assets
- When dropping a background video, detect embedded audio and optionally reuse it as the project audio track
- Import/export style presets on both desktop and web, and auto-generate presets from detected ASS styles
- Mobile web layout is optimized with adaptive preview scaling, a collapsible/resizable bottom panel, and compact playback controls
- Switch freely between light and dark mode, with up to 13 theme and secondary color combinations
- Support both normal speaker bubbles and annotation-style bubbles
- Batch reassign subtitles before speaker deletion to prevent accidental fallback to annotation speaker
- Preview the conversation layout in real time while the audio plays
- Set export ranges and filename templates
- Read and write project files locally through Electron
- The web version can also be used as an ASS subtitle content viewer
- The desktop edition can configure biliup for QR/SMS login, submission templates, real upload progress, and post-export auto-submission
- The Windows taskbar and macOS Dock keep showing upload progress after you close the biliup window. During an export, they show export progress first, then return to any upload still in progress.

## Main Features

### 1. Subtitle Editing

- Add, remove, sort, and update subtitle lines
- Edit subtitle text directly
- Adjust subtitle start and end time
- Reassign a subtitle line to a different speaker
- Open search or multi-select from the bottom of the subtitle list. **Shift-click** to select a range, or use **Select speaker** to select one speaker’s lines. Reassign, show, hide, or delete the selection in bulk
- Click **Bubble snapshot**, select up to 100 subtitles, then click it again to preview the image. Click again with no selection to exit multi-select
- Right-click a subtitle and choose **Clear previous bubbles here** to clear earlier bubbles 0.5 seconds before its entrance animation starts. With animations off, the bubbles clear 0.5 seconds before the subtitle starts

### 2. Speaker and Bubble Styling

- Set speaker avatars and display names
- Customize left and right bubble styles
- Tune font family, size, weight, and color
- Adjust corner radius, borders, opacity, and shadows
- Control padding, margins, and maximum bubble width

### 3. Layout and Preview

- Support both landscape and portrait canvas sizes
- Adjust global scale, avatar size, and speaker name size
- Tune chat area padding and annotation positions
- Preview the conversation in sync with the audio. Use Undo and Redo in the preview toolbar to compare edits
- Drag the handle below the asset list to resize it, or double-click to reset its height. Drag either end of an asset on the timeline to adjust its start or end time
- Preview and export share the same bubble and asset layout logic and use the same audio analysis data for visualizations

**Reuse assets across projects (desktop)**

1. In **Assets**, select an image, text layer, or audio visualization. Turn on **Use as template asset** and save the project. A template icon appears next to the asset name.
2. Open the destination project, choose **File → Import Settings from Project**, and open the project you just saved.
3. Select the assets you want to reuse and confirm the import.

### 4. biliup Submissions

- Add an account and enter its extracted biliup directory in Global Settings or **Export → Configure biliup**, then check the binary and credentials
- Each account uses one biliup directory; switching accounts switches to that directory's `cookies.json`
- QR login is supported; SMS login accepts the country code, phone number, and verification code in the window. Use QR login if Bilibili requests a slider CAPTCHA
- Local templates cover biliup title, tags, category, repost source, description, cover, route, concurrency, and related options; scheduled time uses a date-time picker and is limited to 4 hours through 15 days from now
- Save a valid submission template, then turn on **Enable biliup** under **Auto Upload** in the export window. Upload starts after a successful video export
- biliup runs in the selected account directory and reads its Cookie file; credentials are not stored in project files or upload logs
- Upload output is captured through a pseudo-terminal for byte-based progress; titles longer than 80 characters are truncated

### 5. Playback and Export

- Scrub audio, loop playback, and remember playback position
- Set export range quickly
- Generate output filenames with templates
- Export a standard MP4 or a transparent MOV or WebM for compositing

## Typical Workflow

1. Open the app
2. Create a new project or open an existing one
3. Import an audio file or enter an audio URL
4. Import an ASS, SRT, or LRC subtitle file
5. Check subtitle timing and speaker assignments
6. Adjust speaker avatars, bubble styles, fonts, and layout
7. Review everything in the live preview
8. Set export range, output directory, and filename template
9. Export the final video

## Project Files and Local Config

### Open `.pomchat` projects by double-clicking

- The Windows installer registers the `.pomchat` file association. On macOS, install PomChat in Applications to open projects from Finder.
- Opening a project launches the app or brings its existing window forward. Switching projects still uses the save, discard, or cancel flow for unsaved changes.
- Rebuild and install the app for the association to take effect. If another app is the default, select PomChat using **Open with**.
- Windows portable ZIP builds do not register associations automatically; Linux requires desktop integration. The web edition does not support OS file associations.
- Only `.pomchat` is associated; the default application for generic `.json` files is unchanged.

PomChat Studio uses two kinds of data:

- **Project config**: audio path, subtitle path, speaker styles, layout, background, export options, and other project-related settings
- **Local preferences**: theme colors, UI preferences, recent projects, and other machine-specific settings

The local config directory is currently:

- Windows: `%USERPROFILE%\.config\pomchat`
- Linux: `~/.config/pomchat`
- macOS: `~/.config/pomchat`

ASS auto-backup directory (desktop) is currently:

- Windows: `%USERPROFILE%\.config\pomchat\backup`
- Linux: `~/.config/pomchat/backup`
- macOS: `~/.config/pomchat/backup`

This means local preferences can differ per machine, while project files can still be saved and shared separately.

## Run from Source

### Install dependencies

```bash
npm install
```

### Start development

```bash
npm run dev
```

In development mode, the app runs through the Vite-based frontend and Electron development flow.

## Build

### Build the app

```bash
npm run build
```

This builds the frontend and Electron-related outputs.

### Package the Electron app locally

```bash
npm run dist
```

Packaged files are written to:

- `release/`

## Export Performance Notes

Starting with v0.7.1, PomChat automatically reuses unchanged frames when exporting standard MP4 videos. For example, during a pause between lines, PomChat can hold the last frame until something moves. The output frame rate and subtitle timing stay the same.

- **Chat videos with static backgrounds** generally benefit most. PomChat still renders each frame during bubble animations and asset transitions.
- **Video backgrounds, animated GIFs, and continuous audio visualizations** leave fewer frames to reuse. Transparent MOV and WebM exports still render every frame.
- **Hardware acceleration** defaults to automatic selection. PomChat can use VideoToolbox on macOS or NVIDIA NVENC on supported Windows and Linux systems. The actual encoder depends on hardware and drivers. Even a hardware encoder has to wait for the browser to produce each frame.

To compare export modes, choose a short section with representative animations and assets. Keep the resolution, frame rate, and quality the same for each run.

## GitHub Actions

The repository already includes both automatic Electron builds and a manual GitHub Release workflow.

### Automatic builds

- Workflow: `Build Electron Apps`
- Trigger: push to `main` or manual dispatch
- Purpose: build multi-platform Electron artifacts

### Manual releases

- Workflow: `Release Electron Apps`
- Trigger: manual input of tag, release name, and target ref
- Purpose: create a GitHub Release and upload packaged assets

Current release targets include:

- macOS arm64
- Windows x64
- Windows arm64
- Linux x64
- Linux arm64

On Windows, the workflow produces both:

- `nsis` installer builds
- `zip` portable builds

## Project Structure

- `src/App.tsx`: main app flow, project loading, preview integration, and export entry
- `src/components/`: editor panels, player, export modal, welcome screen, and shared chat UI
- `src/components/chat/`: shared chat rendering logic used by both preview and export
- `src/remotion/`: Remotion export composition and types
- `src/hooks/useAssSubtitle.ts`: ASS parsing and subtitle loading
- `electron/`: Electron main process, preload script, and render worker
- `.github/workflows/`: CI build and release workflows

## Development Notes

- The project is mainly optimized for local desktop usage through Electron
- A web mode is also available for core editing flows (JSON/ASS/audio import, live preview, preset import/export)
- Mobile narrow-screen layout is supported in web mode (top preview+playback area, bottom tabbed panel)
- Local Windows audio and image paths are now normalized to `file://` URLs
- The native Electron menu bar is hidden by default on Windows and Linux

## Current Notes

- You may still see some Vite or Electron warnings in development mode
- Some Electron settings are still development-oriented and may be tightened later
- If the app name or local config directory changes, old local preferences are not migrated automatically
- Some exported videos may show slight 1-2 pixel jitter on certain elements, likely caused by sub-pixel layout values and per-frame rounding during rendering

## FAQ

### Q. Why is an asset missing from a transparent (mov-alpha / webm-alpha) export?

A. Transparent exports are background-free by design: the background image is dropped, and image or text assets placed on the "below chat" layer are left out. Move them to "above chat" in Layer position if they should appear in a transparent video. Audio visualizations are the exception — they are generated content and are kept on every layer.

## Todo

- [x] Reuse images, text layers, and audio visualizations across projects with template assets
- [ ] Save audio visualization color palettes as separate presets
- [x] Add hardware encoding, undo and redo, and update checks
- [x] Support animated images, text layers, rotating backgrounds, and audio visualizations
- [x] Import ASS styles as speaker presets and support SRT and LRC subtitles
- [x] Provide a mobile-friendly web preview on GitHub Pages

---

## Support the author

If this project helps you, consider buying me a coffee ☕️

<p align="center">
  <img src="./buy-me-a-coffee.png" alt="Buy me a coffee" width="580">
</p>
