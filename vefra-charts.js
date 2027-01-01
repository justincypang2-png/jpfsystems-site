// Vefra's charts: plain SVG and HTML, no library (1 Jan 2027). Used by HQ and the pitch page; styles are in vefra.css.
// Rules every chart here keeps: it starts at zero, draws only numbers it was given, gives the exact value on hover, tap or arrow
// keys, has the same numbers as a table behind "Show the numbers", and redraws to fit its box. Words from the database go in as
// text, never as HTML.
window.VefraCharts = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const put = (e, a, kids) => { for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); e.append(...kids.filter(x => x != null)); return e; };
  const S = (tag, a = {}, ...kids) => put(document.createElementNS(NS, tag), a, kids);
  const H = (tag, a = {}, ...kids) => put(document.createElement(tag), a, kids);
  const num = n => Number(n).toLocaleString('en-GB');
  const short = n => n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? +(n / 1e3).toFixed(n < 1e5 && n % 1e3 ? 1 : 0) + 'K' : num(n);
  const DAY = 864e5, at = d => Date.parse(d + 'T12:00:00Z');
  const dm = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dfull = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

  // ---------- one tooltip for the whole page ----------
  let tipEl;
  function tip(x, y, big, ...lines) {
    if (!tipEl) { tipEl = H('div', { id: 'vtip', role: 'status' }); document.body.append(tipEl); }
    tipEl.replaceChildren(H('b', {}, big), ...lines.filter(Boolean).map(l => H('span', {}, l)));
    const r = tipEl.getBoundingClientRect(), W = innerWidth;
    tipEl.style.left = Math.max(8, Math.min(W - r.width - 8, x - r.width / 2)) + 'px';
    tipEl.style.top = (y - r.height - 14 < 8 ? y + 18 : y - r.height - 14) + 'px';
    tipEl.classList.add('on');
  }
  const untip = () => tipEl && tipEl.classList.remove('on');
  addEventListener('scroll', untip, { passive: true });

  // Draw now, and again whenever the box changes width
  function fit(host, draw) {
    let w = 0; const go = () => { const n = Math.round(host.clientWidth); if (!n || n === w) return; const first = !w; w = n; draw(n, first); };
    if (host._ro) host._ro.disconnect();
    host._ro = new ResizeObserver(go); host._ro.observe(host); go();
  }
  // Round steps for an axis that starts at zero (0, 50K, 100K…): of the tidy steps that give 3 to `want`+1 gaps, the one that
  // wastes least height. whole: counts of things never get half a step.
  function steps(max, want, whole = true) {
    if (!(max > 0)) return [0, 1];
    const p = 10 ** Math.floor(Math.log10(max)), pick = least => { let best = null;
      for (const m of [.1, .2, .25, .5, 1, 2, 2.5, 5]) { const step = +(m * p).toFixed(9), n = Math.ceil(max / step - 1e-9); if (n < least || n > want + 1 || (whole && step % 1)) continue;
        if (!best || n * step < best.top - 1e-9) best = { step, n, top: n * step }; }
      return best; };
    const b = pick(3) || pick(1) || { step: p, n: Math.ceil(max / p) };
    return Array.from({ length: b.n + 1 }, (_, k) => +(k * b.step).toFixed(6));
  }
  // The same numbers as a table
  function table(host, heads, rows) {
    const box = H('div', { tabindex: 0, role: 'region', 'aria-label': 'The numbers as a table' }, H('table', {}, H('thead', {}, H('tr', {}, ...heads.map(x => H('th', { scope: 'col' }, x)))), H('tbody', {}, ...rows.map(r => H('tr', {}, ...r.map(c => H('td', {}, String(c))))))));
    host.append(H('details', { class: 'nums' }, H('summary', {}, 'Show the numbers'), box));
  }
  const fresh = (host, cls) => { const open = host.querySelector('details.nums')?.open; host.replaceChildren(); const p = H('div', { class: 'plot' + (cls ? ' ' + cls : '') }); host.append(p); return [p, () => { const d = host.querySelector('details.nums'); if (d && open) d.open = true; }]; };

  // ---------- growth over time: one line over a light wash ----------
  // rows: [{ day: '2026-12-08', v: 73406 }, …] oldest first
  function area(host, { rows, unit, height = 280, numbers = true, animate = true, ticks = 4 }) {
    const [plot, reopen] = fresh(host);
    const P = rows.map(r => ({ t: at(r.day), v: r.v }));
    if (P.length < 2) { plot.append(H('p', { class: 'empty' }, 'The chart starts once there are two days to compare.')); return; }
    const first = P[0], last = P[P.length - 1];
    fit(plot, (W, isFirst) => {
      const wide = W >= 460, m = { t: 22, r: wide ? 74 : 14, b: 26, l: 46 }, iw = W - m.l - m.r, ih = height - m.t - m.b;
      const ys = steps(Math.max(...P.map(p => p.v)), ticks), top = ys[ys.length - 1];
      const x = t => m.l + (t - first.t) / (last.t - first.t) * iw, y = v => m.t + ih - v / top * ih;
      const svg = S('svg', { viewBox: `0 0 ${W} ${height}`, height, role: 'img', tabindex: 0,
        'aria-label': `${unit}, ${dm(first.t)} to ${dm(last.t)}: from ${num(first.v)} to ${num(last.v)}. Use the left and right arrow keys for each day.` });
      ys.forEach(v => svg.append(S('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }), S('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end' }, short(v))));
      // dates: weekly from the first day, and the last day if it has room
      const days = Math.round((last.t - first.t) / DAY), every = Math.max(1, Math.ceil(days / Math.max(2, Math.floor(iw / 92)))), step = every <= 7 && days > 9 ? 7 : every, marks = [];
      for (let t = first.t; t <= last.t; t += step * DAY) marks.push(t);
      if (x(last.t) - x(marks[marks.length - 1]) > 64) marks.push(last.t); else marks[marks.length - 1] = marks.length > 1 && x(last.t) - x(marks[marks.length - 1]) < 30 ? last.t : marks[marks.length - 1];
      marks.forEach((t, i) => svg.append(S('text', { x: x(t), y: height - 6, 'text-anchor': i === 0 ? 'start' : x(t) > W - m.r - 24 ? 'end' : 'middle' }, dm(t))));
      const d = P.map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1)).join('');
      const play = isFirst && animate;
      svg.append(S('path', { class: 'wash' + (play ? ' rise' : ''), style: '--o:.1', d: `${d}L${x(last.t)} ${y(0)}L${x(first.t)} ${y(0)}Z` }), S('path', { class: 'line' + (play ? ' draw' : ''), pathLength: 1, d }));
      const cross = S('line', { class: 'cross', y1: m.t, y2: m.t + ih, visibility: 'hidden' }), dot = S('circle', { class: 'dot' + (play ? ' rise' : ''), r: 5, cx: x(last.t), cy: y(last.v) });
      svg.append(cross, dot);
      // the first value sits on the side the line doesn't go: under a rising line, over a falling one
      svg.append(S('text', { class: 'val', x: x(first.t) + 6, y: y(first.v) + (last.v >= first.v ? 21 : -11) }, num(first.v)));
      svg.append(wide ? S('text', { class: 'val', x: x(last.t) + 11, y: y(last.v) + 5 }, num(last.v)) : S('text', { class: 'val', x: x(last.t), y: y(last.v) - 12, 'text-anchor': 'end' }, num(last.v)));
      let i = P.length - 1;
      const show = k => { i = Math.max(0, Math.min(P.length - 1, k)); const p = P[i], b = svg.getBoundingClientRect();
        cross.setAttribute('x1', x(p.t)); cross.setAttribute('x2', x(p.t)); cross.setAttribute('visibility', 'visible'); dot.setAttribute('cx', x(p.t)); dot.setAttribute('cy', y(p.v));
        const up = i ? p.v - P[i - 1].v : null;
        tip(b.left + x(p.t) * b.width / W, b.top + y(p.v) * b.height / height, `${num(p.v)}`, unit.toLowerCase(), dfull(p.t) + (up == null ? '' : up ? `, ${up > 0 ? '+' : '−'}${num(Math.abs(up))} that day` : ', no change that day')); };
      const hide = () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('cx', x(last.t)); dot.setAttribute('cy', y(last.v)); i = P.length - 1; untip(); };
      const near = e => { const b = svg.getBoundingClientRect(), t = first.t + ((e.clientX - b.left) * W / b.width - m.l) / iw * (last.t - first.t); let k = 0; P.forEach((p, j) => { if (Math.abs(p.t - t) < Math.abs(P[k].t - t)) k = j; }); show(k); };
      svg.addEventListener('pointermove', near); svg.addEventListener('pointerdown', near); svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide);
      svg.addEventListener('keydown', e => { const k = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: P.length - 1 }[e.key]; if (k != null) { e.preventDefault(); show(k); } });
      plot.replaceChildren(svg);
    });
    if (numbers) { table(host, ['Day', unit], [...P].reverse().map(p => [dm(p.t), num(p.v)])); reopen(); }
  }

  // A tile's small trend line: shape only, the tile itself carries the number
  function spark(host, values) {
    host.replaceChildren(); if (values.length < 2) return;
    const W = 120, h = 30, max = Math.max(...values) || 1, min = Math.min(...values), lo = Math.max(0, min - (max - min) * .15), x = i => 2 + i / (values.length - 1) * (W - 8), y = v => h - 4 - (v - lo) / ((max - lo) || 1) * (h - 9);
    host.classList.add('spark');
    host.append(S('svg', { viewBox: `0 0 ${W} ${h}`, width: W, height: h, 'aria-hidden': 'true' },
      S('path', { class: 'line', style: 'stroke-width:1.75', d: values.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('') }), S('circle', { class: 'dot', r: 3.5, style: 'stroke-width:1.5', cx: x(values.length - 1), cy: y(values[values.length - 1]) })));
  }

  // ---------- thin columns: one per half hour, or one per day ----------
  // rows: [{ label, v, hot, say: [lines] }], ref: { v, label }
  function columns(host, { rows, height = 170, fmt = num, axis = short, ref, main = false, ends, heads, numbers = true, aria }) {
    const [plot, reopen] = fresh(host);
    fit(plot, W => {
      const m = { t: 20, r: 4, b: 24, l: 40 }, iw = W - m.l - m.r, ih = height - m.t - m.b, ys = steps(Math.max(...rows.map(r => r.v), ref ? ref.v : 0), 3), top = ys[ys.length - 1];
      const bw = iw / rows.length, w = Math.max(2, Math.min(24, bw - 2)), y = v => m.t + ih - v / top * ih;
      const svg = S('svg', { viewBox: `0 0 ${W} ${height}`, height, role: 'group', 'aria-label': aria });
      ys.forEach(v => svg.append(S('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }), S('text', { x: m.l - 7, y: y(v) + 4, 'text-anchor': 'end' }, axis(v))));
      rows.forEach((r, i) => { const x = m.l + i * bw, g = S('g', { class: 'band', tabindex: r.v ? 0 : null, role: r.v ? 'img' : null, 'aria-label': r.v ? [fmt(r.v), ...(r.say || [r.label])].join(', ') : null }, S('rect', { x, y: m.t, width: bw, height: ih, fill: 'transparent' }));
        if (r.v) { const hh = Math.max(2, m.t + ih - y(r.v)), R = Math.min(4, w / 2, hh), cx = x + (bw - w) / 2, b = m.t + ih;
          g.append(S('path', { class: 'col' + (main ? ' main' : r.hot ? ' hot' : ''), d: `M${cx} ${b}V${b - hh + R}Q${cx} ${b - hh} ${cx + R} ${b - hh}H${cx + w - R}Q${cx + w} ${b - hh} ${cx + w} ${b - hh + R}V${b}Z` })); }
        const show = () => { const q = svg.getBoundingClientRect(); tip(q.left + (x + bw / 2) * q.width / W, q.top + y(r.v) * q.height / height, fmt(r.v), ...(r.say || [r.label])); };
        g.addEventListener('pointerenter', show); g.addEventListener('pointerdown', show); g.addEventListener('pointerleave', untip); g.addEventListener('focus', show); g.addEventListener('blur', untip); svg.append(g); });
      if (ref) svg.append(S('line', { class: 'ref', x1: m.l, x2: W - m.r, y1: y(ref.v), y2: y(ref.v) }));
      svg.append(S('text', { x: m.l, y: height - 5 }, ends[0]), S('text', { x: W - m.r, y: height - 5, 'text-anchor': 'end' }, ends[1]));
      plot.replaceChildren(svg);
    });
    if (numbers) { table(host, heads, [...rows].reverse().filter(r => r.v).map(r => r.cells || [r.label, fmt(r.v)])); reopen(); }
  }

  // ---------- the 24-hour board ----------
  // hours: { from: ISO, rows: [{ id, name, one, many, n: [24] }] }. zone: 'Europe/London' for the pitch page, left out in HQ (the viewer's own clock)
  function board(host, hours, { zone } = {}) {
    host.replaceChildren(); const t0 = Date.parse(hours.from), opt = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(zone ? { timeZone: zone } : {}) };
    const clock = i => new Date(t0 + i * 36e5).toLocaleTimeString('en-GB', opt), count = (r, n) => `${num(n)} ${n === 1 ? r.one : r.many}`;
    const grid = H('div', { class: 'board', tabindex: 0, role: 'group', 'aria-label': 'What each background job did in each of the last 24 hours. Use the arrow keys to read a cell.' }), cells = [];
    hours.rows.forEach((r, ri) => { const max = Math.max(...r.n), sum = r.n.reduce((a, b) => a + b, 0);
      cells.push(r.n.map(v => H('i', { class: !v ? null : v >= max * .67 ? 'd' : v >= max * .34 ? 'b' : 'a' })));
      grid.append(H('div', { class: 'bo' }, H('span', { class: 't' }, r.name), H('span', { class: 'c', 'aria-hidden': 'true' }, ...cells[ri]), H('span', { class: 'n' }, sum ? count(r, sum) : 'not in the last 24 h'))); });
    grid.append(H('div', { class: 'bo ax', 'aria-hidden': 'true' }, H('span', { class: 't' }), H('span', { class: 'c' }, ...[0, 3, 6, 9, 12, 15, 18, 21].map(i => H('span', {}, clock(i)))), H('span', { class: 'n', style: 'text-align:left' }, 'now')));
    let on = null;
    const show = (r, c, el) => { const b = el.getBoundingClientRect(), v = hours.rows[r].n[c]; tip(b.left + b.width / 2, b.top, v ? count(hours.rows[r], v) : 'Nothing this hour', hours.rows[r].name, `${clock(c)} to ${clock(c + 1)}`); };
    const where = e => { const el = e.target.closest('i'); if (!el) return null; const r = cells.findIndex(x => x.includes(el)); return r < 0 ? null : [r, cells[r].indexOf(el), el]; };
    const over = e => { const w = where(e); if (w) show(...w); else untip(); };
    grid.addEventListener('pointerover', over); grid.addEventListener('pointerdown', over); grid.addEventListener('pointerleave', untip);
    const mark = (r, c) => { if (on) cells[on[0]][on[1]].classList.remove('at'); on = r == null ? null : [r, c]; if (on) { cells[r][c].classList.add('at'); show(r, c, cells[r][c]); } else untip(); };
    grid.addEventListener('keydown', e => { const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]; if (!d) return; e.preventDefault(); const [r, c] = on || [0, 24]; mark(Math.max(0, Math.min(cells.length - 1, r + (on ? d[0] : 0))), Math.max(0, Math.min(23, c + (on ? d[1] : -1)))); });
    grid.addEventListener('blur', () => mark(null));
    host.append(grid);
  }

  // ---------- one whole split into parts ----------
  // parts: [{ name, n }], most important first
  function split(host, parts, what) {
    host.replaceChildren(); const sum = parts.reduce((a, p) => a + p.n, 0) || 1, pc = p => (100 * p.n / sum).toFixed(1);
    // Each block carries its own count (shares rounded to whole percents can add up to 101); the share is in the tip
    const bar = H('div', { class: 'split', role: 'img', 'aria-label': `${num(sum)} ${what}: ` + parts.map(p => `${p.name} ${num(p.n)} (${pc(p)}%)`).join(', ') }, ...parts.map((p, i) => p.n ? H('i', { class: 'p' + i, style: `flex:${p.n} 1 0` }, pc(p) >= 12 ? num(p.n) : '') : null));
    [...bar.children].forEach((el, i) => { const p = parts.filter(x => x.n)[i], show = () => { const b = el.getBoundingClientRect(); tip(b.left + b.width / 2, b.top, num(p.n), p.name, `${pc(p)}% of ${num(sum)} ${what}`); }; el.addEventListener('pointerenter', show); el.addEventListener('pointerdown', show); el.addEventListener('pointerleave', untip); });
    const cls = ['--accent', '--mid', '--low'];
    host.append(bar, H('p', { class: 'key' }, ...parts.map((p, i) => H('span', {}, H('i', { style: `background:var(${cls[i]})` }), pc(p) >= 12 ? p.name : `${p.name}: ${num(p.n)}`))));
  }

  return { area, spark, columns, board, split, num, short, dm, steps };
})();
