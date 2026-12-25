// Small hand-written charts. Anything with data-tip gets the shared tooltip.
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'style') node.style.cssText = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
};
const svg = (tag, attrs = {}, ...children) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};

// values: numbers; tips: one string each; labels: one per column, or [first, middle, last]
function barChart(box, values, { tips, labels, color = 'var(--accent)', unit = '' }) {
  const max = Math.max(1, ...values);
  const plot = el('div', { class: 'plot' }, ...values.map((v, i) => {
    const col = el('div', { class: 'col', 'data-tip': tips[i] });
    if (v) col.append(el('i', { style: `height:${(v / max) * 100}%;--bar:${color}` }));
    return col;
  }));
  const axis = el('div', { class: labels.length === values.length ? 'axis' : 'axis ends' }, ...labels.map((t) => el('span', { text: t })));
  box.replaceChildren(el('div', { class: 'chart' }, el('div', { class: 'scale' }, el('span', { text: max + unit }), el('span', { text: '0' })), plot), axis);
}

// slices: {label, value, color}. Every slice is also listed with its number, so colour is never the only cue.
function donut(box, slices, caption) {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const ring = (attrs) => svg('circle', { cx: 60, cy: 60, r: 48, pathLength: 100, ...attrs });
  const chart = svg('svg', { viewBox: '0 0 120 120' });
  if (!total) chart.append(ring({ stroke: 'rgba(118,118,128,.25)' }));
  const many = slices.filter((s) => s.value).length > 1;
  let at = 0;
  for (const s of slices) {
    if (!s.value) continue;
    const share = (s.value / total) * 100;
    const length = Math.max(share - (many ? 1.4 : 0), 0.6);
    const arc = ring({ stroke: s.color, 'stroke-dasharray': `${length} ${100 - length}`, 'stroke-dashoffset': -at, transform: 'rotate(-90 60 60)', 'data-tip': `${s.label}: ${s.value}` });
    chart.append(arc);
    at += share;
  }
  const centre = svg('text', { x: 60, y: 63 });
  centre.textContent = total;
  const sub = svg('text', { x: 60, y: 77, class: 'sub' });
  sub.textContent = total ? caption : 'nothing yet';
  chart.append(centre, sub);
  const legend = el('ul', { class: 'legend' }, ...slices.map((s) => el('li', {},
    el('i', { style: `background:${s.color}` }), el('span', { text: s.label }), el('b', { text: s.value }),
    el('em', { text: total ? Math.round((s.value / total) * 100) + '%' : '–' }))));
  box.replaceChildren(el('div', { class: 'donut' }, chart, legend));
}

// A calendar of the last 26 weeks, darker to brighter as more gets done.
function heatmap(box, countOn, weekStart, tipFor) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - ((start.getDay() - weekStart + 7) % 7) - 25 * 7);
  const days = Array.from({ length: 26 * 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const max = Math.max(4, ...days.map(countOn));
  const grid = el('div', { class: 'heat' });
  days.forEach((d, i) => {
    if (i % 7 === 0) {
      const newMonth = i === 0 || d.getMonth() !== days[i - 7].getMonth();
      grid.append(el('span', { text: newMonth && i < 24 * 7 ? d.toLocaleDateString('en', { month: 'short' }) : '' }));
    }
    const n = countOn(d);
    grid.append(el('i', d > today ? { class: 'future' } : { class: n ? 'l' + Math.ceil((n / max) * 4) : '', 'data-tip': tipFor(d, n) }));
  });
  const key = el('div', { class: 'heat-key' }, 'Less', el('div', { class: 'heat' }, ...['', 'l1', 'l2', 'l3', 'l4'].map((c) => el('i', { class: c }))), 'More');
  box.replaceChildren(grid, key);
}

function areaChart(box, values, { tips, labels }) {
  const max = Math.max(1, ...values), w = 600, h = 140;
  const points = values.map((v, i) => [values.length === 1 ? w : (i / (values.length - 1)) * w, h - 3 - (v / max) * (h - 8)]);
  const line = 'M' + points.map((p) => p.join(' ')).join('L');
  const chart = svg('svg', { viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: 'none' },
    svg('path', { d: `${line}L${w} ${h}L${points[0][0]} ${h}Z`, fill: 'var(--accent)', opacity: 0.18 }),
    svg('path', { d: line, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }));
  const hover = el('div', { class: 'plot' }, ...values.map((_, i) => el('div', { class: 'col', 'data-tip': tips[i] })));
  box.replaceChildren(el('div', { class: 'area' }, chart, hover, el('span', { class: 'max', text: max })),
    el('div', { class: 'axis ends' }, ...labels.map((t) => el('span', { text: t }))));
}

{
  const tip = document.getElementById('tip');
  document.addEventListener('pointermove', (e) => {
    const target = e.target.closest?.('[data-tip]');
    tip.hidden = !target;
    if (!target) return;
    tip.textContent = target.dataset.tip;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.min(Math.max(e.clientX, half + 6), innerWidth - half - 6) + 'px';
    tip.style.top = e.clientY - 12 + 'px';
  });
  document.addEventListener('scroll', () => { tip.hidden = true; }, true);
}
