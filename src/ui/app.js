const $ = (id) => document.getElementById(id);
const shell = $('shell'), list = $('list'), input = $('title');

let tasks = [], layout = null, expanded = false, tab = 'open', pinned = false;
let draft = { urgent: false, remindAt: null };
let prefs = { weekStart: 1, snoozeMinutes: 10, radius: 30, userName: '', lateGrace: 15 };
let peek = false, alertIds = null, flash = null, timer = null, archive = [];

const save = () => { widget.send('save-tasks', tasks); render(); };
const isLate = (t) => !t.done && t.remindAt && t.remindAt <= Date.now();
const isUrgent = (t) => !t.done && (t.urgent || isLate(t));
const icon = (name) => `<svg><use href="#i-${name}"/></svg>`;

function startOfDay(d = new Date()) { d = new Date(d); d.setHours(0, 0, 0, 0); return d; }
const dayOfWeek = (d = new Date()) => (d.getDay() - prefs.weekStart + 7) % 7;
function startOfWeek() { const d = startOfDay(); d.setDate(d.getDate() - dayOfWeek()); return d; }

function formatWhen(ts) {
  const d = new Date(ts);
  const days = Math.round((startOfDay(d) - startOfDay()) / 864e5);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  if (days === -1) return `Yesterday ${time}`;
  return `${d.toLocaleDateString('en', { month: 'short', day: 'numeric' })}, ${time}`;
}

/* ---------- layout & expand/collapse ---------- */

// A w×h rect that grows out of the pill, staying anchored to the docked edge.
function anchored(w, h) {
  const { pill, panel, edge } = layout;
  const maxX = panel.x + panel.w;
  const clampTo = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  let x = pill.x + pill.w / 2 - w / 2, y = pill.y + pill.h / 2 - h / 2;
  if (edge === 'left') x = panel.x;
  if (edge === 'right') x = panel.x + panel.w - w;
  if (edge === 'top') y = panel.y;
  if (edge === 'bottom') y = panel.y + panel.h - h;
  if (edge === 'left' || edge === 'right') y = clampTo(y, panel.y, Math.max(panel.y, panel.y + panel.h - h));
  else x = clampTo(x, panel.x, Math.max(panel.x, maxX - w));
  return { x: Math.round(x), y: Math.round(y), w, h };
}

// On top the panel is only as tall as what is in it.
function panelHeight() {
  if (layout.edge !== 'top') return layout.panel.h;
  const rows = [...list.children].reduce((sum, li) => sum + li.offsetHeight, 0);
  const menuOpen = !$('dock-menu').hidden || !$('remind-menu').hidden;
  const wanted = list.offsetTop + Math.max(rows, 52) + 14;
  return Math.min(layout.panel.h, Math.max(wanted, menuOpen ? layout.panel.h : 0));
}

let lastRect = null, shapeTimer = null;
const union = (a, b) => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
// Tell main what is drawn, covering both ends while it morphs so clicks don't slip through.
// `hold` stays clickable too: hovering the island must include the edge the cursor came from.
function reportShape(r, hold) {
  const settled = hold ? union(r, hold) : r;
  widget.send('shape', union(lastRect || settled, settled));
  lastRect = settled;
  clearTimeout(shapeTimer);
  shapeTimer = setTimeout(() => widget.send('shape', settled), 560);
}

