const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, Notification, globalShortcut, powerMonitor, shell, dialog } = require('electron');
const createMedia = require('./media');
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAME = 'Lewar';
const APP_ID = 'com.lewar.app';

// Everything lives in ~/.lewar, so it's easy to find and back up.
// Pointing LEWAR_DIR somewhere else runs a sandbox that never touches startup or the Start menu.
const SANDBOX = !!process.env.LEWAR_DIR;
const DATA_DIR = process.env.LEWAR_DIR || path.join(os.homedir(), '.lewar');
fs.mkdirSync(DATA_DIR, { recursive: true });
app.setPath('userData', path.join(DATA_DIR, 'electron'));
const DATA_FILE = path.join(DATA_DIR, 'data.json');

// The app has had other names: bring the tasks along once, from the newest one that has any.
const OLD_NAMES = ['Brimlet', 'Task Widget'];
const LEGACY_DIRS = process.env.LEWAR_LEGACY_DIR ? [process.env.LEWAR_LEGACY_DIR]
  : SANDBOX ? [] : ['.brimlet', '.taskwidget'].map((d) => path.join(os.homedir(), d));
const legacy = LEGACY_DIRS.map((d) => path.join(d, 'data.json')).find((file) => fs.existsSync(file));
if (legacy && !fs.existsSync(DATA_FILE)) {
  // Flags about the old name's startup entry are dropped, so the new name gets its own.
  const text = fs.readFileSync(legacy, 'utf8');
  try {
    const old = JSON.parse(text);
    delete old.settings?.startupInit;
    delete old.settings?.legacyRemoved;
    fs.writeFileSync(DATA_FILE, JSON.stringify(old, null, 2));
  } catch {
    fs.writeFileSync(DATA_FILE, text); // unreadable: the loader below sets it aside
  }
}

// A widget this small does not need a GPU process: ~30% less memory.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('in-process-gpu');

if (!app.requestSingleInstanceLock()) app.exit();
// Unpackaged apps need the exe path here or Windows tends to drop their notifications.
app.setAppUserModelId(app.isPackaged ? APP_ID : process.execPath);
app.setName(NAME);

const EDGES = ['left', 'right', 'top', 'bottom'];
const TINTS = ['#000000', '#17171a', '#0b1220', '#170f22', '#0c1a14', '#1f0f12'];
const DEFAULT_LOOK = { accent: '#0a84ff', urgent: '#de7b73', tint: '#000000', restOpacity: 0.62, notchWidth: 200, notchHeight: 12, radius: 30, urgentDot: true };
const DEFAULT_BEHAVIOUR = {
  showStats: true, showWeek: true, showTimer: true, showMusic: true, weekStart: 1, userName: '',
  timerPresets: [5, 15, 25, 45], snoozeMinutes: 10, alertSeconds: 6, closeDelay: 450, chime: false,
  goalTasks: 5, goalFocus: 60, lateGrace: 15,
};
const WIN = { w: 460, h: 670 };
const PANEL = { side: { w: 340, h: 608 }, flat: { w: 420, h: 608 } };
const GAP = 10;
const TOP_GAP = 8;
const PEEK_GRACE = 220;    // the island lingers briefly so it does not flicker at the border

const DEFAULTS = { edge: 'top', t: 0.5, displayId: null, pinned: false, ...DEFAULT_LOOK, ...DEFAULT_BEHAVIOUR };
let data = { tasks: [], archive: [], focus: [], timer: null, settings: { ...DEFAULTS } };
try {
  const saved = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  data = { ...data, ...saved, settings: { ...DEFAULTS, ...saved.settings } };
} catch (e) {
  // A corrupt file is kept aside rather than silently overwritten.
  if (e.code !== 'ENOENT') fs.copyFileSync(DATA_FILE, DATA_FILE + '.broken-' + Date.now());
}

let saveTimer = null;
function saveSoon() {
  pushState();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(data, null, 2));
  fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
  pushState();
}

let win, dash, tray, layout;
let expanded = false;
let drag = null;
let busy = false;       // typing or a menu is open
let held = false;       // opened by hotkey/tray: stay open until blur
let suppress = false;   // don't reopen until the cursor leaves
let hoverSince = null;
let ignoring = null;
let shape = null;       // what the renderer is actually drawing, in window coordinates
let peeking = false;
let peekSeen = 0;
let alertUntil = 0;     // non-zero while a reminder or a finished timer is showing in the island

