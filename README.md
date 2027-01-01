<p align="center">
  <img src="assets/logo.svg" width="96" alt="Lewar logo">
</p>

<h1 align="center">Lewar</h1>
<p align="center"><b>Your tasks, on the edge of your screen.</b><br>A tiny task, deadline, timer and music widget for Windows 11.</p>

<p align="center">
  <a href="https://github.com/Karzhinn/lewar/releases/latest"><img src="https://img.shields.io/badge/Download_for_Windows_11-0a84ff?style=for-the-badge&logo=windows11&logoColor=white" alt="Download for Windows 11"></a>
</p>
<p align="center"><sub>Free and open source · Windows 11, 64-bit · about 134 MB</sub></p>

<p align="center">
  <img src="docs/demo.gif" width="800" alt="Lewar in action: peek, open, add a task, run a timer, get a deadline alert, control your music">
</p>

## 🔒 Private by design

**Lewar collects no data.** No account, no analytics, no telemetry, and the app makes no network requests. Your tasks stay on your computer, in one file you can read.

## What you get

- **A notch, not a window.** It rests on the screen edge, out of your way. A soft red dot means something is urgent.
- **Hover to peek, click to open.** Or press `Ctrl+Alt+T`.
- **Deadlines that tap you on the shoulder**, with Done and Snooze right there.
- **A focus timer** that drains along the notch while you work.
- **Now playing:** cover art, play, pause and skip for whatever Windows is playing, on the hover island and in the open widget. It is read on your PC and never saved or sent.
- **A Control Center** with charts, streaks, on-time history, achievements and themes.
- **Dock it anywhere:** top, bottom, left or right, on any monitor.

<p align="center">
  <img src="docs/widget-island.png" width="400" alt="The island on hover, with music controls">
</p>
<p align="center">
  <img src="docs/widget-open.png" width="300" alt="The open widget">
  <img src="docs/control-overview.png" width="520" alt="The Control Center overview">
</p>
<p align="center">
  <img src="docs/control-activity.png" width="270" alt="Activity charts">
  <img src="docs/control-history.png" width="270" alt="Task history">
  <img src="docs/control-appearance.png" width="270" alt="Themes and appearance">
</p>

## Install

1. Download `Lewar-x.y.z-win-x64.zip` from the [latest release](https://github.com/Karzhinn/lewar/releases/latest).
2. **Extract it** somewhere you'll keep it, such as Documents. Don't run it from inside the zip.
3. Run `Lewar.exe` in the `Lewar` folder.

That's all. On first run it sets itself to start with Windows (you can turn that off) and adds **Lewar** to the Start menu, which opens the Control Center.

> **Windows may warn you.** Lewar isn't code-signed yet. SmartScreen may show "Windows protected your PC" (More info, then Run anyway, if you trust the download). PCs with Smart App Control turned on may block it altogether. Each release has a `.sha256` file so you can check your download.

## Update

Your tasks survive updates: they are stored apart from the app.

1. Quit Lewar (right-click the tray icon, **Quit**).
2. Download the new zip and extract it over the old folder.
3. Run `Lewar.exe`.

If you put it in a different folder, switch **Start with Windows** off and on again under General.

## Using it

| To | Do this |
|---|---|
| Add a task | Open it, type, press `Enter`. Flag = urgent, bell = deadline |
| Edit a task | Double-click its name |
| Start a timer | Tap 5, 15, 25 or 45, or type your own minutes and press `Enter` |
| Move it | Drag it to any edge or monitor |
| Control music | Hover the notch, or open it. Turn it off under Control Center → Widget |
| Close it | Move the mouse away, or `Esc` |
| Open the Control Center | Sliders button, tray icon or Start menu |

## Your data

Everything is in `%USERPROFILE%\.lewar\data.json`. To back it up, use **General → Full backup**. To restore, quit Lewar and copy the backup over `data.json`.

## Build it yourself

You need [Node.js](https://nodejs.org).

```powershell
npm install
npm run pack
```

That creates `dist\Lewar\Lewar.exe` and the zip. To hack on it without building, run `npm start`.

- `src/main.js`: window, docking, hover, tray, deadlines, timer, saving
- `src/media.js`, `src/media.ps1`: reads what is playing and presses its buttons
- `src/ui/`: the widget
- `src/dashboard/`: the Control Center
- `scripts/`: packaging and the logo

> **Why Electron 37?** Electron 39 and newer can crash on startup on some Windows 11 Insider builds ([electron#54614](https://github.com/electron/electron/issues/54614)), so it is pinned to 37 until that is fixed.

> **Why does Task Manager say "Electron"?** Smart App Control only runs programs it recognizes, so the exe is Electron's own, just renamed. Code signing will fix this.

## About the name

*Lêwar* (لێوار) is Sorani Kurdish for "edge".

## License

[MIT](LICENSE)