function place() {
  if (!layout) return;
  const b = layout.edge, side = b === 'left' || b === 'right';
  const mode = expanded ? 'expanded' : alertIds ? 'alerting' : flash ? 'flashing' : peek ? 'peek' : '';

  // The panel keeps its final size and is revealed by the growing shell.
  const p = $('panel').style;
  p.width = layout.panel.w - 2 + 'px';
  p.height = (b === 'top' ? panelHeight() : layout.panel.h) - 2 + 'px';
  p.left = b === 'right' ? 'auto' : b === 'left' ? '0' : '50%'; p.right = b === 'right' ? '0' : 'auto';
  p.marginLeft = side ? '0' : -(layout.panel.w / 2 - 1) + 'px';
  p.top = b === 'bottom' ? 'auto' : '0'; p.bottom = b === 'bottom' ? '0' : 'auto';

  let r = layout.pill;
  if (expanded) r = b === 'top' ? anchored(layout.panel.w, panelHeight()) : layout.panel;
  else if (mode === 'alerting') r = anchored(360, 108);
  else if (mode === 'flashing' && !side) r = anchored(150, 34);
  else if (mode === 'peek') r = side ? anchored(46, Math.max(media && prefs.showMusic ? 240 : 124, layout.pill.h)) : anchored(media && prefs.showMusic ? 400 : 360, 38);
  Object.assign(shell.style, {
    left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px',
    // at rest the corners touching the screen edge are square, so it reads as part of the edge
    borderRadius: mode === '' ? { top: '0 0 9px 9px', bottom: '12px 12px 0 0', left: '0 12px 12px 0', right: '12px 0 0 12px' }[b]
      : (expanded ? prefs.radius : mode === 'alerting' ? 28 : Math.min(r.w, r.h) / 2) + 'px',
  });
  reportShape(r, mode === 'peek' ? layout.pill : null);
  shell.classList.toggle('idle', mode === '');
  shell.classList.toggle('side', side);
  shell.classList.toggle('top', b === 'top');
  for (const m of ['expanded', 'alerting', 'flashing', 'peek']) shell.classList.toggle(m, mode === m);
  shell.classList.toggle('collapsed', !expanded && mode !== 'alerting');
  document.querySelectorAll('[data-edge]').forEach((el) => el.classList.toggle('on', el.dataset.edge === b));
}

function setLayout(l) {
  layout = l;
  lastRect = null;
  shell.classList.add('instant');
  place();
  shell.offsetWidth;
  requestAnimationFrame(() => shell.classList.remove('instant'));
}

function setExpanded(v) {
  expanded = v;
  if (!v) { closeMenus(); document.activeElement?.blur(); }
  else { peek = false; render(); }
  place();
}

function reportBusy() {
  const menuOpen = !$('dock-menu').hidden || !$('remind-menu').hidden;
  const timing = document.activeElement === $('timer-custom') && $('timer-custom').value !== '';
  const editing = document.activeElement?.isContentEditable;
  widget.send('busy', menuOpen || editing || timing || (document.activeElement === input && input.value.trim() !== ''));
  if (expanded) place();
}

function closeMenus() {
  $('dock-menu').hidden = $('remind-menu').hidden = true;
  reportBusy();
}

/* ---------- rendering ---------- */

function render() {
  const open = tasks.filter((t) => !t.done);
  const urgent = open.filter(isUrgent);
  const week = startOfWeek();
  const doneWeek = [...tasks.filter((t) => t.done), ...archive].filter((t) => t.completedAt >= week);

  $('s-open').textContent = open.length;
  $('s-urgent').textContent = urgent.length;
  $('s-week').textContent = doneWeek.length;
  $('pill-count').textContent = open.length;
  const next = open.slice().sort(byPriority)[0];
  const soon = open.filter((t) => t.remindAt > Date.now() && t.remindAt - Date.now() <= 36e5).sort((a, b) => a.remindAt - b.remindAt)[0];
  $('pill-title').textContent = flash || (peek && next ? next.title : `${open.length} ${open.length === 1 ? 'task' : 'tasks'}`);
  pillStatus = flash ? '' : urgent.length ? `${urgent.length} urgent`
    : soon ? `in ${Math.ceil((soon.remindAt - Date.now()) / 6e4)}m` : open.length ? 'on track' : 'all clear';
  shell.classList.toggle('soon', !urgent.length && !!soon);
  renderTimer();
  shell.classList.toggle('has-urgent', urgent.length > 0);
  const total = open.length + doneWeek.length;
  $('ring-fill').style.strokeDashoffset = total ? 100 - (doneWeek.length / total) * 100 : 100;

  const h = new Date().getHours();
  const hello = h < 5 ? 'Up late?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  $('greeting').textContent = prefs.userName && h >= 5 ? `${hello}, ${prefs.userName}` : hello;
  $('date').textContent = new Date().toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' });

  const counts = Array.from({ length: 7 }, (_, i) => {
    const from = new Date(week); from.setDate(from.getDate() + i);
    const to = new Date(from); to.setDate(to.getDate() + 1);
    return doneWeek.filter((t) => t.completedAt >= from && t.completedAt < to).length;
  });
  const max = Math.max(...counts, 1), today = dayOfWeek();
  $('week').innerHTML = counts.map((n, i) => `
    <div class="day${i === today ? ' today' : ''}" title="${n} done">
      <div class="bar"><i style="height:${(n / max) * 100}%"></i></div>${'SMTWTFS'[(prefs.weekStart + i) % 7]}
    </div>`).join('');

  let shown;
  if (tab === 'done') shown = tasks.filter((t) => t.done).sort((a, b) => b.completedAt - a.completedAt);
  else shown = (tab === 'urgent' ? urgent : open).slice().sort(byPriority);

  list.replaceChildren(...shown.map(taskEl));
  $('empty').textContent = shown.length ? '' : { open: 'Nothing to do. Enjoy it.', urgent: 'Nothing urgent.', done: 'Finished tasks land here.' }[tab];
  if (expanded) place();
}

