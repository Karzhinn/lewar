const $ = (id) => document.getElementById(id);
let state = null, range = 30, filter = 'done', query = '', shown = 50, drawn = '';

const day = (d) => { d = new Date(d); d.setHours(0, 0, 0, 0); return d; };
const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const short = (d) => new Date(d).toLocaleDateString('en', { month: 'short', day: 'numeric' });
const stamp = (ts) => {
  const d = new Date(ts);
  const year = d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
  return d.toLocaleDateString('en', { month: 'short', day: 'numeric', ...year }) + ', ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
const duration = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const count = (list, test) => list.filter(test).length;
const span = (ms) => ms < 36e5 ? `${Math.max(1, Math.round(ms / 6e4))}m` : ms < 864e5 ? `${Math.round(ms / 36e5)}h` : `${Math.round(ms / 864e5)}d`;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ---------- the numbers everything is drawn from ---------- */

function summarise() {
  const { tasks, archive, focus, settings } = state;
  const grace = settings.lateGrace * 60000;
  const done = [...tasks.filter((t) => t.done && t.completedAt), ...archive.map((a) => ({ ...a, archived: true }))]
    .sort((a, b) => b.completedAt - a.completedAt);
  for (const t of done) t.late = t.due ? t.completedAt > t.due + grace : null;
  const open = tasks.filter((t) => !t.done);
  const today = day(Date.now());
  const week = addDays(today, -((today.getDay() - settings.weekStart + 7) % 7));
  const perDay = new Map();
  for (const t of done) perDay.set(+day(t.completedAt), (perDay.get(+day(t.completedAt)) || 0) + 1);
  const countOn = (d) => perDay.get(+d) || 0;

  // A streak is still alive if today has nothing yet but yesterday did.
  let streak = 0;
  for (let d = countOn(today) ? today : addDays(today, -1); countOn(d); d = addDays(d, -1)) streak++;
  let longest = 0, run = 0, previous = null;
  for (const key of [...perDay.keys()].sort((a, b) => a - b)) {
    run = previous !== null && +addDays(previous, 1) === key ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = key;
  }

  const timed = done.filter((t) => t.due);
  const focusSince = (from) => sum(focus.filter((f) => f.at >= from).map((f) => f.ms));
  return {
    done, open, today, week, perDay, countOn, streak, longest, timed,
    onTime: count(timed, (t) => !t.late),
    overdue: open.filter((t) => t.due && t.due + grace < Date.now()),
    doneToday: countOn(today),
    doneWeek: count(done, (t) => t.completedAt >= week),
    lastWeek: count(done, (t) => t.completedAt >= addDays(week, -7) && t.completedAt < week),
    focusToday: focusSince(today), focusWeek: focusSince(week), focusAll: focusSince(0),
  };
}

const byWeekday = (list) => {
  const order = Array.from({ length: 7 }, (_, i) => (state.settings.weekStart + i) % 7);
  return { order, values: order.map((d) => count(list, (t) => new Date(t.completedAt).getDay() === d)) };
};
const byHour = (list) => Array.from({ length: 24 }, (_, h) => count(list, (t) => new Date(t.completedAt).getHours() === h));
const lastDays = (n, today) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

/* ---------- overview ---------- */

function drawRings(s) {
  const { goalTasks, goalFocus } = state.settings;
  const rings = [
    { name: 'Tasks today', value: s.doneToday, goal: goalTasks, text: s.doneToday, of: `of ${goalTasks}`, color: '#e8688a' },
    { name: 'Focus today', value: s.focusToday / 60000, goal: goalFocus, text: duration(s.focusToday), of: `of ${duration(goalFocus * 60000)}`, color: '#8fd14f' },
    { name: 'This week', value: s.doneWeek, goal: goalTasks * 5, text: s.doneWeek, of: `of ${goalTasks * 5}`, color: '#4cc3e8' },
  ];
  $('rings').replaceChildren(...rings.flatMap((r, i) => {
    const circle = (cls, extra) => svg('circle', { class: cls, cx: 70, cy: 70, r: 62 - i * 16, pathLength: 100, style: `--ring:${r.color}`, ...extra });
    const share = Math.min(100, (r.value / r.goal) * 100);
    return [circle('track'), ...(share ? [circle('value', { 'stroke-dasharray': `${share} 200` })] : [])];
  }));
  $('ring-legend').replaceChildren(...rings.map((r) => el('div', { style: `--ring:${r.color}` },
    el('span', { text: r.name }), el('b', {}, String(r.text), el('small', { text: ' ' + r.of })))));
}

function insights(s) {
  if (s.done.length < 8) return [];
  const list = [];
  const { order, values } = byWeekday(s.done);
  const best = values.indexOf(Math.max(...values));
  list.push(`You finish the most on ${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][order[best]]}.`);
  const hours = byHour(s.done);
  const peak = hours.indexOf(Math.max(...hours));
  list.push(`Your busiest hour is ${String(peak).padStart(2, '0')}:00 to ${String((peak + 1) % 24).padStart(2, '0')}:00.`);
  const ages = s.done.filter((t) => t.createdAt).map((t) => t.completedAt - t.createdAt).sort((a, b) => a - b);
  if (ages.length) list.push(`A typical task is finished ${span(ages[Math.floor(ages.length / 2)])} after you add it.`);
  const diff = s.doneWeek - s.lastWeek;
  list.push(diff === 0 ? 'This week is level with last week so far.' : `${plural(Math.abs(diff), 'task')} ${diff > 0 ? 'ahead of' : 'behind'} last week's total.`);
  return list;
}

function drawBadges(s) {
  const hour = (t) => new Date(t.completedAt).getHours();
  const hours = s.focusAll / 36e5;
  const all = [
    ['First step', 'Finish a task', s.done.length, 1, '1'],
    ['Getting going', '10 tasks', s.done.length, 10, '10'],
    ['Half century', '50 tasks', s.done.length, 50, '50'],
    ['Century', '100 tasks', s.done.length, 100, '100'],
    ['Three in a row', '3 day streak', s.longest, 3, '3d'],
    ['Full week', '7 day streak', s.longest, 7, '7d'],
    ['Unstoppable', '30 day streak', s.longest, 30, '30d'],
    ['Deep breath', '1 hour focused', hours, 1, '1h'],
    ['In the zone', '10 hours focused', hours, 10, '10h'],
    ['Punctual', '20 on time', s.onTime, 20, '✓'],
    ['Early bird', '10 before 9:00', count(s.done, (t) => hour(t) >= 5 && hour(t) < 9), 10, 'AM'],
    ['Night owl', '10 after 22:00', count(s.done, (t) => hour(t) >= 22 || hour(t) < 5), 10, 'PM'],
  ];
  const colors = [['#4a9dff', '#2766d8'], ['#3fcf9f', '#128a68'], ['#ff9a5c', '#d85a1c'], ['#b9a6ff', '#7a64d8'], ['#f092ba', '#c4487f'], ['#f2b63d', '#b97908']];
  $('badge-count').textContent = `${count(all, ([, , have, need]) => have >= need)} of ${all.length}`;
  $('badges').replaceChildren(...all.map(([name, how, have, need, mark], i) => el('div', { class: 'badge' + (have >= need ? ' won' : ''), style: `--a:${colors[i % 6][0]};--b:${colors[i % 6][1]}` },
    el('i', { text: mark }), el('b', { text: name }), el('small', { text: how }),
    el('div', { class: 'meter' }, el('div', { style: `width:${Math.min(100, (have / need) * 100)}%` })))));
}

function drawOverview(s) {
  drawRings(s);
  $('s-total').textContent = s.done.length;
  const best = Math.max(0, ...s.perDay.values());
  $('s-total-note').textContent = best ? `Best day: ${best}` : 'Finish a task to start';
  $('s-week').textContent = s.doneWeek;
  $('s-week-note').textContent = `${s.lastWeek} last week`;
  $('s-streak').textContent = s.streak;
  $('s-streak-note').textContent = `Longest: ${s.longest}`;
  $('s-ontime').textContent = s.timed.length ? Math.round((s.onTime / s.timed.length) * 100) + '%' : '–';
  $('s-ontime-note').textContent = s.timed.length ? `${s.onTime} of ${s.timed.length} deadlines` : 'No deadlines yet';

  const days = lastDays(14, s.today);
  barChart($('c-recent'), days.map(s.countOn), { tips: days.map((d) => `${short(d)}: ${s.countOn(d)} completed`), labels: days.map((d) => d.getDate()) });

  const urgent = count(s.open, (t) => t.urgent || (t.remindAt && t.remindAt <= Date.now()));
  const scheduled = count(s.open, (t) => !t.urgent && t.remindAt > Date.now());
  donut($('c-open'), [
    { label: 'Urgent', value: urgent, color: 'var(--urgent)' },
    { label: 'Scheduled', value: scheduled, color: 'var(--blue)' },
    { label: 'Anytime', value: s.open.length - urgent - scheduled, color: 'var(--aqua)' },
  ], 'open');

  const lines = insights(s);
  $('insight-card').hidden = !lines.length;
  $('insights').replaceChildren(...lines.map((text) => el('li', { text })));
  drawBadges(s);
}

/* ---------- activity ---------- */

function drawActivity(s) {
  heatmap($('c-heat'), s.countOn, state.settings.weekStart, (d, n) => `${short(d)}: ${n} completed`);

  const first = s.done.length ? day(s.done.at(-1).completedAt) : s.today;
  const length = range || Math.max(7, Math.round((s.today - first) / 864e5) + 1);
  const days = lastDays(length, s.today);
  const list = s.done.filter((t) => t.completedAt >= days[0]);
  const values = days.map(s.countOn);
  $('bars-note').textContent = `${list.length} in this period, ${(list.length / length).toFixed(1)} a day`;
  barChart($('c-days'), values, {
    tips: days.map((d, i) => `${short(d)}: ${values[i]} completed`),
    labels: length <= 14 ? days.map((d) => WEEKDAYS[d.getDay()]) : [short(days[0]), short(days[Math.floor(length / 2)]), 'Today'],
  });
  $('rows').replaceChildren(...days.map((d, i) => [d, values[i]]).filter(([, n]) => n).reverse().map(([d, n]) => el('tr', {}, el('td', { text: short(d) }), el('td', { text: n }))));

  const week = byWeekday(list);
  barChart($('c-weekday'), week.values, { tips: week.order.map((d, i) => `${WEEKDAYS[d]}: ${week.values[i]} completed`), labels: week.order.map((d) => WEEKDAYS[d]), color: 'var(--aqua)' });
  const hours = byHour(list);
  barChart($('c-hour'), hours, { tips: hours.map((n, h) => `${String(h).padStart(2, '0')}:00, ${n} completed`), labels: ['00:00', '12:00', '23:00'], color: 'var(--violet)' });

  const part = (from, to) => sum(hours.slice(from, to));
  donut($('c-daypart'), [
    { label: 'Morning', value: part(5, 12), color: 'var(--yellow)' },
    { label: 'Afternoon', value: part(12, 17), color: 'var(--orange)' },
    { label: 'Evening', value: part(17, 22), color: 'var(--blue)' },
    { label: 'Night', value: part(22, 24) + part(0, 5), color: 'var(--aqua)' },
  ], 'completed');
  // Tasks deleted before this was recorded don't say whether they were urgent, so they are left out.
  const known = list.filter((t) => t.urgent !== undefined);
  donut($('c-urgency'), [
    { label: 'Urgent', value: count(known, (t) => t.urgent), color: 'var(--urgent)' },
    { label: 'Normal', value: count(known, (t) => !t.urgent), color: 'var(--blue)' },
  ], 'completed');
  donut($('c-deadline'), [
    { label: 'On time', value: count(list, (t) => t.late === false), color: 'var(--aqua)' },
    { label: 'Late', value: count(list, (t) => t.late === true), color: 'var(--urgent)' },
    { label: 'No deadline', value: count(list, (t) => t.late === null), color: '#636366' },
  ], 'completed');

  let running = s.done.length - list.length;
  const totals = values.map((v) => (running += v));
  areaChart($('c-total'), totals, { tips: days.map((d, i) => `${short(d)}: ${totals[i]} in total`), labels: [short(days[0]), 'Today'] });
}

/* ---------- history ---------- */

function drawHistory(s) {
  $('h-done').textContent = s.done.length;
  $('h-ontime').textContent = s.onTime;
  $('h-late').textContent = s.timed.length - s.onTime;
  $('h-overdue').textContent = s.overdue.length;

  const pending = s.open.filter((t) => t.due).sort((a, b) => a.due - b.due);
  const source = { done: s.done, ontime: s.done.filter((t) => t.late === false), late: s.done.filter((t) => t.late === true), pending }[filter];
  const matches = source.filter((t) => (t.title || '').toLowerCase().includes(query));
  $('h-rows').replaceChildren(...matches.slice(0, shown).map((t) => {
    let tag;
    if (!t.done && !t.archived) tag = s.overdue.includes(t) ? ['late', `Overdue ${span(Date.now() - t.due)}`] : ['', t.due > Date.now() ? `In ${span(t.due - Date.now())}` : 'Due now'];
    else if (t.late === null) tag = ['', 'No deadline'];
    else if (t.late) tag = ['late', `Late by ${span(t.completedAt - t.due)}`];
    else tag = ['ontime', t.completedAt < t.due ? `${span(t.due - t.completedAt)} early` : 'On time'];
    const action = el('td');
    if (t.archived) action.append(el('button', { class: 'forget', 'data-id': t.id, title: 'Remove from history', text: '×' }));
    return el('tr', {},
      el('td', { text: t.title || 'Deleted task' }),
      el('td', { text: t.completedAt && (t.done || t.archived) ? stamp(t.completedAt) : '–' }),
      el('td', { text: t.due ? stamp(t.due) : '–' }),
      el('td', {}, el('span', { class: 'tag ' + tag[0], text: tag[1] })),
      action);
  }));
  document.querySelector('.history').hidden = !matches.length;
  $('h-empty').hidden = !!matches.length;
  $('h-empty').textContent = query ? 'No task matches that.' : { done: 'Finished tasks will be listed here.', ontime: 'Nothing finished against a deadline yet.', late: 'Nothing has been late. Nice.', pending: 'No open deadlines. Set one with the bell when adding a task.' }[filter];
  $('more').hidden = matches.length <= shown;
}

/* ---------- focus ---------- */

function drawFocus(s) {
  const { focus, settings } = state;
  $('f-today').textContent = duration(s.focusToday);
  $('f-week').textContent = duration(s.focusWeek);
  $('f-all').textContent = duration(s.focusAll);
  $('f-avg').textContent = duration(focus.length ? s.focusAll / focus.length : 0);

  const days = lastDays(30, s.today);
  const minutes = days.map((d) => Math.round(sum(focus.filter((f) => f.at >= d && f.at < addDays(d, 1)).map((f) => f.ms)) / 60000));
  barChart($('c-focus'), minutes, { tips: days.map((d, i) => `${short(d)}: ${minutes[i]} min`), labels: [short(days[0]), short(days[15]), 'Today'], color: 'var(--orange)', unit: 'm' });

  donut($('c-sessions'), [
    { label: 'Ran to the end', value: count(focus, (f) => f.finished === true), color: 'var(--aqua)' },
    { label: 'Stopped early', value: count(focus, (f) => f.finished === false), color: 'var(--orange)' },
  ], 'sessions');
  const between = (lo, hi) => count(focus, (f) => f.ms / 60000 >= lo && f.ms / 60000 < hi);
  donut($('c-lengths'), [
    { label: 'Under 15 min', value: between(0, 15), color: 'var(--blue)' },
    { label: '15 to 30 min', value: between(15, 30), color: 'var(--orange)' },
    { label: '30 to 60 min', value: between(30, 60), color: 'var(--aqua)' },
    { label: 'An hour or more', value: between(60, Infinity), color: 'var(--yellow)' },
  ], 'sessions');
  $('timer-buttons').replaceChildren(...(state.timer && state.timer.state !== 'done'
    ? [el('button', { 'data-stop': '1', text: 'Stop timer' })]
    : settings.timerPresets.map((m) => el('button', { 'data-min': m, text: `${m}m` }))));
  tickTimer();
}

function tickTimer() {
  const t = state?.timer;
  const left = t?.state === 'running' ? Math.max(0, t.endsAt - Date.now()) : t?.remaining;
  const clock = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
  $('timer-state').textContent = t?.state === 'running' ? `Running, ${clock} left` : t?.state === 'paused' ? `Paused at ${clock}` : 'It shows on the notch while it runs.';
}
setInterval(tickTimer, 500);

/* ---------- appearance and widget settings ---------- */

const THEMES = [
  ['Midnight', { accent: '#0a84ff', urgent: '#de7b73', tint: '#000000' }],
  ['Graphite', { accent: '#8e8e93', urgent: '#d99a6c', tint: '#17171a' }],
  ['Ocean', { accent: '#4aa8d8', urgent: '#d99a6c', tint: '#0b1220' }],
  ['Plum', { accent: '#bf8cf0', urgent: '#d98a9d', tint: '#170f22' }],
  ['Forest', { accent: '#4cb782', urgent: '#cfa95e', tint: '#0c1a14' }],
  ['Ember', { accent: '#d9a05b', urgent: '#e5534b', tint: '#1f0f12' }],
];
const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;
const inkFor = (hex) => [1, 3, 5].reduce((total, i, n) => total + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0) > 165 ? '#000' : '#fff';
const format = (value, unit) => unit === '%' ? `${Math.round(value * 100)}%` : unit === 'ms' ? `${(value / 1000).toFixed(2)} s` : unit ? `${value} ${unit}` : `${value}`;

function drawControls() {
  const s = state.settings;
  const root = document.documentElement.style;
  root.setProperty('--accent', s.accent);
  root.setProperty('--urgent', s.urgent);
  root.setProperty('--on-accent', inkFor(s.accent));

  const notch = $('pv-notch');
  Object.assign(notch.style, { width: s.notchWidth + 'px', height: s.notchHeight + 'px', background: rgba(s.tint, s.restOpacity) });
  notch.firstElementChild.style.background = s.urgentDot ? s.urgent : 'transparent';
  Object.assign($('pv-panel').style, { background: s.tint, borderRadius: s.radius + 'px' });

  if (!$('themes').children.length) {
    $('themes').append(...THEMES.map(([name, look]) => el('button', { 'data-theme': name, style: `background:${look.tint}` }, el('i', { style: `background:linear-gradient(90deg,${look.accent} 65%,${look.urgent} 65%)` }), name)));
  }
  for (const [i, [, look]] of THEMES.entries()) $('themes').children[i].classList.toggle('on', Object.entries(look).every(([k, v]) => s[k] === v));

  for (const group of document.querySelectorAll('.swatches')) {
    const colors = group.id === 'tints' ? state.tints : group.dataset.colors.split(',');
    if (!group.children.length) group.append(...colors.map((c) => el('button', { style: `background:${c}`, 'data-color': c, title: c })));
    for (const b of group.children) b.classList.toggle('on', b.dataset.color === s[group.dataset.key]);
  }
  for (const input of document.querySelectorAll('input[type=color]')) if (input !== document.activeElement) input.value = s[input.dataset.key];
  for (const input of document.querySelectorAll('input[type=range]')) {
    if (input !== document.activeElement) input.value = s[input.id];
    input.nextElementSibling.textContent = format(s[input.id], input.dataset.unit);
  }
  for (const box of document.querySelectorAll('input.switch')) if (box.id !== 'startup') box.checked = s[box.id];
  for (const group of document.querySelectorAll('[data-choice]')) for (const b of group.children) b.classList.toggle('on', Number(b.dataset.value) === s[group.dataset.choice]);
  if ($('userName') !== document.activeElement) $('userName').value = s.userName;
  [...$('presets').children].forEach((input, i) => { if (input !== document.activeElement) input.value = s.timerPresets[i]; });

  $('startup').checked = state.startup;
  $('version').textContent = state.version;
  $('data-dir').textContent = state.dataDir;
  for (const b of $('dock').children) b.classList.toggle('on', b.dataset.edge === s.edge);
}

/* ---------- putting it together ---------- */

const PAGES = {
  overview: ['Overview', drawOverview], activity: ['Activity', drawActivity], history: ['History', drawHistory],
  focus: ['Focus', drawFocus], appearance: ['Appearance'], widget: ['Widget'], general: ['General'],
};
let page = 'overview';

// Charts are only rebuilt when something they show has changed, so dragging a slider stays smooth.
function draw(force) {
  const s = summarise();
  const { settings } = state;
  const signature = JSON.stringify([page, range, filter, query, shown, state.tasks, state.archive, state.focus, state.timer,
    settings.weekStart, settings.lateGrace, settings.goalTasks, settings.goalFocus, settings.timerPresets, +s.today]);
  if (force || signature !== drawn) {
    drawn = signature;
    PAGES[page][1]?.(s);
  }
  $('side-streak').textContent = s.streak ? `${s.streak}-day streak` : 'No streak yet';
  const hour = new Date().getHours();
  const hello = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  $('page-sub').textContent = page === 'overview' ? `${hello}${settings.userName ? ', ' + settings.userName : ''}. ${plural(s.open.length, 'task')} open.`
    : { activity: 'When and how much you get done.', history: 'What you finished, and whether it was on time.', focus: 'Time spent with the timer.', appearance: 'Changes show on the widget straight away.', widget: 'How the widget behaves.', general: 'The app itself.' }[page];
}

function render(next) {
  state = next;
  drawControls();
  draw();
}

$('nav').addEventListener('click', (e) => {
  const next = e.target.closest('[data-page]')?.dataset.page;
  if (!next) return;
  page = next;
  for (const b of $('nav').children) b.classList.toggle('on', b.dataset.page === page);
  for (const v of document.querySelectorAll('[data-view]')) v.hidden = v.dataset.view !== page;
  $('page-title').textContent = PAGES[page][0];
  $('range').hidden = page !== 'activity';
  $('main').scrollTop = 0;
  draw(true);
});
$('range').addEventListener('click', (e) => {
  if (!e.target.dataset.range) return;
  range = Number(e.target.dataset.range);
  for (const b of $('range').children) b.classList.toggle('on', b === e.target);
  draw();
});
$('filter').addEventListener('click', (e) => {
  if (!e.target.dataset.filter) return;
  filter = e.target.dataset.filter;
  shown = 50;
  for (const b of $('filter').children) b.classList.toggle('on', b === e.target);
  draw();
});
$('search').addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); shown = 50; draw(); });
$('more').addEventListener('click', () => { shown += 100; draw(); });
$('h-rows').addEventListener('click', (e) => { if (e.target.dataset.id) control.action('forget', e.target.dataset.id); });
$('timer-buttons').addEventListener('click', (e) => {
  if (e.target.dataset.min) control.action('timer', { action: 'start', minutes: Number(e.target.dataset.min) });
  else if (e.target.dataset.stop) control.action('timer', { action: 'cancel' });
});

