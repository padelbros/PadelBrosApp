// Prüft den Rechenkern der Turniere (turnier/engine.js): ganze Turniere mit 8 bis 200 Spielern, alle Modi.
// Aufruf:  node scripts/test-tournaments.mjs      Braucht nur Node, keine Datenbank und keine Pakete.
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
const E = createRequire(import.meta.url)("../turnier/engine.js");
let n = 0; const ok = (c, what) => { n++; if (!c) { console.error("FEHLER: " + what); process.exit(1); } };
const R = E.rng(4711), people = (k, mixed) => Array.from({ length: k }, (_, i) => ({ no: i + 1, level: Math.round((1 + R() * 4) * 10) / 10, gender: mixed ? (i % 2 ? "m" : "w") : null, extra: 0 }));
const pair = (a, b) => a < b ? `${a}-${b}` : `${b}-${a}`;
const score = m => { const x = Math.floor(R() * 22); return { ...m, x, y: 21 - x, s: "fertig" }; };
const report = {};

// ---------------------------------------------------------------- Runden-Modi
for (const mode of ["americano", "mexicano", "king"]) for (const mixed of [false, true]) for (const fixed of [false, true])
  for (const [np, courts, rounds] of [[8, 2, 7], [9, 2, 9], [16, 4, 10], [17, 4, 10], [24, 6, 8], [31, 6, 10], [49, 6, 11], [50, 6, 11], [64, 9, 8], [100, 9, 10], [150, 12, 10], [200, 12, 12]]) {
    if (mode === "king" && np > courts * 4 + 8) continue;
    const players = people(np, mixed), what = `${mode}${mixed ? " mixed" : ""}${fixed ? " feste Partner" : ""} ${np} Spieler, ${courts} Felder`;
    const teams = fixed ? E.makeTeams(players, mixed, 5).teams : [], ctx = { mode, fixed, mixed, players, teams, courts, seed: 42, matches: [] };
    let slow = 0;
    for (let r = 1; r <= rounds; r++) {
      const t0 = performance.now(), ms = E.nextRound({ ...ctx, round: r }); slow = Math.max(slow, performance.now() - t0);
      const all = ms.flatMap(m => [...m.a, ...m.b]);
      const cap = mixed ? Math.min(Math.floor(players.filter(p => p.gender === "w").length / 2), Math.floor(players.filter(p => p.gender === "m").length / 2)) : Math.floor((fixed ? teams.length * 2 : np) / 4);
      ok(ms.length === Math.min(courts, cap), `${what}, Runde ${r}: alle Felder belegt (${ms.length})`);
      ok(new Set(all).size === all.length && all.length === ms.length * 4 && all.every(x => x >= 1 && x <= np), `${what}, Runde ${r}: niemand doppelt`);
      ok(new Set(ms.map(m => m.k)).size === ms.length && ms.every(m => m.rn === r), `${what}: Schlüssel eindeutig`);
      if (mixed) ok(ms.every(m => [m.a, m.b].every(t => (t[0] % 2) !== (t[1] % 2))), `${what}, Runde ${r}: immer Frau und Mann`);
      if (fixed) ok(ms.every(m => teams[m.ta - 1].join() === m.a.join() && teams[m.tb - 1].join() === m.b.join()), `${what}: Teams bleiben zusammen`);
      if (mode === "king" && r > 1) { const prev = ctx.matches.filter(m => m.rn === r - 1), top = prev.find(m => m.p === 0), w = top.x > top.y ? top.a : top.b; ok(w.every(x => [...ms[0].a, ...ms[0].b].includes(x)), `${what}, Runde ${r}: Sieger bleiben auf dem Thron`);
        if (ms.length > 1) { const s = prev.find(m => m.p === 1), u = s.x > s.y ? s.a : s.b; ok(u.every(x => [...ms[0].a, ...ms[0].b].includes(x)), `${what}, Runde ${r}: Sieger von Feld 2 rücken auf`); } }
      ctx.matches.push(...ms.map(score));
    }
    const H = E.history(ctx.matches), g = players.filter(p => !fixed || teams.flat().includes(p.no)).map(p => H.games[p.no] || 0), diff = L => Math.max(...L) - Math.min(...L);
    if (mode !== "king") { if (mixed) for (const s of [0, 1]) ok(diff(g.filter((_, i) => i % 2 === s)) <= 1 || fixed, `${what}: Pausen gerecht`); else ok(diff(g) <= 1, `${what}: Pausen gerecht (Unterschied ${diff(g)})`); }
    else if (np > courts * 4) ok(Math.min(...g) > 0, `${what}: jeder von der Bank kommt dran`);
    const rep = Object.values(H.partner).filter(x => x > 1).length;
    if (mode === "americano" && !fixed && rounds < (mixed ? np / 2 : np - 1) * .75) ok(rep === 0, `${what}: keine doppelten Partner (${rep})`);
    ok(slow < 1500, `${what}: Auslosung dauert höchstens 1,5 s (${Math.round(slow)} ms)`);
    if (!mixed && !fixed) report[what] = { "doppelte Partner": rep, "Spiele pro Person": `${Math.min(...g)}–${Math.max(...g)}`, "längste Auslosung ms": Math.round(slow) };
    const L = E.ranking(ctx); ok(L.filter(s => s.rank).every((s, i) => s.rank === i + 1), `${what}: Rangliste lückenlos`);
    if (mode !== "king") ok(L.filter(s => s.rank).every((s, i, a) => !i || a[i - 1].avg >= s.avg - 1e-9), `${what}: nach Punkten pro Spiel sortiert`);
    else { const last = ctx.matches.filter(m => m.rn === rounds && m.p === 0)[0], w = last.x > last.y ? last : { a: last.b, ta: last.tb }; ok(fixed ? L[0].team === w.ta : w.a.includes(L[0].no) && w.a.includes(L[1].no), `${what}: King steht oben`); }
  }