function byPriority(a, b) {
  return isUrgent(b) - isUrgent(a) || (a.remindAt || Infinity) - (b.remindAt || Infinity) || b.createdAt - a.createdAt;
}

function taskEl(t) {
  const li = document.createElement('li');
  li.className = 'task' + (isUrgent(t) ? ' is-urgent' : '') + (t.done ? ' is-done' : '');
  li.dataset.id = t.id;
  li.innerHTML = `
    <button class="check" title="${t.done ? 'Mark as not done' : 'Complete'}">${icon('check')}</button>
    <div class="body"><div class="name" title="Double-click to edit"></div></div>
    <div class="tools">
      <button class="icon del" title="Delete">${icon('x')}</button>
      ${t.done ? '' : `<button class="icon flag" title="Toggle urgent">${icon('flag')}</button>`}
    </div>`;
  li.querySelector('.name').textContent = t.title;
  if (t.remindAt && !t.done) {
    const m = document.createElement('div');
    m.className = 'meta' + (isLate(t) ? ' late' : '');
    m.innerHTML = icon('bell') + formatWhen(t.remindAt);
    li.querySelector('.body').append(m);
  }
  if (t.done && t.completedAt) {
    const m = document.createElement('div');
    const late = t.due && t.completedAt > t.due + prefs.lateGrace * 6e4;
    m.className = 'meta' + (late ? ' late' : '');
    m.textContent = formatWhen(t.completedAt) + (t.due ? (late ? ' · late' : ' · on time') : '');
    li.querySelector('.body').append(m);
  }
  return li;
}

/* ---------- task actions ---------- */

$('add').addEventListener('submit', (e) => { e.preventDefault(); addTask(); });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTask(); } });

function addTask() {
  const title = input.value.trim();
  if (!title) return;
  const t = { id: crypto.randomUUID(), title, urgent: draft.urgent, remindAt: draft.remindAt, due: draft.remindAt, notified: false, done: false, createdAt: Date.now(), completedAt: null };
  tasks.push(t);
  input.value = '';
  setDraft({ urgent: false, remindAt: null });
  if (tab === 'done' || (tab === 'urgent' && !isUrgent(t))) setTab('open');
  save();
  list.querySelector(`[data-id="${t.id}"]`)?.classList.add('enter');
  reportBusy();
}

let deleted = null, toastTimer = null;

list.addEventListener('click', (e) => {
  const li = e.target.closest('.task');
  if (!li || li.classList.contains('leaving')) return;
  const t = tasks.find((x) => x.id === li.dataset.id);
  if (e.target.closest('.check')) {
    li.classList.add('checking', 'leaving');
    setTimeout(() => { t.done = !t.done; t.completedAt = t.done ? Date.now() : null; save(); }, 280);
  } else if (e.target.closest('.flag')) {
    t.urgent = !t.urgent;
    save();
  } else if (e.target.closest('.del')) {
    li.classList.add('leaving');
    setTimeout(() => {
      tasks = tasks.filter((x) => x.id !== t.id);
      deleted = t;
      save();
      $('toast').hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
    }, 220);
  }
});

$('undo').addEventListener('click', () => {
  if (deleted) tasks.push(deleted);
  deleted = null;
  $('toast').hidden = true;
  save();
});