document.addEventListener('click', (e) => {
  const swatch = e.target.closest('.swatches button');
  if (swatch) control.set({ [swatch.parentElement.dataset.key]: swatch.dataset.color });
  const theme = e.target.closest('#themes button');
  if (theme) control.set(THEMES.find(([name]) => name === theme.dataset.theme)[1]);
  const choice = e.target.closest('[data-choice] button');
  if (choice) control.set({ [choice.parentElement.dataset.choice]: Number(choice.dataset.value) });
  if (e.target.dataset.export) control.action('export', e.target.dataset.export);
});
document.addEventListener('input', (e) => {
  const input = e.target;
  if (input.type === 'range') control.set({ [input.id]: Number(input.value) });
  else if (input.type === 'color') control.set({ [input.dataset.key]: input.value });
  else if (input.id === 'userName') control.set({ userName: input.value });
});
document.addEventListener('change', (e) => {
  const input = e.target;
  if (input.id === 'startup') control.action('startup', input.checked);
  else if (input.classList.contains('switch')) control.set({ [input.id]: input.checked });
  else if (input.closest('#presets')) control.set({ timerPresets: [...$('presets').children].map((i) => Number(i.value) || 1) });
});
$('reset').addEventListener('click', () => control.action('reset-look'));
$('reset-behaviour').addEventListener('click', () => control.action('reset-behaviour'));
$('dock').addEventListener('click', (e) => e.target.dataset.edge && control.action('dock', e.target.dataset.edge));
$('open-data').addEventListener('click', () => control.action('open-data'));

control.onState(render);
control.init().then(render);