const clamp = (v, min, max) => Math.min(Math.max(v, min), Math.max(min, max));

function computeLayout() {
  const { edge, t, displayId, notchWidth, notchHeight } = data.settings;
  const display = screen.getAllDisplays().find((d) => d.id === displayId) || screen.getPrimaryDisplay();
  const wa = display.workArea;
  const side = edge === 'left' || edge === 'right';
  const w = Math.min(WIN.w, wa.width);
  const h = Math.min(WIN.h, wa.height);

  // On top it is an island: always dead centre.
  const center = side ? wa.y + t * wa.height : wa.x + (edge === 'top' ? 0.5 : t) * wa.width;
  let x, y;
  if (side) {
    x = edge === 'left' ? wa.x : wa.x + wa.width - w;
    y = Math.round(clamp(center - h / 2, wa.y, wa.y + wa.height - h));
  } else {
    x = Math.round(clamp(center - w / 2, wa.x, wa.x + wa.width - w));
    y = edge === 'top' ? wa.y : wa.y + wa.height - h;
  }

  const place = (size, flush) => {
    const r = { w: size.w, h: size.h };
    if (side) {
      const gap = flush ? 0 : GAP;
      r.x = edge === 'left' ? gap : w - gap - r.w;
      r.y = Math.round(clamp(center - y - r.h / 2, GAP, h - GAP - r.h));
    } else {
      r.y = edge === 'top' ? (flush ? 0 : TOP_GAP) : h - (flush ? 0 : GAP) - r.h;
      r.x = Math.round(clamp(center - x - r.w / 2, GAP, w - GAP - r.w));
    }
    return r;
  };

  return {
    edge,
    bounds: { x, y, width: w, height: h },
    // The resting notch: a sliver flush against the screen edge.
    pill: place(side ? { w: notchHeight, h: Math.round(notchWidth * 0.6) } : { w: notchWidth, h: notchHeight }, true),
    panel: place({ w: Math.min((side ? PANEL.side : PANEL.flat).w, w - 2 * GAP), h: Math.min(PANEL.flat.h, h - 2 * GAP) }),
  };
}

const media = createMedia(DATA_DIR, (value) => send('media', value));

for (const t of data.tasks) if (t.due === undefined) t.due = t.remindAt || null;

function send(channel, value) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
}

function applyLayout() {
  layout = computeLayout();
  shape = null;
  win.setBounds(layout.bounds);
  win.setBounds(layout.bounds); // second pass settles size when crossing monitors with different scaling
  send('layout', layout);
  buildTrayMenu();
}

function setPeek(value) {
  if (peeking === value) return;
  peeking = value;
  send('peek', value);
}

function setAlert(ids) {
  alertUntil = ids ? Date.now() + data.settings.alertSeconds * 1000 : 0;
  send('alert', ids);
}

function setExpanded(value) {
  expanded = value;
  if (!value) held = false;
  else { setPeek(false); if (alertUntil) setAlert(null); }
  send('expanded', value);
}

function openPanel() {
  suppress = false;
  held = true;
  setExpanded(true);
  win.show();
  win.focus();
  send('focus-input');
}

/* ---------- timer: lives here so it survives the window closing and restarts ---------- */

function logFocus(ms, finished) {
  if (ms >= 60000) data.focus.push({ at: Date.now(), ms: Math.round(ms), finished });
}

function setTimer(timer) {
  data.timer = timer;
  save();
  send('timer', timer);
}

function timerAction(action, minutes) {
  const now = Date.now();
  const t = data.timer;
  const ms = Math.round(clamp(Number(minutes) || 0, 0, 600)) * 60000;
  if (t?.state === 'done' && alertUntil) setAlert(null);
  if (action === 'start' && ms) setTimer({ state: 'running', duration: ms, endsAt: now + ms });
  else if (action === 'add' && ms) {
    if (t?.state === 'running') setTimer({ ...t, duration: t.duration + ms, endsAt: t.endsAt + ms });
    else if (t?.state === 'paused') setTimer({ ...t, duration: t.duration + ms, remaining: t.remaining + ms });
    else setTimer({ state: 'running', duration: ms, endsAt: now + ms });
  } else if (action === 'pause' && t?.state === 'running') {
    setTimer({ state: 'paused', duration: t.duration, remaining: Math.max(0, t.endsAt - now) });
  } else if (action === 'resume' && t?.state === 'paused') {
    setTimer({ state: 'running', duration: t.duration, endsAt: now + t.remaining });
  } else if (action === 'cancel' && t) {
    // Time actually spent still counts towards focus time.
    if (t.state !== 'done') logFocus(t.duration - (t.state === 'paused' ? t.remaining : t.endsAt - now), false);
    setTimer(null);
  }
}