list.addEventListener('dblclick', (e) => {
  const el = e.target.closest('.name');
  if (!el) return;
  const t = tasks.find((x) => x.id === el.closest('.task').dataset.id);
  el.contentEditable = 'plaintext-only';
  el.focus();
  getSelection().selectAllChildren(el);
  reportBusy();
  const finish = (commit) => {
    el.onblur = el.onkeydown = null;
    const v = el.textContent.trim();
    if (commit && v) t.title = v;
    el.blur();
    save();
    reportBusy();
  };
  el.onblur = () => finish(true);
  el.onkeydown = (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
    if (ev.key === 'Escape') { ev.stopPropagation(); finish(false); }
  };
});

/* ---------- add-bar options ---------- */

function setDraft(patch) {
  Object.assign(draft, patch);
  $('add-urgent').classList.toggle('on', draft.urgent);
  $('add-remind').classList.toggle('on', !!draft.remindAt);
  $('remind-hint').hidden = !draft.remindAt;
  if (draft.remindAt) $('remind-hint').textContent = 'Deadline: ' + formatWhen(draft.remindAt);
}

$('add-urgent').addEventListener('click', () => { setDraft({ urgent: !draft.urgent }); input.focus(); });
$('add-remind').addEventListener('click', () => {
  $('dock-menu').hidden = true;
  $('remind-menu').hidden = !$('remind-menu').hidden;
  reportBusy();
});
$('remind-menu').addEventListener('click', (e) => {
  const kind = e.target.closest('[data-remind]')?.dataset.remind;
  if (!kind) return;
  let at = null;
  const d = new Date();
  if (kind === 'hour') at = Date.now() + 36e5;
  if (kind === 'evening') { d.setHours(20, 0, 0, 0); if (d <= Date.now()) d.setDate(d.getDate() + 1); at = d.getTime(); }
  if (kind === 'tomorrow') { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); at = d.getTime(); }
  setDraft({ remindAt: at });
  closeMenus();
  input.focus();
});
$('remind-custom').addEventListener('change', (e) => {
  const at = new Date(e.target.value).getTime();
  if (at > Date.now()) setDraft({ remindAt: at });
});

/* ---------- tabs, header, keys ---------- */

function setTab(name) {
  tab = name;
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  render();
}
$('tabs').addEventListener('click', (e) => e.target.dataset.tab && setTab(e.target.dataset.tab));

function setPinned(v) {
  pinned = v;
  $('pin').classList.toggle('on', v);
  $('pin').title = v ? 'Unpin' : 'Keep open';
}
$('pin').addEventListener('click', () => { setPinned(!pinned); widget.send('pin', pinned); });
$('close').addEventListener('click', () => {
  if (pinned) { setPinned(false); widget.send('pin', false); }
  widget.send('close');
});
$('dock-btn').addEventListener('click', () => {
  $('remind-menu').hidden = true;
  $('dock-menu').hidden = !$('dock-menu').hidden;
  reportBusy();
});
$('dock-menu').addEventListener('click', (e) => {
  const edge = e.target.dataset.edge;
  if (!edge) return;
  closeMenus();
  widget.send('dock', edge);
});

document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.menu, #dock-btn, #add-remind')) closeMenus();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('dock-menu').hidden || !$('remind-menu').hidden) return closeMenus();
  widget.send('close');
});
for (const ev of ['focusin', 'focusout', 'input']) document.addEventListener(ev, () => setTimeout(reportBusy));

/* ---------- drag to any edge (pill, or the panel header) ---------- */

let press = null;
function onPress(e) {
  if (e.button !== 0 || e.target.closest('button, .menu')) return;
  press = { x: e.screenX, y: e.screenY, id: e.pointerId, dragging: false };
  shell.setPointerCapture(e.pointerId);
}
$('pill').addEventListener('pointerdown', onPress);
$('header').addEventListener('pointerdown', onPress);
shell.addEventListener('pointermove', (e) => {
  if (press && !press.dragging && Math.hypot(e.screenX - press.x, e.screenY - press.y) > 6) {
    press.dragging = true;
    widget.send('drag-start');
  }
});
function release(e) {
  if (!press) return;
  const { dragging } = press;
  press = null;
  if (dragging) widget.send('drag-end');
  else if (e.type === 'pointerup' && !expanded) widget.send('expand');
}
shell.addEventListener('pointerup', release);
shell.addEventListener('lostpointercapture', release);

/* ---------- reminder alert (the island grows to tell you) ---------- */