// Nachzügler, Ausfall, weniger Felder mitten im Turnier
{ let players = people(26), matches = []; for (let r = 1; r <= 12; r++) {
    if (r === 5) players = [...players, { no: 90, level: 2, extra: Math.floor(4 * 24 / 26) }]; if (r === 7) players = players.filter(p => p.no !== 3 && p.no !== 4);
    const ms = E.nextRound({ mode: "americano", players, matches, courts: r > 9 ? 4 : 6, round: r, seed: 1 }); ok(r < 7 || !ms.some(m => [...m.a, ...m.b].some(x => x === 3 || x === 4)), "Ausfall wird nicht mehr ausgelost"); matches.push(...ms.map(score)); }
  const H = E.history(matches); ok(H.games[90] >= 5 && H.games[90] <= 8, `Nachzügler muss nicht dauernd spielen (${H.games[90]} von 8 Runden)`); }
for (const mixed of [false, true]) { let players = people(28, mixed), matches = []; for (let r = 1; r <= 10; r++) { if (r === 4) players = players.filter(p => ![1, 2, 7].includes(p.no)); const c = r > 6 ? 4 : 6, ms = E.nextRound({ mode: "king", mixed, players, matches, courts: c, round: r, seed: 1 }), all = ms.flatMap(m => [...m.a, ...m.b]); ok(ms.length === Math.min(c, mixed ? Math.min(...["w", "m"].map(g => players.filter(p => p.gender === g).length >> 1)) : players.length >> 2) && new Set(all).size === all.length && all.every(x => players.some(p => p.no === x)), "King mit Ausfällen und weniger Feldern"); matches.push(...ms.map(score)); } }