function checkTimer() {
  const t = data.timer;
  if (t?.state !== 'running' || Date.now() < t.endsAt) return;
  logFocus(t.duration, true);
  setTimer({ state: 'done', duration: t.duration });
  if (!expanded) setAlert(['timer']);
  const n = new Notification({ title: "Time's up", body: `Your ${Math.round(t.duration / 60000)} minute timer has finished.` });
  n.on('click', openPanel);
  n.show();
}

function inRect(p, r, pad) {
  const b = layout.bounds;
  return p.x >= b.x + r.x - pad && p.x <= b.x + r.x + r.w + pad && p.y >= b.y + r.y - pad && p.y <= b.y + r.y + r.h + pad;
}

// The window is larger than what's drawn, so we track the cursor ourselves:
// clicks pass through the empty area, and hover drives expand/collapse.
// Returns how long to wait before the next check: fast near the widget, lazy when the mouse is far away.
function tick() {
  if (!win || win.isDestroyed()) return 1000;
  checkTimer();
  const p = screen.getCursorScreenPoint();
  if (drag) {
    win.setBounds({ x: p.x - drag.dx, y: p.y - drag.dy, width: layout.bounds.width, height: layout.bounds.height });
    return 16;
  }
  const rect = shape || (expanded ? layout.panel : layout.pill);
  // Collapsed, only the drawn shape counts, so clicks right next to the island still reach your tabs.
  const inside = inRect(p, rect, expanded ? GAP + 2 : 0);
  const near = inside || inRect(p, rect, 150);
  if (ignoring !== !inside) {
    ignoring = !inside;
    win.setIgnoreMouseEvents(ignoring);
  }
  if (!inside) suppress = false;

  const now = Date.now();
  if (alertUntil) {
    if (inside) alertUntil = Math.max(alertUntil, now + 2500);
    else if (now > alertUntil) setAlert(null);
  }
  // Hovering only shows the island. Opening it takes a click.
  if (!expanded) {
    hoverSince = null;
    const allowed = !alertUntil && !suppress && !busy;
    if (inside && allowed) peekSeen = now;
    setPeek(allowed && (inside || (peeking && now - peekSeen < PEEK_GRACE)));
    return near || peeking ? 16 : 120;
  }
  if (inside || data.settings.pinned || held || (busy && win.isFocused())) {
    hoverSince = null;
    return near ? 50 : 120;
  }
  hoverSince ??= now;
  if (now - hoverSince >= data.settings.closeDelay) {
    hoverSince = null;
    setExpanded(false);
  }
  return 16;
}

function loop() {
  let wait = 100;
  try { wait = tick(); } catch (e) { console.error(e); }
  setTimeout(loop, wait);
}

function dock(edge) {
  data.settings.edge = edge;
  save();
  setExpanded(false);
  suppress = true;
  applyLayout();
}

/* ---------- Windows integration ---------- */

// Electron writes path and args into the registry verbatim, so both need quotes or a space in the path breaks startup.
function startupOptions() {
  const args = app.isPackaged ? ['--startup'] : [`"${app.getAppPath()}"`, '--startup'];
  return { name: NAME, path: `"${process.execPath}"`, args };
}
function setStartup(on) {
  app.setLoginItemSettings({ ...startupOptions(), openAtLogin: on });
}
// Asks Windows, so it also reflects someone switching us off in Task Manager > Startup apps.
function startupIsOn() {
  return app.getLoginItemSettings(startupOptions()).launchItems.some((i) => i.name === NAME && i.enabled);
}

const asset = (name) => path.join(__dirname, '..', 'assets', name);
function trayIcon() {
  return nativeImage.createFromPath(asset('icon.png')).resize({ width: 32, height: 32 });
}