function setAlert(ids) {
  const forTimer = ids?.[0] === 'timer';
  alertIds = forTimer || (ids && tasks.some((t) => ids.includes(t.id) && !t.done)) ? ids : null;
  shell.classList.toggle('timer-alert', !!alertIds && forTimer);
  if (alertIds) {
    $('alert-glyph').setAttribute('href', forTimer ? '#i-timer' : '#i-bell');
    $('alert-snooze').textContent = forTimer ? '+5 min' : `Snooze ${prefs.snoozeMinutes} min`;
    if (prefs.chime) chime();
  }
  if (alertIds && forTimer) {
    $('alert-title').textContent = "Time's up";
    $('alert-kicker').textContent = timer ? `${Math.round(timer.duration / 6e4)} minute timer` : 'Timer';
  } else if (alertIds) {
    const due = tasks.filter((t) => alertIds.includes(t.id) && !t.done);
    $('alert-title').textContent = due[0].title;
    $('alert-kicker').textContent = due.length > 1 ? `Deadline · ${due.length - 1} more` : 'Deadline';
  }
  place();
}
const alerted = () => tasks.filter((t) => alertIds?.includes(t.id) && !t.done);

function closeAlert(message) {
  alertIds = null;
  flash = message || null;
  widget.send('alert-close');
  render();
  place();
  if (flash) setTimeout(() => { flash = null; render(); place(); }, 1400);
}
$('alert-done').addEventListener('click', () => {
  if (alertIds?.[0] === 'timer') { timerSend('cancel'); return closeAlert(); }
  const t = alerted()[0];
  if (t) { t.done = true; t.completedAt = Date.now(); save(); }
  closeAlert('✓ Done');
});
$('alert-snooze').addEventListener('click', () => {
  if (alertIds?.[0] === 'timer') { timerSend('add', 5); return closeAlert(); }
  alerted().forEach((t) => { t.due ??= t.remindAt; t.remindAt = Date.now() + prefs.snoozeMinutes * 6e4; t.notified = false; });
  save();
  closeAlert('Snoozed');
});
$('alert-dismiss').addEventListener('click', () => closeAlert());
$('alert').addEventListener('click', (e) => { if (!e.target.closest('button')) widget.send('expand'); });

/* ---------- timer ---------- */