// ---------------------------------------------------------------- KO-Baum: so setzt die Datenbank Sieger und Verlierer ein (tour_finish_match)
function play(list) {
  const M = Object.fromEntries(list.map(m => [m.k, { ...m, s: "wartet" }])), first = {}, games = {};
  const place = (d, team, nos) => { if (!d) return; const m = M[d[0]], s = d[1]; ok(!!m, "Ziel im Baum vorhanden"); ok(!m["t" + s] && !m[s + "v"], `Platz ${d} doppelt belegt`); if (team) { m["t" + s] = team; m[s] = nos; } else m[s + "v"] = true; check(m); };
  const check = m => { const A = m.ta ? 1 : m.av ? -1 : 0, B = m.tb ? 1 : m.bv ? -1 : 0; if (!A || !B || (A > 0 && B > 0)) return; m.s = "frei"; const w = A > 0 ? "a" : B > 0 ? "b" : null; if (m.w) place(m.w, w && m["t" + w], w && m[w]); };
  for (const m of Object.values(M)) if (m.av && m.bv) check(m);
  for (let guard = 0; guard < 2000; guard++) {
    const m = Object.values(M).filter(m => m.s === "wartet" && m.ta && m.tb).sort((a, b) => a.p - b.p)[0]; if (!m) break;
    m.x = Math.floor(R() * 22); m.y = 21 - m.x; m.s = "fertig"; games[m.ta] = (games[m.ta] || 0) + 1; games[m.tb] = (games[m.tb] || 0) + 1;
    const w = m.x > m.y ? "a" : "b", l = w === "a" ? "b" : "a", dl = m["l" + l], dw = m["l" + w];
    if (m.w) place(m.w, m["t" + w], m[w]); if (dl) place(dl, m["t" + l], m[l]); if (dw && (!dl || dw.join() !== dl.join())) place(dw, null);
  }
  return { ms: Object.values(M), games };
}
for (let T = 2; T <= 100; T++) for (const [third, consolation] of [[false, false], [true, false], [false, true], [true, true]]) {
  const teams = Array.from({ length: T }, (_, i) => [2 * i + 1, 2 * i + 2]), list = E.bracket(teams, teams.map((_, i) => i + 1), { third, consolation }), { ms, games } = play(list), what = `KO mit ${T} Teams${third ? ", Platz 3" : ""}${consolation ? ", Trostrunde" : ""}`;
  ok(ms.every(m => m.s === "fertig" || m.s === "frei"), `${what}: läuft bis zum Ende durch`);
  ok(ms.filter(m => m.kd === "ko" && m.s === "fertig").length === T - 1, `${what}: ${T - 1} Spiele`);
  const st = E.koStanding(ms); ok(st[0].rank === 1 && st.filter(x => x.rank === 1).length === 1 && st.length === T, `${what}: ein Sieger, alle platziert`);
  if (consolation && T > 8) ok(ms.filter(m => m.kd === "trost" && m.kr === 2).length === 1 && Object.values(games).filter(g => g < 2).length <= 1 + (T % 2 ? 1 : 0) + ms.filter(m => m.kd === "trost" && m.s === "frei").length, `${what}: mindestens 2 Spiele, wo ein Gegner da ist`);
  if (consolation && [8, 16, 32, 64].includes(T)) ok(Object.values(games).every(g => g >= 2), `${what}: jeder hat mindestens 2 Spiele`);
  ok(list.every((m, i) => m.p === i), `${what}: Reihenfolge`);
}
{ const s = E.bracket(Array.from({ length: 16 }, (_, i) => [i, i + 50]), Array.from({ length: 16 }, (_, i) => i + 1)); ok(pair(s[0].ta, s[0].tb) === "1-16", "Setzliste: 1 gegen 16"); }

