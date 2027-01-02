/* PadelBros Turniere – Rechenkern: Auslosung, Rangliste, Gruppen, KO, Champions-League-Modus.
   Reine Funktionen ohne Oberfläche und ohne Datenbank. Getestet mit: node scripts/test-tournaments.mjs
   ACHTUNG: Diese Datei gibt es zweimal (turnier/ und app/tour/), weil es zwei getrennte Webseiten sind.
   Geändert wird nur turnier/, danach scripts/sync-tour.sh ausführen.

   Begriffe
     Spieler   { no, level, gender, team, extra }     no = Startnummer (eindeutig im Event)
     Spiel     { k, rn, kd, g, kr, p, a:[no,no], b:[no,no], ta, tb, c, cs, s, x, y, st }
               k Schlüssel, rn Runde, kd Art (runde|gruppe|liga|ko|trost|platz3), g Gruppe (im KO: 1 Gold, 2 Silber, 3 Bronze),
               kr KO-Runde (Teams in der Runde), p Reihenfolge, ta/tb Teamnummern, c Feld, cs erlaubte Felder (leer: alle), s Status, x:y Ergebnis, st Sätze
     Phase     { no, mode, set, teams:[[no,no],…] }   Teamnummer = Position in teams + 1 */
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.TourEngine = make(); })(typeof self !== "undefined" ? self : this, function () {
"use strict";

const ROUND = ["americano", "mexicano", "king"];            // Runde für Runde ausgelost
const isRound = m => ROUND.includes(m);                      // alles andere: fester Spielplan, freie Felder füllen sich von selbst
const KO = ["ko", "onepoint"], isKo = m => KO.includes(m);      // reine KO-Turniere. One Point Challenge: jedes Spiel ist genau ein Punkt
const DONE = ["fertig"];
const done = m => DONE.includes(m.s) && m.x != null && m.y != null;
const range = n => Array.from({ length: n }, (_, i) => i);

/* ---------------------------------------------------------------- Zufall (mit Startwert wiederholbar) */
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lot = (seed, no) => rng((seed || 1) * 7919 + no * 104729)();   // Los: für jeden Spieler fest, aber zufällig
function shuffle(L, r) { const a = L.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const pk = (a, b) => a < b ? a * 100000 + b : b * 100000 + a;

/* ---------------------------------------------------------------- Was bisher gespielt wurde */
function history(matches) {
  const games = {}, partner = {}, opp = {}, last = {}, meet = {};
  const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
  for (const m of matches) {
    if (!m.a || !m.b || m.s === "abgebrochen" || m.s === "frei") continue;
    for (const p of [...m.a, ...m.b]) { inc(games, p); last[p] = Math.max(last[p] || 0, m.rn || 0); }
    for (const t of [m.a, m.b]) if (t.length === 2) inc(partner, pk(t[0], t[1]));
    for (const p of m.a) for (const q of m.b) inc(opp, pk(p, q));
    if (m.ta && m.tb) inc(meet, pk(m.ta, m.tb));
  }
  return { games, partner, opp, last, meet };
}
// Wer spielt als Nächstes? Wer am wenigsten gespielt hat, dann wer am längsten pausiert, dann das Los.
function pickOrder(players, H, r) {
  const g = p => (H.games[p.no] || 0) + (p.extra || 0), tie = Object.fromEntries(players.map(p => [p.no, r()]));
  return players.slice().sort((a, b) => g(a) - g(b) || (H.last[a.no] || 0) - (H.last[b.no] || 0) || tie[a.no] - tie[b.no]);
}
function pickPlayers(players, courts, H, r, mixed) {
  const ord = pickOrder(players, H, r);
  if (!mixed) { const c = Math.min(courts, Math.floor(ord.length / 4)); return { c, in: ord.slice(0, 4 * c) }; }
  const w = ord.filter(p => p.gender === "w"), m = ord.filter(p => p.gender === "m"), c = Math.min(courts, Math.floor(w.length / 2), Math.floor(m.length / 2));
  return { c, in: [...w.slice(0, 2 * c), ...m.slice(0, 2 * c)] };
}

/* ---------------------------------------------------------------- Paarungen suchen: möglichst keine doppelten Partner, dann keine doppelten Gegner */
function bestTables(sel, c, H, r, mixed, balance) {
  const lv = p => p.level == null ? 2.5 : +p.level;
  const cost4 = (q) => {                                     // q = [a1,a2,b1,b2]
    const P = (x, y) => { const n = H.partner[pk(x.no, y.no)] || 0; return n * n * 1000 + n * 1000; }, O = (x, y) => { const n = H.opp[pk(x.no, y.no)] || 0; return n * n * 20; };
    return P(q[0], q[1]) + P(q[2], q[3]) + O(q[0], q[2]) + O(q[0], q[3]) + O(q[1], q[2]) + O(q[1], q[3]) + (balance ? Math.abs(lv(q[0]) + lv(q[1]) - lv(q[2]) - lv(q[3])) * 2 : 0);
  };
  const n = 4 * c; let best = null, bestCost = Infinity;
  for (let start = 0; start < 6 && bestCost > (balance ? c * 2 : 0); start++) {
    let L;
    if (mixed) { const w = shuffle(sel.filter(p => p.gender === "w"), r), m = shuffle(sel.filter(p => p.gender === "m"), r); L = range(n).map(i => i % 2 ? m[(i - 1) / 2] : w[i / 2]); }
    else L = shuffle(sel, r);
    const T = range(c).map(t => cost4(L.slice(4 * t, 4 * t + 4))); let sum = T.reduce((x, y) => x + y, 0), idle = 0;
    const limit = 600 + n * 60;
    while (idle < limit && sum > 0) {
      const i = Math.floor(r() * n); let j = Math.floor(r() * n); if (mixed && (i - j) % 2) j = (j + 1) % n;
      const ti = i >> 2, tj = j >> 2; if (i === j) { idle++; continue; }
      [L[i], L[j]] = [L[j], L[i]];
      const ci = cost4(L.slice(4 * ti, 4 * ti + 4)), cj = ti === tj ? 0 : cost4(L.slice(4 * tj, 4 * tj + 4)), d = ci + cj - T[ti] - (ti === tj ? 0 : T[tj]);
      if (d < -1e-9) { T[ti] = ci; if (ti !== tj) T[tj] = cj; sum += d; idle = 0; }
      else { if (d > 1e-9 || r() < .5) [L[i], L[j]] = [L[j], L[i]]; else { T[ti] = ci; if (ti !== tj) T[tj] = cj; } idle++; }
    }
    if (sum < bestCost) { bestCost = sum; best = L.slice(); }
  }
  return range(c).map(t => best.slice(4 * t, 4 * t + 4).map(p => p.no));
}
const mk = (rn, i, a, b, extra) => ({ k: `r${rn}-${i + 1}`, rn, kd: "runde", p: i, a, b, ...extra });

/* ---------------------------------------------------------------- Nächste Runde: Americano, Mexicano, King of the Court */
// ctx: { mode, fixed, mixed, players, teams, matches (dieser Phase), courts (Anzahl), round, seed, level (nach Level setzen) } → [Spiele]
function nextRound(ctx) {
  const r = rng((ctx.seed || 1) * 31 + ctx.round * 1009 + (ctx.shuffle || 0) * 7), H = history(ctx.matches);
  if (ctx.fixed) return nextRoundTeams(ctx, H, r);
  const P = ctx.players, byNo = Object.fromEntries(P.map(p => [p.no, p]));
  if (ctx.mode === "king" && ctx.round > 1) return kingNext(ctx, H, r, byNo);
  const { c, in: sel } = pickPlayers(P, ctx.courts, H, r, ctx.mixed);
  if (!c) return [];
  if (ctx.mode === "americano" || (ctx.round === 1 && !ctx.level && ctx.mode !== "king")) return bestTables(sel, c, H, r, ctx.mixed, false).map((q, i) => mk(ctx.round, i, [q[0], q[1]], [q[2], q[3]]));
  // Mexicano (und erste Runde King): nach Rangliste bzw. Level in Vierergruppen, 1 und 4 gegen 2 und 3
  const rank = ctx.round === 1 ? {} : Object.fromEntries(ranking(ctx).map((x, i) => [x.no, i]));
  const key = p => ctx.round === 1 ? (ctx.level ? -(p.level == null ? 2.5 : p.level) : 0) : rank[p.no] ?? 1e6, tie = Object.fromEntries(sel.map(p => [p.no, r()]));
  const sort = L => L.slice().sort((a, b) => key(a) - key(b) || tie[a.no] - tie[b.no]);
  const lastPairs = new Set(ctx.matches.filter(m => m.rn === ctx.round - 1).flatMap(m => [pk(...m.a), pk(...m.b)]));
  if (ctx.mixed) {
    const w = sort(sel.filter(p => p.gender === "w")), m = sort(sel.filter(p => p.gender === "m"));
    return range(c).map(i => { let [w1, w2, m1, m2] = [w[2 * i], w[2 * i + 1], m[2 * i], m[2 * i + 1]].map(p => p.no); if (lastPairs.has(pk(w1, m2)) || lastPairs.has(pk(w2, m1))) [m1, m2] = [m2, m1]; return mk(ctx.round, i, [w1, m2], [w2, m1]); });
  }
  const L = sort(sel).map(p => p.no);
  return range(c).map(i => { const q = L.slice(4 * i, 4 * i + 4), opt = [[[q[0], q[3]], [q[1], q[2]]], [[q[0], q[2]], [q[1], q[3]]], [[q[0], q[1]], [q[2], q[3]]]];
    const rep = ([a, b]) => (H.partner[pk(...a)] || 0) + (H.partner[pk(...b)] || 0), just = ([a, b]) => lastPairs.has(pk(...a)) || lastPairs.has(pk(...b));
    const o = rep(opt[1]) < rep(opt[0]) ? opt[1] : opt[0]; return mk(ctx.round, i, ...(just(o) ? opt.find(x => !just(x)) || o : o)); });
}
const winners = m => m.x > m.y || (m.x === m.y) ? [m.a, m.b, m.ta, m.tb] : [m.b, m.a, m.tb, m.ta];
// King of the Court: Sieger ein Feld hoch, Verlierer eins runter; die Bank kommt unten rein
function kingNext(ctx, H, r, byNo) {
  const prev = ctx.matches.filter(m => m.rn === ctx.round - 1 && m.s !== "abgebrochen").sort((a, b) => a.p - b.p);
  const here = p => !!byNo[p], groups = prev.map(() => ({ up: [], down: [] })), n = prev.length;   // Plätze der neuen Runde
  const box = range(Math.max(n, 1)).map(() => []);
  prev.forEach((m, i) => { const [w, l] = done(m) ? winners(m) : [m.a, m.b]; box[Math.max(0, i - 1)].push(...w.filter(here).map(no => ({ no, from: i, won: true }))); box[Math.min(n - 1, i + 1)].push(...l.filter(here).map(no => ({ no, from: i, won: false }))); });
  const seated = new Set(box.flat().map(x => x.no)), bench = pickOrder(ctx.players.filter(p => !seated.has(p.no)), H, r);
  // Reihenfolge von oben nach unten; Lücken (Ausfälle) rücken von unten nach
  let line = box.flatMap((b, i) => b.sort((x, y) => Number(y.won && y.from <= i) - Number(x.won && x.from <= i)).map(x => ({ ...x, at: i })));
  const mixed = ctx.mixed, g = no => byNo[no].gender;
  const total = ctx.players.length, c = mixed ? Math.min(ctx.courts, Math.floor(ctx.players.filter(p => p.gender === "w").length / 2), Math.floor(ctx.players.filter(p => p.gender === "m").length / 2)) : Math.min(ctx.courts, Math.floor(total / 4));
  if (!c) return [];
  // Wer muss auf die Bank? Zuerst die Verlierer des untersten Felds, dann die Absteiger dorthin. Höchstens 4 pro Runde, bei einem Feld 2.
  const outN = Math.min(bench.length, n > 1 ? 4 : 2), bottom = line.filter(x => x.at === n - 1).sort((x, y) => (x.won - y.won) || (y.from - x.from) || (H.games[y.no] || 0) - (H.games[x.no] || 0));
  const inc = [], out = new Set();
  for (const b of bench) { if (inc.length >= outN) break; const o = bottom.find(x => !out.has(x.no) && !x.won && (!mixed || g(x.no) === b.gender)) || (n > 1 ? bottom.find(x => !out.has(x.no) && (!mixed || g(x.no) === b.gender)) : null); if (!o) continue; out.add(o.no); inc.push(b.no); }
  line = line.filter(x => !out.has(x.no)).map(x => x.no).concat(inc);
  for (const no of [...bench.map(b => b.no), ...out]) if (!line.includes(no)) line.push(no);   // Lücken durch Ausfälle oder mehr Felder: Bank füllt auf
  let quads;
  if (mixed) { const w = line.filter(no => g(no) === "w"), m = line.filter(no => g(no) === "m"); quads = range(c).map(i => [w[2 * i], w[2 * i + 1], m[2 * i], m[2 * i + 1]]); }
  else quads = range(c).map(i => line.slice(4 * i, 4 * i + 4));
  const lastPairs = new Set(prev.flatMap(m => [pk(...m.a), pk(...m.b)]));
  return quads.map((q, i) => {                                               // Partner trennen, die eben zusammen gespielt haben
    const opt = mixed ? [[[q[0], q[2]], [q[1], q[3]]], [[q[0], q[3]], [q[1], q[2]]]] : [[[q[0], q[2]], [q[1], q[3]]], [[q[0], q[3]], [q[1], q[2]]], [[q[0], q[1]], [q[2], q[3]]]];
    const cost = ([a, b]) => (lastPairs.has(pk(...a)) || lastPairs.has(pk(...b)) ? 1000 : 0) + 10 * ((H.partner[pk(...a)] || 0) + (H.partner[pk(...b)] || 0)) + r();
    const o = opt.map(x => [cost(x), x]).sort((x, y) => x[0] - y[0])[0][1]; return mk(ctx.round, i, o[0], o[1]);
  });
}
// Dasselbe mit festen Partnern: zwei Teams pro Feld
function nextRoundTeams(ctx, H, r) {
  const act = new Set(ctx.players.map(p => p.no)), T = ctx.teams.map((t, i) => ({ no: i + 1, t, extra: Math.max(0, ...t.map(n => ctx.players.find(p => p.no === n)?.extra || 0)), level: teamLevel(t, ctx.players) })).filter(x => x.t.length === 2 && x.t.every(n => act.has(n)));
  const G = {}, last = {}; for (const m of ctx.matches) if (m.ta && m.s !== "abgebrochen") for (const t of [m.ta, m.tb]) { G[t] = (G[t] || 0) + 1; last[t] = Math.max(last[t] || 0, m.rn); }
  const c = Math.min(ctx.courts, Math.floor(T.length / 2)); if (!c) return [];
  const byNo = Object.fromEntries(T.map(x => [x.no, x])), out = (i, a, b) => mk(ctx.round, i, byNo[a].t, byNo[b].t, { ta: a, tb: b });
  const order = L => { const tie = Object.fromEntries(L.map(x => [x.no, r()])); return L.slice().sort((a, b) => ((G[a.no] || 0) + a.extra) - ((G[b.no] || 0) + b.extra) || (last[a.no] || 0) - (last[b.no] || 0) || tie[a.no] - tie[b.no]); };
  if (ctx.mode === "king" && ctx.round > 1) {
    const prev = ctx.matches.filter(m => m.rn === ctx.round - 1 && m.s !== "abgebrochen").sort((a, b) => a.p - b.p), n = prev.length, box = range(Math.max(n, 1)).map(() => []);
    prev.forEach((m, i) => { const [, , w, l] = done(m) ? winners(m) : [0, 0, m.ta, m.tb]; if (byNo[w]) box[Math.max(0, i - 1)].push({ no: w, won: 1 }); if (byNo[l]) box[Math.min(n - 1, i + 1)].push({ no: l, won: 0, from: i }); });
    let line = box.flat(); const seat = new Set(line.map(x => x.no)), bench = order(T.filter(x => !seat.has(x.no)));
    const outN = Math.min(bench.length, n > 1 ? 2 : 1), gone = line.slice(-2).sort((x, y) => x.won - y.won || (y.from || 0) - (x.from || 0)).slice(0, outN).map(x => x.no);
    line = line.filter(x => !gone.includes(x.no)).map(x => x.no).concat(bench.map(x => x.no), gone);
    return range(c).map(i => out(i, line[2 * i], line[2 * i + 1]));
  }
  const sel = order(T).slice(0, 2 * c);
  if ((ctx.mode === "americano") || (ctx.round === 1 && !ctx.level)) {       // am seltensten gegeneinander gespielt
    let best, bc = Infinity;
    for (let s = 0; s < 40 && bc > 0; s++) { const L = shuffle(sel, r); let ch = true; const cost = i => { const n = H.meet[pk(L[2 * i].no, L[2 * i + 1].no)] || 0; return n * n; };
      while (ch) { ch = false; for (let i = 0; i < 2 * c; i++) for (let j = i + 1; j < 2 * c; j++) { const a = i >> 1, b = j >> 1; if (a === b) continue; const o = cost(a) + cost(b); [L[i], L[j]] = [L[j], L[i]]; if (cost(a) + cost(b) < o) ch = true; else [L[i], L[j]] = [L[j], L[i]]; } }
      const t = range(c).reduce((x, i) => x + cost(i), 0); if (t < bc) { bc = t; best = L.slice(); } }
    return range(c).map(i => out(i, best[2 * i].no, best[2 * i + 1].no));
  }
  const rank = ctx.round === 1 ? {} : Object.fromEntries(ranking(ctx).map((x, i) => [x.team, i]));
  const L = sel.sort((a, b) => ctx.round === 1 ? (b.level - a.level) : (rank[a.no] ?? 1e6) - (rank[b.no] ?? 1e6)).map(x => x.no);
  if (ctx.mode === "mexicano") for (let i = 0; i + 3 < L.length; i += 2) { const lastMet = ctx.matches.some(m => m.rn === ctx.round - 1 && pk(m.ta, m.tb) === pk(L[i], L[i + 1])); if (lastMet) [L[i + 1], L[i + 2]] = [L[i + 2], L[i + 1]]; }
  return range(c).map(i => out(i, L[2 * i], L[2 * i + 1]));
}

/* ---------------------------------------------------------------- Rangliste */
// Punkte pro Spiel (bei Sätzen: gewonnene Spiele). Gleichstand: Siegquote, bestes Einzelergebnis, Los.
const gamesOf = m => m.st?.length ? m.st.reduce((s, [a, b]) => [s[0] + (a >= 10 || b >= 10 ? +(a > b) : a), s[1] + (a >= 10 || b >= 10 ? +(b > a) : b)], [0, 0]) : [m.x, m.y];
function stats(units, matches, sidesOf) {
  const S = Object.fromEntries(units.map(u => [u, { u, games: 0, wins: 0, draws: 0, pts: 0, against: 0, best: 0 }]));
  for (const m of matches) { if (!done(m)) continue; const [ga, gb] = gamesOf(m), [A, B] = sidesOf(m);
    for (const [L, f, g, w] of [[A, ga, gb, m.x > m.y], [B, gb, ga, m.y > m.x]]) for (const u of L) { const s = S[u]; if (!s) continue; s.games++; s.pts += f; s.against += g; s.best = Math.max(s.best, f); if (m.x === m.y) s.draws++; else if (w) s.wins++; } }
  return S;
}
const median = L => { const a = L.slice().sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
function ranking(ctx) {
  const fixed = ctx.fixed, matches = ctx.matches, units = fixed ? ctx.teams.map((_, i) => i + 1) : ctx.players.map(p => p.no);
  const S = stats(units, matches, m => fixed ? [[m.ta], [m.tb]] : [m.a, m.b]), L = Object.values(S), need = median(L.map(s => s.games).filter(Boolean)) / 2;
  for (const s of L) { s.avg = s.games ? s.pts / s.games : 0; s.rate = s.games ? (s.wins + s.draws / 2) / s.games : 0; s.ok = s.games > 0 && s.games >= need; s.lot = lot(ctx.seed, s.u); if (fixed) s.team = s.u; else s.no = s.u; }
  if (ctx.mode === "king") {                                 // Leiter: Es zählt, auf welchem Feld man zuletzt gespielt hat
    const pos = {}; for (const m of matches.filter(done).sort((a, b) => a.rn - b.rn)) { const w = fixed ? [m.ta, m.tb] : [m.a, m.b]; [].concat(w[0]).forEach(u => pos[u] = { c: m.p, l: m.x >= m.y ? 0 : 1, r: m.rn }); [].concat(w[1]).forEach(u => pos[u] = { c: m.p, l: m.y > m.x ? 0 : 1, r: m.rn }); }
    for (const s of L) { s.court = pos[s.u] ? pos[s.u].c + 1 : null; s.ok = !!pos[s.u]; }
    const maxR = Math.max(0, ...Object.values(pos).map(p => p.r));
    L.sort((a, b) => b.ok - a.ok || (a.ok ? (pos[b.u].r === maxR) - (pos[a.u].r === maxR) || pos[a.u].c - pos[b.u].c || pos[a.u].l - pos[b.u].l || pos[b.u].r - pos[a.u].r : 0) || b.avg - a.avg || b.rate - a.rate || a.lot - b.lot);
  } else L.sort((a, b) => b.ok - a.ok || b.avg - a.avg || b.rate - a.rate || b.best - a.best || a.lot - b.lot);
  let rank = 0; for (const s of L) s.rank = s.ok ? ++rank : null;
  return L;
}
// Tabelle für Gruppen, Liga und Jeder gegen jeden: Siege (bei ungleich vielen Spielen: Siegquote), direkter Vergleich, Differenz, Los
function table(teams, matches, seed) {
  const S = stats(teams, matches, m => [[m.ta], [m.tb]]), L = Object.values(S);
  for (const s of L) { s.team = s.u; s.score = s.wins + s.draws / 2; s.diff = s.pts - s.against; s.lot = lot(seed, s.u); }
  L.sort((a, b) => b.score - a.score);
  const out = [];
  for (let i = 0; i < L.length;) {
    let j = i; while (j < L.length && L[j].score === L[i].score) j++;
    const G = L.slice(i, j), set = new Set(G.map(s => s.u)), D = stats([...set], matches.filter(m => set.has(m.ta) && set.has(m.tb)), m => [[m.ta], [m.tb]]);
    const full = G.length > 1 && G.every(s => D[s.u].games === G.length - 1);        // nur wenn alle gegeneinander gespielt haben
    for (const s of G) s.direct = full ? D[s.u].wins + D[s.u].draws / 2 : 0;
    G.sort((a, b) => b.direct - a.direct || b.diff - a.diff || b.pts - a.pts || a.lot - b.lot); out.push(...G); i = j;
  }
  out.forEach((s, i) => { s.rank = i + 1; s.ok = true; });
  return out;
}

/* ---------------------------------------------------------------- Teams bilden */
const teamLevel = (t, players) => { const L = t.map(n => players.find(p => p.no === n)?.level).filter(x => x != null).map(Number); return L.length ? L.reduce((a, b) => a + b, 0) / L.length : 2.5; };
// Vorhandene Teams bleiben, der Rest wird ausgeglichen gepaart (stark mit schwach, bei Mixed Frau mit Mann)
function makeTeams(players, mixed, seed, order) {
  const by = {}, single = []; for (const p of players) if (p.team) (by[p.team] = by[p.team] || []).push(p); else single.push(p);
  const teams = []; for (const t of Object.values(by)) if (t.length === 2) teams.push(t.map(p => p.no)); else single.push(...t);
  const r = rng(seed), tie = Object.fromEntries(single.map(p => [p.no, r()])), pos = order ? Object.fromEntries(order.map((n, i) => [n, i])) : null;
  const sort = L => L.slice().sort((a, b) => pos ? (pos[a.no] ?? 1e6) - (pos[b.no] ?? 1e6) : (b.level ?? 2.5) - (a.level ?? 2.5) || tie[a.no] - tie[b.no]), rest = [];
  if (mixed) { const w = sort(single.filter(p => p.gender === "w")), m = sort(single.filter(p => p.gender === "m")).reverse(), n = Math.min(w.length, m.length); const mm = m.slice(m.length - n); for (let i = 0; i < n; i++) teams.push([w[i].no, mm[i].no]); rest.push(...w.slice(n), ...m.slice(0, m.length - n), ...single.filter(p => !p.gender)); }
  else { const L = sort(single); if (L.length % 2) rest.push(L.pop()); while (L.length) teams.push([L.shift().no, L.pop().no]); }
  return { teams, rest: rest.map(p => p.no) };
}
// Setzliste: nach Level oder Los, liefert Teamnummern
function seedTeams(teams, players, by, seed) { const r = rng(seed), k = teams.map((t, i) => ({ no: i + 1, l: by === "level" ? teamLevel(t, players) : 0, t: r() })); return k.sort((a, b) => b.l - a.l || a.t - b.t).map(x => x.no); }

/* ---------------------------------------------------------------- Spielplan ordnen: niemand spielt zweimal direkt hintereinander, wenn es anders geht */
// on = Nummern der erlaubten Felder (ab 0), wenn eine Gruppe ihr eigenes Feld hat
function orderQueue(list, courts) {
  const left = list.slice(), out = [], last = {}; let wave = 0;
  while (left.length) {
    wave++; const busy = new Set(), take = [];
    for (let i = 0; i < courts && left.length; i++) {
      let bi = -1, bs = Infinity;
      left.forEach((m, k) => { if (busy.has(m.ta) || busy.has(m.tb) || (m.on && !m.on.includes(i))) return; const s = Math.max(last[m.ta] ?? -9, last[m.tb] ?? -9) * 100 + (last[m.ta] ?? -9) + (last[m.tb] ?? -9) + (m.p || 0) * .001; if (s < bs) { bs = s; bi = k; } });
      if (bi < 0) continue; const m = left.splice(bi, 1)[0]; busy.add(m.ta); busy.add(m.tb); take.push(m);
    }
    if (!take.length) take.push(...left.splice(0));
    for (const m of take) { last[m.ta] = last[m.tb] = wave; out.push(m); }
  }
  return out.map(({ on, ...m }, i) => ({ ...m, p: i }));
}
function roundRobin(ids) {                                   // Kreisverfahren → [[Runde, x, y], …]
  const L = ids.slice(); if (L.length % 2) L.push(null); const n = L.length, out = [];
  for (let r = 0; r < n - 1; r++) { for (let i = 0; i < n / 2; i++) { const a = L[i], b = L[n - 1 - i]; if (a != null && b != null) out.push([r, r % 2 ? b : a, r % 2 ? a : b]); } L.splice(1, 0, L.pop()); }
  return out;
}
const side = (teams, a, b) => ({ ta: a, tb: b, a: teams[a - 1], b: teams[b - 1] });

/* ---------------------------------------------------------------- Gruppenphase */
function groupCount(n, size) { return Math.max(1, Math.min(Math.floor(n / 3) || 1, Math.round(n / size))); }
const snake = (seeds, G) => { const list = range(G).map(() => []); seeds.forEach((t, i) => { const row = Math.floor(i / G), col = i % G; list[row % 2 ? G - 1 - col : col].push(t); }); return list; };      // Schlangenverfahren
// o: { count: Anzahl Gruppen, list: fertige Einteilung [[Team, …], …], own: erlaubte Felder je Gruppe [[0], [1], …] }
function groups(teams, seeds, size, courts, o = {}) {
  const list = o.list || snake(seeds, o.count ? Math.max(1, Math.min(o.count, Math.floor(teams.length / 2))) : groupCount(teams.length, size));
  const ms = list.flatMap((g, gi) => roundRobin(g).map(([r, a, b], i) => ({ k: `g${gi + 1}-${i + 1}`, kd: "gruppe", g: gi + 1, p: r * 1000 + gi, ...(o.own?.[gi]?.length ? { on: o.own[gi] } : {}), ...side(teams, a, b) })));
  return { groups: list, matches: orderQueue(ms, courts) };
}
function groupTables(phase, matches) {
  const by = {}; for (const m of matches) if (m.kd === "gruppe") { const s = by[m.g] = by[m.g] || new Set(); s.add(m.ta); s.add(m.tb); }
  return Object.keys(by).map(Number).sort((a, b) => a - b).map(g => ({ g, rows: table([...by[g]].sort((a, b) => a - b), matches.filter(m => m.kd === "gruppe" && m.g === g), phase.seed) }));
}
// Wer kommt weiter? Zuerst alle Gruppensieger (die besten vorn), dann die Zweiten …
function qualified(tables, adv) {
  const val = s => [s.games ? s.score / s.games : 0, s.games ? s.diff / s.games : 0], out = [], rest = [];
  const max = Math.max(...tables.map(t => t.rows.length));
  for (let r = 0; r < max; r++) { const L = tables.filter(t => t.rows[r]).map(t => ({ team: t.rows[r].team, g: t.g, r, v: val(t.rows[r]), lot: t.rows[r].lot })).sort((a, b) => b.v[0] - a.v[0] || b.v[1] - a.v[1] || a.lot - b.lot); (r < adv ? out : rest).push(...L); }
  return { in: out, out: rest };
}

/* ---------------------------------------------------------------- KO-Baum
   Der ganze Baum entsteht auf einmal. w = [Schlüssel, Seite] sagt, wohin der Sieger geht, la / lb wohin Seite A / B bei einer Niederlage geht.
   Die Datenbank setzt Sieger und Verlierer danach selbst ein (tour_finish_match). */
function seedSlots(n) { let L = [1]; while (L.length < n) { const s = L.length * 2 + 1; L = L.flatMap(x => [x, s - x]); } return L; }
function bracket(teams, seeds, opt = {}) {
  const pre = opt.prefix || "K", kd = opt.kd || "ko", T = seeds.length; if (T < 2) return [];
  let N = 1; while (N < T) N *= 2;
  let slots = seedSlots(N).map(s => s <= T ? seeds[s - 1] : null);
  if (opt.group && N > 2) {                                  // gleiche Gruppe nicht gleich wieder gegeneinander: schwächere Seite tauschen
    const g = opt.group, idx = range(N / 2).filter(i => slots[2 * i] && slots[2 * i + 1]), clash = i => g[slots[2 * i]] === g[slots[2 * i + 1]];
    for (const i of idx) if (clash(i)) for (const j of idx) { if (i === j) continue; const x = 2 * i + 1, y = 2 * j + 1; [slots[x], slots[y]] = [slots[y], slots[x]]; if (!clash(i) && !clash(j)) break; [slots[x], slots[y]] = [slots[y], slots[x]]; }
  }
  const M = {}, key = (n, i) => `${pre}${n}-${i}`, out = [];
  for (let n = N; n >= 2; n /= 2) for (let i = 0; i < n / 2; i++) { const m = { k: key(n, i), kd, kr: n, p: 0, i }; if (n > 2) m.w = [key(n / 2, i >> 1), i % 2 ? "b" : "a"]; M[m.k] = m; }
  const put = (m, s, t) => { m[s] = teams[t - 1]; m["t" + s] = t; }, bye = {};
  for (let i = 0; i < N / 2; i++) { const m = M[key(N, i)], [x, y] = [slots[2 * i], slots[2 * i + 1]];
    if (x && y) { put(m, "a", x); put(m, "b", y); out.push(m); } else { const [nk, s] = m.w; put(M[nk], s, x || y); bye[nk + s] = i; delete M[m.k]; } }
  for (let n = N / 2; n >= 2; n /= 2) for (let i = 0; i < n / 2; i++) out.push(M[key(n, i)]);
  if (opt.third && N >= 4 && T >= 4) { const t = { k: pre + "3", kd: "platz3", kr: 3, p: 0, i: 0 }; for (const i of [0, 1]) { const m = M[key(4, i)]; m.la = m.lb = [t.k, i ? "b" : "a"]; } out.splice(out.length - 1, 0, t); }
  if (opt.consolation && N >= 8) {                            // Trostrunde: Wer sein erstes Spiel verliert, spielt im B-Baum weiter
    const B = pre + "B", bk = (n, i) => `${B}${n}-${i}`, S = N / 2;       // Position i im ersten Durchgang gehört zu Platz i im B-Baum
    for (let n = S; n >= 2; n /= 2) for (let i = 0; i < n / 2; i++) { const m = { k: bk(n, i), kd: "trost", kr: n, p: 0, i }; if (n > 2) m.w = [bk(n / 2, i >> 1), i % 2 ? "b" : "a"]; M[m.k] = m; out.push(m); }
    for (let i = 0; i < N / 2; i++) { const d = [bk(S, i >> 1), i % 2 ? "b" : "a"], m = M[key(N, i)]; if (m) m.la = m.lb = d;
      else { const nm = M[key(N / 2, i >> 1)], s = i % 2 ? "b" : "a"; if (N / 2 === 4 && opt.third) M[d[0]][d[1] + "v"] = true; else nm["l" + s] = d; } }
  }
  // Reihenfolge: Runde für Runde, Trostrunde jeweils dahinter, Platz 3 vor dem Finale
  const rank = m => m.kd === "platz3" ? 2.5 : m.kd === "trost" ? m.kr * 2 === N ? N / 2 - .5 : m.kr + (m.kr === 2 ? 1.2 : -.5) : m.kr;
  return out.sort((a, b) => rank(b) - rank(a) || a.i - b.i).map((m, p) => ({ ...m, p }));
}
// Erste Runde von Hand: pairs = [[Team, Team], …] in Spielreihenfolge, rest = alle Teams in der Reihenfolge, in der freie Plätze gefüllt werden.
// Gibt die Setzliste für bracket() zurück, sodass genau diese Spiele entstehen. Wer nicht eingeteilt ist, bekommt zuerst die Freilose.
const firstRound = T => { if (T < 2) return []; const ids = range(T), ms = bracket(ids.map(i => [i]), ids.map(i => i + 1)), N = ms[0].kr; return ms.filter(m => m.kr === N).map(m => [m.ta, m.tb]); };
function seedsFor(T, pairs, rest) {
  const out = Array(T).fill(null), used = new Set();
  firstRound(T).forEach((s, j) => s.forEach((z, k) => { const t = pairs[j]?.[k]; if (t >= 1 && t <= T && !used.has(t)) { used.add(t); out[z - 1] = t; } }));
  const left = rest.filter(t => !used.has(t)); return out.map(t => t ?? left.shift());
}
// Gold, Silber, Bronze: Nach den Gruppen spielen alle weiter, jede Runde in ihrem eigenen Baum. order = Teams vom besten zum schwächsten.
// Die Größen: möglichst keine Freilose, Gold nie kleiner als Silber, Silber nie kleiner als Bronze.
const CUPS = ["Gold", "Silber", "Bronze"], CUPS_EN = ["Gold", "Silver", "Bronze"], cupName = (g, en) => (en ? CUPS_EN : CUPS)[g - 1] || "";
const cupOf = m => ["ko", "platz3"].includes(m.kd) ? m.g || 0 : 0;
function cupSizes(T, n) {
  let best = null, bc = Infinity; const up = s => { let N = 2; while (N < s) N *= 2; return N; };
  const go = (left, k, max, L) => { if (k === 1) { if (left < 2 || left > max) return; const S = [...L, left], c = S.reduce((x, s) => x + up(s) - s + (s === 2 ? 1.5 : 0), 0) + (S[0] - left) * .6; if (c < bc - 1e-9) { bc = c; best = S; } return; } for (let s = Math.min(max, left - 2 * (k - 1)); s >= 2; s--) go(left - s, k - 1, s, [...L, s]); };
  if (T >= 2 * n) go(T, n, T, []); return best || [T];
}
function cups(teams, order, n, opt = {}) {
  let at = 0; const L = cupSizes(order.length, n).flatMap((s, i) => bracket(teams, order.slice(at, at += s), { group: opt.group, third: opt.third, prefix: `C${i + 1}.` }).map(m => ({ ...m, g: i + 1 })));
  const rank = m => m.kd === "platz3" ? 2.5 : m.kr;          // alle Runden nebeneinander, zum Schluss Bronze, Silber, Gold
  return L.sort((a, b) => rank(b) - rank(a) || (a.kr === 2 ? b.g - a.g : a.g - b.g) || a.i - b.i).map((m, p) => ({ ...m, p }));
}
function koLabel(m, champions, en) {
  if (cupOf(m)) return `${cupName(m.g, en)}: ${koLabel({ ...m, g: 0 }, champions, en)}`;
  if (m.kd === "platz3") return en ? "Third place" : "Spiel um Platz 3";
  const L = en ? { 2: "Final", 4: "Semi-final", 8: "Quarter-final", 16: "Round of 16", 32: "Round of 32", 64: "Round of 64", 128: "Round of 128", 256: "Round of 256" } : { 2: "Finale", 4: "Halbfinale", 8: "Viertelfinale", 16: "Achtelfinale", 32: "Sechzehntelfinale", 64: "Runde der letzten 64", 128: "Runde der letzten 128", 256: "Runde der letzten 256" };
  if (m.kd === "trost") return (en ? "Consolation: " : "Trostrunde: ") + (L[m.kr] || m.kr);
  return champions && m.kr === champions ? "Playoffs" : L[m.kr] || String(m.kr);
}

/* ---------------------------------------------------------------- Champions-League-Modus: eine Tabelle, jedes Team hat gleich viele Gegner */
function league(teams, seeds, opponents, courts, seed) {
  const T = teams.length; let m = Math.min(opponents, T - 1); if (T % 2 && m % 2) m = Math.max(2, m - 1);   // ungerade Teamzahl: gerade Zahl an Gegnern
  const r = rng(seed), pots = range(4).map(p => shuffle(seeds.slice(Math.floor(p * T / 4), Math.floor((p + 1) * T / 4)), r)), ring = [];
  while (ring.length < T) for (const p of pots) if (p.length) ring.push(p.pop());          // im Kreis: Topf 1, 2, 3, 4, 1 …
  const E = []; for (let i = 0; i < T; i++) for (let d = 1; d <= Math.floor(m / 2); d++) E.push([ring[i], ring[(i + d) % T]]);
  if (m % 2) for (let i = 0; i < T / 2; i++) E.push([ring[i], ring[i + T / 2]]);
  const seen = new Set(), U = E.filter(([a, b]) => { const k = pk(a, b); if (seen.has(k)) return false; seen.add(k); return true; });
  return { opponents: m, matches: orderQueue(shuffle(U, r).map(([a, b], i) => ({ k: `l-${i + 1}`, kd: "liga", p: i, ...side(teams, a, b) })), courts) };
}
// KO-Plätze: Die Besten direkt, die Mitte spielt Playoffs, der Rest ist raus
function leagueCut(T) { let K = 2; while (K * 2 * 1.5 <= T) K *= 2; if (T < 3) return { direct: T, playoff: 0, size: T }; return { direct: K / 2, playoff: K, size: K * 2 }; }

/* ---------------------------------------------------------------- Endstand eines KO-Baums */
// Bei Gold, Silber, Bronze zählen die Plätze durch: Silber beginnt nach dem letzten Platz von Gold.
function koStanding(matches) {
  const C = [...new Set(matches.map(cupOf))].filter(Boolean).sort((a, b) => a - b); if (!C.length) return koPlaces(matches);
  let off = 0; return C.flatMap(c => { const ms = matches.filter(m => cupOf(m) === c), L = koPlaces(ms).map(x => ({ ...x, rank: x.rank + off, cup: c })); off += new Set(ms.flatMap(m => [m.ta, m.tb]).filter(Boolean)).size; return L; });
}
function koPlaces(matches) {
  const ms = matches.filter(m => ["ko", "platz3", "trost"].includes(m.kd)), place = {}, W = m => m.x > m.y ? [m.ta, m.tb] : [m.tb, m.ta];
  const fin = ms.find(m => m.kd === "ko" && m.kr === 2), third = ms.find(m => m.kd === "platz3");
  if (fin && done(fin)) { const [w, l] = W(fin); place[w] = 1; place[l] = 2; }
  if (third && done(third)) { const [w, l] = W(third); place[w] = 3; place[l] = 4; }
  for (const m of ms.filter(m => m.kd === "ko" && m.kr > 2 && done(m))) { const l = W(m)[1]; if (!place[l]) place[l] = m.kr / 2 + 1; }
  return Object.entries(place).map(([team, rank]) => ({ team: +team, rank })).sort((a, b) => a.rank - b.rank);
}

/* ---------------------------------------------------------------- Endstand eines Turniers über alle Phasen
   phases: [{ no, mode, set, teams, seed, fixed }], matches mit ph = Phasennummer → [{ rank, nos, games, wins, avg }] */
function phaseStanding(ph, matches, players) {
  const ms = matches.filter(m => m.ph === ph.no), T = ph.teams || [], teamRow = (rank, team, s) => ({ rank, team, nos: T[team - 1] || [], ...pickS(s) });
  const S = stats(T.map((_, i) => i + 1), ms, m => [[m.ta], [m.tb]]);
  if (isRound(ph.mode)) return ranking({ mode: ph.mode, fixed: ph.set?.fixed, players, teams: T, matches: ms, seed: ph.seed }).map(s => ph.set?.fixed ? teamRow(s.rank, s.team, s) : { rank: s.rank, nos: [s.no], ...pickS(s) });
  const tabs = groupTables(ph, ms); let order = [];
  if (ph.mode === "jeder") return (tabs[0]?.rows || []).map(s => teamRow(s.rank, s.team, s));
  if (ph.mode === "gruppen_ko" && tabs.length) { const q = qualified(tabs, ph.set?.adv || 2); order = [...q.in, ...q.out].map(x => x.team); }
  if (ph.mode === "champions") order = leagueTable(ph, ms).map(x => x.team);
  const ko = koStanding(ms), seen = new Set(ko.map(x => x.team)), out = ko.map(x => teamRow(x.rank, x.team, S[x.team]));
  const koOn = ms.some(m => m.kd === "ko"), inKo = new Set(ms.filter(m => m.kd === "ko").flatMap(m => [m.ta, m.tb]).filter(Boolean)); let n = koOn ? inKo.size : 0;
  for (const t of order) if (!seen.has(t)) { if (koOn && inKo.has(t)) out.push(teamRow(null, t, S[t])); else out.push(teamRow(++n, t, S[t])); }
  if (!order.length) for (let i = 1; i <= T.length; i++) if (!seen.has(i)) out.push(teamRow(null, i, S[i]));
  return out.sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6));
}
function totals(matches) { const Z = {}; for (const m of matches) { if (!done(m)) continue; const [ga, gb] = gamesOf(m); for (const [L, g, w] of [[m.a, ga, m.x > m.y], [m.b, gb, m.y > m.x]]) for (const n of L) { const z = Z[n] = Z[n] || { games: 0, wins: 0, pts: 0 }; z.games++; z.wins += w ? 1 : 0; z.pts += g; } } return Z; }
const pickS = s => ({ games: s?.games || 0, wins: s?.wins || 0, pts: s?.pts || 0, avg: s?.games ? s.pts / s.games : 0, court: s?.court ?? null });
const leagueTable = (ph, ms) => table((ph.teams || []).map((_, i) => i + 1), ms.filter(m => m.kd === "liga"), ph.seed);
function standing(phases, matches, players) {
  const L = phases.slice().sort((a, b) => b.no - a.no), out = [], seen = new Set();
  for (const ph of L) { const base = out.length, rows = phaseStanding(ph, matches, players); for (const r of rows) { if (r.nos.some(n => seen.has(n))) continue;
    const before = out.every(x => x.nos.length === r.nos.length) ? out.length : out.reduce((n, x) => n + x.nos.length, 0); out.push({ ...r, rank: r.rank == null ? null : base ? before + 1 : r.rank }); } for (const r of rows) r.nos.forEach(n => seen.add(n)); }
  return out;
}

/* ---------------------------------------------------------------- Dauer schätzen */
const isPoint = s => s?.type === "race" && +s.points === 1;
function minutesPerMatch(s) { if (!s) return 15; if (isPoint(s)) return 2; if (s.type === "time") return (s.minutes || 12) + 3; if (s.type === "sets") return s.sets === 3 ? 75 : 35; return Math.max(8, Math.round((s.points || 21) * .57) + 3); }
function estimate(o) {                                        // { mode, players, teams, courts, rounds, games, set, size, groups, own, adv, cups, opponents, third, consolation }
  const per = minutesPerMatch(o.set), c = o.courts;
  if (isRound(o.mode)) { const cc = Math.min(c, Math.floor(o.players / 4)); if (cc < 1) return null; return { rounds: o.rounds, matches: o.rounds * cc, perPerson: o.rounds * 4 * cc / o.players, minutes: o.rounds * per }; }
  const T = o.teams ?? Math.floor(o.players / 2); if (T < 2 || c < 1) return null;
  const ko = n => { let N = 1; while (N < n) N *= 2; let t = 0, left = n - N / 2; for (let k = N / 2; k >= 1; k /= 2) { t += Math.ceil((k === N / 2 ? left : k) / c); } return { m: n - 1, w: t }; };
  let m = 0, w = 0;
  if (o.mode === "jeder") { m = T * (T - 1) / 2; w = Math.max(Math.ceil(m / c), T % 2 ? T : T - 1); }
  else if (o.mode === "gruppen_ko") {
    const G = o.groups || groupCount(T, o.size || 4), load = range(c).map(() => 0); let g = 0, mx = 0; for (let i = 0; i < G; i++) { const s = Math.floor(T / G) + (i < T % G ? 1 : 0), n = s * (s - 1) / 2; g += n; mx = Math.max(mx, s % 2 ? s : s - 1); for (const j of o.own?.[i] || []) load[j] += n / o.own[i].length; }
    let km = 0, kw = 0;
    if (o.cups > 1) { const S = cupSizes(T, o.cups), lev = {}; for (const s of S) { let N = 2; while (N < s) N *= 2; for (let r = N; r >= 2; r /= 2) lev[r] = (lev[r] || 0) + (r === N ? s - N / 2 : r / 2); if (o.third && s >= 4) lev[2] = (lev[2] || 0) + 1; } for (const n of Object.values(lev)) { km += n; kw += Math.ceil(n / c); } }
    else { const k = ko(Math.min(T, G * (o.adv || 2))); km = k.m + (o.third ? 1 : 0); kw = k.w; }
    m = g + km; w = (o.own ? Math.max(Math.ceil(Math.max(...load)), mx) : Math.max(Math.ceil(g / c), mx)) + kw; }
  else if (o.mode === "champions") { const g = Math.floor(T * Math.min(o.opponents || 4, T - 1) / 2), cut = leagueCut(T), k = ko(cut.direct + cut.playoff); m = g + k.m + (o.third ? 1 : 0); w = Math.ceil(g / c) + k.w; }
  else { const k = ko(T); m = k.m + (o.third ? 1 : 0); w = k.w; if (o.consolation && T > 4) { const t = ko(Math.ceil(T / 2)); m += t.m; w += Math.ceil(t.m / c); } }
  return { matches: m, minutes: w * per, perPerson: 2 * m / T };
}

/* ---------------------------------------------------------------- Ergebnis prüfen (dieselben Regeln wie tour_check_score in der Datenbank) */
function checkScore(s, x, y, sets, noDraw) {
  const int = v => Number.isInteger(v) && v >= 0;
  if (s?.type === "sets") {
    const G = s.games || 6, need = Math.ceil((s.sets || 1) / 2); let a = 0, b = 0;
    for (const [i, q] of (sets || []).entries()) { const [p, r] = q, hi = Math.max(p, r), lo = Math.min(p, r); if (!int(p) || !int(r) || a === need || b === need) return null;
      const tb = s.sets === 3 && i === 2 && s.superTb !== false; if (tb ? !(hi >= 10 && (hi === 10 ? lo <= 8 : hi - lo === 2)) : !((hi === G && lo <= G - 2) || (hi === G + 1 && lo >= G - 1))) return null; if (p > r) a++; else b++; }
    return a === need || b === need ? [a, b] : null;
  }
  if (!int(x) || !int(y) || x > 99 || y > 99) return null;
  if (noDraw && x === y) return null;
  if (!s || s.type === "sum") { const n = s?.points || 21; return x + y === n || (noDraw && n % 2 === 0 && x + y === n + 1 && Math.abs(x - y) === 1) ? [x, y] : null; }
  if (s.type === "race") return Math.max(x, y) === s.points && x !== y ? [x, y] : null;
  return [x, y];
}
const noDraw = (mode, m) => mode === "king" || ["ko", "trost", "platz3"].includes(m?.kd);

/* ---------------------------------------------------------------- Namen: kommen fertig gekürzt aus der Datenbank (tour_short_names), bei ganz gleichen mit Startnummer */
function labels(players) {
  const short = p => p.name || `${p.first_name} ${(p.last_name || "").trim().replace(/^(?:(?:von|van|vom|zu|zum|zur|de|del|di|da|dos|el|al|la|le|der|den)\s+)+/i, "").charAt(0).toUpperCase()}.`.replace(/ \.$/, ""), n = {}, out = {};
  for (const p of players) { const s = short(p).toLowerCase(); n[s] = (n[s] || 0) + 1; }
  for (const p of players) { const s = short(p); out[p.no] = n[s.toLowerCase()] > 1 ? `${s} (${p.no})` : s; }
  return out;
}

return { isRound, isKo, isPoint, firstRound, seedsFor, cups, cupSizes, cupName, cupOf, snake, done, history, nextRound, ranking, table, groups, groupTables, groupCount, qualified, bracket, koLabel, league, leagueCut, koStanding, phaseStanding, leagueTable, standing, totals, makeTeams, seedTeams, teamLevel, orderQueue, roundRobin, estimate, minutesPerMatch, checkScore, noDraw, labels, gamesOf, rng, lot };
});
