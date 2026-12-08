/*
 * Room cooling-load engine.
 *
 * Method: a simplified version of the ASHRAE CLTD/CLF approach that HVAC engineers use by hand.
 *  - Walls & roof:   Q = U · A · (ΔT_air + solar excess)   ("equivalent temperature difference")
 *  - Windows:        Q = U · A · ΔT  +  A · SHGC · I_sun · shading
 *  - People:         sensible + latent heat per person (ASHRAE activity tables)
 *  - Lights/devices: all electrical power becomes heat
 *  - Air leakage:    sensible 1.21·V̇·ΔT  +  latent 2940·V̇·Δw   (V̇ in m³/s → kW·1000)
 * The load is worked out at four times of day and for two weather cases (hot-dry summer and
 * humid monsoon). The AC is sized for the worst case among the times the room is actually used.
 *
 * Units: m, m², °C, W. Solar values are typical for Indian latitudes (≈ 10–30° N) in summer.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HeatLoad = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TR_KW = 3.517;          // 1 ton of refrigeration in kW
  const P_ATM = 101325;         // Pa
  const ORIENT = ['N', 'E', 'S', 'W'];

  /* ---------- Reference data (all editable in the app) ---------- */

  // Approximate summer (hot-dry) and monsoon (humid) design conditions: dry bulb / wet bulb, °C.
  // Engineers use IS 7896 / ISHRAE tables; these are rounded typical values for a first estimate.
  const CITIES = {
    'Ahmedabad': [43, 24, 35, 27], 'Bengaluru': [35, 21, 29, 23], 'Bhopal': [42, 22, 33, 26],
    'Chandigarh': [42, 24, 35, 28], 'Chennai': [39, 26, 35, 27.5], 'Delhi': [43, 24, 35, 28],
    'Goa': [34, 27, 31, 27], 'Guwahati': [36, 27, 34, 28], 'Hyderabad': [41, 23, 33, 25],
    'Indore': [41, 22, 32, 25], 'Jaipur': [44, 23, 36, 27], 'Kochi': [34, 26, 31, 27],
    'Kolkata': [38, 26, 34, 28.5], 'Lucknow': [43, 24, 35, 28.5], 'Mumbai': [35, 25, 32, 27.5],
    'Nagpur': [45, 24, 34, 27], 'Patna': [41, 25, 35, 28.5], 'Pune': [39, 22, 30, 24],
    'Surat': [39, 26, 33, 28], 'Thiruvananthapuram': [34, 26, 31, 27], 'Visakhapatnam': [37, 27, 34, 28]
  };

  // Each time of day: outdoor temperature relative to the design maximum, sun on glass (W/m²)
  // by orientation, and the extra "solar excess" temperature (K) on walls and roofs. Wall and
  // heavy-roof values lag the sun by several hours because brick and concrete store heat.
  const TIMES = [
    { key: 'morning',   label: 'Morning',   clock: '9 am',  dT: -5, win: { N: 100, E: 550, S: 120, W: 100 }, wall: { N: 1, E: 3, S: 2, W: 2 },  roofHeavy: 4,  roofLight: 15 },
    { key: 'afternoon', label: 'Afternoon', clock: '3 pm',  dT: 0,  win: { N: 100, E: 100, S: 150, W: 500 }, wall: { N: 2, E: 8, S: 5, W: 6 },  roofHeavy: 16, roofLight: 25 },
    { key: 'evening',   label: 'Evening',   clock: '6 pm',  dT: -2, win: { N: 80, E: 50, S: 60, W: 300 },   wall: { N: 2, E: 6, S: 6, W: 12 }, roofHeavy: 20, roofLight: 8 },
    { key: 'night',     label: 'Night',     clock: '10 pm', dT: -7, win: { N: 0, E: 0, S: 0, W: 0 },         wall: { N: 1, E: 3, S: 3, W: 10 }, roofHeavy: 14, roofLight: 0 }
  ];
  // Monsoon: cloudier (less sun) and a smaller day–night swing.
  const MONSOON_SUN = 0.6, MONSOON_SWING = 0.6;

  const WALLS = {
    brick230: { label: 'Brick, 9 inch (230 mm)', U: 2.0 },
    brick115: { label: 'Brick, 4.5 inch (115 mm)', U: 3.0 },
    concrete: { label: 'Concrete block (200 mm)', U: 2.5 },
    aac:      { label: 'AAC block (200 mm)', U: 0.8 }
  };
  const ROOFS = {
    rcc:       { label: 'Plain RCC slab', U: 3.0, heavy: true },
    rccTiles:  { label: 'RCC with terrace tiles / weathering course', U: 2.0, heavy: true },
    rccInsul:  { label: 'RCC with insulation', U: 0.6, heavy: true },
    metal:     { label: 'Metal / cement sheet', U: 5.5, heavy: false }
  };
  const COLORS = {
    dark:   { label: 'Dark', f: 1.3 },
    medium: { label: 'Medium / grey', f: 1.0 },
    light:  { label: 'Light', f: 0.6 },
    white:  { label: 'White / cool-roof paint', f: 0.4 }
  };
  const GLASS = {
    single:     { label: 'Clear', U: 5.7, SHGC: 0.82 },
    tinted:     { label: 'Tinted', U: 5.7, SHGC: 0.6 },
    reflective: { label: 'Sun-control film', U: 5.4, SHGC: 0.35 },
    double:     { label: 'Double glazed', U: 2.8, SHGC: 0.7 }
  };
  const SHADING = {
    none:     { label: 'None', f: 1.0 },
    curtains: { label: 'Light curtains', f: 0.65 },
    chajja:   { label: 'Chajja / sunshade', f: 0.6 },
    heavy:    { label: 'Thick curtains', f: 0.45 },
    external: { label: 'Outside shutters', f: 0.25 }
  };
  const ACTIVITY = {
    sleeping: { label: 'Sleeping', s: 60, l: 30 },
    seated:   { label: 'Sitting, TV, study', s: 70, l: 45 },
    light:    { label: 'Office / light work', s: 75, l: 55 },
    active:   { label: 'Exercise', s: 170, l: 255 }
  };
  const LEAKAGE = {
    tight:   { label: 'Well sealed', ach: 0.5 },
    average: { label: 'Normal', ach: 1.0 },
    leaky:   { label: 'Gaps / door opened often', ach: 2.0 }
  };
  const EXPOSURE = {
    outside: { label: 'Outside', f: 1 },
    nonac:   { label: 'Non-AC room', f: 0.4 },
    ac:      { label: 'AC room', f: 0 }
  };
  const APPLIANCES = {
    tv:      { label: 'TV', W: 100 },
    laptop:  { label: 'Laptop', W: 50 },
    desktop: { label: 'Desktop PC', W: 200 },
    gaming:  { label: 'Gaming PC', W: 450 },
    fridge:  { label: 'Fridge', W: 150 },
    other:   { label: 'Other (W)', W: 1 }
  };
  // Typical ISEER for each BEE star level of an inverter split AC. Bands were revised in 2026,
  // so the app lets users type the exact ISEER printed on the label of the model they are considering.
  const STARS = { 1: 3.6, 2: 4.0, 3: 4.5, 4: 5.0, 5: 5.4 };
  const SIZES = [0.75, 1, 1.5, 2, 2.5, 3];

  /* ---------- Psychrometrics ---------- */

  const pws = (T) => 610.94 * Math.exp((17.625 * T) / (T + 243.04));                // Pa (Magnus)
  const wFromPw = (pw) => (0.622 * pw) / (P_ATM - pw);
  const wFromRH = (T, rh) => wFromPw((rh / 100) * pws(T));
  /** Humidity ratio (kg water / kg dry air) from dry-bulb and wet-bulb temperatures (ASHRAE). */
  function wFromWB(db, wb) {
    const ws = wFromPw(pws(wb));
    return Math.max(0, ((2501 - 2.326 * wb) * ws - 1.006 * (db - wb)) / (2501 + 1.86 * db - 4.186 * wb));
  }
  const rhFrom = (T, w) => (100 * (w * P_ATM / (0.622 + w))) / pws(T);

  /* ---------- Defaults ---------- */

  function defaultSettings() {
    return {
      city: 'Delhi', db: 43, wb: 24, mdb: 35, mwb: 28,
      indoorT: 24, indoorRH: 50, safety: 1.1,
      tariff: 8, daysPerYear: 240, partLoad: 0.6,
      compareISEER: { a: STARS[3], b: STARS[5] }, priceExtra: 6000
    };
  }
  function defaultRoom(name) {
    const wall = (exp, win) => ({ exp, win, glass: 'single', shade: 'curtains' });
    return {
      name: name || 'Bedroom', length: 4, width: 3.5, height: 3,
      walls: { N: wall('nonac', 0), E: wall('nonac', 0), S: wall('outside', 1.5), W: wall('outside', 0) },
      wallType: 'brick230', wallColor: 'medium',
      ceiling: 'roof', roofType: 'rcc', roofColor: 'medium', floorOpen: false,
      people: 2, activity: 'sleeping', lightingW: null,
      appliances: { tv: 0, laptop: 1, desktop: 0, gaming: 0, fridge: 0, other: 0 },
      leakage: 'average',
      usage: { morning: false, afternoon: false, evening: true, night: true },
      hoursPerDay: 8
    };
  }

  /* ---------- Core calculation ---------- */

  function loadAt(room, s, time, monsoon) {
    const dbMax = monsoon ? s.mdb : s.db;
    const wbMax = monsoon ? s.mwb : s.wb;
    const sun = monsoon ? MONSOON_SUN : 1;
    const To = dbMax + time.dT * (monsoon ? MONSOON_SWING : 1);
    const Ti = s.indoorT;
    const dT = To - Ti;
    const wOut = wFromWB(dbMax, wbMax);   // moisture content stays roughly constant through the day
    const wIn = wFromRH(Ti, s.indoorRH);

    const wallU = WALLS[room.wallType].U;
    const wallColor = COLORS[room.wallColor].f;
    const c = { roof: 0, walls: 0, winSun: 0, winHeat: 0, people: 0, lights: 0, appliances: 0, air: 0 };
    let latent = 0;

    // Walls and windows
    for (const o of ORIENT) {
      const w = room.walls[o];
      const len = o === 'N' || o === 'S' ? room.length : room.width;
      const gross = len * room.height;
      const winA = Math.min(Math.max(0, w.win || 0), gross);
      const exp = EXPOSURE[w.exp].f;
      if (!exp) continue;
      const g = GLASS[w.glass], sh = SHADING[w.shade].f;
      if (w.exp === 'outside') {
        c.walls += wallU * (gross - winA) * (dT + time.wall[o] * wallColor * sun);
        c.winHeat += g.U * winA * dT;
        c.winSun += winA * g.SHGC * time.win[o] * sun * sh;
      } else {
        // Next to an unconditioned space that is warmer than the room but cooler than outside.
        c.walls += wallU * (gross - winA) * dT * exp;
        c.winHeat += g.U * winA * dT * exp;
      }
    }

    // Roof or ceiling
    const area = room.length * room.width;
    if (room.ceiling === 'roof') {
      const r = ROOFS[room.roofType];
      const excess = (r.heavy ? time.roofHeavy : time.roofLight) * COLORS[room.roofColor].f * sun;
      c.roof = r.U * area * (dT + excess);
    } else {
      c.roof = 3.0 * area * dT * 0.15;   // another (non-AC) floor above
    }
    if (room.floorOpen) c.roof += 3.0 * area * dT * 0.4; // open parking / stilts below

    // People
    const act = ACTIVITY[room.activity];
    c.people = room.people * (act.s + act.l);
    latent += room.people * act.l;

    // Lights and appliances
    c.lights = room.lightingW == null ? 4 * area : room.lightingW;
    for (const [k, n] of Object.entries(room.appliances || {})) {
      if (APPLIANCES[k]) c.appliances += (Number(n) || 0) * APPLIANCES[k].W;
    }

    // Outside air leaking in
    const V = (LEAKAGE[room.leakage].ach * area * room.height) / 3600;   // m³/s
    const airS = 1210 * V * dT;
    const airL = 2940000 * V * Math.max(0, wOut - wIn);
    c.air = airS + airL;
    latent += airL;

    for (const k in c) c[k] = Math.max(0, c[k]);  // a component can't cool the room in this model
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    return { time: time.key, monsoon, To, components: c, total, latent, sensible: total - latent };
  }

  function sizeFor(loadW, s) {
    const designKW = (loadW * s.safety) / 1000;
    const tr = designKW / TR_KW;
    // Fixed-capacity ratings are at 35 °C outside; in hotter weather an AC delivers less.
    const derate = s.db > 35 ? Math.max(0.8, 1 - 0.015 * (s.db - 35)) : 1;
    const ratedTR = tr / derate;
    const units = ratedTR > SIZES[SIZES.length - 1] ? Math.ceil(ratedTR / SIZES[SIZES.length - 1]) : 1;
    const perUnit = ratedTR / units;
    const size = SIZES.find((x) => x >= perUnit * 0.97) || SIZES[SIZES.length - 1];
    return { designKW, tr, derate, ratedTR, size, units };
  }

  function annualEnergy(loadW, room, s, iseer) {
    const hours = (room.hoursPerDay || 0) * (s.daysPerYear || 0);
    const kWh = ((loadW / 1000) * s.partLoad * hours) / iseer;
    return { kWh, cost: kWh * s.tariff, hours };
  }

  function calcRoom(room, settings) {
    const s = Object.assign(defaultSettings(), settings || {});
    const used = TIMES.filter((t) => room.usage && room.usage[t.key]);
    const times = used.length ? used : TIMES;
    const cases = [];
    for (const monsoon of [false, true]) for (const t of TIMES) cases.push(loadAt(room, s, t, monsoon));
    const relevant = cases.filter((c) => times.some((t) => t.key === c.time));
    const peak = relevant.reduce((a, b) => (b.total > a.total ? b : a));
    const sizing = sizeFor(peak.total, s);
    const energyA = annualEnergy(peak.total, room, s, s.compareISEER.a);
    const energyB = annualEnergy(peak.total, room, s, s.compareISEER.b);
    const saving = energyA.cost - energyB.cost;
    return {
      peak, cases, sizing,
      area: room.length * room.width,
      wattsPerM2: peak.total / (room.length * room.width),
      shr: peak.sensible / peak.total,
      energy: { a: energyA, b: energyB, saving, paybackYears: saving > 0 ? s.priceExtra / saving : Infinity },
      outdoorRH: rhFrom(peak.monsoon ? s.mdb : s.db, wFromWB(peak.monsoon ? s.mdb : s.db, peak.monsoon ? s.mwb : s.wb))
    };
  }

  /** "What if" improvements, each recalculated in full so their effects are real, not guessed. */
  function improvements(room, settings) {
    const s = Object.assign(defaultSettings(), settings || {});
    const base = calcRoom(room, s);
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const sunnyWindows = ORIENT.some((o) => room.walls[o].exp === 'outside' && room.walls[o].win > 0);
    const ideas = [];
    const add = (key, title, how, r2, s2) => {
      const res = calcRoom(r2 || room, s2 || s);
      const savedW = base.peak.total - res.peak.total;
      const savedRs = base.energy.a.cost - res.energy.a.cost;
      if (savedRs > 1 || savedW > 20) ideas.push({ key, title, how, savedW, savedRs, newSize: res.sizing.size, newUnits: res.sizing.units });
    };
    if (s.indoorT < 26) add('temp', 'Set the AC to 26 °C', 'Each degree warmer cuts the load. Use a ceiling fan with it and 26 °C feels like 24.', null, { ...s, indoorT: 26 });
    if (sunnyWindows) {
      const r = clone(room);
      ORIENT.forEach((o) => { if (r.walls[o].win > 0 && SHADING[r.walls[o].shade].f > 0.45) r.walls[o].shade = 'heavy'; });
      add('curtains', 'Thick or blackout curtains', 'Stops sunlight before it turns into heat inside the room.', r);
      const r2 = clone(room);
      ORIENT.forEach((o) => { if (r2.walls[o].win > 0) r2.walls[o].glass = 'reflective'; });
      add('film', 'Sun-control film on windows', 'A reflective film blocks most of the sun’s heat but still lets light in.', r2);
    }
    if (room.ceiling === 'roof') {
      if (room.roofColor !== 'white') { const r = clone(room); r.roofColor = 'white'; add('coolroof', 'White cool-roof paint on the terrace', 'A white roof reflects sunlight, so the slab above you stays much cooler.', r); }
      if (room.roofType !== 'rccInsul') { const r = clone(room); r.roofType = 'rccInsul'; add('insulate', 'Insulate the roof', 'Insulation boards or a false ceiling with insulation keep the slab’s heat out.', r); }
    }
    if (room.leakage !== 'tight') { const r = clone(room); r.leakage = 'tight'; add('seal', 'Seal gaps and keep the door shut', 'Weather strips on doors and windows stop hot, humid air leaking in.', r); }
    return ideas.sort((a, b) => b.savedRs - a.savedRs || b.savedW - a.savedW);
  }

  return {
    calcRoom, improvements, defaultRoom, defaultSettings, wFromWB, wFromRH, rhFrom,
    CITIES, TIMES, WALLS, ROOFS, COLORS, GLASS, SHADING, ACTIVITY, LEAKAGE, EXPOSURE, APPLIANCES, STARS, SIZES, ORIENT, TR_KW
  };
});
