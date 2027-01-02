/* PadelBros Turniere – gemeinsame Ansichten für Handy, Beamer und Turnierleitung: Felder, Rangliste, Gruppen, Turnierbaum, Ergebniseingabe.
   Liefert nur HTML-Texte. Alle Klassen beginnen mit tv-.   Gibt es zweimal, siehe Kopf von engine.js. */
window.TourViews = function (lang) {
"use strict";
const E = window.TourEngine, EN = lang === "en", t = (de, en) => EN ? en : de;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v, d = 0) => Number(v || 0).toLocaleString(EN ? "en-GB" : "de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const lnum = v => v == null ? "" : String(Number(v)).replace(".", EN ? "." : ",");
const time = d => new Intl.DateTimeFormat(EN ? "en-GB" : "de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date(d));

const CSS = `
.tv{--o:#C6693A;--od:#A9542A;--i:#111;--m:#666;--l:#DEDAD6;--g:#2F7D4F;--r:#B8322A;--s:#F7F5F3;--dis:Bricolage,"Bricolage Grotesque","Arial Black",sans-serif;--con:"Barlow Condensed","Arial Narrow",Arial,sans-serif;color:var(--i)}
.tv *{box-sizing:border-box}
.tv-courts{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:12px}
.tv-c{border:1.5px solid var(--l);border-radius:16px;overflow:hidden;background:#fff;text-align:left;width:100%;padding:0;font:inherit;color:inherit;display:block}
button.tv-c{cursor:pointer}
.tv-c.mine{border-color:var(--o);box-shadow:0 0 0 1px var(--o)}
.tv-c header{display:flex;justify-content:space-between;align-items:center;gap:8px;background:var(--i);color:#fff;padding:7px 14px;font-family:var(--con);font-weight:700;font-size:19px}
.tv-c header small{font-size:15px;font-weight:600;opacity:.85;text-align:right}
.tv-c.done header{background:#77706A}.tv-c.bad header{background:var(--r)}.tv-c.rep header{background:var(--od)}
.tv-s{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 14px;font-size:17px;line-height:1.25;min-height:46px}
.tv-s+.tv-s{border-top:1px solid var(--l)}
.tv-s span{min-width:0;overflow-wrap:anywhere}
.tv-s b{font-family:var(--dis);font-weight:800;font-size:25px;font-variant-numeric:tabular-nums;white-space:nowrap}
.tv-s.win{font-weight:600}.tv-s.win b{color:var(--g)}.tv-s.lose b{color:var(--m)}
.tv-s i{font-style:normal;color:var(--m)}
.tv-t{width:100%;border-collapse:collapse;font-size:17px}
.tv-t th{font-family:var(--con);font-weight:600;font-size:15px;color:var(--m);text-align:right;padding:4px 6px;border-bottom:1.5px solid var(--l)}
.tv-t td{padding:8px 6px;border-bottom:1px solid var(--l);text-align:right;font-variant-numeric:tabular-nums}
.tv-t th:nth-child(2),.tv-t td:nth-child(2){text-align:left;overflow-wrap:anywhere;width:99%}
.tv-t td:first-child{font-family:var(--dis);font-weight:800;color:var(--o);text-align:center;min-width:34px}
.tv-t tr.me td{background:#FBEFE8}.tv-t tr.cut td{border-bottom:2.5px solid var(--o)}.tv-t tr.off td{color:var(--m)}
.tv-t td.k{font-weight:600}
.tv-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:18px 24px}
.tv-h{font-family:var(--con);font-weight:700;font-size:21px;margin:0 0 4px}
.tv-b{display:flex;gap:14px;overflow-x:auto;padding:2px 0 12px;-webkit-overflow-scrolling:touch}
.tv-b>div{flex:0 0 212px;display:flex;flex-direction:column}
.tv-b h4{font-family:var(--con);font-weight:700;font-size:18px;margin:0 0 8px}
.tv-b .col{flex:1;display:flex;flex-direction:column;justify-content:space-around;gap:10px}
.tv-m{border:1.5px solid var(--l);border-radius:10px;background:#fff;font-size:14.5px;line-height:1.2;overflow:hidden;width:100%;padding:0;text-align:left;color:inherit;font-family:inherit;display:block}
.tv-m div{display:flex;justify-content:space-between;gap:6px;padding:6px 9px;min-height:30px}
.tv-m div+div{border-top:1px solid var(--l)}
.tv-m .w{font-weight:700}.tv-m .w b{color:var(--g)}.tv-m .e{color:#8E8780}
.tv-m.now{border-color:var(--o);box-shadow:0 0 0 1px var(--o)}
.tv-m small{display:block;padding:3px 9px;background:var(--o);color:#fff;font-family:var(--con);font-weight:700;font-size:14px}
.tv-p{color:var(--m);font-size:16px;margin:12px 0 0;line-height:1.45}
.tv-pad{display:grid;gap:14px}
.tv-pad .sides{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.tv-pad .sd{border:2px solid var(--l);border-radius:16px;background:#fff;padding:12px 10px;text-align:center;font:600 17px/1.25 inherit;font-family:inherit;color:inherit;overflow-wrap:anywhere;display:flex;flex-direction:column;justify-content:space-between;gap:8px;min-height:132px}
.tv-pad .sd b{display:block;font-family:var(--dis);font-weight:800;font-size:52px;line-height:1;color:var(--i)}
.tv-pad .sd[aria-pressed=true]{border-color:var(--o);background:#FDF9F7}.tv-pad .sd[aria-pressed=true] b{color:var(--o)}
.tv-pad .sd[data-win]{justify-content:center;font-size:21px}
.tv-pad .keys{display:grid;grid-template-columns:repeat(auto-fill,minmax(52px,1fr));gap:7px}
.tv-pad .keys button{min-height:48px;border:1.5px solid var(--l);border-radius:12px;background:#fff;font-family:var(--con);font-weight:700;font-size:21px;color:var(--i)}
.tv-pad .keys button[aria-pressed=true]{background:var(--i);border-color:var(--i);color:#fff}
.tv-pad .set{display:grid;grid-template-columns:minmax(0,1fr) repeat(var(--n,1),clamp(46px,15vw,64px));gap:8px 6px;align-items:center;font-size:17px;line-height:1.25}
.tv-pad .set small{text-align:center;font-family:var(--con);font-weight:600;font-size:15px;color:var(--m)}
.tv-pad .set input{width:100%;min-height:50px;text-align:center;border:1.5px solid #B9B3AD;border-radius:12px;font:700 22px var(--con)}
.tv-pad .hint{color:var(--m);font-size:16px;margin:0}
`;

/* ------------------------------------------------------------ Daten aufbereiten */
function prepare(S) {
  const L = E.labels(S.players), D = { S, L, off: new Date(S.now).getTime() - Date.now(), byNo: Object.fromEntries(S.players.map(p => [p.no, p])) };
  D.name = no => L[no] || `#${no}`;
  D.team = nos => nos?.length ? nos.map(D.name).join(" & ") : null;
  D.T = S.tournaments.map(x => { const ph = x.phases?.at(-1) || null, all = S.matches.filter(m => m.t === x.id), ms = ph ? all.filter(m => m.ph === ph.no) : [];
    const round = ph && E.isRound(ph.mode) ? Math.max(0, ...ms.map(m => m.rn || 0)) : 0, pool = x.final ? S.players.filter(p => (x.pool || []).includes(p.no)) : S.players.filter(p => p.t === x.id);
    return { ...x, ph, all, ms, round, pool, players: pool.filter(p => p.status === "angemeldet"), active: pool.filter(p => p.status === "angemeldet" && p.in && !p.away) }; });
  return D;
}
const CAT = { damen: t("Damen", "Women"), herren: t("Herren", "Men"), mixed: "Mixed", offen: t("Offen", "Open") };
const MODE = { americano: "Americano", mexicano: "Mexicano", king: "King of the Court", gruppen_ko: t("Gruppen + KO", "Groups + knockout"), ko: t("KO-Turnier", "Knockout"), onepoint: "One Point Challenge", champions: t("Champions-League-Modus", "Champions League format"), jeder: t("Jeder gegen jeden", "Round robin") };
const tName = x => x.final ? t("Finale", "Final") : x.label ? (x.category === "offen" ? x.label : `${x.label}, ${CAT[x.category]}`) : CAT[x.category];
function phaseTitle(x) {
  const ph = x.ph; if (!ph) return MODE[x.mode];
  if (E.isRound(ph.mode)) return t(`Runde ${x.round}`, `Round ${x.round}`) + (ph.set?.rounds >= x.round ? t(` von ${ph.set.rounds}`, ` of ${ph.set.rounds}`) : "");
  const open = x.ms.filter(m => m.kd === "ko" && !["fertig", "frei"].includes(m.s)); if (open.length) return stage(x, { ...open.sort((a, b) => b.kr - a.kr)[0], g: 0 });
  if (x.ms.some(m => m.kd === "ko")) return t("Finale gespielt", "Final played");
  return { gruppen_ko: t("Gruppenphase", "Group stage"), champions: t("Ligaphase", "League phase"), jeder: MODE.jeder }[ph.mode] || MODE[ph.mode];
}
const stage = (x, m) => m.kd === "gruppe" ? (x.ph?.mode === "jeder" ? "" : t(`Gruppe ${letter(m.g)}`, `Group ${letter(m.g)}`)) : m.kd === "liga" ? t("Ligaphase", "League phase") : m.kd === "runde" ? "" : E.koLabel(m, champSize(x), EN);
// Wo wird gespielt? Nur wenn eine Gruppe ein eigenes Feld hat, zum Beispiel „Gruppe B, Feld 2“
const onCourts = (x, m) => m.cs ? (x.courts || []).filter(c => m.cs.includes(c.id)).map(c => c.name).join(", ") : "";
const where = (x, m) => [stage(x, m), onCourts(x, m)].filter(Boolean).join(", ");
const cups = x => [...new Set(x.ms.map(E.cupOf))].filter(Boolean).sort((a, b) => a - b), cupName = g => E.cupName(g, EN);
const champSize = x => { if (x.ph?.mode !== "champions") return 0; const c = E.leagueCut(x.ph.teams.length); return c.playoff ? c.size : 0; };
const letter = g => String.fromCharCode(64 + g);
const scoreText = m => m.st?.length ? m.st.map(s => s.join(":")).join(" ") : `${m.x}:${m.y}`;

/* ------------------------------------------------------------ Felder */
function sideHtml(D, m, s) {
  const nos = m[s], v = s === "a" ? m.x : m.y, o = s === "a" ? m.y : m.x, has = v != null && ["fertig", "gemeldet", "strittig"].includes(m.s), cls = m.s === "fertig" && has ? (v > o ? " win" : v < o ? " lose" : "") : "";
  const sets = m.st?.length ? m.st.map(q => s === "a" ? q[0] : q[1]).join(" ") : null;
  return `<div class="tv-s${cls}"><span>${nos ? esc(D.team(nos)) : `<i>${m[s + "v"] ? t("frei", "bye") : t("steht noch nicht fest", "to be decided")}</i>`}</span><b>${has ? sets ?? v : ""}</b></div>`;
}
const ST = { wartet: t("wartet", "waiting"), laeuft: t("läuft", "playing"), gemeldet: t("gemeldet", "reported"), strittig: t("wird geklärt", "being settled"), fertig: t("fertig", "finished"), abgebrochen: t("ohne Wertung", "not counted"), frei: t("kampflos", "walkover") };
function court(D, x, m, o = {}) {
  const me = o.me && [...(m.a || []), ...(m.b || [])].some(n => o.me.includes(n)), st = stage(x, m), cls = m.s === "fertig" || m.s === "abgebrochen" || m.s === "frei" ? " done" : m.s === "strittig" ? " bad" : m.s === "gemeldet" ? " rep" : "";
  const tag = o.act ? "button" : "div";
  return `<${tag} class="tv-c${cls}${me ? " mine" : ""}" ${o.act ? `type="button" data-tl="${o.act}" data-id="${m.id}"` : ""}><header><span>${esc(m.c || st || t("Spiel", "Match"))}</span><small>${[m.c && st, ST[m.s]].filter(Boolean).join(", ")}</small></header>${sideHtml(D, m, "a")}${sideHtml(D, m, "b")}</${tag}>`;
}
// Was gerade zu sehen ist: aktuelle Runde bzw. alle laufenden Spiele
function current(x) {
  if (!x.ph) return [];
  if (E.isRound(x.ph.mode)) return x.ms.filter(m => m.rn === x.round).sort((a, b) => a.p - b.p);
  const ord = Object.fromEntries((x.courts || []).map((c, i) => [c.name, i]));
  return x.ms.filter(m => ["laeuft", "gemeldet", "strittig"].includes(m.s)).sort((a, b) => (a.s === "laeuft") === (b.s === "laeuft") ? (ord[a.c] ?? 99) - (ord[b.c] ?? 99) : a.s === "laeuft" ? -1 : 1);
}
const upcoming = x => x.ph && !E.isRound(x.ph.mode) ? x.ms.filter(m => m.s === "wartet" && m.a && m.b).sort((a, b) => a.p - b.p) : [];
// Ungefähre Startzeiten (Minuten ab jetzt) für alle wartenden Spiele, mit Rücksicht auf eigene Felder und spielende Teams
function forecast(x) {
  const per = E.minutesPerMatch(x.ph?.set?.score), run = current(x).filter(m => m.s === "laeuft"), C = (x.courts || []).map(c => ({ id: c.id, at: run.some(m => m.c === c.name) ? per / 2 : 0 })), busy = {};
  for (const m of run) for (const n of [...m.a, ...m.b]) busy[n] = per / 2;
  return Object.fromEntries(upcoming(x).map(m => { const own = m.cs ? C.filter(c => m.cs.includes(c.id)) : C, L = own.length ? own : C.length ? C : [{ at: 0 }], nos = [...m.a, ...m.b], free = Math.max(0, ...nos.map(n => busy[n] || 0)), c = L.reduce((a, b) => Math.max(b.at, free) < Math.max(a.at, free) ? b : a), s = Math.max(c.at, free); c.at = s + per; for (const n of nos) busy[n] = s + per; return [m.id, s]; }));
}
// Spiele vor diesem, die auf demselben Feld landen können
const ahead = (x, m) => { const up = upcoming(x), i = up.findIndex(q => q.id === m.id); return up.slice(0, i).filter(q => !q.cs || !m.cs || q.cs.some(c => m.cs.includes(c))).length; };
function bench(x) { if (!x.ph || !E.isRound(x.ph.mode)) return []; const on = new Set(current(x).flatMap(m => [...m.a, ...m.b])); return x.active.filter(p => !on.has(p.no)).map(p => p.no); }
const courts = (D, x, o) => { const L = current(x); return L.length ? `<div class="tv-courts">${L.map(m => court(D, x, m, o)).join("")}</div>` : `<p class="tv-p">${t("Gerade läuft kein Spiel.", "No match is running right now.")}</p>`; };
const benchText = (D, x) => { const B = bench(x); return B.length ? `<p class="tv-p"><b>${t("Pause:", "Pausing:")}</b> ${B.map(n => esc(D.name(n))).join(", ")}</p>` : ""; };

/* ------------------------------------------------------------ Rangliste */
const seen = x => { const on = new Set(x.all.flatMap(m => [...(m.a || []), ...(m.b || [])])); return x.players.filter(p => p.in || on.has(p.no)); };   // wer nie da war, steht nicht in der Liste
const rankCtx = x => ({ mode: x.ph.mode, fixed: !!x.ph.set?.fixed, players: seen(x), teams: x.ph.teams, matches: x.ms, seed: x.ph.seed });
const byGames = s => s?.type === "time" && s.unit === "games";      // Auf Zeit, gezählt werden Spiele wie im normalen Padel (3:4)
function rankRows(D, x) {                                    // einheitliche Zeilen für Rangliste, auch über mehrere Phasen
  return E.standing(x.phases || [], x.all, seen(x)).map(r => ({ ...r, label: D.team(r.nos) }));
}
// Sieger von Gold, Silber und Bronze → [{ cup, nos }]
function cupWinners(D, x) { return cups(x).flatMap(c => { const f = x.ms.find(m => E.cupOf(m) === c && m.kd === "ko" && m.kr === 2); return f && E.done(f) ? [{ cup: c, nos: f.x > f.y ? f.a : f.b }] : []; }); }
function rankTable(D, x, o = {}) {
  if (!x.ph) return "";
  const king = x.ph.mode === "king", rows = E.isRound(x.ph.mode) ? E.ranking(rankCtx(x)).map(s => ({ rank: s.rank, nos: x.ph.set?.fixed ? x.ph.teams[s.team - 1] : [s.no], games: s.games, wins: s.wins, avg: s.avg, court: s.court })) : rankRows(D, x);
  const L = o.slice ? rows.slice(...o.slice) : rows, sets = x.ph.set?.score?.type === "sets" || byGames(x.ph.set?.score);
  return `<table class="tv-t"><thead><tr><th></th><th>${rows[0]?.nos?.length > 1 ? "Team" : t("Name", "Name")}</th>${king ? `<th>${t("Feld", "Court")}</th>` : ""}<th>${t("Spiele", "Played")}</th><th>${t("Siege", "Wins")}</th><th>${sets ? t("Ø Spiele", "Ø games") : t("Ø Punkte", "Ø points")}</th></tr></thead><tbody>${L.map(r => `<tr class="${o.me && r.nos.some(n => o.me.includes(n)) ? "me" : ""}${r.rank ? "" : " off"}"><td>${r.rank ?? "–"}</td><td class="k">${esc(D.team(r.nos))}</td>${king ? `<td>${r.court ?? "–"}</td>` : ""}<td>${r.games}</td><td>${r.wins}</td><td>${r.games ? num(r.avg, 1) : "–"}</td></tr>`).join("")}</tbody></table>`;
}
function tableHtml(D, x, rows, cut, me, start = 0) {
  const T = x.ph.teams;
  return `<table class="tv-t"><thead><tr><th></th><th>Team</th><th>${t("Sp.", "Pl.")}</th><th>${t("Siege", "Wins")}</th><th>${t("Diff.", "Diff.")}</th></tr></thead><tbody>${rows.map((s, i) => `<tr class="${me && T[s.team - 1]?.some(n => me.includes(n)) ? "me" : ""}${[].concat(cut).includes(start + i + 1) ? " cut" : ""}"><td>${s.rank}</td><td class="k">${esc(D.team(T[s.team - 1]))}</td><td>${s.games}</td><td>${lnum(s.score)}</td><td>${s.diff > 0 ? "+" : ""}${s.diff}</td></tr>`).join("")}</tbody></table>`;
}
function tables(D, x, o = {}) {
  if (!x.ph) return "";
  if (x.ph.mode === "champions") { const c = E.leagueCut(x.ph.teams.length), rows = E.leagueTable(x.ph, x.ms); return tableHtml(D, x, o.slice ? rows.slice(...o.slice) : rows, [c.direct, c.direct + c.playoff], o.me, o.slice?.[0] || 0) + (o.legend === false ? "" : `<p class="tv-p">${t(`Platz 1 bis ${c.direct} direkt im KO, Platz ${c.direct + 1} bis ${c.direct + c.playoff} in den Playoffs.`, `Places 1 to ${c.direct} go straight to the knockout, ${c.direct + 1} to ${c.direct + c.playoff} play the playoffs.`)}</p>`); }
  const G = E.groupTables(x.ph, x.ms), one = x.ph.mode === "jeder"; if (!G.length) return "";
  const list = o.groups ? G.slice(...o.groups) : G;
  return `<div class="${one ? "" : "tv-g"}">${list.map(g => `<section>${one ? "" : `<h3 class="tv-h">${t("Gruppe", "Group")} ${letter(g.g)}</h3>`}${tableHtml(D, x, g.rows, one || x.ph.set?.cups > 1 || cups(x).length ? 0 : x.ph.set?.adv || 2, o.me)}</section>`).join("")}</div>`;
}

/* ------------------------------------------------------------ Turnierbaum */
function bracket(D, x, o = {}) {
  if (!o.trost && !o.cup && cups(x).length) return cups(x).map(c => `<section style="margin-bottom:18px"><h3 class="tv-h">${cupName(c)}</h3>${bracket(D, x, { ...o, cup: c })}</section>`).join("");
  const kinds = o.trost ? ["trost"] : ["ko", "platz3"], ms = x.ms.filter(m => kinds.includes(m.kd) && (!o.cup || m.g === o.cup)).map(m => o.cup ? { ...m, g: 0 } : m); if (!ms.length) return "";
  let rounds = [...new Set(ms.filter(m => m.kd !== "platz3").map(m => m.kr))].sort((a, b) => b - a);
  if (o.max) { const first = rounds.findIndex(r => ms.some(m => m.kr === r && m.kd !== "platz3" && !["fertig", "frei"].includes(m.s))); let from = first < 0 ? rounds.length - 1 : first; from = Math.max(0, Math.min(from, rounds.length - o.max)); while (from < rounds.length - 1 && ms.filter(m => m.kr === rounds[from]).length > (o.rows || 8)) from++; rounds = rounds.slice(from, from + o.max); }
  const box = m => { const now = ["laeuft", "gemeldet", "strittig"].includes(m.s), L = s => { const v = s === "a" ? m.x : m.y, w = m.s === "fertig" && (s === "a" ? m.x > m.y : m.y > m.x) || (m.s === "frei" && m[s]); return `<div class="${w ? "w" : ""}${m[s] ? "" : " e"}"><span>${m[s] ? o.sw ? `<button type="button" class="sw" data-tw="${m["t" + s]}" aria-pressed="${o.sw.sel === m["t" + s]}">${esc(D.team(m[s]))}</button>` : esc(D.team(m[s])) : m[s + "v"] ? t("frei", "bye") : "…"}</span><b>${["fertig", "gemeldet"].includes(m.s) && v != null ? (m.st?.length ? m.st.map(q => q[s === "a" ? 0 : 1]).join(" ") : v) : ""}</b></div>`; };
    const tag = o.act && m.a && m.b ? "button" : "div"; return `<${tag} class="tv-m${now ? " now" : ""}" ${tag === "button" ? `type="button" data-tl="${o.act}" data-id="${m.id}"` : ""}>${now && m.c ? `<small>${esc(m.c)}</small>` : ""}${L("a")}${L("b")}</${tag}>`; };
  const third = ms.find(m => m.kd === "platz3");
  return `<div class="tv-b">${rounds.map(r => { const N = Math.max(...ms.filter(m => m.kd !== "platz3").map(m => m.kr)), slots = {}; ms.filter(m => m.kr === r && m.kd !== "platz3").forEach(m => slots[+m.k.split("-")[1]] = m);
    const n = r / 2, L = Array.from({ length: n }, (_, i) => slots[i] || (r === N ? null : undefined));
    return `<div><h4>${E.koLabel({ kd: "ko", kr: r }, o.trost ? 0 : champSize(x), EN)}</h4><div class="col">${L.map(m => m ? box(m) : m === null ? `<div class="tv-m" style="visibility:hidden"><div></div><div></div></div>` : "").join("")}${r === 2 && third ? `<div><h4 style="margin:10px 0 6px">${E.koLabel(third, 0, EN)}</h4>${box(third)}</div>` : ""}</div></div>`; }).join("")}</div>`;
}

/* ------------------------------------------------------------ Ergebniseingabe (Turnierleitung und Spieler) */
function pad(D, x, m) {
  const sc = x.phases.find(p => p.no === m.ph)?.set?.score || { type: "sum", points: 21 }, mode = x.phases.find(p => p.no === m.ph)?.mode, nd = E.noDraw(mode, m), n = sc.points || 21, sets = sc.type === "sets", point = E.isPoint(sc);
  const P = { auto: point, side: "a", x: m.x ?? null, y: m.y ?? null, st: sets ? Array.from({ length: sc.sets || 1 }, (_, i) => m.st?.[i]?.slice() || ["", ""]) : null };
  if (sets) P.x = P.y = null;
  const A = esc(D.team(m.a)), B = esc(D.team(m.b));
  P.html = () => {
    if (sets) return `<div class="tv-pad"><p class="hint">${sc.sets === 3 ? t("Zwei Gewinnsätze. Steht es 1:1, zählt ein Tiebreak bis 10 als dritter Satz.", "Best of three. At 1 all, a tie-break to 10 is the third set.") : t(`Ein Satz bis ${sc.games || 6}.`, `One set to ${sc.games || 6}.`)}</p>
      <div class="set" style="--n:${P.st.length}"><i></i>${P.st.map((_, i) => `<small>${P.st.length > 1 ? `${t("Satz", "Set")} ${i + 1}` : t("Spiele", "Games")}</small>`).join("")}${[A, B].map((l, j) => `<span>${l}</span>${P.st.map((q, i) => `<input inputmode="numeric" maxlength="2" data-set="${i}-${j}" tabindex="${i + 1}" aria-label="${t("Satz", "Set")} ${i + 1}, ${l}" value="${q[j]}">`).join("")}`).join("")}</div></div>`;
    if (point) return `<div class="tv-pad"><p class="hint">${t("Ein Punkt entscheidet. Wer hat ihn gemacht?", "One point decides. Who won it?")}</p><div class="sides">${[["a", A, P.x === 1], ["b", B, P.y === 1]].map(([s, l, w]) => `<button type="button" class="sd" data-win="${s}" aria-pressed="${w}"><span>${l}</span>${w ? `<b style="font-size:26px">${t("Punkt ✓", "Point ✓")}</b>` : ""}</button>`).join("")}</div></div>`;
    const max = byGames(sc) ? 12 : sc.type === "time" ? 30 : n, v = P.side === "a" ? P.x : P.y;
    const hint = sc.type === "sum" ? t(`Tippe die Punkte von einem Team an. Zusammen sind es ${n}.`, `Tap one team's points. Both add up to ${n}.`) : sc.type === "race" ? t(`Gespielt wird bis ${n}. Tippe die Punkte des Verlierers an.`, `First to ${n}. Tap the loser's points.`) : byGames(sc) ? t("Tippe für beide Teams die gewonnenen Spiele an, zum Beispiel 4:3.", "Tap the games won by each team, for example 4:3.")
      : sc.unit === "points" ? t("Tippe für beide Teams die Punkte an.", "Tap the points for both teams.") : t("Tippe für beide Teams das Ergebnis an, Punkte oder Spiele.", "Tap the score for both teams, points or games.");
    const half = sc.type === "sum" && nd && n % 2 === 0 && P.x + P.y >= n && (P.x === n / 2 || P.y === n / 2) && Math.max(P.x, P.y) <= n / 2 + 1;
    return `<div class="tv-pad"><div class="sides">${[["a", A, P.x], ["b", B, P.y]].map(([s, l, z]) => `<button type="button" class="sd" data-pad="${s}" aria-pressed="${P.side === s}"><span>${l}</span><b>${z ?? "–"}</b></button>`).join("")}</div>
      ${half ? `<p class="hint">${t("Unentschieden geht hier nicht. Wer hat den Entscheidungspunkt gewonnen?", "No draws here. Who won the deciding point?")}</p><div class="keys" style="grid-template-columns:1fr 1fr"><button type="button" data-golden="a" aria-pressed="${P.x > P.y}">${A}</button><button type="button" data-golden="b" aria-pressed="${P.y > P.x}">${B}</button></div>` : ""}
      <p class="hint">${hint}</p><div class="keys">${Array.from({ length: max + 1 }, (_, i) => `<button type="button" data-num="${i}" aria-pressed="${v === i}">${i}</button>`).join("")}</div></div>`;
  };
  P.click = d => {                                           // true = neu zeichnen
    if (d.win) { P.x = +(d.win === "a"); P.y = +(d.win === "b"); return true; }
    if (d.pad) { P.side = d.pad; return true; }
    if (d.golden) { P.x = n / 2 + (d.golden === "a" ? 1 : 0); P.y = n / 2 + (d.golden === "b" ? 1 : 0); return true; }
    if (d.num === undefined) return false;
    const v = +d.num, me = P.side === "a" ? "x" : "y", ot = me === "x" ? "y" : "x"; P[me] = v;
    if (sc.type === "sum") P[ot] = n - v; else if (sc.type === "race") P[ot] = v === n ? (P[ot] === n ? null : P[ot]) : n; else if (P[ot] == null) P.side = P.side === "a" ? "b" : "a";
    if (sc.type === "race" && v === n) P.side = P.side === "a" ? "b" : "a";
    return true;
  };
  P.input = el => { if (!el.dataset.set) return; const [i, j] = el.dataset.set.split("-").map(Number); P.st[i][j] = el.value.replace(/\D/g, ""); };
  P.value = () => { const st = sets ? P.st.filter(q => q[0] !== "" || q[1] !== "").map(q => q.map(Number)) : null, r = E.checkScore(sc, P.x, P.y, st, nd); return r ? { x: r[0], y: r[1], st } : null; };
  P.error = () => sets ? t("Diese Sätze sind so nicht möglich. Prüf bitte die Zahlen.", "These sets aren't possible. Please check the numbers.") : point ? t("Bitte das Team antippen, das den Punkt gemacht hat.", "Please tap the team that won the point.") : nd && P.x != null && P.x === P.y ? t("Unentschieden geht hier nicht. Spielt einen Entscheidungspunkt.", "No draws here. Play a deciding point.") : t("Bitte das Ergebnis eintragen.", "Please enter the score.");
  return P;
}
function clockText(x, off) {                                 // Restzeit „07:42“, null = keine Uhr
  if (x.clock_left != null) return fmtS(x.clock_left); if (!x.clock_end) return null;
  return fmtS(Math.max(0, Math.ceil((new Date(x.clock_end).getTime() - Date.now() - off) / 1000)));
}
const fmtS = s => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

if (!document.getElementById("tv-css")) document.head.appendChild(Object.assign(document.createElement("style"), { id: "tv-css", textContent: CSS }));
return { t, esc, num, lnum, time, prepare, CAT, MODE, tName, phaseTitle, stage, where, onCourts, cups, cupName, cupWinners, forecast, ahead, scoreText, court, current, upcoming, bench, courts, benchText, rankRows, rankTable, tables, bracket, pad, clockText, letter };
};
