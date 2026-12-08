/* AC Right-Size — interface. All engineering lives in heatload.js. */
(() => {
  'use strict';
  const H = window.HeatLoad;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const KEY = 'ac-right-size:v1';
  const FT = 3.28084, FT2 = 10.7639;
  const SIDE_NAMES = { N: 'North', E: 'East', S: 'South', W: 'West' };
  const PART_NAMES = {
    roof: 'Roof / ceiling', walls: 'Walls', winSun: 'Sun through windows', winHeat: 'Heat through glass',
    people: 'People', lights: 'Lights', appliances: 'Devices', air: 'Air leaking in'
  };

  let state;

  /* ---------------- Helpers ---------------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (v, d = 0) => (Number.isFinite(v) ? v.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—');
  const rupees = (v) => '₹' + num(Math.round(v / 10) * 10, 0);
  const ton = (t) => (t === 0.75 ? '0.75' : String(t));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const ft = () => state.units === 'ft';
  const lenOut = (m) => (ft() ? +(m * FT).toFixed(1) : +m.toFixed(2));
  const lenIn = (v) => (ft() ? v / FT : v);
  const areaOut = (m2) => (ft() ? +(m2 * FT2).toFixed(0) : +m2.toFixed(1));
  const areaIn = (v) => (ft() ? v / FT2 : v);
  const lenU = () => (ft() ? 'ft' : 'm');
  const areaU = () => (ft() ? 'sq ft' : 'm²');
  const room = () => state.rooms[state.active];

  function getPath(o, path) { return path.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
  function setPath(o, path, v) {
    const ks = path.split('.'); const last = ks.pop();
    const t = ks.reduce((a, k) => (a[k] = a[k] ?? {}), o);
    t[last] = v;
  }

  function newRoom(name) {
    const r = H.defaultRoom(name);
    r.length = 12 / FT; r.width = 10 / FT; r.height = 10 / FT;   // a common 12 × 10 ft room
    return r;
  }
  function defaultState() {
    return { units: 'ft', settings: H.defaultSettings(), rooms: [newRoom('Bedroom')], active: 0 };
  }
  function normalise(s) {
    const d = defaultState();
    const out = { ...d, ...s, settings: { ...d.settings, ...(s.settings || {}) } };
    out.settings.compareISEER = { ...d.settings.compareISEER, ...((s.settings || {}).compareISEER || {}) };
    out.rooms = (s.rooms && s.rooms.length ? s.rooms : d.rooms).map((r) => {
      const base = H.defaultRoom(r.name);
      return { ...base, ...r, walls: { ...base.walls, ...(r.walls || {}) }, appliances: { ...base.appliances, ...(r.appliances || {}) }, usage: { ...base.usage, ...(r.usage || {}) } };
    });
    out.active = Math.min(Math.max(0, out.active | 0), out.rooms.length - 1);
    return out;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage blocked */ } }
  function load() { try { const s = localStorage.getItem(KEY); return s ? normalise(JSON.parse(s)) : null; } catch (e) { return null; } }

  let toastT;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /* ---------------- Settings bar ---------------- */
  function initSettings() {
    const sel = $('#city');
    sel.innerHTML = Object.keys(H.CITIES).map((c) => `<option>${c}</option>`).join('') + '<option value="Custom">Custom…</option>';
    const bind = (id, key, parse = Number) => {
      const el = $('#' + id);
      el.addEventListener('change', () => {
        const v = parse(el.value);
        if (!Number.isFinite(v)) { syncSettings(); return; }
        state.settings[key] = v;
        if (['db', 'wb', 'mdb', 'mwb'].includes(key)) { state.settings.city = 'Custom'; sel.value = 'Custom'; }
        update();
      });
    };
    ['indoorT', 'tariff', 'daysPerYear', 'db', 'wb', 'mdb', 'mwb', 'indoorRH', 'safety', 'partLoad'].forEach((k) => bind(k, k));
    sel.addEventListener('change', () => {
      const c = H.CITIES[sel.value];
      state.settings.city = sel.value;
      if (c) [state.settings.db, state.settings.wb, state.settings.mdb, state.settings.mwb] = c;
      else $('.more').open = true;
      syncSettings(); update();
    });
    $$('[data-units]').forEach((b) => b.addEventListener('click', () => {
      state.units = b.dataset.units; renderForm(); update();
    }));
  }
  function syncSettings() {
    const s = state.settings;
    $('#city').value = H.CITIES[s.city] ? s.city : 'Custom';
    ['indoorT', 'tariff', 'daysPerYear', 'db', 'wb', 'mdb', 'mwb', 'indoorRH'].forEach((k) => { $('#' + k).value = s[k]; });
    $('#safety').value = String(s.safety);
    $('#partLoad').value = String(s.partLoad);
    $$('[data-units]').forEach((b) => b.classList.toggle('on', b.dataset.units === state.units));
  }

  /* ---------------- Room tabs ---------------- */
  function renderTabs(results) {
    $('#tabs').innerHTML = state.rooms.map((r, i) => {
      const res = results[i];
      const size = res ? `${res.sizing.units > 1 ? res.sizing.units + '×' : ''}${ton(res.sizing.size)} T` : '';
      return `<button class="tab" role="tab" aria-selected="${i === state.active}" data-tab="${i}">${esc(r.name || 'Room')}<small>${size}</small></button>`;
    }).join('');
    $$('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      state.active = +b.dataset.tab; renderForm(); update();
    }));
  }

  /* ---------------- Room form ---------------- */
  const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v.label)}</option>`).join('');

  function renderForm() {
    const r = room();
    const step = ft() ? 0.5 : 0.1;
    const wallRows = H.ORIENT.map((o) => {
      const w = r.walls[o];
      const len = o === 'N' || o === 'S' ? r.length : r.width;
      return `<div class="wall-row ${w.exp === 'outside' ? '' : 'inside'}" data-wall="${o}">
        <div class="side">${SIDE_NAMES[o]}<small>${lenOut(len)} ${lenU()} long</small></div>
        <label>Other side<select data-k="walls.${o}.exp">${opt(H.EXPOSURE, w.exp)}</select></label>
        <label>Window (${areaU()})<input type="number" min="0" step="${ft() ? 1 : 0.1}" data-k="walls.${o}.win" data-t="area" value="${areaOut(w.win)}"></label>
        <label class="glass-only">Glass<select data-k="walls.${o}.glass">${opt(H.GLASS, w.glass)}</select></label>
        <label class="glass-only">Covering<select data-k="walls.${o}.shade">${opt(H.SHADING, w.shade)}</select></label>
      </div>`;
    }).join('');

    const devices = Object.entries(H.APPLIANCES).filter(([k]) => k !== 'other').map(([k, a]) => `
      <div class="stepper"><span>${a.label} <small class="note">${a.W} W</small></span>
        <span class="ctl"><button type="button" data-step="-1" data-for="appliances.${k}" aria-label="Fewer ${a.label}">−</button>
        <input type="number" min="0" step="1" data-k="appliances.${k}" data-t="int" value="${r.appliances[k] || 0}" aria-label="${a.label} count">
        <button type="button" data-step="1" data-for="appliances.${k}" aria-label="More ${a.label}">+</button></span></div>`).join('');

    $('#roomForm').innerHTML = `
      <section class="step">
        <div class="name-row">
          <input type="text" data-k="name" data-t="str" value="${esc(r.name)}" aria-label="Room name" maxlength="40">
          <button type="button" id="dupRoom">Duplicate</button>
          <button type="button" id="delRoom" ${state.rooms.length < 2 ? 'disabled' : ''}>Delete</button>
        </div>
      </section>

      <section class="step">
        <h2><span class="n">1</span>Room size</h2>
        <div class="grid">
          <label>Length: north &amp; south walls (${lenU()})<input type="number" min="1" step="${step}" data-k="length" data-t="len" value="${lenOut(r.length)}"></label>
          <label>Width: east &amp; west walls (${lenU()})<input type="number" min="1" step="${step}" data-k="width" data-t="len" value="${lenOut(r.width)}"></label>
          <label>Ceiling height (${lenU()})<input type="number" min="2" step="${step}" data-k="height" data-t="len" value="${lenOut(r.height)}"></label>
        </div>
        <p class="note" id="areaNote"></p>
      </section>

      <section class="step">
        <h2><span class="n">2</span>Walls and windows</h2>
        <div class="walls-wrap">
          <div class="plan"><div id="plan"></div><p class="note">Top of the plan is north. Use your phone's compass.</p></div>
          <div class="wall-rows">${wallRows}</div>
        </div>
        <div class="grid" style="margin-top:10px">
          <label>Walls are made of<select data-k="wallType">${opt(H.WALLS, r.wallType)}</select></label>
          <label>Outside wall colour<select data-k="wallColor">${opt(H.COLORS, r.wallColor)}</select></label>
        </div>
      </section>

      <section class="step">
        <h2><span class="n">3</span>Above and below</h2>
        <div class="grid">
          <label>Above the room<select data-k="ceiling">
            <option value="roof" ${r.ceiling === 'roof' ? 'selected' : ''}>Roof / terrace (top floor)</option>
            <option value="room" ${r.ceiling === 'room' ? 'selected' : ''}>Another floor</option></select></label>
          <label class="roof-only">Roof type<select data-k="roofType">${opt(H.ROOFS, r.roofType)}</select></label>
          <label class="roof-only">Roof surface<select data-k="roofColor">${opt(H.COLORS, r.roofColor)}</select></label>
        </div>
        <div class="chips" style="margin-top:10px">
          <label class="chip"><input type="checkbox" data-k="floorOpen" data-t="bool" ${r.floorOpen ? 'checked' : ''}>Open parking / stilts below</label>
        </div>
      </section>

      <section class="step">
        <h2><span class="n">4</span>People and when you use the AC</h2>
        <div class="grid">
          <div class="field">People usually in the room
            <div class="stepper"><span>People</span><span class="ctl">
              <button type="button" data-step="-1" data-for="people" aria-label="Fewer people">−</button>
              <input type="number" min="0" step="1" data-k="people" data-t="int" value="${r.people}" aria-label="People">
              <button type="button" data-step="1" data-for="people" aria-label="More people">+</button></span></div>
          </div>
          <label>Mostly<select data-k="activity">${opt(H.ACTIVITY, r.activity)}</select></label>
          <label>AC hours per day<input type="number" min="0" max="24" step="1" data-k="hoursPerDay" data-t="num" value="${r.hoursPerDay}"></label>
        </div>
        <p class="note" style="margin:10px 0 6px">When is the AC on? (The size is set by the hottest of these times.)</p>
        <div class="chips">
          ${H.TIMES.map((t) => `<label class="chip"><input type="checkbox" data-k="usage.${t.key}" data-t="bool" ${r.usage[t.key] ? 'checked' : ''}>${t.label} <small>${t.clock}</small></label>`).join('')}
        </div>
      </section>

      <section class="step">
        <h2><span class="n">5</span>Devices and lights</h2>
        <div class="devices">${devices}
          <div class="stepper"><span>Other devices</span><span class="ctl"><input class="wide" type="number" min="0" step="50" data-k="appliances.other" data-t="int" value="${r.appliances.other || 0}" aria-label="Other devices watts"> W</span></div>
          <div class="stepper"><span>Lights</span><span class="ctl"><input class="wide" type="number" min="0" step="10" data-k="lightingW" data-t="optnum" value="${r.lightingW ?? ''}" placeholder="auto" aria-label="Lighting watts"> W</span></div>
        </div>
      </section>

      <section class="step">
        <h2><span class="n">6</span>How airtight is it?</h2>
        <div class="grid"><label>Doors and windows<select data-k="leakage">${opt(H.LEAKAGE, r.leakage)}</select></label></div>
      </section>`;

    $('#dupRoom').addEventListener('click', () => {
      const c = clone(room()); c.name = `${c.name} copy`;
      state.rooms.splice(state.active + 1, 0, c); state.active++;
      renderForm(); update(); toast('Room duplicated');
    });
    $('#delRoom').addEventListener('click', () => {
      if (state.rooms.length < 2 || !confirm(`Delete “${room().name}”?`)) return;
      state.rooms.splice(state.active, 1); state.active = Math.max(0, state.active - 1);
      renderForm(); update();
    });
    syncFormState();
  }

  function syncFormState() {
    const r = room();
    $$('.roof-only select').forEach((s) => { s.disabled = r.ceiling !== 'roof'; });
    $$('.wall-row').forEach((row) => row.classList.toggle('inside', r.walls[row.dataset.wall].exp !== 'outside'));
    $('#areaNote').textContent = `Floor area: ${areaOut(r.length * r.width)} ${areaU()}`;
    H.ORIENT.forEach((o) => {
      const len = o === 'N' || o === 'S' ? r.length : r.width;
      const s = $(`[data-wall="${o}"] .side small`);
      if (s) s.textContent = `${lenOut(len)} ${lenU()} long`;
    });
    $('#plan').innerHTML = planSvg(r);
  }

  function readInput(el) {
    const t = el.dataset.t, v = el.type === 'checkbox' ? el.checked : el.value;
    if (t === 'bool') return v;
    if (t === 'str') return String(v).slice(0, 40);
    if (t === 'optnum') return v === '' ? null : Math.max(0, Number(v) || 0);
    if (el.tagName === 'SELECT') return v;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    if (t === 'len') return Math.max(0.3, lenIn(n));
    if (t === 'area') return Math.max(0, areaIn(n));
    if (t === 'int') return Math.max(0, Math.round(n));
    return Math.max(0, n);
  }

  function onFormInput(e) {
    const el = e.target.closest('[data-k]');
    if (!el) return;
    const v = readInput(el);
    if (v === undefined) return;
    setPath(room(), el.dataset.k, v);
    syncFormState(); update();
  }
  $('#roomForm').addEventListener('input', onFormInput);
  $('#roomForm').addEventListener('change', onFormInput);
  $('#roomForm').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const path = b.dataset.for;
    const v = Math.max(0, (Number(getPath(room(), path)) || 0) + Number(b.dataset.step));
    setPath(room(), path, v);
    const inp = $(`[data-k="${path}"]`, $('#roomForm'));
    if (inp) inp.value = v;
    update();
  });

  /* ---------------- Plan view ---------------- */
  function planSvg(r) {
    const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const maxS = 96, k = maxS / Math.max(r.length, r.width);
    const w = r.length * k, h = r.width * k, x0 = 75 - w / 2, y0 = 80 - h / 2;
    const colors = { outside: css('--wall-out'), nonac: css('--wall-nonac'), ac: css('--wall-ac') };
    const lines = {
      N: [x0, y0, x0 + w, y0], S: [x0, y0 + h, x0 + w, y0 + h],
      W: [x0, y0, x0, y0 + h], E: [x0 + w, y0, x0 + w, y0 + h]
    };
    let s = `<svg viewBox="0 0 150 160" role="img" aria-label="Room plan showing which walls face outside">`;
    s += `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${css('--surface-2')}"/>`;
    for (const o of H.ORIENT) {
      const [a, b, c, d] = lines[o], wl = r.walls[o];
      const ex = wl.exp;
      s += `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${colors[ex]}" stroke-width="${ex === 'outside' ? 5 : 2.5}" stroke-linecap="square" ${ex === 'nonac' ? 'stroke-dasharray="4 3"' : ''}/>`;
      if (wl.win > 0) {
        const wallLen = o === 'N' || o === 'S' ? r.length : r.width;
        const frac = Math.min(0.9, (wl.win / 1.2) / wallLen);   // assume a 1.2 m tall window
        const mx = (a + c) / 2, my = (b + d) / 2, hx = (c - a) * frac / 2, hy = (d - b) * frac / 2;
        s += `<line x1="${mx - hx}" y1="${my - hy}" x2="${mx + hx}" y2="${my + hy}" stroke="${css('--window')}" stroke-width="7"/>`;
      }
    }
    const lab = (t, x, y) => `<text x="${x}" y="${y}" font-size="11" font-weight="700" text-anchor="middle" fill="${css('--muted')}">${t}</text>`;
    s += lab('N', 75, y0 - 8) + lab('S', 75, y0 + h + 16) + lab('W', x0 - 9, 84) + lab('E', x0 + w + 9, 84);
    s += `<path d="M75 4l5 9h-10z" fill="${css('--muted')}"/>`;
    s += `</svg>`;
    return s;
  }

  /* ---------------- Results ---------------- */
  function ruleOfThumb(areaM2) {
    const sqft = areaM2 * FT2;
    return sqft <= 150 ? 1 : sqft <= 250 ? 1.5 : sqft <= 350 ? 2 : 2.5;
  }

  function renderResults(res, all) {
    const r = room(), s = state.settings, p = res.peak, z = res.sizing;
    const time = H.TIMES.find((t) => t.key === p.time);
    const sizeText = z.units > 1 ? `${z.units} × ${ton(z.size)}` : ton(z.size);
    const thumb = ruleOfThumb(res.area);
    const top = Object.entries(p.components).sort((a, b) => b[1] - a[1])[0];
    let ruleMsg;
    if (z.units > 1) ruleMsg = `This room needs more than one AC, or a ducted/cassette unit.`;
    else if (thumb === z.size) ruleMsg = `Same as the usual shop rule for ${num(res.area * FT2)} sq ft (${ton(thumb)} ton), and now you know why.`;
    else if (thumb < z.size) ruleMsg = `The usual shop rule (floor area only) says <b>${ton(thumb)} ton</b>. That would be too small here, mainly because of <b>${PART_NAMES[top[0]].toLowerCase()}</b>.`;
    else ruleMsg = `The usual shop rule (floor area only) says <b>${ton(thumb)} ton</b>. You can buy a smaller AC, which costs less to buy and run.`;

    const parts = Object.entries(p.components).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]);
    const maxPart = parts.length ? parts[0][1] : 1;
    const bars = parts.map(([k, v]) => `
      <div class="bar-row" title="${PART_NAMES[k]}: ${num(v)} W (${num(100 * v / p.total)}%)">
        <span>${PART_NAMES[k]}</span>
        <div class="track"><div class="fill" style="width:${(100 * v / maxPart).toFixed(1)}%"></div></div>
        <span class="val"><b>${num(v)}</b> W · ${num(100 * v / p.total)}%</span>
      </div>`).join('');

    const maxCase = Math.max(...res.cases.map((c) => c.total));
    const tod = H.TIMES.map((t) => {
      const sm = res.cases.find((c) => c.time === t.key && !c.monsoon), mo = res.cases.find((c) => c.time === t.key && c.monsoon);
      const used = r.usage[t.key] || !H.TIMES.some((x) => r.usage[x.key]);
      const isPeak = p.time === t.key;
      return `<div class="tod-col ${used ? 'used' : 'unused'}">
        <div class="peak">${isPeak ? 'PEAK' : ''}</div>
        <div class="tod-bars">
          <i class="s" style="height:${(100 * sm.total / maxCase).toFixed(1)}px" title="Summer ${t.clock}: ${num(sm.total)} W"></i>
          <i class="m" style="height:${(100 * mo.total / maxCase).toFixed(1)}px" title="Monsoon ${t.clock}: ${num(mo.total)} W"></i>
        </div>
        <div class="t">${t.label}<br><span class="note">${t.clock}</span></div>
      </div>`;
    }).join('');

    const e = res.energy;
    const latentShare = p.latent / p.total;
    const ideas = H.improvements(r, s).slice(0, 5);

    let html = `
      <section class="card hero">
        <div class="label">${esc(r.name)} needs</div>
        <div class="big">${sizeText} <small>ton AC</small></div>
        <div class="sub">Peak heat load <b>${num(p.total / 1000, 2)} kW</b> on a ${p.monsoon ? 'humid monsoon' : 'hot summer'} ${time.label.toLowerCase()} (${time.clock}).
          ${z.derate < 1 ? `At ${num(s.db, 0)} °C outside an AC gives about ${num((1 - z.derate) * 100)}% less than its rating, so it is sized for ${num(z.ratedTR, 2)} ton rated.` : `Needs ${num(z.ratedTR, 2)} ton including a ${num((s.safety - 1) * 100)}% margin.`}</div>
        <div class="compare-rule">${ruleMsg}</div>
        <div class="kpis">
          <div class="kpi"><div class="v">${rupees(e.a.cost)}</div><div class="k">per year to run (${num(s.compareISEER.a, 1)} ISEER)</div></div>
          <div class="kpi"><div class="v">${num(e.a.kWh)}</div><div class="k">units (kWh) per year</div></div>
          <div class="kpi"><div class="v">${num(ft() ? p.total / (res.area * FT2) : res.wattsPerM2)}</div><div class="k">W per ${ft() ? 'sq ft' : 'm²'} of floor</div></div>
        </div>
      </section>`;

    if (latentShare > 0.25) {
      html += `<div class="msg warn"><b>Humid room:</b> about ${num(latentShare * 100)}% of the load is moisture. Choose an inverter AC with a good dry/dehumidify mode. An oversized AC cools too fast to remove the moisture, so the room feels clammy.</div>`;
    }

    html += `
      <section class="card">
        <h2>Where the heat comes from</h2>
        <div class="bars">${bars}</div>
      </section>

      <section class="card">
        <h2>Heat load through the day</h2>
        <div class="legend"><span><i style="background:var(--series-2)"></i>Hot summer day</span><span><i style="background:var(--series-1)"></i>Humid monsoon day</span><span>Faded = AC not used then</span></div>
        <div class="tod">${tod}</div>
      </section>

      <section class="card">
        <h2>Running cost: compare star ratings</h2>
        <table class="cost-table">
          <thead><tr><th>AC efficiency (ISEER on the label)</th><th>Units / year</th><th>Cost / year</th></tr></thead>
          <tbody>
            <tr><td><span class="inline-in">Model A <input type="number" step="0.1" min="2" max="8" data-s="compareISEER.a" value="${s.compareISEER.a}"></span> <span class="note">≈ 3★</span></td><td>${num(e.a.kWh)}</td><td>${rupees(e.a.cost)}</td></tr>
            <tr><td><span class="inline-in">Model B <input type="number" step="0.1" min="2" max="8" data-s="compareISEER.b" value="${s.compareISEER.b}"></span> <span class="note">≈ 5★</span></td><td>${num(e.b.kWh)}</td><td>${rupees(e.b.cost)}</td></tr>
          </tbody>
        </table>
        <div class="save">${e.saving > 0
          ? `Model B saves <b>${rupees(e.saving)} a year</b>. If it costs <span class="inline-in">₹<input type="number" step="500" min="0" data-s="priceExtra" value="${s.priceExtra}"></span> more, it pays for itself in <b>${e.paybackYears < 30 ? num(e.paybackYears, 1) + ' years' : 'more than 30 years'}</b>.`
          : `Model B is not more efficient than Model A, so it saves nothing.`}</div>
        <p class="note">Based on ${r.hoursPerDay} h/day for ${s.daysPerYear} days at ₹${s.tariff}/unit, with the AC averaging ${num(s.partLoad * 100)}% of peak. ISEER is printed on the BEE star label; star bands changed in 2026, so use the exact model's number.</p>
      </section>`;

    if (ideas.length) {
      html += `<section class="card"><h2>What would help most</h2><ul class="ideas">${ideas.map((i) => `
        <li><div class="t">${esc(i.title)}</div>
          <div class="s"><b>${i.savedRs > 1 ? `−${rupees(i.savedRs)}` : `−${num(i.savedW)} W`}</b><small>${i.savedRs > 1 ? 'per year' : 'peak load'}</small>
          ${i.newSize < z.size && i.newUnits <= z.units ? `<div class="drop">→ ${ton(i.newSize)} ton is enough</div>` : ''}</div>
          <div class="h">${esc(i.how)}</div></li>`).join('')}</ul></section>`;
    }

    if (state.rooms.length > 1) {
      let totalKWh = 0, totalCost = 0, totalTR = 0;
      const rows = state.rooms.map((rm, i) => {
        const x = all[i];
        totalKWh += x.energy.a.kWh; totalCost += x.energy.a.cost; totalTR += x.sizing.size * x.sizing.units;
        return `<tr><td>${esc(rm.name)}</td><td>${x.sizing.units > 1 ? x.sizing.units + ' × ' : ''}${ton(x.sizing.size)} T</td><td>${num(x.peak.total / 1000, 2)} kW</td><td>${rupees(x.energy.a.cost)}</td></tr>`;
      }).join('');
      html += `<section class="card house"><h2>Whole home</h2>
        <table><thead><tr><th>Room</th><th>AC</th><th>Peak</th><th>Per year</th></tr></thead><tbody>${rows}</tbody>
        <tfoot><tr><td>Total</td><td>${num(totalTR, 2)} T</td><td></td><td>${rupees(totalCost)}</td></tr></tfoot></table>
        <p class="note">${num(totalKWh)} units a year in total for AC. Running costs use Model A's ISEER.</p></section>`;
    }

    $('#results').innerHTML = html;
    $('#mini').innerHTML = `<b>${esc(r.name)}: ${sizeText} ton</b><span>${rupees(e.a.cost)}/yr · tap for details</span>`;
    watchHero();
  }

  // On narrow screens, show a small result bar while the big result is scrolled out of view.
  let heroObserver;
  function watchHero() {
    if (!('IntersectionObserver' in window)) return;
    if (heroObserver) heroObserver.disconnect();
    heroObserver = new IntersectionObserver(([en]) => {
      const narrow = matchMedia('(max-width: 960px)').matches;
      $('#mini').classList.toggle('show', narrow && !en.isIntersecting && en.boundingClientRect.top < 0);
    });
    heroObserver.observe($('.hero'));
  }
  $('#mini').addEventListener('click', () => $('#results').scrollIntoView({ behavior: 'smooth' }));

  $('#results').addEventListener('change', (e) => {
    const el = e.target.closest('[data-s]');
    if (!el) return;
    const v = Number(el.value);
    if (!(v > 0) && el.dataset.s !== 'priceExtra') { update(); return; }
    setPath(state.settings, el.dataset.s, Math.max(0, v || 0));
    update();
  });

  /* ---------------- Update ---------------- */
  function update() {
    const all = state.rooms.map((r) => H.calcRoom(r, state.settings));
    renderTabs(all);
    renderResults(all[state.active], all);
    save();
    return all;
  }

  /* ---------------- Share, print, reset ---------------- */
  const enc = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = (s) => { const b = s.replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4))))); };

  $('#share').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#s=${enc({ v: 1, ...state })}`;
    try { await navigator.clipboard.writeText(url); toast('Link copied. It opens all your rooms exactly as they are.'); }
    catch (e) { window.prompt('Copy this link:', url); }
  });

  $('#reset').addEventListener('click', () => {
    if (!confirm('Clear all rooms and start again?')) return;
    state = defaultState(); syncSettings(); renderForm(); update();
  });

  $('#print').addEventListener('click', () => {
    const all = update();
    const s = state.settings;
    const rooms = state.rooms.map((r, i) => {
      const x = all[i], p = x.peak, t = H.TIMES.find((tt) => tt.key === p.time);
      const parts = Object.entries(p.components).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]);
      const walls = H.ORIENT.map((o) => `${SIDE_NAMES[o]}: ${H.EXPOSURE[r.walls[o].exp].label.toLowerCase()}${r.walls[o].win > 0 ? `, ${areaOut(r.walls[o].win)} ${areaU()} window` : ''}`).join('; ');
      const ideas = H.improvements(r, s).slice(0, 3);
      return `<div class="room">
        <h2>${esc(r.name)} — ${x.sizing.units > 1 ? x.sizing.units + ' × ' : ''}${ton(x.sizing.size)} ton AC</h2>
        <table><tbody>
          <tr><th>Room</th><td>${lenOut(r.length)} × ${lenOut(r.width)} × ${lenOut(r.height)} ${lenU()} (${areaOut(x.area)} ${areaU()}), ${r.ceiling === 'roof' ? 'top floor, ' + H.ROOFS[r.roofType].label.toLowerCase() : 'floor above'}, ${H.WALLS[r.wallType].label.toLowerCase()}</td></tr>
          <tr><th>Walls</th><td>${walls}</td></tr>
          <tr><th>Use</th><td>${r.people} people (${H.ACTIVITY[r.activity].label.toLowerCase()}), ${H.TIMES.filter((tt) => r.usage[tt.key]).map((tt) => tt.label.toLowerCase()).join(', ') || 'all day'}, ${r.hoursPerDay} h/day</td></tr>
          <tr><th>Peak load</th><td>${num(p.total)} W (${num(p.sensible)} W sensible + ${num(p.latent)} W latent) at ${t.clock}, ${p.monsoon ? 'monsoon' : 'summer'}; ${num(x.sizing.ratedTR, 2)} ton rated needed</td></tr>
          <tr><th>Heat sources</th><td>${parts.map(([k, v]) => `${PART_NAMES[k]} ${num(v)} W`).join(' · ')}</td></tr>
          <tr><th>Running cost</th><td>ISEER ${s.compareISEER.a}: ${num(x.energy.a.kWh)} units, ${rupees(x.energy.a.cost)}/yr · ISEER ${s.compareISEER.b}: ${num(x.energy.b.kWh)} units, ${rupees(x.energy.b.cost)}/yr</td></tr>
          ${ideas.length ? `<tr><th>Best savings</th><td>${ideas.map((d) => `${esc(d.title)} (${d.savedRs > 1 ? '−' + rupees(d.savedRs) + '/yr' : '−' + num(d.savedW) + ' W'})`).join('; ')}</td></tr>` : ''}
        </tbody></table></div>`;
    }).join('');
    $('#report').innerHTML = `
      <h1>AC sizing report</h1>
      <p class="sub">${esc(s.city)} · summer ${s.db}/${s.wb} °C, monsoon ${s.mdb}/${s.mwb} °C (dry/wet bulb) · indoor ${s.indoorT} °C, ${s.indoorRH}% RH · safety margin ${num((s.safety - 1) * 100)}% · ₹${s.tariff}/unit, ${s.daysPerYear} days/yr</p>
      ${rooms}
      <p class="sub" style="margin-top:6mm">Simplified CLTD heat-load method. An estimate for choosing a home AC, not a professional HVAC design.</p>`;
    window.print();
  });

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { $('#plan').innerHTML = planSvg(room()); });

  /* ---------------- Start ---------------- */
  let fromLink = null;
  if (location.hash.startsWith('#s=')) {
    try { const d = dec(location.hash.slice(3)); delete d.v; fromLink = normalise(d); }
    catch (e) { setTimeout(() => toast('That link is damaged, so it could not be opened.'), 300); }
    window.history.replaceState(null, '', location.pathname + location.search);
  }
  state = fromLink || load() || defaultState();
  initSettings();
  syncSettings();
  renderForm();
  update();
  if (fromLink) setTimeout(() => toast(`Opened ${fromLink.rooms.length} room${fromLink.rooms.length > 1 ? 's' : ''} from a shared link`), 300);

  $('#addRoom').addEventListener('click', () => {
    const names = ['Living room', 'Bedroom 2', 'Kids room', 'Study', 'Guest room'];
    const used = new Set(state.rooms.map((r) => r.name));
    const name = names.find((n) => !used.has(n)) || `Room ${state.rooms.length + 1}`;
    const r = newRoom(name);
    if (name === 'Living room') { r.length = 16 / FT; r.width = 12 / FT; r.people = 4; r.activity = 'seated'; r.usage = { morning: false, afternoon: true, evening: true, night: false }; r.appliances.tv = 1; r.appliances.laptop = 0; r.hoursPerDay = 6; }
    state.rooms.push(r); state.active = state.rooms.length - 1;
    renderForm(); update();
  });
})();
