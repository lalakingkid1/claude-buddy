# Claude Buddy

A small floating logo that stays on top of your screen and shows what Claude Code worked on last.

- **Drag** the logo to move it. The position is remembered.
- After 4 seconds without the mouse on it, the logo fades to 30% opacity.
- **Click** the logo to open the panel. It shows the latest session: its title, when it was last active, the folder, your first and last message, Claude's last update and the files Claude changed.
- Use **‹ ›** to step through the last 5 sessions, and **Open folder** to open that session's folder.
- **Click anywhere else** (or press Esc) to close the panel. The logo fades back.
- The tray icon (orange dot) has **Start with Windows**, **Reset position** and **Quit**.

It only reads files. It reads Claude Code's local history in `%USERPROFILE%\.claude\projects`. Nothing is sent anywhere.

## Run

```powershell
npm install
npm start
```

## Settings

- Idle delay: `IDLE_MS` in `index.html`.
- Faded opacity: `#logo.idle` in `index.html`.
- Panel size: `PANEL` in `main.js`.

## Install note (Node 26)

On Node 26, Electron's install step can stop after unzipping one file, leaving `node_modules\electron\dist` almost empty. If `npm start` does nothing, unzip the downloaded Electron build by hand:

```powershell
$zip = Get-ChildItem "$env:LOCALAPPDATA\electron\Cache" -Recurse -Filter "electron-v*-win32-x64.zip" | Select-Object -First 1
Remove-Item -Recurse -Force node_modules\electron\dist
Expand-Archive $zip.FullName node_modules\electron\dist
Set-Content node_modules\electron\path.txt "electron.exe" -NoNewline
```