// ---------------------------------------------------------------- Gruppen, Jeder gegen jeden, Champions-League-Modus
const rest = (ms, courts) => { let back = 0; const last = {}; ms.forEach((m, i) => { const w = Math.floor(i / courts); for (const t of [m.ta, m.tb]) { if (last[t] === w) ok(false, "Team steht zweimal in derselben Welle"); if (last[t] === w - 1) back++; last[t] = w; } }); return back; };
for (let T = 3; T <= 100; T++) for (const size of [3, 4, 5]) {
  const teams = Array.from({ length: T }, (_, i) => [2 * i + 1, 2 * i + 2]), seeds = teams.map((_, i) => i + 1), g = E.groups(teams, seeds, size, 6), what = `${T} Teams in Gruppen zu ${size}`;
  ok(g.groups.flat().sort((a, b) => a - b).join() === seeds.join(), `${what}: jedes Team genau einmal`); const L = g.groups.map(x => x.length); ok(Math.max(...L) - Math.min(...L) <= 1 && Math.min(...L) >= Math.min(3, T), `${what}: gleich große Gruppen`);
  ok(new Set(g.matches.map(m => pair(m.ta, m.tb))).size === g.matches.length && g.matches.length === L.reduce((s, x) => s + x * (x - 1) / 2, 0), `${what}: alle gegen alle, nichts doppelt`);
  const ms = g.matches.map(m => ({ ...score(m), ph: 1 })), ph = { no: 1, mode: "gruppen_ko", set: { adv: 2 }, teams, seed: 3 }, tabs = E.groupTables(ph, ms), q = E.qualified(tabs, 2); ok(q.in.length + q.out.length === T, `${what}: Tabellen vollständig`);
  const grp = Object.fromEntries(g.groups.flatMap((x, i) => x.map(t => [t, i]))), b = E.bracket(teams, q.in.map(x => x.team), { group: grp, third: true });
  if (g.groups.length > 1) { const N = b[0].kr, clash = b.filter(m => m.kr === N && m.ta && m.tb && grp[m.ta] === grp[m.tb]).length; ok(clash === 0 || g.groups.length === 2 && T < 8, `${what}: im ersten KO-Spiel nicht wieder derselbe Gruppengegner (${clash})`); }
  const res = play(b).ms.map(m => ({ ...m, ph: 1 })), st = E.standing([ph], [...ms, ...res], []); ok(st.length === T && st[0].rank === 1 && new Set(st.map(x => x.team)).size === T, `${what}: Endstand vollständig`);
}
for (let T = 3; T <= 100; T++) for (const opp of [3, 4, 5, 6]) {
  const teams = Array.from({ length: T }, (_, i) => [2 * i + 1, 2 * i + 2]), l = E.league(teams, teams.map((_, i) => i + 1), opp, 6, 9), c = {}; for (const m of l.matches) for (const t of [m.ta, m.tb]) c[t] = (c[t] || 0) + 1;
  ok(new Set(l.matches.map(m => pair(m.ta, m.tb))).size === l.matches.length && l.matches.every(m => m.ta !== m.tb) && Object.keys(c).length === T && new Set(Object.values(c)).size === 1 && Object.values(c)[0] === l.opponents, `Champions League ${T} Teams, ${opp} Gegner: alle gleich viele Spiele`);
  const cut = E.leagueCut(T); ok(cut.direct + cut.playoff <= T && cut.direct >= 1, "KO-Plätze passen");
  const ph = { no: 1, mode: "champions", set: {}, teams, seed: 9 }, ms = l.matches.map(m => ({ ...score(m), ph: 1 })), tab = E.leagueTable(ph, ms); ok(tab.length === T, "Ligatabelle vollständig");
  const res = play(E.bracket(teams, tab.slice(0, cut.direct + cut.playoff).map(x => x.team), { third: true })).ms; ok(res.every(m => m.s !== "wartet"), "Playoffs und KO laufen durch");
  if (cut.playoff) ok(res.filter(m => m.kr === cut.size).length === cut.playoff / 2, `Champions League ${T}: ${cut.playoff / 2} Playoff-Spiele`);
}
ok(JSON.stringify([12, 24, 36].map(E.leagueCut)) === '[{"direct":4,"playoff":8,"size":16},{"direct":8,"playoff":16,"size":32},{"direct":8,"playoff":16,"size":32}]', "36 Teams: 8 direkt, 9 bis 24 in die Playoffs");
{ const g = E.groups(Array.from({ length: 32 }, (_, i) => [i, i + 90]), Array.from({ length: 32 }, (_, i) => i + 1), 4, 6); ok(g.matches.length === 48 && rest(g.matches, 6) === 0, "32 Teams: 48 Gruppenspiele, niemand spielt zweimal hintereinander"); }

