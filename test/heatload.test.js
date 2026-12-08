// Checks the heat-load engine against hand calculations and known reference values.
// Run in a browser by opening test/index.html, or with Node: node test/heatload.test.js
const isNode = typeof require === 'function' && typeof window === 'undefined';
const H = isNode ? require('../heatload.js') : window.HeatLoad;
const log = (line) => { console.log(line); if (!isNode) document.getElementById('out').textContent += line + '\n'; };
const ok = (v, msg) => { if (!v) throw new Error(msg); };
const close = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);
let passed = 0, failed = 0;
const test = (name, fn) => { try { fn(); passed++; log('✓ ' + name); } catch (e) { failed++; log('✗ ' + name + ' — ' + e.message); } };
const clone = (o) => JSON.parse(JSON.stringify(o));

// A plain box: no windows, no sun effects to isolate single terms.
function box() {
  const r = H.defaultRoom('Test');
  r.length = 4; r.width = 3; r.height = 3;
  for (const o of H.ORIENT) r.walls[o] = { exp: 'ac', win: 0, glass: 'single', shade: 'none' };
  r.ceiling = 'room'; r.floorOpen = false; r.people = 0; r.lightingW = 0;
  r.appliances = {}; r.leakage = 'tight';
  r.usage = { morning: false, afternoon: true, evening: false, night: false };
  return r;
}
const S = { ...H.defaultSettings(), db: 40, wb: 24, mdb: 30, mwb: 20, indoorT: 25, indoorRH: 50 };

test('Psychrometrics: 24 °C / 50 % RH ≈ 0.0093 kg/kg', () => {
  close(H.wFromRH(24, 50), 0.00932, 0.0002, 'humidity ratio');
});
test('Psychrometrics: wet bulb = dry bulb means saturated air', () => {
  close(H.rhFrom(30, H.wFromWB(30, 30)), 100, 0.5, 'RH');
});
test('Psychrometrics: 35 °C DB / 24 °C WB ≈ 0.0140 kg/kg (psychrometric chart)', () => {
  close(H.wFromWB(35, 24), 0.0140, 0.0004, 'humidity ratio');
});

test('One outside north wall in the afternoon = U·A·(ΔT + solar excess)', () => {
  const r = box(); r.walls.N.exp = 'outside';
  const res = H.calcRoom(r, S);
  const c = res.peak.components;
  // Peak is the summer afternoon case: ΔT = 40 − 25 = 15 K, north excess 2 K × medium colour 1.0.
  const ceilingTerm = 3.0 * 12 * 15 * 0.15;
  const leak = 1210 * (0.5 * 36 / 3600) * 15;
  close(c.walls, 2.0 * (4 * 3) * (15 + 2), 1e-6, 'wall');
  close(c.roof, ceilingTerm, 1e-6, 'ceiling');
  ok(Math.abs(c.air - (leak + 2940000 * (0.5 * 36 / 3600) * (H.wFromWB(40, 24) - H.wFromRH(25, 50)))) < 1e-6, 'air leakage');
});

test('West window gets full sun at 3 pm but none at 10 pm', () => {
  const r = box(); r.walls.W = { exp: 'outside', win: 2, glass: 'single', shade: 'none' };
  const day = H.calcRoom(r, S).peak.components;
  close(day.winSun, 2 * 0.82 * 500, 1e-6, 'afternoon solar gain');
  r.usage = { morning: false, afternoon: false, evening: false, night: true };
  const night = H.calcRoom(r, S).peak.components;
  close(night.winSun, 0, 1e-9, 'night solar gain');
});

test('People add sensible + latent heat exactly', () => {
  const r = box();
  const a = H.calcRoom(r, S).peak.total;
  r.people = 3; r.activity = 'seated';
  const b = H.calcRoom(r, S).peak.total;
  close(b - a, 3 * (70 + 45), 1e-6, 'people load');
});

test('Wall shared with another AC room adds nothing', () => {
  const r = box();
  close(H.calcRoom(r, S).peak.components.walls, 0, 1e-9, 'walls');
});

test('Sizing: load → tons with safety factor and heat derating', () => {
  const r = box(); r.appliances = { other: 3000 };   // exactly 3 kW of heat, plus small ceiling/leak terms
  const res = H.calcRoom(r, S);
  const tr = (res.peak.total * 1.1 / 1000) / 3.517;
  close(res.sizing.tr, tr, 1e-9, 'tons');
  close(res.sizing.derate, 1 - 0.015 * 5, 1e-9, 'derate at 40 °C');
  ok(res.sizing.size >= res.sizing.ratedTR * 0.97, 'chosen size covers the load');
});

test('Typical 12 m² top-floor Delhi bedroom needs 1.5 ton, middle floor needs ~1 ton', () => {
  const r = H.defaultRoom('Bedroom');
  r.length = 4; r.width = 3; r.height = 3;
  r.walls.W = { exp: 'outside', win: 1.5, glass: 'single', shade: 'none' };
  r.walls.S = { exp: 'nonac', win: 0, glass: 'single', shade: 'none' };
  r.usage = { morning: false, afternoon: true, evening: true, night: true };
  r.activity = 'seated';
  const s = { ...H.defaultSettings(), city: 'Delhi', db: 43, wb: 24, mdb: 35, mwb: 28 };
  const top = H.calcRoom(r, s);
  ok(top.sizing.size === 1.5, `top floor size ${top.sizing.size}`);
  const mid = clone(r); mid.ceiling = 'room';
  const m = H.calcRoom(mid, s);
  ok(m.sizing.size <= 1.0, `middle floor size ${m.sizing.size}`);
});

test('Energy: kWh = load × part-load × hours ÷ ISEER, and 5★ costs less than 3★', () => {
  const r = box(); r.appliances = { other: 2000 }; r.hoursPerDay = 10;
  const s = { ...S, daysPerYear: 200, partLoad: 0.5, tariff: 10 };
  const res = H.calcRoom(r, s);
  const kWh = (res.peak.total / 1000) * 0.5 * 2000 / s.compareISEER.a;
  close(res.energy.a.kWh, kWh, 1e-6, 'kWh');
  close(res.energy.a.cost, kWh * 10, 1e-6, 'cost');
  ok(res.energy.b.cost < res.energy.a.cost, 'better rating is cheaper to run');
});

test('Improvements: each idea really lowers the load or the bill', () => {
  const r = H.defaultRoom('Bedroom');
  r.walls.W = { exp: 'outside', win: 2, glass: 'single', shade: 'none' };
  r.usage.afternoon = true;
  const base = H.calcRoom(r, H.defaultSettings());
  const ideas = H.improvements(r, H.defaultSettings());
  ok(ideas.length >= 4, 'several ideas');
  ideas.forEach((i) => ok(i.savedRs > 0 || i.savedW > 0, i.key));
  ok(ideas.some((i) => i.key === 'coolroof'), 'cool roof suggested for a top-floor room');
  ok(base.peak.total > 0, 'base load');
});

log(`\n${passed} passed, ${failed} failed`);
if (isNode && failed) process.exit(1);
