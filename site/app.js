/* Kart KGV — histórico de corridas do grupo */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const SLOTS = 8;
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const PART = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'del', 'van', 'von']);

  const state = {
    index: null,
    race: null,          // corrida carregada (com derivados)
    sel: new Map(),      // kart -> slot de cor (0..7)
    outros: false,       // mostrar chips dos outros pilotos
    todos: { resultado: false, tomada: false },
  };

  // ---------- formatação ----------
  const fmt = (s) => {
    if (s == null || isNaN(s)) return '—';
    const m = Math.floor(s / 60), r = s - m * 60;
    return (m ? m + ':' + (r < 10 ? '0' : '') : '') + r.toFixed(3);
  };
  const titulo = (n) => String(n || '').trim().toLowerCase().split(/\s+/)
    .map((w, i) => (i > 0 && PART.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const nome = (p) => p.grupo || titulo(p.nome);
  const curto = (p) => {
    if (p.grupo) return p.grupo;
    const w = titulo(p.nome).split(' ').filter((x) => !PART.has(x));
    return w.length > 1 ? w[0] + ' ' + w[w.length - 1] : (w[0] || '');
  };
  const dataBR = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  const diaSemana = (iso) => DIAS[new Date(iso + 'T12:00:00').getDay()];
  const cor = (k) => state.sel.has(k) ? `var(--s${state.sel.get(k) + 1})` : 'var(--faint)';

  // ---------- sidebar ----------
  const sidebar = $('#sidebar'), backdrop = $('#backdrop'), menuBtn = $('#menu-btn');
  const isDesktop = () => window.matchMedia('(min-width: 900px)').matches;
  function openSidebar(open) {
    if (isDesktop()) return;
    sidebar.classList.toggle('open', open);
    backdrop.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    document.body.style.overflow = open ? 'hidden' : '';
  }
  menuBtn.addEventListener('click', () => openSidebar(true));
  $('#close-btn').addEventListener('click', () => openSidebar(false));
  backdrop.addEventListener('click', () => openSidebar(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') openSidebar(false); });

  function renderSidebar() {
    const nav = $('#race-list');
    nav.replaceChildren();
    let mes = null;
    for (const c of state.index.corridas) {
      const [y, m] = c.data.split('-');
      const key = y + '-' + m;
      if (key !== mes) {
        mes = key;
        const h = document.createElement('h3');
        h.textContent = `${MESES[+m - 1]} ${y}`;
        nav.appendChild(h);
      }
      const b = document.createElement('button');
      b.className = 'race-item';
      b.dataset.id = c.id;
      const d = document.createElement('div'); d.className = 'd';
      d.textContent = `${diaSemana(c.data)} ${dataBR(c.data).slice(0, 5)}` + (c.hora ? ` · ${c.hora}` : '');
      const s = document.createElement('div'); s.className = 's';
      const best = c.melhor_do_grupo;
      s.textContent = best ? `${best.apelido} ${best.pos}º · ${c.nossos.length} de nós` : `${c.pilotos} pilotos`;
      b.append(d, s);
      b.addEventListener('click', () => { location.hash = c.id; openSidebar(false); });
      nav.appendChild(b);
    }
  }
  function markActive(id) {
    document.querySelectorAll('.race-item').forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === id)));
  }

  // ---------- dados ----------
  async function loadIndex() {
    const r = await fetch('data/index.json', { cache: 'no-cache' });
    state.index = await r.json();
  }
  async function loadRace(id) {
    const r = await fetch(`data/races/${id}.json`, { cache: 'no-cache' });
    if (!r.ok) throw new Error('corrida não encontrada');
    return derive(await r.json());
  }
  function derive(race) {
    const grid = new Map((race.tomada || []).map((t) => [t.kart, t.pos]));
    for (const p of race.pilotos) {
      const melhor = p.melhor;
      const t = p.laps.map((l) => l.tempo).filter((x) => melhor == null || !(x < melhor - 0.0005));
      const med = d3.median(t);
      const limpas = t.filter((x) => x <= med * 1.10);
      p.validas = p.laps.filter((l) => melhor == null || !(l.tempo < melhor - 0.0005));
      p.mediana = med;
      p.desvio = limpas.length > 1 ? d3.deviation(limpas) : null;
      p.grid = grid.get(p.kart) ?? null;
      p.pos_v1 = p.laps.length ? p.laps[0].pos : null;
      p.volta_melhor = (p.laps.find((l) => melhor != null && Math.abs(l.tempo - melhor) < 0.0005) || {}).volta ?? null;
    }
    race.byKart = new Map(race.pilotos.map((p) => [p.kart, p]));
    race.N = d3.max(race.pilotos, (p) => p.laps.length) || 0;
    race.P = Math.max(race.pilotos.length, d3.max(race.tomada || [], (t) => t.pos) || 0);
    race.lider = race.pilotos.find((p) => p.final === 1) || race.pilotos[0];
    return race;
  }

  // ---------- seleção ----------
  function defaultSelection(race) {
    state.sel.clear();
    const grupo = state.index.grupo;
    race.pilotos.filter((p) => p.grupo).forEach((p) => state.sel.set(p.kart, grupo.indexOf(p.grupo) % SLOTS));
    if (!state.sel.size) race.pilotos.slice(0, 3).forEach((p, i) => state.sel.set(p.kart, i));
  }
  function toggle(k) {
    if (state.sel.has(k)) state.sel.delete(k);
    else {
      if (state.sel.size >= SLOTS) return;
      const used = new Set(state.sel.values());
      let s = state.index.grupo.length; // outros pilotos pegam cores depois das do grupo
      for (let i = 0; i < SLOTS; i++) { const c = (s + i) % SLOTS; if (!used.has(c)) { s = c; break; } }
      state.sel.set(k, s);
    }
    renderPilots(); renderCharts(); renderTables();
  }
  const selecionados = () => state.race.pilotos.filter((p) => state.sel.has(p.kart));

  // ---------- render ----------
  function renderHead(race) {
    const t = `${diaSemana(race.data)}, ${dataBR(race.data)}` + (race.hora ? ` · ${race.hora}` : '');
    $('#race-title').textContent = t;
    $('#race-sub').textContent = [titulo(race.descricao || 'Kart Rental'), race.bateria ? `Prova ${race.bateria}` : null, `${race.pilotos.length} pilotos`].filter(Boolean).join(' · ');
    $('#topbar-race').textContent = `${dataBR(race.data)}` + (race.hora ? ` · ${race.hora}` : '');
    document.title = `Kart KGV · ${dataBR(race.data)}`;
  }

  function tile(lbl, big, note) {
    const d = document.createElement('div'); d.className = 'tile';
    const a = document.createElement('div'); a.className = 'lbl'; a.textContent = lbl;
    const b = document.createElement('div'); b.className = 'big'; b.textContent = big;
    const c = document.createElement('div'); c.className = 'note'; c.textContent = note || '';
    d.append(a, b, c);
    return d;
  }
  function atras(p, lider) {
    if (p === lider) return 'venceu a prova';
    const dv = lider.laps.length - p.laps.length;
    if (dv > 0) return `${dv} volta${dv > 1 ? 's' : ''} atrás do líder`;
    return `+${(p.total - lider.total).toFixed(3)} s do vencedor`;
  }
  function renderTiles(race) {
    const el = $('#tiles'); el.replaceChildren();
    const nossos = race.pilotos.filter((p) => p.grupo);
    const melhor = nossos.slice().sort((a, b) => (a.final ?? 99) - (b.final ?? 99))[0];
    const mv = nossos.filter((p) => p.melhor != null).sort((a, b) => a.melhor - b.melhor)[0];
    const tq = (race.tomada || []).filter((t) => t.grupo).sort((a, b) => a.pos - b.pos)[0];
    const lider = race.lider;
    el.append(
      melhor ? tile('Melhor do grupo', `${melhor.grupo} · ${melhor.final}º`, atras(melhor, lider)) : tile('Melhor do grupo', '—', 'ninguém do grupo'),
      mv ? tile('Volta mais rápida (grupo)', fmt(mv.melhor), mv.grupo + (mv.volta_melhor ? ` · volta ${mv.volta_melhor}` : '')) : tile('Volta mais rápida (grupo)', '—'),
      tq ? tile('Melhor na tomada (grupo)', `${tq.grupo} · ${tq.pos}º`, fmt(tq.melhor)) : tile('Melhor na tomada (grupo)', '—'),
      tile('Vencedor da bateria', curto(lider), lider.melhor != null ? `melhor volta ${fmt(lider.melhor)}` : ''),
    );
  }

  function chip(p) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (p.grupo ? ' grp' : '');
    b.setAttribute('aria-pressed', String(state.sel.has(p.kart)));
    const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = cor(p.kart);
    const n = document.createElement('span'); n.textContent = curto(p);
    const pos = document.createElement('span'); pos.className = 'p'; pos.textContent = p.final != null ? p.final + 'º' : '';
    b.append(sw, n, pos);
    b.addEventListener('click', () => toggle(p.kart));
    return b;
  }
  function renderPilots() {
    const race = state.race;
    const g = race.pilotos.filter((p) => p.grupo);
    const o = race.pilotos.filter((p) => !p.grupo);
    $('#chips-grupo').replaceChildren(...g.map(chip));
    const outros = $('#chips-outros');
    // outros selecionados aparecem sempre, o resto só com "mostrar mais"
    const vis = state.outros ? o : o.filter((p) => state.sel.has(p.kart));
    outros.replaceChildren(...vis.map(chip));
    outros.hidden = !vis.length;
    const btn = $('#mais-btn');
    btn.textContent = state.outros ? 'Mostrar menos pilotos' : `Mostrar mais pilotos (${o.length})`;
    btn.setAttribute('aria-expanded', String(state.outros));
  }
  $('#mais-btn').addEventListener('click', () => { state.outros = !state.outros; renderPilots(); });

  // ---------- tooltip ----------
  function tipFor(el) {
    let t = el.querySelector(':scope > .tip');
    if (!t) { t = document.createElement('div'); t.className = 'tip'; t.hidden = true; el.appendChild(t); }
    return t;
  }
  function showTip(el, t, title, rows, x, y) {
    t.replaceChildren();
    const h = document.createElement('div'); h.className = 't'; h.textContent = title; t.appendChild(h);
    for (const r of rows) {
      const d = document.createElement('div'); d.className = 'r';
      const s = document.createElement('span'); s.className = 'sw'; s.style.background = r.c;
      const x2 = document.createElement('span'); x2.textContent = r.text;
      d.append(s, x2); t.appendChild(d);
    }
    t.hidden = false;
    const w = t.offsetWidth, W = el.clientWidth;
    let left = x + 14; if (left + w > W) left = Math.max(0, x - w - 14);
    t.style.left = left + 'px';
    t.style.top = Math.max(0, y - t.offsetHeight - 12) + 'px';
  }
  function empty(el, msg) {
    el.replaceChildren();
    const d = document.createElement('div'); d.className = 'empty'; d.textContent = msg; el.appendChild(d);
  }
  function legend(el, items) {
    const d = document.createElement('div'); d.className = 'legend';
    for (const it of items) {
      const s = document.createElement('span');
      const i = document.createElement('i'); if (it.cls) i.className = it.cls; if (it.c) i.style.background = it.c;
      s.append(i, document.createTextNode(it.text));
      d.appendChild(s);
    }
    el.appendChild(d);
  }

  // ---------- gráfico: posição volta a volta ----------
  function drawBump() {
    const el = $('#ch-bump'), race = state.race, ps = selecionados();
    if (!ps.length) return empty(el, 'Escolha pilotos acima.');
    const temGrid = ps.some((p) => p.grid != null);
    const v0 = temGrid ? 0 : 1, N = race.N, P = race.P;
    const W = el.clientWidth, narrow = W < 520;
    const H = Math.max(300, Math.min(520, P * (narrow ? 15 : 20)));
    const labW = narrow ? 0 : 90;
    const m = { t: 10, r: 10 + labW, b: 26, l: 30 };
    const x = d3.scaleLinear().domain([v0, N]).range([m.l + (temGrid ? 10 : 0), W - m.r]);
    const y = d3.scaleLinear().domain([1, P]).range([m.t, H - m.b]);
    el.replaceChildren();
    if (temGrid) legend(el, [{ cls: 'ring', text: 'Grid (tomada)' }, { cls: 'dot', c: 'var(--muted)', text: 'fim de cada volta' }]);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
      .attr('role', 'img').attr('aria-label', 'Posição de largada e ao fim de cada volta');
    svg.append('g').attr('class', 'grid').selectAll('line').data(d3.range(v0, N + 1)).join('line')
      .attr('x1', x).attr('x2', x).attr('y1', m.t).attr('y2', H - m.b).attr('stroke-dasharray', (d) => d === 0 ? '3 3' : null);
    const step = Math.max(1, Math.ceil((N + 1) / Math.max(1, Math.floor((W - 60) / 34))));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).tickValues(d3.range(v0, N + 1).filter((v) => v === 0 || (v % step === 0 && N - v >= step / 2) || v === N)).tickFormat((v) => v === 0 ? 'Grid' : 'V' + v).tickSizeOuter(0));
    const yt = d3.range(1, P + 1).filter((p) => p === 1 || p === P || p % 5 === 0);
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`)
      .call(d3.axisLeft(y).tickValues(yt).tickFormat((d) => d + 'º').tickSizeOuter(0));
    const line = d3.line().curve(d3.curveBumpX).x((d) => x(d.volta)).y((d) => y(d.pos));
    const serie = (p) => (p.grid != null ? [{ volta: 0, pos: p.grid, grid: true }] : []).concat(p.laps);
    const g = svg.append('g');
    for (const p of ps) {
      const pts = serie(p), c = cor(p.kart);
      g.append('path').attr('d', line(pts)).attr('fill', 'none').style('stroke', c).attr('stroke-width', 2.5).attr('stroke-linejoin', 'round');
      g.selectAll(null).data(pts).join('circle').attr('cx', (d) => x(d.volta)).attr('cy', (d) => y(d.pos))
        .attr('r', (d) => d.grid ? 4.5 : 3.5)
        .style('fill', (d) => d.grid ? 'var(--panel)' : c).style('stroke', (d) => d.grid ? c : 'var(--panel)').attr('stroke-width', (d) => d.grid ? 2 : 1.5);
      const L = pts[pts.length - 1];
      if (labW) g.append('text').attr('class', 'lab').attr('x', x(L.volta) + 8).attr('y', y(L.pos)).attr('dy', '0.35em').text(curto(p));
    }
    if (!labW) {
      // no celular, a legenda dos pilotos fica embaixo
      const lg = document.createElement('div'); el.appendChild(lg);
      legend(lg, ps.map((p) => ({ cls: 'dot', c: cor(p.kart), text: `${curto(p)} ${p.final ?? '—'}º` })));
      lg.firstChild.style.margin = '8px 0 0';
    }
    hover(el, svg, W, m, H, (px) => Math.max(v0, Math.min(N, Math.round(x.invert(px)))), x, (v) => {
      const rows = ps.map((p) => ({ p, l: serie(p).find((d) => d.volta === v) })).filter((r) => r.l)
        .sort((a, b) => a.l.pos - b.l.pos)
        .map(({ p, l }) => ({ c: cor(p.kart), text: `${l.pos}º  ${curto(p)}` + (l.grid ? '' : `  ${fmt(l.tempo)}`) }));
      return { title: v === 0 ? 'Grid (tomada)' : `Volta ${v}`, rows };
    });
  }

  // camada de toque/mouse: linha vertical + tooltip na volta mais próxima
  function hover(el, svg, W, m, H, toV, x, content) {
    const t = tipFor(el);
    const vl = svg.append('line').style('stroke', 'var(--axis)').attr('y1', m.t).attr('y2', H - m.b).attr('visibility', 'hidden');
    const move = (ev) => {
      const [px, py] = d3.pointer(ev, svg.node());
      const s = el.clientWidth / W;
      const v = toV(px / s);
      vl.attr('x1', x(v)).attr('x2', x(v)).attr('visibility', 'visible');
      const { title, rows } = content(v);
      const svgTop = svg.node().getBoundingClientRect().top - el.getBoundingClientRect().top;
      showTip(el, t, title, rows, x(v) * s, py * s + svgTop);
    };
    const hide = () => { vl.attr('visibility', 'hidden'); t.hidden = true; };
    svg.append('rect').attr('x', m.l).attr('y', 0).attr('width', W - m.l - m.r).attr('height', H - m.b).attr('fill', 'transparent')
      .on('pointermove', move).on('pointerdown', move).on('pointerleave', hide);
  }

  // ---------- gráfico: tempo de cada volta ----------
  function drawTempos() {
    const el = $('#ch-tempos'), race = state.race, ps = selecionados();
    if (!ps.length) return empty(el, 'Escolha pilotos acima.');
    const CAP = 110;
    const all = ps.flatMap((p) => p.validas.map((l) => l.tempo));
    const lo = d3.min(all), hi = Math.min(d3.max(all), CAP);
    const pad = (hi - lo) * 0.08 || 1;
    const W = el.clientWidth, H = W < 520 ? 230 : 270;
    const m = { t: 10, r: 12, b: 26, l: 46 };
    const N = race.N;
    const x = d3.scaleLinear().domain([1, N]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([lo - pad, hi + pad]).range([H - m.b, m.t]);
    const yy = (v) => y(Math.min(v, y.domain()[1]));
    el.replaceChildren();
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
      .attr('role', 'img').attr('aria-label', 'Tempo de cada volta dos pilotos escolhidos');
    svg.append('g').attr('class', 'grid').selectAll('line').data(y.ticks(5)).join('line')
      .attr('x1', m.l).attr('x2', W - m.r).attr('y1', y).attr('y2', y);
    const step = Math.max(1, Math.ceil((N + 1) / Math.max(1, Math.floor((W - 60) / 34))));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).tickValues(d3.range(1, N + 1).filter((v) => v === 1 || (v % step === 0 && v > step / 2 + 1 && N - v >= step / 2) || v === N)).tickFormat((v) => 'V' + v).tickSizeOuter(0));
    svg.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat((v) => fmt(v).replace(/\.\d+$/, '')).tickSizeOuter(0));
    const line = d3.line().curve(d3.curveMonotoneX).x((d) => x(d.volta)).y((d) => yy(d.tempo));
    for (const p of ps) {
      const c = cor(p.kart);
      svg.append('path').attr('d', line(p.validas)).attr('fill', 'none').style('stroke', c).attr('stroke-width', 2);
      svg.selectAll(null).data(p.validas).join('path')
        .attr('transform', (d) => `translate(${x(d.volta)},${yy(d.tempo)})`)
        .attr('d', (d) => d.tempo > CAP ? d3.symbol(d3.symbolTriangle, 60)() : d3.symbol(d3.symbolCircle, 34)())
        .style('fill', c).style('stroke', 'var(--panel)').attr('stroke-width', 1.2);
    }
    hover(el, svg, W, m, H, (px) => Math.max(1, Math.min(N, Math.round(x.invert(px)))), x, (v) => ({
      title: `Volta ${v}`,
      rows: ps.map((p) => ({ p, l: p.validas.find((l) => l.volta === v) })).filter((r) => r.l)
        .sort((a, b) => a.l.tempo - b.l.tempo)
        .map(({ p, l }) => ({ c: cor(p.kart), text: `${curto(p)}  ${fmt(l.tempo)}` })),
    }));
  }

  // ---------- gráfico: melhor volta ----------
  function drawMelhor() {
    const el = $('#ch-melhor');
    const ps = selecionados().filter((p) => p.melhor != null).sort((a, b) => a.melhor - b.melhor);
    if (!ps.length) return empty(el, 'Escolha pilotos acima.');
    const top = ps[0].melhor;
    const W = el.clientWidth, rowH = 34;
    const nameW = Math.min(110, Math.max(64, d3.max(ps, (p) => curto(p).length) * 7.5));
    const valW = W < 420 ? 112 : 150;
    const m = { t: 2, r: valW, b: 2, l: nameW };
    const H = m.t + m.b + ps.length * rowH;
    const x = d3.scaleLinear().domain([0, d3.max(ps, (p) => p.melhor)]).range([m.l, W - m.r]);
    const yb = d3.scaleBand().domain(ps.map((p) => p.kart)).range([m.t, H - m.b]).padding(0.3);
    el.replaceChildren();
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
      .attr('role', 'img').attr('aria-label', 'Melhor volta de cada piloto escolhido');
    const bh = yb.bandwidth();
    const g = svg.selectAll('g').data(ps).join('g').attr('transform', (p) => `translate(0,${yb(p.kart)})`);
    g.append('text').attr('class', 'lab').attr('x', m.l - 8).attr('y', bh / 2).attr('dy', '0.35em').attr('text-anchor', 'end')
      .style('font-weight', (p) => p.grupo ? 600 : 400).text(curto);
    g.append('rect').attr('x', m.l).attr('height', bh).attr('rx', 4).attr('width', (p) => Math.max(0, x(p.melhor) - m.l)).style('fill', (p) => cor(p.kart));
    const lab = g.append('text').attr('class', 'lab num').attr('x', (p) => x(p.melhor) + 8).attr('y', bh / 2).attr('dy', '0.35em');
    lab.append('tspan').text((p) => fmt(p.melhor));
    lab.append('tspan').attr('class', 'm').style('fill', 'var(--muted)').text((p, i) => i === 0 ? '  mais rápido' : `  +${(p.melhor - top).toFixed(3)}`);
  }

  // ---------- gráfico: ritmo ----------
  function drawRitmo() {
    const el = $('#ch-ritmo');
    const ps = selecionados().filter((p) => p.melhor != null && p.mediana != null).sort((a, b) => (a.final ?? 99) - (b.final ?? 99));
    if (!ps.length) return empty(el, 'Escolha pilotos acima.');
    const W = el.clientWidth, rowH = 34;
    const nameW = Math.min(110, Math.max(64, d3.max(ps, (p) => curto(p).length) * 7.5));
    const m = { t: 2, r: 14, b: 24, l: nameW };
    const H = m.t + m.b + ps.length * rowH;
    const x = d3.scaleLinear().domain([d3.min(ps, (p) => p.melhor) - 0.5, d3.max(ps, (p) => p.mediana) + 0.5]).range([m.l, W - m.r]).nice();
    const yb = d3.scaleBand().domain(ps.map((p) => p.kart)).range([m.t, H - m.b]).padding(0.3);
    el.replaceChildren();
    legend(el, [{ cls: 'dot', c: 'var(--muted)', text: 'melhor volta' }, { cls: 'ring', text: 'volta típica (mediana)' }]);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('height', H)
      .attr('role', 'img').attr('aria-label', 'Melhor volta e volta típica de cada piloto escolhido');
    svg.append('g').attr('class', 'grid').selectAll('line').data(x.ticks(W < 420 ? 3 : 5)).join('line')
      .attr('x1', x).attr('x2', x).attr('y1', m.t).attr('y2', H - m.b);
    svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${H - m.b})`)
      .call(d3.axisBottom(x).ticks(W < 420 ? 3 : 5).tickFormat((v) => fmt(v).replace(/0+$/, '').replace(/\.$/, '')).tickSizeOuter(0));
    const bh = yb.bandwidth();
    const g = svg.append('g').selectAll('g').data(ps).join('g').attr('transform', (p) => `translate(0,${yb(p.kart) + bh / 2})`);
    g.append('text').attr('class', 'lab').attr('x', m.l - 8).attr('dy', '0.35em').attr('text-anchor', 'end')
      .style('font-weight', (p) => p.grupo ? 600 : 400).text(curto);
    g.append('line').attr('x1', (p) => x(p.melhor)).attr('x2', (p) => x(p.mediana)).style('stroke', (p) => cor(p.kart)).attr('stroke-width', 2.5);
    g.append('circle').attr('cx', (p) => x(p.melhor)).attr('r', 5).style('fill', (p) => cor(p.kart)).style('stroke', 'var(--panel)').attr('stroke-width', 1.5);
    g.append('circle').attr('cx', (p) => x(p.mediana)).attr('r', 5).style('fill', 'var(--panel)').style('stroke', (p) => cor(p.kart)).attr('stroke-width', 2);
    const t = tipFor(el);
    g.append('rect').attr('x', 0).attr('y', -rowH / 2).attr('width', W).attr('height', rowH).attr('fill', 'transparent')
      .on('pointermove pointerdown', (ev, p) => {
        const [px, py] = d3.pointer(ev, el);
        showTip(el, t, nome(p), [
          { c: cor(p.kart), text: `Melhor volta ${fmt(p.melhor)}` },
          { c: cor(p.kart), text: `Volta típica ${fmt(p.mediana)}` },
          { c: cor(p.kart), text: `Constância σ ${p.desvio == null ? '—' : p.desvio.toFixed(2) + ' s'}` },
        ], px, py);
      })
      .on('pointerleave', () => { t.hidden = true; });
  }

  function renderCharts() {
    if (!window.d3 || !state.race) return;
    drawBump(); drawTempos(); drawMelhor(); drawRitmo();
  }

  // ---------- tabelas ----------
  function table(el, cols, rows) {
    const thead = document.createElement('thead'), tr = document.createElement('tr');
    for (const c of cols) { const th = document.createElement('th'); th.textContent = c.h; th.className = [c.l ? 'l' : '', c.opt ? 'opt' : ''].join(' ').trim(); tr.appendChild(th); }
    thead.appendChild(tr);
    const tbody = document.createElement('tbody');
    for (const r of rows) {
      const row = document.createElement('tr');
      row.className = r.p.grupo ? 'grp' : (state.sel.has(r.p.kart) ? '' : 'other');
      cols.forEach((c, i) => {
        const td = document.createElement('td');
        td.className = [c.l ? 'l' : '', c.opt ? 'opt' : ''].join(' ').trim();
        const v = c.v(r);
        if (i === c.nomeIdx || c.nome) {
          td.classList.add('nome');
          const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = state.sel.has(r.p.kart) ? cor(r.p.kart) : 'transparent';
          td.append(sw, document.createTextNode(v));
        } else td.textContent = v;
        if (c.cls) { const k = c.cls(r); if (k) td.classList.add(k); }
        row.appendChild(td);
      });
      tbody.appendChild(row);
    }
    el.replaceChildren(thead, tbody);
  }
  const delta = (d) => d == null ? '—' : d > 0 ? '▲ ' + d : d < 0 ? '▼ ' + -d : '=';
  const deltaCls = (d) => d > 0 ? 'up' : d < 0 ? 'down' : '';
  function renderTables() {
    const race = state.race, lider = race.lider;
    const show = (p, key) => state.todos[key] || p.grupo || state.sel.has(p.kart);
    const res = race.pilotos.filter((p) => show(p, 'resultado')).sort((a, b) => (a.final ?? 99) - (b.final ?? 99)).map((p) => ({ p }));
    table($('#tb-resultado'), [
      { h: 'Pos', v: (r) => r.p.final != null ? r.p.final + 'º' : '—' },
      { h: 'Piloto', l: true, nome: true, v: (r) => curto(r.p) },
      { h: 'Grid', opt: true, v: (r) => r.p.grid != null ? r.p.grid + 'º' : '—' },
      { h: '+/−', v: (r) => delta(r.p.grid != null && r.p.final != null ? r.p.grid - r.p.final : null), cls: (r) => deltaCls(r.p.grid != null ? r.p.grid - r.p.final : 0) },
      { h: 'Dif.', v: (r) => r.p === lider ? fmt(r.p.total) : (lider.laps.length > r.p.laps.length ? `−${lider.laps.length - r.p.laps.length}v` : '+' + (r.p.total - lider.total).toFixed(3)) },
      { h: 'Melhor', v: (r) => fmt(r.p.melhor) },
      { h: 'Típica', opt: true, v: (r) => fmt(r.p.mediana) },
      { h: 'Kart', opt: true, v: (r) => r.p.kart },
    ], res);
    const tq = (race.tomada || []).filter((t) => state.todos.tomada || t.grupo || state.sel.has(t.kart)).map((t) => ({ p: t, t }));
    table($('#tb-tomada'), [
      { h: 'Grid', v: (r) => r.t.pos + 'º' },
      { h: 'Piloto', l: true, nome: true, v: (r) => curto(r.t) },
      { h: 'Melhor', v: (r) => fmt(r.t.melhor) },
      { h: 'Dif.', v: (r) => r.t.pos === 1 ? 'pole' : '+' + (r.t.melhor - race.tomada[0].melhor).toFixed(3) },
      { h: 'Final', opt: true, v: (r) => { const p = race.byKart.get(r.t.kart); return p && p.final != null ? p.final + 'º' : '—'; } },
      { h: 'Kart', opt: true, v: (r) => r.t.kart },
    ], tq);
    document.querySelectorAll('[data-todos]').forEach((b) => {
      const on = state.todos[b.dataset.todos];
      b.textContent = on ? 'Só os escolhidos' : 'Ver todos';
      b.setAttribute('aria-pressed', String(on));
    });
  }
  document.querySelectorAll('[data-todos]').forEach((b) => b.addEventListener('click', () => {
    state.todos[b.dataset.todos] = !state.todos[b.dataset.todos];
    renderTables();
  }));

  // ---------- modal: tabela volta a volta ----------
  const dlg = $('#vav');
  let vavModo = 'nos';
  function renderVav() {
    const race = state.race;
    if (!race) return;
    const ps = race.pilotos
      .filter((p) => vavModo === 'todos' || p.grupo || state.sel.has(p.kart))
      .sort((a, b) => (a.final ?? 99) - (b.final ?? 99));
    document.querySelectorAll('[data-vav]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vav === vavModo)));
    const tb = $('#vav-table');
    const thead = document.createElement('thead'), hr = document.createElement('tr');
    const c0 = document.createElement('th'); c0.className = 'v'; c0.textContent = 'Volta'; hr.appendChild(c0);
    for (const p of ps) {
      const th = document.createElement('th');
      th.className = p.grupo ? 'grp' : 'other';
      const n = document.createElement('div'); n.className = 'n';
      if (state.sel.has(p.kart)) { const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = cor(p.kart); n.appendChild(sw); }
      n.appendChild(document.createTextNode(curto(p)));
      const f = document.createElement('div'); f.className = 'f'; f.textContent = (p.final != null ? p.final + 'º' : '—') + ' · kart ' + p.kart;
      th.append(n, f); hr.appendChild(th);
    }
    thead.appendChild(hr);
    const tbody = document.createElement('tbody');
    const linha = (rot, cel, cls) => {
      const tr = document.createElement('tr'); if (cls) tr.className = cls;
      const th = document.createElement('th'); th.className = 'v'; th.textContent = rot; tr.appendChild(th);
      for (const p of ps) { const td = document.createElement('td'); cel(p, td); tr.appendChild(td); }
      tbody.appendChild(tr);
    };
    const put = (td, t, pos) => {
      const a = document.createElement('span'); a.className = 't'; a.textContent = t; td.appendChild(a);
      if (pos != null) { const b = document.createElement('span'); b.className = 'p'; b.textContent = pos; td.appendChild(b); }
    };
    if (ps.some((p) => p.grid != null)) linha('Grid', (p, td) => put(td, p.grid != null ? p.grid + 'º' : '—'));
    for (let v = 1; v <= race.N; v++) {
      linha('V' + v, (p, td) => {
        const l = p.laps[v - 1];
        if (!l) { put(td, '—'); return; }
        const invalida = p.melhor != null && l.tempo < p.melhor - 0.0005;
        if (invalida) td.classList.add('inv');
        else if (p.melhor != null && Math.abs(l.tempo - p.melhor) < 0.0005) td.classList.add('best');
        else if (p.mediana != null && l.tempo > p.mediana * 1.10) td.classList.add('slow');
        put(td, fmt(l.tempo), l.pos + 'º');
      });
    }
    linha('Melhor', (p, td) => put(td, fmt(p.melhor), p.volta_melhor ? 'V' + p.volta_melhor : null), 'sum');
    linha('Típica', (p, td) => put(td, fmt(p.mediana)));
    linha('Final', (p, td) => {
      const lider = race.lider;
      const dif = p === lider ? fmt(p.total) : (lider.laps.length > p.laps.length ? `−${lider.laps.length - p.laps.length} volta(s)` : '+' + (p.total - lider.total).toFixed(3));
      put(td, p.final != null ? p.final + 'º' : '—', dif);
    });
    tb.replaceChildren(thead, tbody);
  }
  $('#vav-btn').addEventListener('click', () => {
    vavModo = 'nos';
    renderVav();
    dlg.showModal();
    $('.modal-body').scrollTo(0, 0);
  });
  $('#vav-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.querySelectorAll('[data-vav]').forEach((b) => b.addEventListener('click', () => { vavModo = b.dataset.vav; renderVav(); }));

  // ---------- navegação ----------
  async function show(id) {
    const corridas = state.index.corridas;
    if (!corridas.length) { $('#loading').textContent = 'Nenhuma corrida ainda.'; return; }
    if (!corridas.some((c) => c.id === id)) id = corridas[0].id;
    markActive(id);
    try {
      const race = await loadRace(id);
      state.race = race;
      state.outros = false;
      state.todos = { resultado: false, tomada: false };
      defaultSelection(race);
      $('#loading').hidden = true;
      $('#race').hidden = false;
      renderHead(race); renderTiles(race); renderPilots(); renderCharts(); renderTables();
      window.scrollTo(0, 0);
    } catch (e) {
      $('#loading').hidden = false;
      $('#loading').textContent = 'Não foi possível carregar esta corrida.';
    }
  }

  let lastW = 0;
  const ro = new ResizeObserver(() => {
    const w = $('#main').clientWidth;
    if (Math.abs(w - lastW) < 2) return;
    lastW = w;
    renderCharts();
  });

  async function start() {
    try { await loadIndex(); } catch (e) { $('#loading').textContent = 'Não foi possível carregar o histórico.'; return; }
    renderSidebar();
    await show(location.hash.slice(1));
    ro.observe($('#main'));
    window.addEventListener('hashchange', () => show(location.hash.slice(1)));
    window.matchMedia('(min-width: 900px)').addEventListener('change', () => openSidebar(false));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