// ---------------------------------------------------------------- Gold, Silber, Bronze: nach den Gruppen spielen alle weiter
for (let T = 4; T <= 100; T++) for (const n of [2, 3]) {
  const S = E.cupSizes(T, n), what = `${T} Teams, ${n} Runden (${S.join("/")})`; if (T < 2 * n) { ok(S.length === 1 && S[0] === T, `${what}: zu wenige Teams`); continue; }
  ok(S.length === n && S.reduce((x, y) => x + y) === T && S.every((v, i) => v >= 2 && (!i || v <= S[i - 1])), `${what}: Größen`);
  const teams = Array.from({ length: T }, (_, i) => [2 * i + 1, 2 * i + 2]), g = E.groups(teams, teams.map((_, i) => i + 1), 4, 3), ms = g.matches.map(m => ({ ...score(m), ph: 1 })), ph = { no: 1, mode: "gruppen_ko", set: { adv: 2, cups: n }, teams, seed: 3 };
  const q = E.qualified(E.groupTables(ph, ms), 2), order = [...q.in, ...q.out].map(x => x.team), list = E.cups(teams, order, n, { third: true }), res = play(list).ms.map(m => ({ ...m, ph: 1 }));
  ok(list.every((m, i) => m.p === i) && new Set(list.map(m => m.k)).size === list.length && !list.some(m => ms.some(z => z.k.toLowerCase() === m.k.toLowerCase())), `${what}: Reihenfolge und Schlüssel`);
  ok(res.every(m => m.s !== "wartet") && list.at(-1).g === 1 && list.at(-1).kr === 2, `${what}: läuft durch, das Gold-Finale kommt zuletzt`);
  const played = new Set(res.filter(m => m.s === "fertig").flatMap(m => [m.ta, m.tb])); ok(played.size === T, `${what}: jedes Team spielt nach den Gruppen noch mindestens einmal`);
  const gold = new Set(res.filter(m => m.g === 1).flatMap(m => [m.ta, m.tb]).filter(Boolean)); ok(gold.size === S[0] && order.slice(0, S[0]).every(t => gold.has(t)), `${what}: die Besten spielen Gold`);
  const st = E.standing([ph], [...ms, ...res], []); ok(st.length === T && st.every(r => r.rank) && st.slice(0, S[0]).every(r => gold.has(r.team)) && st.filter(r => r.rank === 1).length === 1 && st.filter(r => r.rank === S[0] + 1).length === 1, `${what}: Plätze zählen durch, Silber beginnt auf Platz ${S[0] + 1}`);
  const e = E.estimate({ mode: "gruppen_ko", teams: T, players: 2 * T, courts: 3, adv: 2, cups: n, third: true, set: { type: "time", minutes: 15 } }); ok(e.matches === ms.length + res.filter(m => m.s === "fertig").length, `${what}: Zahl der Spiele geschätzt (${e.matches})`);
}
ok(E.cupSizes(12, 3).join() === "4,4,4" && E.cupSizes(16, 2).join() === "8,8" && E.cupSizes(16, 3).join() === "8,4,4", "Größen: 12 Teams 4/4/4, 16 Teams 8/8 oder 8/4/4");