let pillStatus = '';
const timerSend = (action, minutes) => widget.send('timer', { action, minutes });
const timeLeft = () => !timer ? 0 : timer.state === 'running' ? Math.max(0, timer.endsAt - Date.now()) : timer.remaining || 0;
function clock(ms) {
  const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

// Only touches the timer's own text, so it can tick without rebuilding the list.
function renderTimer() {
  const left = timeLeft(), done = timer?.state === 'done';
  $('timer').hidden = !prefs.showTimer && !timer;
  $('timer-set').hidden = !!timer;
  $('timer-run').hidden = !timer;
  shell.classList.toggle('timing', !!timer && !flash);
  $('pill-urgent').textContent = timer && !flash ? (done ? "Time's up" : clock(left)) : pillStatus;
  shell.classList.toggle('paused', timer?.state === 'paused');
  shell.classList.toggle('timer-done', done);
  if (!timer) return;
  shell.style.setProperty('--left', done ? 1 : left / timer.duration);
  $('timer-left').textContent = done ? "Time's up" : clock(left);
  $('timer-fill').style.width = (done ? 100 : (1 - left / timer.duration) * 100) + '%';
  $('timer').classList.toggle('paused', timer.state === 'paused');
  $('timer-toggle').hidden = done;
  $('timer-toggle').title = timer.state === 'paused' ? 'Resume' : 'Pause';
  $('timer-toggle-icon').setAttribute('href', timer.state === 'paused' ? '#i-play' : '#i-pause');
}
function setTimer(t) { timer = t; renderTimer(); if (expanded) place(); }
setInterval(() => { if (timer?.state === 'running') renderTimer(); }, 250);

$('timer-set').addEventListener('click', (e) => e.target.dataset.min && timerSend('start', Number(e.target.dataset.min)));
$('timer-custom').addEventListener('keydown', (e) => {
  const minutes = Number(e.target.value);
  if (e.key !== 'Enter' || !(minutes >= 1)) return;
  timerSend('start', minutes);
  e.target.value = '';
  e.target.blur();
});
$('timer-toggle').addEventListener('click', () => timerSend(timer.state === 'paused' ? 'resume' : 'pause'));
$('timer-add').addEventListener('click', () => timerSend('add', 1));
$('timer-cancel').addEventListener('click', () => timerSend('cancel'));
$('open-dash').addEventListener('click', () => widget.send('dashboard'));

/* ---------- now playing ---------- */

let media = null;
// Only touches its own card; the list is not rebuilt every second.
function renderMedia() {
  const show = !!media && prefs.showMusic;
  const changed = $('media').hidden === show;
  $('media').hidden = $('pill-media').hidden = !show;
  shell.classList.toggle('music', show);
  if (show) {
    $('media-title').textContent = media.title;
    $('media-artist').textContent = media.artist || '';
    for (const id of ['media-art', 'pill-art']) {
      const img = $(id);
      img.hidden = !media.art;
      if (media.art && img.getAttribute('src') !== media.art) img.src = media.art;
      if (!media.art) img.removeAttribute('src');
    }
    for (const id of ['media-toggle', 'pill-toggle']) $(id).querySelector('use').setAttribute('href', media.playing ? '#i-pause' : '#i-play');
    $('media-prev').disabled = $('pill-prev').disabled = !media.canPrev;
    $('media-next').disabled = $('pill-next').disabled = !media.canNext;
    $('media-progress').hidden = !media.length;
    $('media-progress').firstElementChild.style.width = media.length ? Math.min(100, (media.position / media.length) * 100) + '%' : '0';
  }
  if (changed && (expanded || peek)) place();
}
function setMedia(m) { media = m; renderMedia(); }
for (const [id, command] of [['media-prev', 'prev'], ['media-toggle', 'toggle'], ['media-next', 'next'], ['pill-prev', 'prev'], ['pill-toggle', 'toggle'], ['pill-next', 'next']]) {
  $(id).addEventListener('click', () => widget.send('media', command));
}

/* ---------- appearance, set from the Control Center ---------- */

// Black or white, whichever reads better on the chosen accent.
const inkFor = (hex) => [1, 3, 5].reduce((sum, i, n) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0) > 165 ? '#000' : '#fff';

// Two soft notes, made on the spot so there is no sound file to ship.
function chime() {
  const audio = new AudioContext();
  [[660, 0], [880, 0.14]].forEach(([frequency, at]) => {
    const tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, audio.currentTime + at);
    gain.gain.exponentialRampToValueAtTime(0.12, audio.currentTime + at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + 0.5);
    tone.connect(gain).connect(audio.destination);
    tone.start(audio.currentTime + at);
    tone.stop(audio.currentTime + at + 0.55);
  });
  setTimeout(() => audio.close(), 1200);
}

function applyLook(s) {
  prefs = s;
  const style = document.documentElement.style;
  style.setProperty('--on-accent', inkFor(s.accent));
  $('timer-set').querySelectorAll('[data-min]').forEach((b, i) => { b.dataset.min = b.textContent = s.timerPresets[i]; });
  document.querySelector('.stats').hidden = !s.showStats;
  $('week').hidden = !s.showWeek;
  $('timer').hidden = !s.showTimer && !timer;
  renderMedia();
  style.setProperty('--accent', s.accent);
  style.setProperty('--urgent', s.urgent);
  style.setProperty('--tint', s.tint);
  style.setProperty('--rest', s.restOpacity * 100 + '%');
  document.body.classList.toggle('no-dot', !s.urgentDot);
}

/* ---------- boot ---------- */

widget.on('peek', (v) => { peek = v; render(); place(); });
widget.on('alert', setAlert);
widget.on('timer', setTimer);
widget.on('media', setMedia);
widget.on('archive', (a) => { archive = a; render(); });
widget.on('settings', (s) => { applyLook(s); render(); place(); });

widget.on('layout', setLayout);
widget.on('expanded', setExpanded);
widget.on('tasks', (t) => { tasks = t; render(); });
widget.on('focus-input', () => setTimeout(() => input.focus(), 60));

widget.init().then((s) => {
  tasks = s.tasks;
  expanded = s.expanded;
  timer = s.timer;
  archive = s.archive;
  media = s.media;
  applyLook(s.settings);
  setPinned(s.settings.pinned);
  setLayout(s.layout);
  render();
});

// Keep "late" states, the greeting and the week fresh while running.
setInterval(() => { if (!document.activeElement?.isContentEditable) render(); }, 30000);