const shortcutPath = (name) => path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', name + '.lnk');

// Windows only shows toast notifications for apps that have a Start Menu shortcut carrying their app id.
// It opens the Control Center, since the widget itself is already on screen.
function ensureStartMenuShortcut() {
  const link = shortcutPath(NAME);
  // The exe keeps Electron's icon (see scripts/pack.js), so the shortcut points at ours.
  const icon = path.join(path.dirname(process.execPath), 'lewar.ico');
  try {
    shell.writeShortcutLink(link, fs.existsSync(link) ? 'update' : 'create', {
      target: process.execPath, cwd: path.dirname(process.execPath), args: '--dashboard', description: NAME,
      icon: fs.existsSync(icon) ? icon : process.execPath, iconIndex: 0, appUserModelId: APP_ID,
    });
  } catch (e) { console.error('shortcut failed', e); }
}

// Takes the old names out of startup and the Start menu so two widgets don't launch.
function removeLegacyEntries() {
  for (const name of OLD_NAMES) {
    app.setLoginItemSettings({ name, openAtLogin: false });
    fs.rmSync(shortcutPath(name), { force: true });
  }
}

function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open tasks', accelerator: 'Ctrl+Alt+T', click: openPanel },
    { label: 'Control Center', click: openDashboard },
    {
      label: 'Dock to',
      submenu: EDGES.map((e) => ({
        label: e[0].toUpperCase() + e.slice(1), type: 'radio', checked: data.settings.edge === e, click: () => dock(e),
      })),
    },
    {
      label: 'Start with Windows', type: 'checkbox',
      checked: startupIsOn(),
      click: (item) => { setStartup(item.checked); startupCache = startupIsOn(); pushState(); },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

/* ---------- Control Center ---------- */

let startupCache = false;
function dashState() {
  const { tasks, archive, focus, timer, settings } = data;
  return { tasks, archive, focus, timer, settings, tints: TINTS, startup: startupCache, version: app.getVersion(), dataDir: DATA_DIR };
}

function pushState() {
  if (dash && !dash.isDestroyed()) dash.webContents.send('state', dashState());
}

// Created when asked for and destroyed on close, so it costs no memory the rest of the time.
function openDashboard() {
  startupCache = startupIsOn();
  if (dash && !dash.isDestroyed()) {
    if (dash.isMinimized()) dash.restore();
    dash.show();
    dash.focus();
    return;
  }
  dash = new BrowserWindow({
    width: 1120, height: 780, minWidth: 900, minHeight: 620, show: false,
    title: NAME, icon: asset('icon.ico'), backgroundColor: '#000000',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#ffffff', height: 40 },
    webPreferences: { preload: path.join(__dirname, 'dashboard', 'preload.js'), spellcheck: false },
  });
  dash.removeMenu();
  dash.loadFile(path.join(__dirname, 'dashboard', 'index.html'));
  dash.once('ready-to-show', () => dash.show());
  dash.on('closed', () => { dash = null; });
}

const HEX = /^#[0-9a-f]{6}$/i;
const number = (min, max) => (v) => Number.isFinite(v) ? clamp(v, min, max) : undefined;
const whole = (min, max) => (v) => Number.isFinite(v) ? Math.round(clamp(v, min, max)) : undefined;
const flag = (v) => typeof v === 'boolean' ? v : undefined;
const oneOf = (list) => (v) => list.includes(v) ? v : undefined;
const colour = (v) => typeof v === 'string' && HEX.test(v) ? v : undefined;
const VALID = {
  accent: colour,
  urgent: colour,
  tint: oneOf(TINTS),
  restOpacity: number(0.2, 1),
  notchWidth: whole(120, 320),
  notchHeight: whole(10, 18),
  radius: whole(16, 36),
  urgentDot: flag,
  showStats: flag,
  showWeek: flag,
  showTimer: flag,
  showMusic: flag,
  chime: flag,
  weekStart: oneOf([0, 1, 6]),
  userName: (v) => typeof v === 'string' ? v.slice(0, 24) : undefined,
  timerPresets: (v) => Array.isArray(v) && v.length === 4 && v.every(Number.isFinite) ? v.map(whole(1, 600)) : undefined,
  snoozeMinutes: oneOf([5, 10, 15, 30, 60]),
  alertSeconds: whole(4, 30),
  closeDelay: whole(200, 3000),
  goalTasks: whole(1, 50),
  goalFocus: whole(5, 600),
  lateGrace: oneOf([0, 15, 60, 1440]),
};

function changeSettings(patch) {
  const { notchWidth, notchHeight } = data.settings;
  for (const [key, value] of Object.entries(patch || {})) {
    const clean = VALID[key]?.(value);
    if (clean !== undefined) data.settings[key] = clean;
  }
  send('settings', data.settings);
  saveSoon();
  if (data.settings.notchWidth !== notchWidth || data.settings.notchHeight !== notchHeight) applyLayout();
  media.set(data.settings.showMusic);
}

// Titles that start like a formula are quoted so a spreadsheet won't run them.
function toCsv() {
  const cell = (v) => '"' + String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
  const when = (ts) => ts ? new Date(ts).toISOString() : '';
  const all = [...data.tasks, ...data.archive.map((a) => ({ ...a, done: true }))];
  const result = (t) => !t.done || !t.due ? '' : t.completedAt <= t.due + data.settings.lateGrace * 60000 ? 'on time' : 'late';
  const rows = all.map((t) => [t.title || '', t.done ? 'done' : 'open', t.urgent ? 'yes' : 'no', when(t.createdAt), when(t.due), when(t.completedAt), result(t)]);
  return [['title', 'status', 'urgent', 'created', 'deadline', 'completed', 'result'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

async function exportData(format) {
  const csv = format === 'csv';
  const { canceled, filePath } = await dialog.showSaveDialog(dash, {
    defaultPath: path.join(app.getPath('documents'), csv ? 'lewar-tasks.csv' : 'lewar-backup.json'),
    filters: [csv ? { name: 'CSV', extensions: ['csv'] } : { name: 'JSON', extensions: ['json'] }],
  });
  if (!canceled && filePath) fs.writeFileSync(filePath, csv ? '\ufeff' + toCsv() : JSON.stringify(data, null, 2));
}

function dashAction(action, value) {
  if (action === 'reset-look') changeSettings(DEFAULT_LOOK);
  else if (action === 'reset-behaviour') changeSettings(DEFAULT_BEHAVIOUR);
  else if (action === 'startup') { setStartup(!!value); startupCache = startupIsOn(); buildTrayMenu(); pushState(); }
  else if (action === 'dock' && EDGES.includes(value)) dock(value);
  else if (action === 'timer') timerAction(value?.action, value?.minutes);
  else if (action === 'export') exportData(value).catch((e) => dialog.showErrorBox('Export failed', e.message));
  else if (action === 'forget') {
    data.archive = data.archive.filter((a) => a.id !== value);
    save();
    send('archive', data.archive);
  } else if (action === 'open-data') shell.openPath(DATA_DIR);
}

/* ---------- reminders ---------- */

function checkReminders() {
  const now = Date.now();
  const due = data.tasks.filter((t) => !t.done && t.remindAt && t.remindAt <= now && !t.notified);
  if (!due.length) return;
  due.forEach((t) => { t.notified = true; });
  save();
  send('tasks', data.tasks);
  if (!expanded) setAlert(due.map((t) => t.id));
  const n = new Notification({
    title: due.length === 1 ? 'Deadline' : `${due.length} deadlines`,
    body: due.map((t) => t.title).join('\n'),
  });
  n.on('click', openPanel);
  n.show();
}

// Deleting a finished task must not erase it from your all-time numbers (and undo must not count it twice).
function saveTasks(tasks) {
  const ids = new Set(tasks.map((t) => t.id));
  // Finished tasks stay in your history (and can be removed from it there).
  for (const t of data.tasks) if (t.done && t.completedAt && !ids.has(t.id)) data.archive.push({ id: t.id, title: t.title, completedAt: t.completedAt, createdAt: t.createdAt, due: t.due || null, urgent: !!t.urgent });
  data.archive = data.archive.filter((a) => !ids.has(a.id));
  data.tasks = tasks;
  save();
  send('archive', data.archive);
}

// Opening Lewar again (Start menu, double-clicking the exe) brings up the Control Center.
app.on('second-instance', (_e, argv) => { if (win && !argv.includes('--startup')) openDashboard(); });
app.on('window-all-closed', () => {});

app.whenReady().then(() => {
  if (process.argv.includes('--enable-startup')) setStartup(true);
  const installed = app.isPackaged && !SANDBOX;
  const firstRun = installed && !data.settings.startupInit;
  if (installed) {
    if (!data.settings.legacyRemoved) { removeLegacyEntries(); data.settings.legacyRemoved = true; save(); }
    ensureStartMenuShortcut();
    // First run: start with Windows by default. The tray toggle (or Task Manager) can undo it.
    if (firstRun) { setStartup(true); data.settings.startupInit = true; save(); }
    else if (startupIsOn()) setStartup(true); // keeps the entry pointing at wherever the exe lives now
  }

  layout = computeLayout();
  win = new BrowserWindow({
    ...layout.bounds,
    frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false,
    title: NAME,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), spellcheck: false },
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  win.once('ready-to-show', () => {
    applyLayout();
    win.showInactive();
    loop();
    media.set(data.settings.showMusic);
    checkReminders();
    setInterval(checkReminders, 10000);
    if (process.argv.includes('--dashboard') || (firstRun && !process.argv.includes('--startup'))) openDashboard();
  });
  win.on('blur', () => { held = false; });

  ipcMain.handle('init', () => ({ tasks: data.tasks, archive: data.archive, settings: data.settings, timer: data.timer, media: media.current, layout, expanded }));
  ipcMain.on('media', (_e, command) => media.command(command));
  ipcMain.on('save-tasks', (_e, tasks) => saveTasks(tasks));
  ipcMain.on('pin', (_e, v) => { data.settings.pinned = !!v; save(); });
  ipcMain.on('dock', (_e, edge) => EDGES.includes(edge) && dock(edge));
  ipcMain.on('busy', (_e, v) => { busy = !!v; });
  ipcMain.on('shape', (_e, r) => { shape = r; });
  ipcMain.on('timer', (_e, { action, minutes }) => timerAction(action, minutes));
  ipcMain.on('dashboard', () => { suppress = true; setExpanded(false); openDashboard(); });
  ipcMain.on('alert-close', () => { setAlert(null); suppress = true; });
  ipcMain.on('expand', () => { suppress = false; setExpanded(true); });
  ipcMain.on('close', () => { suppress = true; setExpanded(false); win.blur(); });
  ipcMain.on('drag-start', () => {
    if (drag) return;
    setExpanded(false);
    setPeek(false);
    const r = layout.pill;
    drag = { dx: Math.round(r.x + r.w / 2), dy: Math.round(r.y + r.h / 2) };
  });
  ipcMain.on('drag-end', () => {
    if (!drag) return;
    drag = null;
    const p = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(p);
    const wa = display.workArea;
    const dist = { left: p.x - wa.x, right: wa.x + wa.width - p.x, top: p.y - wa.y, bottom: wa.y + wa.height - p.y };
    const edge = EDGES.reduce((a, b) => (dist[b] < dist[a] ? b : a));
    const side = edge === 'left' || edge === 'right';
    Object.assign(data.settings, {
      edge, displayId: display.id,
      t: edge === 'top' ? 0.5 : clamp(side ? (p.y - wa.y) / wa.height : (p.x - wa.x) / wa.width, 0, 1),
    });
    save();
    suppress = true;
    applyLayout();
  });

  // The Control Center can only read tasks; it changes settings through these.
  const fromDash = (e) => dash && !dash.isDestroyed() && e.sender === dash.webContents;
  ipcMain.handle('dash-init', (e) => (fromDash(e) ? dashState() : null));
  ipcMain.on('dash-set', (e, patch) => fromDash(e) && changeSettings(patch));
  ipcMain.on('dash-action', (e, { action, value }) => fromDash(e) && dashAction(action, value));

  tray = new Tray(trayIcon());
  tray.setToolTip(NAME);
  tray.on('click', openPanel);
  buildTrayMenu();

  globalShortcut.register('Control+Alt+T', () => (expanded && win.isFocused() ? (suppress = true, setExpanded(false)) : openPanel()));
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => !drag && applyLayout());
  powerMonitor.on('resume', checkReminders);
});

app.on('will-quit', () => {
  if (saveTimer) save();
  media.set(false);
  globalShortcut.unregisterAll();
});