// ---------------------------------------------------------------- Gruppen von Hand und jede Gruppe auf ihrem Feld
for (const [T, G, courts] of [[12, 3, 3], [13, 3, 3], [16, 4, 2], [24, 6, 6], [18, 3, 6], [8, 2, 2]]) {
  const teams = Array.from({ length: T }, (_, i) => [2 * i + 1, 2 * i + 2]), list = Array.from({ length: G }, () => []); for (let i = 0; i < T; i++) list[(i * 7) % G].push(i + 1);
  const own = list.map((_, g) => Array.from({ length: courts }, (_, i) => i).filter(i => courts >= G ? Math.floor(i * G / courts) === g : i === g % courts)), r = E.groups(teams, null, 4, courts, { list, own }), what = `${T} Teams, ${G} Gruppen, ${courts} Felder`;
  ok(r.groups === list && r.matches.every(m => list[m.g - 1].includes(m.ta) && list[m.g - 1].includes(m.tb)) && r.matches.length === list.reduce((s, x) => s + x.length * (x.length - 1) / 2, 0), `${what}: Einteilung von Hand bleibt`);
  ok(r.matches.every((m, i) => m.p === i && !("on" in m)) && new Set(r.matches.slice(0, courts).map(m => m.g)).size === Math.min(G, courts), `${what}: zu Beginn spielt auf jedem Feld eine andere Gruppe`);
}

// ---------------------------------------------------------------- Erste Runde von Hand: genau diese Spiele, in dieser Reihenfolge
for (const T of [3, 4, 5, 6, 7, 8, 11, 16, 24, 33, 48, 64, 100, 200]) {
  const teams = Array.from({ length: T }, (_, i) => [i + 1]), F = E.firstRound(T), all = Array.from({ length: T }, (_, i) => i + 1), mix = all.slice().sort((a, b) => (a * 37) % 101 - (b * 37) % 101), N = 2 ** Math.ceil(Math.log2(T)), what = `${T} Teams, erste Runde von Hand`;
  ok(F.length === T - N / 2, `${what}: ${T - N / 2} Spiele`);
  const pairs = F.map((_, j) => [mix[2 * j], mix[2 * j + 1]]), S = E.seedsFor(T, pairs, all), ms = E.bracket(teams, S, { third: true }), r1 = ms.filter(m => m.kr === N && m.kd === "ko");
  ok(new Set(S).size === T && r1.every((m, j) => [m.ta, m.tb].sort().join() === pairs[j].slice().sort().join() && m.p === j), `${what}: Paarungen und Reihenfolge stimmen`);
  const half = pairs.map((p, j) => j % 2 ? [p[0], null] : j % 3 ? [null, null] : p), H = E.seedsFor(T, half, all), h1 = E.bracket(teams, H).filter(m => m.kr === N && m.kd === "ko");
  ok(new Set(H).size === T && H.every(Boolean) && h1.every((m, j) => half[j].every(t => !t || [m.ta, m.tb].includes(t))), `${what}: Offenes wird ausgelost, Festgelegtes bleibt`);
  ok(play(ms).ms.every(m => m.s !== "wartet"), `${what}: läuft durch`);
}
{ const S = { type: "time", minutes: 15, unit: "games" }; ok(E.checkScore(S, 3, 4, null, true) && E.checkScore(S, 3, 3, null, false) && !E.checkScore(S, 3, 3, null, true) && E.minutesPerMatch(S) === 18, "Auf Zeit nach Spielen: 3:4 geht, Unentschieden nur in der Gruppe"); }

// ---------------------------------------------------------------- One Point Challenge: KO, ein Punkt pro Spiel, auch einzeln
for (const T of [2, 5, 16, 33, 200]) { const alone = Array.from({ length: T }, (_, i) => [i + 1]), r = play(E.bracket(alone, alone.map((_, i) => i + 1), { third: true })).ms.map(m => ({ ...m, ph: 1 })), st = E.standing([{ no: 1, mode: "onepoint", set: {}, teams: alone, seed: 1 }], r, []);
  ok(st.length === T && st[0].rank === 1 && st.every(x => x.nos.length === 1 && x.rank), `One Point, ${T} einzeln: alle platziert`); }
{ const S = { type: "race", points: 1 }, C = E.checkScore; ok(E.isPoint(S) && C(S, 1, 0, null, true) && C(S, 0, 1, null, true) && !C(S, 1, 1, null, true) && !C(S, 0, 0, null, true) && !C(S, 2, 0, null, true) && E.minutesPerMatch(S) < 5, "One Point: nur 1:0 oder 0:1"); }

// ---------------------------------------------------------------- Rangliste, Tabelle, Ergebnis, Namen
{ const m = (a, b, x, y) => ({ a: [a, 90 + a], b: [b, 90 + b], ta: a, tb: b, x, y, s: "fertig" });
  const t = E.table([1, 2, 3], [m(1, 2, 11, 10), m(2, 3, 21, 0), m(3, 1, 5, 16)], 1); ok(t[0].team === 1 && t[1].team === 2, "Tabelle nach Siegen");
  const u = E.table([1, 2, 3, 4], [m(1, 2, 11, 10), m(2, 3, 21, 0), m(3, 1, 11, 10), m(1, 4, 11, 10), m(2, 4, 21, 0), m(3, 4, 11, 10)], 1); ok(u.at(-1).team === 4 && u[0].team === 2, "Dreiergleichstand: Punktedifferenz entscheidet");
  const v = E.table([1, 2, 3], [m(1, 2, 11, 10), m(2, 3, 21, 0)], 1); ok(v[0].team === 1 && v[1].team === 2, "Direkter Vergleich vor Punktedifferenz"); }
{ const S = { type: "sum", points: 21 }, C = E.checkScore; ok(C(S, 13, 8) && !C(S, 13, 9) && !C(S, -1, 22), "21 Punkte zusammen"); ok(!C({ type: "sum", points: 24 }, 12, 12, null, true) && C({ type: "sum", points: 24 }, 13, 12, null, true) && C({ type: "sum", points: 24 }, 12, 12), "Gleichstand im KO: ein Entscheidungspunkt");
  ok(C({ type: "race", points: 11 }, 11, 7) && !C({ type: "race", points: 11 }, 10, 7), "Zuerst bis 11"); const T = { type: "sets", sets: 3, games: 6 }; ok(C(T, 0, 0, [[6, 4], [3, 6], [10, 7]])?.join() === "2,1" && C(T, 0, 0, [[7, 6], [7, 5]])?.join() === "2,0" && !C(T, 0, 0, [[6, 5], [6, 4]]) && !C(T, 0, 0, [[6, 4], [4, 6]]) && !C(T, 0, 0, [[6, 4], [6, 4], [10, 2]]), "Sätze"); }
{ const L = E.labels([{ no: 1, first_name: "Mika", last_name: "Sommer" }, { no: 2, first_name: "Mika", last_name: "Stein" }, { no: 3, first_name: "Cleo", last_name: "von der Heide" }]); ok(L[1] === "Mika S. (1)" && L[2] === "Mika S. (2)" && L[3] === "Cleo H.", "Namen"); }
{ const t = E.makeTeams([{ no: 1, level: 5 }, { no: 2, level: 1 }, { no: 3, level: 3, team: 7 }, { no: 4, level: 3, team: 7 }, { no: 5, level: 2 }], false, 1); ok(t.teams.length === 2 && t.rest.length === 1, "Teams bilden, einer bleibt übrig"); }
{ const e = E.estimate({ mode: "gruppen_ko", players: 64, courts: 6, size: 4, adv: 2, third: true, set: { type: "time", minutes: 17 } }); ok(e.matches === 64, `32 Teams: 64 Spiele (${e.matches})`); }

// ---------------------------------------------------------------- Beide Webseiten benutzen denselben Stand
if (!process.argv.includes("--engine")) for (const f of ["engine.js", "views.js", "live.js"]) { let a, b; try { a = readFileSync(new URL(`../turnier/${f}`, import.meta.url), "utf8"); b = readFileSync(new URL(`../app/tour/${f}`, import.meta.url), "utf8"); } catch (e) { ok(false, `${f} fehlt in turnier/ oder app/tour/`); } ok(a === b, `${f} ist in turnier/ und app/tour/ verschieden. Bitte scripts/sync-tour.sh ausführen.`); }
if (process.argv.includes("-v")) console.table(report);
console.log(`Alle ${n} Prüfungen bestanden.`);
