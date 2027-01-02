/* PadelBros Turniere – Turnierleitung: starten, Runden auslosen, Ergebnisse, Uhr, Durchsage, Finale, beenden.
   Läuft an zwei Stellen: in der App (Reiter „Turniere“ → Spielbetrieb) und auf der Gästeseite hinter dem Helfer-Link (leitung.html).
   Gibt es zweimal, siehe Kopf von engine.js.
   TourLive({ root, rpc, event, key, lang, helper, onState }) → { refresh, stop } */
window.TourLive = function (o) {
"use strict";
const E = window.TourEngine, V = window.TourViews(o.lang), { t, esc, num } = V, KEY = o.key || null, root = o.root;
const CSS = `
.tl{font:400 17px/1.45 Barlow,system-ui,sans-serif}
.tl button,.tl input,.tl select,.tl textarea{font:inherit;color:inherit}
.tl button{cursor:pointer}
.tl h2{font-family:var(--dis);font-weight:800;font-size:30px;line-height:1.05;letter-spacing:-.02em;margin:0;color:var(--i)}
.tl h3{font-family:var(--con);font-weight:700;font-size:21px;margin:26px 0 8px;color:var(--i)}
.tl .r{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.tl .ch{min-height:44px;border:1.5px solid #B9B3AD;background:#fff;border-radius:999px;padding:6px 16px;font-family:var(--con);font-weight:600;font-size:17px;color:var(--i)}
.tl .ch[aria-pressed=true]{background:var(--i);border-color:var(--i);color:#fff}
.tl .bt{min-height:48px;border-radius:999px;border:1.5px solid #B9B3AD;background:#fff;padding:8px 20px;font-family:var(--con);font-weight:700;font-size:18px;color:var(--i)}
.tl .bt.go{background:var(--o);border-color:var(--o);color:#fff;min-height:56px;font-size:21px}
.tl .bt.dk{background:var(--i);border-color:var(--i);color:#fff}
.tl .bt.rd{color:var(--r);border-color:#E0B0AC}
.tl .bt:disabled{opacity:.45;cursor:default}
.tl .w{width:100%}
.tl .hd{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin:14px 0 12px}
.tl .hd p{margin:4px 0 0;color:var(--m)}
.tl .ck{font-family:var(--dis);font-weight:800;font-size:30px;font-variant-numeric:tabular-nums;background:none;border:0;padding:4px 0;color:var(--i)}
.tl .ck.z{color:var(--r)}
.tl .seg{display:flex;gap:4px;background:var(--s);border-radius:14px;padding:4px;margin:0 0 16px;overflow-x:auto}
.tl .seg button{flex:1 0 auto;min-height:44px;border:0;border-radius:11px;background:none;font-family:var(--con);font-weight:700;font-size:clamp(16px,4.7vw,18px);padding:4px clamp(6px,2.4vw,12px);white-space:nowrap}
.tl-pv .tv-t th:nth-child(n+3),.tl-pv .tv-t td:nth-child(n+3){display:none}
.tl .seg button[aria-pressed=true]{background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.16)}
.tl .f{display:block;margin:12px 0 0}
.tl .f>span{display:block;font-family:var(--con);font-weight:700;font-size:17px;margin-bottom:5px}
.tl input:not([type=checkbox]),.tl select,.tl textarea{width:100%;min-height:50px;border:1.5px solid #B9B3AD;border-radius:12px;background:#fff;padding:8px 13px;font-size:17px}
.tl .g2{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:0 12px}
.tl .nb{background:var(--s);border-radius:14px;padding:13px 16px;margin:14px 0}
.tl .nb p{margin:4px 0 0}
.tl .er{background:#FDEDEB;color:#8C211B;border-radius:12px;padding:12px 14px;font-weight:600;margin:14px 0 0}
.tl .li{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--l)}
.tl .li>span{flex:1;min-width:0;overflow-wrap:anywhere}
.tl .li small{display:block;color:var(--m);font-size:15px}
.tl .li b.n{flex:none;width:36px;text-align:center;font-family:var(--dis);font-weight:800;color:var(--o)}
.tl .li button{flex:none;min-height:44px;border:1.5px solid #B9B3AD;border-radius:12px;background:#fff;padding:4px 12px;font-family:var(--con);font-weight:700;font-size:16px}
.tl .li button[aria-pressed=true]{background:var(--g);border-color:var(--g);color:#fff}
.tl .li.off{opacity:.55}
.tl-d{border:0;padding:0;border-radius:24px;width:min(680px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 32px);background:#fff;color:#111;overflow:hidden}
.tl-d[open]{display:flex;flex-direction:column}
.tl-d::backdrop{background:rgba(17,17,17,.55)}
.tl-d .bd{overflow-y:auto;padding:22px 20px 14px;-webkit-overflow-scrolling:touch}
.tl-d .ft{display:flex;flex-wrap:wrap;gap:8px;padding:12px 20px calc(env(safe-area-inset-bottom,0px) + 14px);border-top:1px solid var(--l)}
.tl-d .ft .bt{flex:1 1 150px}
.tl-d .sw{display:inline-flex;min-height:40px;border:1.5px solid var(--l);background:#fff;border-radius:10px;padding:4px 10px;margin:3px;align-items:center;font-size:16px}
.tl-d .sw[aria-pressed=true]{background:var(--o);border-color:var(--o);color:#fff}
.tl-d .tv-m .sw{margin:0;border-color:transparent;padding:4px 8px;min-height:38px;text-align:left;font-size:15px}
.tl-d .nb .sw{background:#fff}
.tl .gs{display:grid;gap:8px}.tl .gs>div{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.tl .gs b{min-width:78px;font-family:var(--con);font-size:18px}
.tl .ch.sm{min-width:46px;padding:4px 10px}
.tl-d .li .up{min-width:46px;padding:4px 8px}
.tl-d img{display:block;max-width:100%;max-height:52vh;margin:14px auto 0;border-radius:12px;border:1px solid var(--l)}
.tl-m{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 24px);transform:translateX(-50%);background:#111;color:#fff;border-radius:999px;padding:13px 22px;font:600 17px/1.2 "Barlow Condensed",Arial,sans-serif;z-index:99999;max-width:92vw}
@media (min-width:900px){.tl .cols{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:28px;align-items:start}}
`;
if (!document.getElementById("tl-css")) document.head.appendChild(Object.assign(document.createElement("style"), { id: "tl-css", textContent: CSS }));
root.classList.add("tl", "tv"); root.setAttribute("data-notr", ""); root.innerHTML = `<p class="tv-p">${t("Lädt …", "Loading …")}</p>`;

const S = { D: null, v: 0, tid: null, tab: "spiele", F: {}, q: "", stop: false, pend: null };
const x = () => S.D?.T.find(y => y.id === S.tid), roundMode = m => E.isRound(m);
const FIXED = ["gruppen_ko", "ko", "onepoint", "champions", "jeder"];

/* ------------------------------------------------------------ Daten holen */
// Meldungen und Protokoll kommen auf Deutsch aus der Datenbank. In der englischen Ansicht werden sie hier übersetzt.
const ERR = [[/schon jemand anderes/, "Someone else has just started this."], [/fehlen noch Ergebnisse/, "Some scores are still missing."], [/keine Spiele/, "There are no matches. Are enough players checked in?"], [/mindestens ein Feld/, "Please choose at least one court."],
  [/anderen Turnier im Einsatz: (.*)\./, (_, a) => `Already in use in another tournament: ${a}.`], [/doppelt eingeteilt/, "A player is on two courts at once."], [/Unbekannte Startnummer/, "Unknown start number in the draw."], [/Unentschieden geht/, "No draws here. Play a deciding point."],
  [/Zusammen müssen es (\d+)/, (_, a) => `Both scores must add up to ${a}.`], [/bis ein Team (\d+)/, (_, a) => `Play until one team has ${a} points.`], [/dritte Satz/, "The third set is a tiebreak to 10 with a lead of 2 points."], [/fehlt noch ein Satz/, "One set is still missing."], [/Satz|Sätze/, "These sets aren't possible. Please check the numbers."],
  [/beide Ergebnisse/, "Please enter both scores."], [/nächste Spiel hat schon/, "The next match already has a score. This one can't be changed any more."], [/schon ausgelost/, "The knockout is already drawn. Undo it first."], [/fehlt noch ein Team/, "This match is still missing a team."], [/schon vorbei/, "This match is already over."],
  [/KO-Spiel braucht/, "A knockout match needs a score."], [/zwei verschiedene/, "Please choose two different players."], [/zuerst nachrücken/, "Please move this person up from the waiting list first."], [/schon eingetragen/, "This person is already signed up for this tournament."], [/einen Vornamen/, "Please enter a first name."],
  [/nur für Damen/, "This tournament is for women only."], [/nur für Herren/, "This tournament is for men only."], [/Beim Mixed bitte/, "For mixed, please say whether this person plays as a woman or a man."], [/voll/, "The tournament is full."], [/Beim Mixed sind es höchstens (\d+)/, (_, a) => `For mixed the limit is ${a} women and ${a} men.`], [/zu lang/, "That's too long."], [/nur den Namen/, "Please enter only the name, without special characters or links."], [/noch (\d+) Plätze/, (_, a) => `Only ${a} spots are left.`],
  [/Kein Zugriff/, "No access. Please open the helper link again."], [/Verbindung/, "No connection. Check your internet and try again."], [/läuft gerade nicht/, "This tournament isn't running right now."], [/wartet kein anderes Spiel/, "No other match is waiting."], [/noch ein anderes Turnier/, "Another tournament is still using this court."], [/lässt sich nicht verschieben/, "This match can't be postponed."], [/noch nicht beide Teams fest/, "Both teams aren't known yet."], [/gibt es nicht/, "This doesn't exist any more. Please reload the page."]];
const ST_EN = { angemeldet: "signed up", warteliste: "waiting list", abgemeldet: "signed off", "muss los": "has to leave", "ist wieder da": "is back" };
const LOG = [[/^Turnier gestartet$/, "Tournament started"], [/^Nächste Phase gestartet$/, "Next phase started"], [/^KO-Runde ausgelost$/, "Knockout drawn"], [/^Runde (\d+) gestartet$/, "Round $1 started"], [/^Runde (\d+) zurückgenommen$/, "Round $1 undone"], [/^KO-Runde zurückgenommen$/, "Knockout undone"],
  [/^Turnierstart zurückgenommen$/, "Tournament start undone"], [/^Phase zurückgenommen$/, "Phase undone"], [/^Turnier beendet$/, "Tournament finished"], [/^Turnier wieder geöffnet$/, "Tournament reopened"], [/^Alle Angemeldeten eingecheckt$/, "Everyone signed up is checked in"], [/^Getauscht: (.*) und (.*)$/, "Swapped: $1 and $2"],
  [/^Spielplan geändert$/, "Schedule changed"], [/: Spiel zurückgestellt$/, ": match postponed"], [/^Felder geändert: /, "Courts changed: "], [/^Durchsage: /, "Announcement: "], [/Spiel ohne Wertung beendet$/, "match ended without a score"], [/^Spiel → /, "Match → "], [/ \(vorher (.*)\)$/, " (before: $1)"], [/ gemeldet$/, " reported"], [/ bestätigt$/, " confirmed"], [/ widersprochen$/, " disputed"], [/ eingetragen$/, " added"],
  [/: (angemeldet|warteliste|abgemeldet|muss los|ist wieder da)$/, (_, a) => `: ${ST_EN[a]}`], [/ (muss los|ist wieder da)$/, (_, a) => ` ${ST_EN[a]}`]];
const errText = m => { if (o.lang === "en") for (const [re, x] of ERR) { const f = re.exec(m); if (f) return typeof x === "string" ? x : x(...f); } return m; };
const logText = m => { if (o.lang === "en") for (const [re, x] of LOG) if (re.test(m)) return m.replace(re, x); return m; };
async function call(fn, args) { try { return await o.rpc(fn, args); } catch (e) { throw new Error(errText(e.message)); } }
async function load(force) {
  const d = await call("tour_lead", { p_event: o.event, p_key: KEY, p_v: force ? 0 : S.v });
  if (!d.tournaments) { if (S.D) S.D.off = new Date(d.now).getTime() - Date.now(); return false; }
  S.v = d.v; S.D = V.prepare(d); S.err = null;
  if (!x()) S.tid = (S.D.T.find(y => y.play === "laeuft") || S.D.T.find(y => y.play === "bereit") || S.D.T[0])?.id;
  o.onState?.(S.D); return true;
}
let timer; async function tick() {                          // Leitung: alle 3 Sekunden nachsehen
  clearTimeout(timer); if (S.stop) return;
  if (!document.hidden && root.isConnected && !S.busy) { try { if (await load()) draw(); S.lost = false; } catch (e) { if (!S.D) root.innerHTML = `<p class="er">${esc(e.message)}</p>`; else if (!S.lost) { S.lost = true; draw(); } } }
  timer = setTimeout(tick, 3000);
}
const secs = setInterval(() => { if (S.stop) return clearInterval(secs); const c = root.querySelector("[data-ck]"), y = x(); if (c && y) { const s = V.clockText(y, S.D.off); if (s != null) { c.textContent = s; c.classList.toggle("z", s === "00:00"); } } }, 500);
function msg(m) { document.querySelector(".tl-m")?.remove(); const p = document.createElement("div"); p.className = "tl-m"; p.setAttribute("role", "status"); p.setAttribute("data-notr", ""); p.textContent = m; (document.querySelector("dialog.tl-d[open]") || document.body).appendChild(p); setTimeout(() => p.remove(), 3000); }
async function act(fn, args, ok) {                           // schreiben, neu laden, Meldung
  S.busy = true;
  try { const r = await call(fn, args); await load(true); draw(); if (ok) msg(ok); return r === null || r === undefined ? true : r; }
  catch (e) { await load(true).catch(() => {}); draw(); dlgErr(e.message); return null; }
  finally { S.busy = false; }
}

/* ------------------------------------------------------------ Fenster */
let dlg;
function open(body, foot, on) {
  if (!dlg?.isConnected) { dlg = document.createElement("dialog"); dlg.className = "tl-d tl tv"; dlg.setAttribute("data-notr", ""); document.body.appendChild(dlg); dlg.addEventListener("click", e => { e.stopPropagation(); if (e.target === dlg) return shut(); const b = e.target.closest("button"); if (!b) return; if (b.dataset.x !== undefined) return shut(); dlg._on?.(b.dataset, b, e); }); dlg.addEventListener("input", e => { e.stopPropagation(); dlg._in?.(e.target); }); }
  dlg._on = on; dlg._in = null; dlg.innerHTML = `<div class="bd">${body}</div>${foot ? `<div class="ft">${foot}</div>` : ""}`; if (!dlg.open) dlg.showModal(); return dlg;
}
const shut = () => { if (dlg?.open) dlg.close(); };
const X = `<button class="bt" data-x>${t("Abbrechen", "Cancel")}</button>`, XC = `<button class="bt" data-x>${t("Schließen", "Close")}</button>`;
function dlgErr(m) { const b = dlg?.open && dlg.querySelector(".bd"); if (!b) return msg(m); let p = b.querySelector(".er"); if (!p) { p = document.createElement("p"); p.className = "er"; p.setAttribute("role", "alert"); b.appendChild(p); } p.textContent = m; p.scrollIntoView({ block: "nearest" }); }
function ask(title, text, yes, danger) { return new Promise(res => { open(`<h2>${title}</h2><p>${text}</p>`, `<button class="bt ${danger ? "rd" : "go"}" data-y>${yes}</button>${X}`, d => { if (d.y !== undefined) { dlg._yes = 1; shut(); res(true); } }); dlg.addEventListener("close", () => res(false), { once: true }); }); }

/* ------------------------------------------------------------ Startformular */
const byTid = id => S.D.T.find(y => y.id === id);
function form(y) {
  if (S.F[y.id]) return S.F[y.id];
  const doubles = S.D.S.courts.filter(c => c.active && c.kind === "double"), used = new Set(S.D.T.filter(z => z.id !== y.id && z.play === "laeuft").flatMap(z => (z.courts || []).map(c => c.id)));
  const free = doubles.filter(c => !used.has(c.id)), same = S.D.T.filter(z => z.play === "bereit" && z.starts_at === y.starts_at), planned = y.planned || (same.length > 1 ? Math.floor(free.length / same.length) : free.length), before = same.slice(0, same.findIndex(z => z.id === y.id)).reduce((n, z) => n + (z.planned || Math.floor(free.length / same.length)), 0);
  const mine = free.slice(before, before + planned);
  return S.F[y.id] = { mode: y.final ? "ko" : y.mode, fixed: y.partner === "fest", type: "sum", points: 21, minutes: 12, unit: "games", sets: 1, games: 6, rounds: null, groups: null, adv: 2, cups: 0, gmap: null, r1: null, own: null, gc: {}, single: y.partner === "einzeln", opponents: 4, third: true, consolation: false, seed_by: firstSeed(y), courts: (mine.length ? mine : free).map(c => c.id), seed: Math.floor(Math.random() * 1e9), top: 4 };
}
const firstSeed = y => y.final ? "rang" : y.use_level ? "level" : "los", single = f => f.mode === "onepoint" && f.single;
const teamMode = f => FIXED.includes(f.mode), scoreOf = f => f.mode === "onepoint" ? { type: "race", points: 1 } : f.type === "sets" ? { type: "sets", sets: +f.sets, games: +f.games } : f.type === "time" ? { type: "time", minutes: +f.minutes, unit: f.unit } : { type: f.type, points: +f.points };
function defRounds(y, f) { const n = y.active.length || y.players.length, c = Math.min(f.courts.length, Math.floor(n / 4)) || 1; return Math.max(4, Math.min(20, Math.ceil(5 * n / (4 * c)))); }
function teamsFor(y, f) {
  if (single(f)) { const L = y.final ? finalOrder(y) : []; return { teams: [...L, ...y.active.map(p => p.no).filter(n => !L.includes(n))].map(n => [n]), rest: [] }; }
  if (y.final) {                                           // Wer als Team ins Finale kommt, bleibt ein Team
    const on = new Set(y.active.map(p => p.no)), old = {}; if (f.teams && f.teams.flat().every(n => on.has(n))) return { teams: f.teams, rest: y.active.map(p => p.no).filter(n => !f.teams.flat().includes(n)) };
    for (const z of S.D.T) if (!z.final && z.ph && (!roundMode(z.ph.mode) || z.ph.set?.fixed)) (z.ph.teams || []).forEach((q, i) => q.forEach(n => old[n] = `${z.id}-${i}`));
    return E.makeTeams(y.active.map(p => ({ ...p, team: old[p.no] || null })), false, f.seed, finalOrder(y));
  }
  const P = y.active.map(p => ({ ...p, team: f.fixed || y.partner === "fest" ? p.team : null }));
  return E.makeTeams(P, y.category === "mixed" && P.every(p => p.gender), f.seed);
}
function finalOrder(y) { const L = []; const src = S.D.T.filter(z => !z.final && z.ph).map(z => V.rankRows(S.D, z).filter(r => r.rank).flatMap(r => r.nos)); for (let i = 0; i < Math.max(0, ...src.map(s => s.length)); i++) for (const s of src) if (s[i] && (y.pool || []).some(p => p.no === s[i])) L.push(s[i]); return L; }
function guess(y, f) {
  const n = y.active.length, T = teamMode(f) ? teamsFor(y, f).teams.length : null, G = f.mode === "gruppen_ko" && T >= 2 ? groupN(f, T) : null, own = G && ownMap(f, G);
  return E.estimate({ mode: f.mode, players: n, teams: T, courts: f.courts.length, rounds: +f.rounds || defRounds(y, f), set: scoreOf(f), groups: G, own: own?.map(L => L.map(id => f.courts.indexOf(id))), adv: +f.adv, cups: +f.cups, opponents: +f.opponents, third: f.third, consolation: f.consolation });
}
/* Gruppen: wie viele, wer spielt wo? */
const gName = g => `${t("Gruppe", "Group")} ${V.letter(g)}`, courtName = id => S.D.S.courts.find(c => c.id === id)?.name || "", tKey = q => q.slice().sort((a, b) => a - b).join("-");
const groupN = (f, T) => Math.max(1, Math.min(f.groups || E.groupCount(T, 4), Math.floor(T / 2)));
const groupSizes = (T, G) => { const a = Math.floor(T / G), b = Math.ceil(T / G); return a === b ? t(`je ${a}`, `${a} each`) : t(`${a} bis ${b}`, `${a} to ${b}`); };
function groupList(y, f, teams) {                            // ausgelost oder von Hand eingeteilt. Wer danach dazukommt, landet in der kleinsten Gruppe.
  const G = groupN(f, teams.length); if (f.seed_by !== "hand" || !f.gmap) return E.snake(seedOrder(y, f, teams), G);
  const L = Array.from({ length: G }, () => []), rest = []; teams.forEach((q, i) => { const g = f.gmap[tKey(q)]; if (g >= 1 && g <= G) L[g - 1].push(i + 1); else rest.push(i + 1); });
  for (const n of rest) L.reduce((a, b) => b.length < a.length ? b : a).push(n); return L;
}
const spread = (C, G) => Array.from({ length: G }, (_, g) => C.filter((_, i) => C.length >= G ? Math.floor(i * G / C.length) === g : i === g % C.length));
const ownOn = (f, G) => G > 1 && f.courts.length > 0 && (f.own ?? f.courts.length % G === 0);      // geht es glatt auf, bekommt jede Gruppe von allein ihr Feld
function ownMap(f, G) { if (!ownOn(f, G)) return null; const d = spread(f.courts, G); return d.map((L, g) => { const m = (f.gc[g + 1] || []).filter(id => f.courts.includes(id)); return m.length ? m : L; }); }
const courtsPerGroup = (rows, all, a) => `<div class="gs">${rows.map(([g, name, sel]) => `<div><b>${esc(name)}</b>${all.map(id => `<button class="ch sm" data-${a}="${g}" data-id="${id}" aria-pressed="${sel.includes(id)}">${esc(courtName(id))}</button>`).join("")}</div>`).join("")}</div>`;
const CUP_OPT = () => [[0, t("Nur die Besten ins KO", "Only the best reach the knockout")], [2, t("Gold und Silber", "Gold and silver")], [3, t("Gold, Silber und Bronze", "Gold, silver and bronze")]];
function cupText(T, n) { let at = 0; return t("Alle spielen weiter: ", "Everyone plays on: ") + E.cupSizes(T, n).map((s, i) => `${V.cupName(i + 1)} ${t("Platz", "places")} ${at + 1} ${t("bis", "to")} ${at += s}`).join(", ") + ". " + t("Zuerst kommen die Gruppensieger, dann die Zweiten und so weiter.", "Group winners first, then the runners-up and so on."); }
function groupForm(y, f, T) {
  const n = T.teams.length, G = n >= 2 ? groupN(f, n) : 0, lo = Math.max(1, Math.ceil(n / 8)), opts = Array.from({ length: 8 }, (_, i) => lo + i).filter(g => g === G || g <= Math.max(1, Math.floor(n / 3)));
  return `${G ? chips("groups", opts.map(g => [g, g === 1 ? t(`1 Gruppe (${n})`, `1 group (${n})`) : t(`${g} Gruppen (${groupSizes(n, g)})`, `${g} groups (${groupSizes(n, g)})`)]), G) : `<p class="tv-p" style="margin:0">${t("Wie viele Gruppen es gibt, wählst du hier, sobald die Spieler eingecheckt sind.", "You choose the number of groups here once the players are checked in.")}</p>`}
    <h3>${t("Nach den Gruppen", "After the groups")}</h3>${chips("cups", CUP_OPT().filter(([c]) => !c || !n || n >= 2 * c), f.cups)}
    ${+f.cups && n >= 2 * f.cups ? `<p class="tv-p">${cupText(n, +f.cups)}</p>` : ""}${+f.cups ? "" : `<div style="margin-top:8px">${chips("adv", [1, 2, 3].map(v => [v, t(`Top ${v} weiter`, `Top ${v} advance`)]), f.adv)}</div>`}`;
}
const hm = m => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")}`;
const chips = (k, L, v) => `<div class="r">${L.map(([a, l]) => `<button class="ch" data-tl="f" data-k="${k}" data-v="${a}" aria-pressed="${String(v) === String(a)}">${l}</button>`).join("")}</div>`;
function forecastHtml(y, f) {
  const e = guess(y, f); if (!e) return t("Dafür sind noch zu wenige Spieler eingecheckt.", "Not enough players are checked in yet.");
  const min = Math.round(e.minutes); return t(`${e.matches} Spiele, etwa ${num(e.perPerson, 1)} pro Person, Dauer rund ${min < 60 ? `${min} Minuten` : `${hm(min)} Stunden`}.`, `${e.matches} matches, about ${num(e.perPerson, 1)} per person, roughly ${min < 60 ? `${min} minutes` : `${hm(min)} hours`}.`);
}
function startHtml(y) {
  const f = form(y), n = y.active.length, reg = y.players.length, tm = teamMode(f), T = tm || f.fixed ? teamsFor(y, f) : null, src = S.D.T.filter(z => !z.final);
  return `${y.final ? `<div class="nb"><b>${t("Wer spielt im Finale?", "Who plays in the final?")}</b><p>${y.pool?.length && Array.isArray(y.pool) && y.pool.length ? t(`${y.pool.length} Spieler sind dabei: `, `${y.pool.length} players: `) + y.pool.map(p => esc(S.D.name(p.no))).join(", ") : t("Noch niemand. Übernimm die Besten aus den Turnieren davor.", "Nobody yet. Take the best from the earlier tournaments.")}</p>
      <div class="r" style="margin-top:10px">${chips("top", [[2, "Top 2"], [4, "Top 4"], [8, "Top 8"]], f.top)}<button class="bt dk" data-tl="pool">${t(`Beste ${f.top} aus jedem Turnier`, `Best ${f.top} from each`)}</button></div>${src.some(z => z.play !== "fertig") ? `<p>${t("Noch nicht alle Turniere davor sind beendet.", "Not all earlier tournaments are finished.")}</p>` : ""}</div>`
    : `<div class="nb"><b>${t(`${n} von ${reg} Spielern sind eingecheckt.`, `${n} of ${reg} players are checked in.`)}</b><p>${t("Nur sie werden ausgelost.", "Only they are drawn.")}</p>${n < reg ? `<button class="bt" style="margin-top:10px" data-tl="allin">${t("Alle Angemeldeten einchecken", "Check in everyone")}</button>` : ""}</div>`}
    <h3>${t("Modus", "Format")}</h3>${chips("mode", Object.entries(V.MODE), f.mode)}
    ${f.mode === "onepoint" ? `<div class="nb">${t("KO-Turnier, und jedes Spiel ist genau ein Punkt. Wer ihn verliert, ist raus.", "A knockout where every match is a single point. Lose it and you're out.")}</div>${chips("single", [[false, t("Zu zweit", "In pairs")], [true, t("Jeder für sich", "Everyone alone")]], f.single)}` : ""}
    ${roundMode(f.mode) ? `<h3>${t("Partner", "Partners")}</h3>${chips("fixed", [[false, t("Wechseln jede Runde", "Change every round")], [true, t("Feste Teams", "Fixed teams")]], f.fixed)}` : ""}
    ${f.mode === "onepoint" ? "" : `<h3>${t("Zählweise", "Scoring")}</h3>${chips("type", [["sum", t("Punkte zusammen", "Total points")], ["race", t("Zuerst bis", "First to")], ["time", t("Auf Zeit", "Timed")], ["sets", t("Sätze", "Sets")]], f.type)}
    <div style="margin-top:8px">${f.type === "sum" ? chips("points", [16, 21, 24, 32].map(v => [v, v]), f.points) : f.type === "race" ? chips("points", [11, 15, 21, 24].map(v => [v, v]), f.points) : f.type === "time" ? chips("minutes", [8, 10, 12, 15, 20].map(v => [v, `${v} Min.`]), f.minutes) + `<div style="margin-top:8px">${chips("unit", [["games", t("Spiele zählen (4:3)", "Count games (4:3)")], ["points", t("Punkte zählen (17:12)", "Count points (17:12)")]], f.unit)}</div>` : chips("sets", [[1, t("1 Satz", "1 set")], [3, t("2 Gewinnsätze", "Best of 3")]], f.sets)}</div>`}
    ${f.mode !== "onepoint" && f.type === "sum" && f.points % 2 === 0 && !tm && f.mode !== "king" ? `<p class="tv-p">${t("Bei gerader Zahl sind Unentschieden möglich.", "Even totals allow draws.")}</p>` : ""}
    ${f.mode === "jeder" ? "" : `<h3>${f.mode === "gruppen_ko" ? t("Gruppen", "Groups") : t("Ablauf", "Schedule")}</h3>`}
    ${roundMode(f.mode) ? `<div class="g2"><label class="f" style="margin:0"><span>${t("Geplante Runden", "Planned rounds")}</span><input type="number" inputmode="numeric" min="1" max="60" data-fi="rounds" value="${f.rounds || defRounds(y, f)}"></label></div>` : ""}
    ${f.mode === "gruppen_ko" ? groupForm(y, f, T) : ""}
    ${f.mode === "champions" ? chips("opponents", [2, 3, 4, 5, 6].map(v => [v, t(`${v} Gegner`, `${v} opponents`)]), f.opponents) : ""}
    ${["gruppen_ko", "ko", "onepoint", "champions"].includes(f.mode) ? `<div class="r" style="margin-top:8px"><button class="ch" data-tl="tg" data-k="third" aria-pressed="${f.third}">${t("Spiel um Platz 3", "Third-place match")}</button>${f.mode !== "champions" && !(f.mode === "gruppen_ko" && +f.cups) ? `<button class="ch" data-tl="tg" data-k="consolation" aria-pressed="${f.consolation}">${t("Trostrunde", "Consolation round")}</button>` : ""}</div>` : ""}
    ${f.mode === "gruppen_ko" || E.isKo(f.mode) || (f.mode !== "americano" && (y.final || y.use_level)) ? `<h3>${t("Auslosung", "Draw")}</h3>${chips("seed_by", [...(y.final ? [["rang", t("Nach Platzierung", "By ranking")]] : y.use_level ? [["level", t("Nach Level setzen", "Seed by level")]] : []), ["los", t("Reines Los", "Random")], ...(f.mode === "gruppen_ko" ? [["hand", t("Selbst einteilen", "Set by hand")]] : E.isKo(f.mode) ? [["hand", t("Erste Runde selbst festlegen", "Set the first round by hand")]] : [])], f.seed_by)}` : ""}
    ${f.mode === "gruppen_ko" && f.seed_by === "hand" && T.teams.length > 3 ? `<div class="nb">${groupList(y, f, T.teams).map((L, i) => `<p><b>${gName(i + 1)}:</b> ${L.map(n => esc(S.D.team(T.teams[n - 1]))).join(" · ") || "–"}</p>`).join("")}<button class="bt" style="margin-top:12px" data-tl="gdlg">${t("Gruppen einteilen", "Set the groups")}</button></div>` : ""}
    ${E.isKo(f.mode) && f.seed_by === "hand" && T.teams.length > 2 ? firstHtml(y, f, T.teams) : ""}
    <h3>${t("Felder", "Courts")}</h3>${courtChips(y, f.courts, "court")}
    ${f.mode === "gruppen_ko" && f.courts.length && T.teams.length > 3 && groupN(f, T.teams.length) > 1 ? ownHtml(f, groupN(f, T.teams.length)) : ""}
    ${T && !single(f) ? `<h3>Teams (${T.teams.length})</h3><p class="tv-p" style="margin:0 0 8px">${T.teams.map(q => esc(S.D.team(q))).join(" · ") || "–"}</p>${T.rest.length ? `<p class="er">${t("Ohne Partner und nicht dabei: ", "Without a partner, not in the draw: ")}${T.rest.map(n => esc(S.D.name(n))).join(", ")}</p>` : ""}<button class="bt" data-tl="teams">${t("Teams ändern", "Change teams")}</button>` : ""}
    <div class="nb" data-fc>${forecastHtml(y, f)}</div><button class="bt go w" data-tl="draw">${t("Auslosen und ansehen", "Draw and preview")}</button>`;
}
const ownHtml = (f, G) => { const m = ownMap(f, G); return `<div style="margin-top:12px">${chips("own", [[true, t("Jede Gruppe hat ihr eigenes Feld", "Each group has its own court")], [false, t("Jedes freie Feld nimmt das nächste Spiel", "Any free court takes the next match")]], !!m)}</div>${m ? `<div style="margin-top:12px">${courtsPerGroup(m.map((L, g) => [g + 1, gName(g + 1), L]), f.courts, 'tl="gc" data-g')}</div>` : ""}`; };
const pairsOf = (f, teams) => { const no = Object.fromEntries(teams.map((q, i) => [tKey(q), i + 1])); return E.firstRound(teams.length).map((_, j) => [0, 1].map(k => no[f.r1?.[j]?.[k]] || null)); };      // Runde 1 aus dem Formular, wer fehlt ist null
function firstHtml(y, f, teams) {
  const P = pairsOf(f, teams), nm = n => n ? esc(S.D.team(teams[n - 1])) : t("wird ausgelost", "drawn"), full = P.filter(p => p[0] && p[1]).length;
  return `<div class="nb"><b>${t(`${full} von ${P.length} Spielen festgelegt`, `${full} of ${P.length} matches set`)}</b>${P.filter(p => p[0] || p[1]).slice(0, 6).map(p => `<p>${P.indexOf(p) + 1}. ${nm(p[0])} – ${nm(p[1])}</p>`).join("")}${full > 6 ? `<p>…</p>` : ""}<button class="bt" style="margin-top:12px" data-tl="r1">${t("Erste Runde festlegen", "Set the first round")}</button></div>`;
}
function courtChips(y, sel, a) {
  const used = Object.fromEntries(S.D.T.filter(z => z.id !== y.id && z.play === "laeuft").flatMap(z => (z.courts || []).map(c => [c.id, V.tName(z)])));
  return `<div class="r">${S.D.S.courts.filter(c => c.active && (c.kind === "double" || sel.includes(c.id))).map(c => used[c.id] ? `<span class="tv-p" style="margin:0">${esc(c.name)}: ${esc(used[c.id])}</span>` : `<button class="ch" data-tl="${a}" data-id="${c.id}" aria-pressed="${sel.includes(c.id)}">${esc(c.name)}</button>`).join("")}</div>`;
}

/* ------------------------------------------------------------ Auslosen */
const seedOrder = (y, f, teams) => f.seed_by === "rang" ? teams.map((_, i) => i + 1) : E.seedTeams(teams, y.active, f.seed_by === "hand" ? firstSeed(y) : f.seed_by, f.seed);
const koSeeds = (y, f, teams, seeds) => f.seed_by === "hand" && f.r1 ? E.seedsFor(teams.length, pairsOf(f, teams), seeds) : seeds;
const withCourts = (ms, ids) => ms.map(m => ({ ...m, court: ids[m.p] }));
function build(y, f) {                                      // erste Phase aus dem Formular
  const fixed = roundMode(f.mode) ? f.fixed : true, tm = fixed ? teamsFor(y, f) : { teams: [], rest: [] }, teams = tm.teams, C = f.courts, set = { score: scoreOf(f), fixed, mixed: y.category === "mixed", seed_by: f.seed_by };
  if (roundMode(f.mode)) { set.rounds = +f.rounds || defRounds(y, f); return { mode: f.mode, set, teams, seed: f.seed, matches: withCourts(E.nextRound({ mode: f.mode, fixed, mixed: set.mixed && !fixed, players: y.active, teams, matches: [], courts: C.length, round: 1, seed: f.seed, level: f.seed_by === "level" }), C) }; }
  if (teams.length < 2) return { matches: [] };
  const seeds = seedOrder(y, f, teams); Object.assign(set, { third: f.third && f.mode !== "jeder", consolation: f.consolation && f.mode !== "champions" && !(f.mode === "gruppen_ko" && +f.cups) });
  if (E.isKo(f.mode)) return { mode: f.mode, set, teams, seed: f.seed, matches: E.bracket(teams, koSeeds(y, f, teams, seeds), { third: f.third, consolation: f.consolation }) };
  if (f.mode === "champions") { if (teams.length < 3) return { matches: [] }; const l = E.league(teams, seeds, +f.opponents, C.length, f.seed); set.opponents = l.opponents; return { mode: "champions", set, teams, seed: f.seed, matches: l.matches }; }
  if (f.mode === "jeder") return { mode: f.mode, set, teams, seed: f.seed, matches: E.groups(teams, seeds, teams.length, C.length, { count: 1 }).matches };
  const list = groupList(y, f, teams), own = ownMap(f, list.length); Object.assign(set, { groups: list.length, adv: +f.adv, cups: teams.length >= 2 * f.cups ? +f.cups : 0 });
  const remake = L => E.groups(teams, seeds, 4, C.length, { list: L, own: own?.map(ids => ids.map(id => C.indexOf(id))) }).matches.map(m => own ? { ...m, cs: own[m.g - 1] } : m);
  return { mode: f.mode, set, teams, seed: f.seed, list, own, remake, matches: remake(list) };
}
function koFrom(y, cups = 0) {                                        // KO-Baum nach Gruppen oder Ligaphase
  const ph = y.ph, T = ph.teams;
  if (ph.mode === "champions") { const tab = E.leagueTable(ph, y.ms), c = E.leagueCut(T.length); return E.bracket(T, tab.slice(0, c.direct + c.playoff).map(r => r.team), { third: ph.set.third }); }
  const tabs = E.groupTables(ph, y.ms), q = E.qualified(tabs, ph.set.adv || 2), g = {}; tabs.forEach(z => z.rows.forEach(r => g[r.team] = z.g));
  if (cups > 1) return E.cups(T, [...q.in, ...q.out].map(r => r.team), cups, { group: g, third: ph.set.third });
  const main = E.bracket(T, q.in.map(r => r.team), { group: g, third: ph.set.third }), side = ph.set.consolation && q.out.length > 1 ? E.bracket(T, q.out.map(r => r.team), { group: g, prefix: "T", kd: "trost" }) : [];
  const L = []; const a = main.slice(), b = side.slice(); while (a.length || b.length) { if (a.length && (!b.length || (a[0].kr >= b[0].kr && a[0].kr > 3))) L.push(a.shift()); else if (b.length) L.push(b.shift()); else L.push(a.shift()); }
  return L.map((m, p) => ({ ...m, p }));
}
function next(y, shuffle) {
  const ph = y.ph; return withCourts(E.nextRound({ mode: ph.mode, fixed: !!ph.set.fixed, mixed: !!ph.set.mixed && !ph.set.fixed, players: y.active, teams: ph.teams, matches: y.ms.map(m => m.s === "gemeldet" ? { ...m, s: "fertig" } : m), courts: (y.courts || []).length, round: y.round + 1, seed: ph.seed, shuffle }), (y.courts || []).map(c => c.id));
}
const swapTeams = (ms, T, p, q) => ms.map(m => { const z = { ...m }; for (const s of ["a", "b"]) { const k = "t" + s, n = m[k] === p ? q : m[k] === q ? p : m[k]; if (n !== m[k]) { z[k] = n; z[s] = T[n - 1]; } } return z; });
// Vorschau: ansehen, zwei Namen (oder Teams) antippen = tauschen, neu auslosen, starten. opt: { again: false = ohne „Neu auslosen“, head, click }
function preview(title, make, start, opt = {}) {
  let P = make(0), n = 0, sel = null;
  const cname = id => S.D.S.courts.find(c => c.id === id)?.name, show = () => {
    const ms = P.matches || [], y = x(); if (!ms.length) return open(`<h2>${title}</h2><p class="er">${t("Es sind zu wenige Spieler eingecheckt. Ein Feld braucht 4 Spieler, bei Mixed 2 Frauen und 2 Männer.", "Not enough players are checked in. A court needs 4 players, for mixed 2 women and 2 men.")}</p>`, XC, () => {});
    const sw = (nos, m, s) => nos ? nos.map((no, i) => `<button class="sw" data-sw="${m.k}|${s}|${i}" aria-pressed="${sel === `${m.k}|${s}|${i}`}">${esc(S.D.name(no))}</button>`).join("") : `<span class="tv-p">${t("offen", "open")}</span>`;
    const rnd = ms[0].kd === "runde", on = new Set(ms.flatMap(m => [...(m.a || []), ...(m.b || [])])), rest = rnd ? y.active.filter(p => !on.has(p.no)) : [];
    const list = rnd ? ms.map(m => `<div class="nb" style="margin:10px 0"><b>${esc(cname(m.court) || "")}</b><div>${sw(m.a, m, "a")}</div><div>${sw(m.b, m, "b")}</div></div>`).join("") + (rest.length ? `<h3>${t("Pause", "Pausing")}</h3><div>${rest.map(p => `<button class="sw" data-sw="-|${p.no}|0" aria-pressed="${sel === `-|${p.no}|0`}">${esc(S.D.name(p.no))}</button>`).join("")}</div>` : "")
      : (() => { const st = { ...S.D, S: { ...S.D.S } }, y2 = { ...y, ph: { no: 1, mode: P.mode || y.ph.mode, set: P.set || y.ph.set, teams: P.teams || y.ph.teams, seed: P.seed || y.ph?.seed || 1 }, ms: ms.map(m => ({ ...m, s: "wartet", ph: 1 })) };
          return (P.list ? P.list.map((g, i) => `<div class="nb" style="margin:10px 0"><b>${gName(i + 1)}</b>${P.own ? ` <span class="tv-p">${P.own[i].map(id => esc(courtName(id))).join(", ")}</span>` : ""}<div>${g.map(n => `<button class="sw" data-tw="${n}" aria-pressed="${sel === n}">${esc(st.team(P.teams[n - 1]))}</button>`).join("")}</div></div>`).join("") : ms.some(m => m.kd === "gruppe") ? `<div class="tl-pv">${V.tables(st, y2)}</div>` : "") + (ms.some(m => m.kd === "liga") ? `<p>${t(`Jedes Team hat ${P.set.opponents} Gegner in einer gemeinsamen Tabelle.`, `Every team has ${P.set.opponents} opponents in one shared table.`)}</p>${ms.slice(0, 40).map(m => `<div class="li"><span>${esc(st.team(m.a))} – ${esc(st.team(m.b))}</span></div>`).join("")}` : "") + (ms.some(m => m.kd === "ko") ? V.bracket(st, y2, { sw: { sel } }) : "") + (ms.some(m => m.kd === "trost") ? `<h3>${t("Trostrunde", "Consolation round")}</h3>` + V.bracket(st, y2, { trost: true }) : ""); })();
    const top = dlg?.querySelector(".bd")?.scrollTop || 0;
    open(`<h2>${title}</h2>${opt.head?.() || ""}${rnd ? `<p>${t("Zum Tauschen zwei Namen antippen.", "Tap two names to swap them.")}</p>` : P.list || ms.some(m => m.kd === "ko") ? `<p>${t("Zum Tauschen zwei Teams antippen.", "Tap two teams to swap them.")}</p>` : ""}${list}`, `<button class="bt go" data-ok>${t("Starten", "Start")}</button>${opt.again === false ? "" : `<button class="bt" data-re>${t("Neu auslosen", "Draw again")}</button>`}${X}`, on2); dlg.querySelector(".bd").scrollTop = top;
  };
  const on2 = async (d, b) => {
    if (opt.click?.(d)) { sel = null; P = make(n); return show(); }
    if (d.tw) { const k = +d.tw; if (sel === null) sel = k; else { if (sel !== k) { if (P.list) { P.list = P.list.map(g => g.map(z => z === k ? sel : z === sel ? k : z)); P.matches = P.remake(P.list); } else P.matches = swapTeams(P.matches, P.teams || x().ph.teams, sel, k); } sel = null; } return show(); }
    if (d.re !== undefined) { n++; sel = null; P = make(n); return show(); }
    if (d.sw) { if (!sel) { sel = d.sw; return show(); } if (sel !== d.sw) { const get = k => { const [m, s, i] = k.split("|"); return m === "-" ? +s : P.matches.find(z => z.k === m)[s][i]; }, put = (k, v) => { const [m, s, i] = k.split("|"); if (m !== "-") { const z = P.matches.find(q => q.k === m); z[s] = z[s].slice(); z[s][i] = v; } }, u = get(sel), v = get(d.sw); put(sel, v); put(d.sw, u); P.swapped = true; } sel = null; return show(); }
    if (d.ok !== undefined) { b.disabled = true; if (await start(P)) shut(); else b.disabled = false; }
  };
  show();
}

/* ------------------------------------------------------------ Laufendes Turnier */
function playHtml(y) {
  const ph = y.ph, rm = roundMode(ph.mode), cur = V.current(y), open = cur.filter(m => m.s === "laeuft" || m.s === "strittig").length, done = y.ms.filter(m => m.s === "fertig").length, total = y.ms.filter(m => m.s !== "frei").length;
  const groupsDone = ["gruppen_ko", "champions"].includes(ph.mode) && !y.ms.some(m => m.kd === "ko"), all = !y.ms.some(m => ["wartet", "laeuft", "strittig", "gemeldet"].includes(m.s)), fin = y.play === "fertig", last = rm && y.round >= (ph.set.rounds || 0);
  let main = "";
  if (fin) main = `<div class="nb"><b>${t("Dieses Turnier ist beendet.", "This tournament is finished.")}</b></div><div class="r"><button class="bt go" data-tl="podium">${t("Siegerehrung", "Winners")}</button><button class="bt" data-tl="reopen">${t("Wieder öffnen", "Reopen")}</button></div>`;
  else if (rm) main = `<div class="r">${open ? `<button class="bt" data-tl="force">${open === 1 ? t("Noch 1 Ergebnis offen", "1 score missing") : t(`Noch ${open} Ergebnisse offen`, `${open} scores missing`)}</button>` : last ? `<button class="bt go" data-tl="finish">${t("Turnier beenden", "Finish tournament")}</button><button class="bt dk" data-tl="finalround">${t("Finalrunde spielen", "Play a final round")}</button><button class="bt" data-tl="next">${t(`Noch eine Runde`, "One more round")}</button>` : `<button class="bt go" data-tl="next">${t(`Runde ${y.round + 1} auslosen`, `Draw round ${y.round + 1}`)}</button>`}</div>`;
  else main = `<div class="r">${groupsDone && all ? `<button class="bt go" data-tl="ko">${ph.set.cups > 1 ? CUP_OPT().find(c => c[0] === ph.set.cups)?.[1] + t(" starten", ": start") : t("KO-Runde auslosen", "Draw the knockout")}</button>` : all ? `<button class="bt go" data-tl="finish">${t("Turnier beenden", "Finish tournament")}</button>` : `<span class="tv-p" style="margin:0">${t(`${done} von ${total} Spielen fertig. Freie Felder bekommen automatisch das nächste Spiel.`, `${done} of ${total} matches done. Free courts get the next match automatically.`)}</span>`}</div>`;
  const up = V.upcoming(y);
  return `${main}<div style="margin-top:16px">${V.courts(S.D, y, { act: "score" })}</div>${V.benchText(S.D, y)}
    ${up.length ? `<h3>${t("Als Nächstes", "Up next")}</h3>${up.slice(0, 8).map(m => `<div class="li"><span>${esc(S.D.team(m.a))} – ${esc(S.D.team(m.b))}<small>${esc(V.where(y, m))}</small></span><button data-tl="score" data-id="${m.id}">${t("Ergebnis", "Score")}</button></div>`).join("")}<button class="bt" style="margin-top:14px" data-tl="plan">${t("Spielplan ändern", "Change the schedule")}</button>` : ""}
    ${fin ? "" : `<h3>${t("Werkzeuge", "Tools")}</h3><div class="r"><button class="bt" data-tl="clock">${t("Uhr", "Clock")}</button><button class="bt" data-tl="say">${t("Durchsage", "Announcement")}</button><button class="bt" data-tl="swap">${t("Spieler tauschen", "Swap players")}</button><button class="bt" data-tl="courts">${t("Felder", "Courts")}</button><button class="bt" data-tl="print">${t("Drucken", "Print")}</button><button class="bt" data-tl="undo">${t("Zurücknehmen", "Undo")}</button>${!last || !rm ? `<button class="bt" data-tl="finish">${t("Vorzeitig beenden", "Finish early")}</button>` : ""}</div>`}`;
}
function rankHtml(y) {
  if (!y.ph) return ""; const ph = y.ph; let h = "";
  if (roundMode(ph.mode)) h = V.rankTable(S.D, y); else h = [V.bracket(S.D, y, { act: "score" }), V.bracket(S.D, y, { trost: true, act: "score" }) && `<h3>${t("Trostrunde", "Consolation round")}</h3>` + V.bracket(S.D, y, { trost: true, act: "score" }), !E.isKo(ph.mode) ? (V.cups(y).length ? `<h3>${t("Endstand", "Final ranking")}</h3>` + V.rankTable(S.D, y) : "") + (y.ms.some(m => m.kd === "ko") ? `<h3>${ph.mode === "gruppen_ko" ? t("Gruppen", "Groups") : t("Tabelle", "Table")}</h3>` : "") + V.tables(S.D, y) : ""].filter(Boolean).join("");
  const older = y.ms.filter(m => ["fertig", "abgebrochen"].includes(m.s) && (!roundMode(ph.mode) || m.rn < y.round)).slice().reverse();
  if (y.phases.length > 1) h += `<h3>${t("Gesamtstand", "Overall")}</h3>` + V.rankTable(S.D, { ...y, ph: { ...ph, mode: "x" } });
  return h + `<div class="r" style="margin-top:16px"><button class="bt" data-tl="csv">${t("Als Tabelle speichern (CSV)", "Save as table (CSV)")}</button><button class="bt" data-tl="printrank">${t("Drucken oder als PDF", "Print or save as PDF")}</button></div>${older.length ? `<h3>${t("Gespielte Spiele", "Played matches")}</h3>${older.slice(0, 200).map(m => `<div class="li"><span>${esc(S.D.team(m.a))} – ${esc(S.D.team(m.b))}<small>${esc([m.rn ? t(`Runde ${m.rn}`, `Round ${m.rn}`) : V.stage(y, m), m.c].filter(Boolean).join(", "))}</small></span><button data-tl="score" data-id="${m.id}">${m.s === "fertig" ? esc(V.scoreText(m)) : t("ohne Wertung", "not counted")}</button></div>`).join("")}` : ""}`;
}
const whole = p => [p.first_name, p.last_name].filter(Boolean).join(" ");
function peopleRows(y) {
  const q = S.q.trim().toLowerCase(), L = y.pool.filter(p => p.status !== "abgemeldet" && (!q || String(p.no) === q || whole(p).toLowerCase().includes(q)));
  return L.map(p => `<div class="li${p.away ? " off" : ""}"><b class="n">${p.no}</b><span>${esc(whole(p))}<small>${[p.status === "warteliste" ? t("Warteliste", "Waiting list") : "", p.away ? t("ist weg", "has left") : ""].filter(Boolean).join(" · ")}</small></span>
    ${p.status === "warteliste" ? `<button data-tl="pe" data-no="${p.no}" data-p='{"status":"angemeldet"}'>${t("Nachrücken", "Move up")}</button>` : `${p.in ? `<button data-tl="pe" data-no="${p.no}" data-p='{"away":${!p.away}}'>${p.away ? t("Wieder da", "Back") : t("Muss los", "Leaves")}</button>` : ""}<button data-tl="pe" data-no="${p.no}" data-p='{"in":${!p.in}}' aria-pressed="${!!p.in}">${t("Da", "Here")}</button>`}</div>`).join("") || `<p class="tv-p">${t("Niemand gefunden.", "Nobody found.")}</p>`;
}
const peopleHtml = y => `<div class="r" style="margin-bottom:12px"><button class="bt" data-tl="add">${t("Spieler hinzufügen", "Add player")}</button>${y.players.some(p => !p.in) ? `<button class="bt" data-tl="allin">${t("Alle einchecken", "Check in everyone")}</button>` : ""}</div><input data-q placeholder="${t("Name oder Startnummer suchen", "Search name or start number")}" value="${esc(S.q)}"><div data-rows>${peopleRows(y)}</div>`;
const logHtml = y => S.D.S.log.filter(l => !l.t || l.t === y.id).map(l => `<div class="li"><span>${esc(logText(l.what))}<small>${V.time(l.at)}, ${esc(o.lang === "en" ? l.who.replace(/^Startnummer /, "No. ").replace(/ \(Helfer\)$/, " (helper)") : l.who)}</small></span></div>`).join("") || `<p class="tv-p">${t("Noch nichts passiert.", "Nothing yet.")}</p>`;

function draw() {
  if (S.stop || !S.D) return; const y = x(); if (!y) { root.innerHTML = ""; return; }
  const ae = document.activeElement; if (ae && root.contains(ae) && ae.matches("[data-q],[data-fi]")) { const r = root.querySelector("[data-rows]"); if (r) r.innerHTML = peopleRows(y); const fc = root.querySelector("[data-fc]"); if (fc) fc.innerHTML = forecastHtml(y, form(y)); return; }
  const ready = y.play === "bereit";
  const seg = [["spiele", ready ? t("Start", "Start") : t("Spiele", "Matches")], ...(ready ? [] : [["rang", y.ph && !roundMode(y.ph.mode) ? E.isKo(y.ph.mode) ? t("Turnierbaum", "Bracket") : t("Tabellen", "Tables") : t("Rangliste", "Ranking")]]), ["leute", t("Spieler", "Players")], ["log", t("Protokoll", "Log")]];
  if (!seg.some(z => z[0] === S.tab)) S.tab = "spiele";
  const ck = V.clockText(y, S.D.off);
  root.innerHTML = `${S.lost ? `<p class="er">${t("Keine Verbindung. Du siehst den letzten Stand, neue Eingaben gehen gerade nicht.", "No connection. You see the last state; new entries don't work right now.")}</p>` : ""}
    ${S.D.T.length > 1 ? `<div class="r">${S.D.T.map(z => `<button class="ch" data-tl="tour" data-id="${z.id}" aria-pressed="${z.id === y.id}">${esc(V.tName(z))}${z.play === "laeuft" ? ` · ${t("läuft", "live")}` : z.play === "fertig" ? " ✓" : ""}</button>`).join("")}</div>` : ""}
    <div class="hd"><div><h2>${ready ? esc(V.tName(y)) : esc(V.phaseTitle(y))}</h2><p>${ready ? t("Noch nicht gestartet", "Not started yet") : `${esc(V.MODE[y.ph.mode])}, ${esc(V.tName(y))}`}</p></div>${ck != null ? `<button class="ck${ck === "00:00" ? " z" : ""}" data-ck data-tl="clock">${ck}</button>` : ""}</div>
    ${S.D.S.event.say ? `<div class="nb"><b>${t("Durchsage:", "Announcement:")}</b> ${esc(S.D.S.event.say)} <button class="bt" style="margin-left:8px" data-tl="unsay">${t("Beenden", "Clear")}</button></div>` : ""}
    <div class="seg">${seg.map(([k, l]) => `<button data-tl="tab" data-k="${k}" aria-pressed="${S.tab === k}">${l}</button>`).join("")}</div>
    <div>${S.tab === "spiele" ? ready ? startHtml(y) : playHtml(y) : S.tab === "rang" ? rankHtml(y) : S.tab === "leute" ? peopleHtml(y) : logHtml(y)}</div>`;
}

/* ------------------------------------------------------------ Einzelne Fenster */
function scoreDlg(id) {
  const y = S.D.T.find(z => z.all.some(m => m.id === id)), m = y?.all.find(z => z.id === id); if (!m?.a || !m?.b) return;
  if (m.s === "frei") return msg(t("Dieses Spiel wurde kampflos entschieden.", "This match was a walkover."));
  const P = V.pad(S.D, y, m), info = m.s === "gemeldet" ? t(`${S.D.name(m.by)} hat ${V.scoreText(m)} gemeldet. Ohne Widerspruch zählt es nach 2 Minuten.`, `${S.D.name(m.by)} reported ${V.scoreText(m)}. It counts after 2 minutes without objection.`) : m.s === "strittig" ? t("Die Teams sind sich nicht einig. Bitte entscheide.", "The teams disagree. Please decide.") : "";
  const free = S.D.S.courts.filter(c => c.active && c.name !== m.c && c.kind === "double"), live = ["laeuft", "strittig", "wartet"].includes(m.s) && y.play === "laeuft", wait = m.s === "wartet", later = m.s === "laeuft" && m.kd !== "runde" && V.upcoming(y).length > 0;
  const show = () => { open(`<h2>${esc(m.c || V.stage(y, m) || t("Ergebnis", "Score"))}</h2>${info ? `<p class="nb">${esc(info)}</p>` : `<p></p>`}<div data-p>${P.html()}</div>${live ? `<h3>${wait ? t("Jetzt spielen", "Play now") : t("Feld wechseln", "Change court")}</h3><div class="r">${free.map(c => `<button class="ch" data-mv="${c.id}">${esc(c.name)}</button>`).join("")}</div>${wait ? `<p class="tv-p">${t("Läuft auf dem Feld schon ein Spiel, wartet es dann.", "If a match is already on that court, it waits.")}</p>` : later ? `<button class="bt" style="margin-top:12px" data-later>${t("Später spielen", "Play later")}</button> ` : ""}${["runde", "gruppe", "liga"].includes(m.kd) ? `<button class="bt rd" style="margin-top:12px" data-cx>${t("Spiel ohne Wertung beenden", "End match without a score")}</button>` : ""}` : ""}`, `<button class="bt go" data-sv>${t("Speichern", "Save")}</button>${X}`, on); dlg._in = el => P.input(el); };
  const on = async (d, b) => {
    if (P.click(d)) { dlg.querySelector("[data-p]").innerHTML = P.html(); if (!P.auto) return; d = { sv: "" }; b = dlg.querySelector("[data-sv]"); }
    if (d.mv) { b.disabled = true; if (await act("tour_move_match", { p_match: m.id, p_key: KEY, p_court: d.mv, p_cancel: false }, wait ? t("Spiel läuft", "Match started") : t("Feld gewechselt", "Court changed"))) shut(); else b.disabled = false; }
    if (d.later !== undefined) { b.disabled = true; if (await act("tour_move_match", { p_match: m.id, p_key: KEY, p_court: null, p_cancel: false }, t("Das Spiel kommt später", "The match is played later"))) shut(); else b.disabled = false; }
    if (d.cx !== undefined) { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = t("Wirklich ohne Wertung beenden?", "Really end without a score?"); return; } if (await act("tour_move_match", { p_match: m.id, p_key: KEY, p_court: null, p_cancel: true })) shut(); }
    if (d.sv !== undefined) { const v = P.value(); if (!v) return dlgErr(P.error()); b.disabled = true; if (await act("tour_set_score", { p_match: m.id, p_key: KEY, p_sa: v.x, p_sb: v.y, p_sets: v.st }, t("Ergebnis gespeichert", "Score saved"))) shut(); else b.disabled = false; }
  };
  show();
}
function clockDlg(y) {
  const run = y.clock_end != null, pause = y.clock_left != null, def = y.ph?.set?.score?.type === "time" ? y.ph.set.score.minutes : 12, go = (a, m) => act("tour_clock", { p_t: y.id, p_key: KEY, p_action: a, p_minutes: m ?? null });
  open(`<h2>${t("Uhr", "Clock")}</h2><p>${t("Läuft auf Beamer und Handys. Am Ende ertönt am Beamer ein Signal.", "Shown on the projector and phones. The projector plays a signal at the end.")}</p><div class="r">${[...new Set([def, 8, 10, 12, 15, 20])].sort((a, b) => a - b).map(m => `<button class="ch" data-m="${m}">${m} Min.</button>`).join("")}</div><label class="f"><span>${t("Andere Zeit in Minuten", "Other time in minutes")}</span><input type="number" inputmode="numeric" min="1" max="240" id="tl-min"></label>`,
    `<button class="bt go" data-st>${t("Starten", "Start")}</button>${run ? `<button class="bt" data-pa>${t("Anhalten", "Pause")}</button>` : ""}${pause ? `<button class="bt" data-we>${t("Weiter", "Resume")}</button>` : ""}${run || pause ? `<button class="bt" data-of>${t("Ausschalten", "Turn off")}</button>` : ""}${XC}`,
    async d => { if (d.m) { await go("start", +d.m); shut(); } if (d.st !== undefined) { await go("start", +dlg.querySelector("#tl-min").value || def); shut(); } if (d.pa !== undefined) { await go("pause"); shut(); } if (d.we !== undefined) { await go("weiter"); shut(); } if (d.of !== undefined) { await go("aus"); shut(); } });
}
function sayDlg() {
  const L = [t("Bitte alle Ergebnisse eintragen.", "Please enter all scores."), t("Die nächste Runde startet in 5 Minuten.", "The next round starts in 5 minutes."), t("Bitte alle zum Finale kommen.", "Please come to the final."), t("Kurze Pause. Getränke gibt es an der Theke.", "Short break. Drinks are at the bar.")];
  open(`<h2>${t("Durchsage", "Announcement")}</h2><p>${t("Erscheint 15 Minuten lang auf Beamer und Handys.", "Shown for 15 minutes on the projector and phones.")}</p><textarea id="tl-say" rows="3" maxlength="200"></textarea><div class="r" style="margin-top:10px">${L.map(l => `<button class="ch" data-tx="${esc(l)}">${esc(l)}</button>`).join("")}</div>`, `<button class="bt go" data-ok>${t("Anzeigen", "Show")}</button>${X}`,
    async d => { const a = dlg.querySelector("#tl-say"); if (d.tx) a.value = d.tx; if (d.ok !== undefined) { if (!a.value.trim()) return dlgErr(t("Bitte einen Text eingeben.", "Please enter a text.")); if (await act("tour_announce", { p_event: S.D.S.event.id, p_key: KEY, p_text: a.value }, t("Durchsage läuft", "Announcement is on"))) shut(); } });
}
function swapDlg(y) {
  let s = []; const on = new Set(V.current(y).concat(V.upcoming(y)).flatMap(m => [...m.a, ...m.b])), P = y.active.slice().sort((a, b) => on.has(b.no) - on.has(a.no) || S.D.name(a.no).localeCompare(S.D.name(b.no)));
  const show = () => open(`<h2>${t("Spieler tauschen", "Swap players")}</h2><p>${t("Zwei Namen antippen. Der Tausch gilt für alle Spiele, die noch kein Ergebnis haben. So wechselst du auch einen Ersatz ein.", "Tap two names. The swap applies to all matches without a score. Use it to bring in a substitute too.")}</p><div>${P.map(p => `<button class="sw" data-no="${p.no}" aria-pressed="${s.includes(p.no)}">${esc(S.D.name(p.no))}${on.has(p.no) ? "" : ` (${t("Pause", "pausing")})`}</button>`).join("")}</div>`, `<button class="bt go" data-ok ${s.length === 2 ? "" : "disabled"}>${t("Tauschen", "Swap")}</button>${X}`,
    async d => { if (d.no) { const n = +d.no; s = s.includes(n) ? s.filter(z => z !== n) : [...s, n].slice(-2); const st = dlg.querySelector(".bd").scrollTop; show(); dlg.querySelector(".bd").scrollTop = st; } if (d.ok !== undefined && await act("tour_swap", { p_t: y.id, p_key: KEY, p_x: s[0], p_y: s[1] }, t("Getauscht", "Swapped"))) shut(); });
  show();
}
function courtsDlg(y) {
  let sel = (y.courts || []).map(c => c.id);
  const show = () => open(`<h2>${t("Felder", "Courts")}</h2><p>${roundMode(y.ph.mode) ? t("Gilt ab der nächsten Runde.", "Applies from the next round.") : t("Freie Felder bekommen sofort das nächste Spiel.", "Free courts get the next match right away.")}</p>${courtChips(y, sel, "c").replaceAll('data-tl="c"', "data-c")}`, `<button class="bt go" data-ok>${t("Speichern", "Save")}</button>${X}`,
    async d => { if (d.c !== undefined) { sel = sel.includes(d.id) ? sel.filter(z => z !== d.id) : [...sel, d.id]; show(); } if (d.ok !== undefined) { const ord = S.D.S.courts.map(c => c.id).filter(i => sel.includes(i)); if (await act("tour_set_courts", { p_t: y.id, p_key: KEY, p_courts: ord }, t("Felder gespeichert", "Courts saved"))) shut(); } });
  show();
}
// Gruppen von Hand: pro Team den Buchstaben antippen
function groupDlg(y) {
  const f = form(y), T = teamsFor(y, f).teams, G = groupN(f, T.length), L = groupList(y, f, T), at = {}; L.forEach((g, i) => g.forEach(n => at[n] = i + 1)); const rows = L.flat();
  const show = () => { const c = Array.from({ length: G }, (_, i) => rows.filter(n => at[n] === i + 1).length);
    open(`<h2>${t("Gruppen einteilen", "Set the groups")}</h2><p>${t("Tippe bei jedem Team seine Gruppe an.", "Tap the group for each team.")}</p><p class="nb" role="status">${c.map((n, i) => `${gName(i + 1)}: <b>${n}</b>`).join(" · ")}</p>${rows.map(n => `<div class="li" style="flex-wrap:wrap"><span style="flex:1 1 180px">${esc(S.D.team(T[n - 1]))}</span><div class="r" style="gap:6px">${c.map((_, i) => `<button class="ch sm" style="padding:4px 10px;border-radius:999px" data-g="${i + 1}" data-n="${n}" aria-pressed="${at[n] === i + 1}" aria-label="${gName(i + 1)}">${V.letter(i + 1)}</button>`).join("")}</div></div>`).join("")}`, `<button class="bt go" data-ok>${t("Speichern", "Save")}</button>${X}`, on); };
  const on = d => { if (d.g) { at[d.n] = +d.g; const st = dlg.querySelector(".bd").scrollTop; show(); dlg.querySelector(".bd").scrollTop = st; }
    if (d.ok !== undefined) { const few = Array.from({ length: G }, (_, i) => i + 1).filter(g => rows.filter(n => at[n] === g).length < 2); if (few.length) return dlgErr(t(`${gName(few[0])} braucht mindestens 2 Teams.`, `${gName(few[0])} needs at least 2 teams.`)); f.gmap = Object.fromEntries(rows.map(n => [tKey(T[n - 1]), at[n]])); f.seed_by = "hand"; shut(); draw(); } };
  show();
}
// Erste Runde von Hand: Namen nacheinander antippen, sie füllen die Spiele von oben nach unten
function firstDlg(y) {
  const f = form(y), T = teamsFor(y, f).teams, P = pairsOf(f, T), one = T[0]?.length === 1, nm = n => esc(S.D.team(T[n - 1])), L = T.map((_, i) => i + 1).sort((a, b) => S.D.team(T[a - 1]).localeCompare(S.D.team(T[b - 1]), "de")); let at = null;
  const gap = () => { for (let j = 0; j < P.length; j++) for (const k of [0, 1]) if (!P[j][k]) return [j, k]; return null; }, byes = T.length - 2 * P.length;
  const show = () => { const set = new Set(P.flat()), free = L.filter(n => !set.has(n)), cur = at || gap(), top = dlg?.open ? dlg.querySelector(".bd").scrollTop : 0, rival = cur && P[cur[0]][1 - cur[1]];
    open(`<h2>${t("Erste Runde festlegen", "Set the first round")}</h2><p>${t("Tippe nacheinander an, wer gegeneinander spielt. Gespielt wird von oben nach unten.", "Tap who plays each other, one after the other. Matches are played from top to bottom.")}</p>
      <p class="nb" role="status">${cur ? t(`Spiel ${cur[0] + 1}: ${rival ? `Wer spielt gegen <b>${nm(rival)}</b>?` : "Wer fängt an?"}`, `Match ${cur[0] + 1}: ${rival ? `who plays <b>${nm(rival)}</b>?` : "who is first?"}`) : t("Alle Spiele sind festgelegt.", "All matches are set.")}</p>
      ${free.length ? `<div>${free.map(n => `<button class="sw" data-in="${n}"${cur ? "" : " disabled"}>${nm(n)}</button>`).join("")}</div>` : ""}
      ${byes ? `<p class="tv-p">${one ? t(`${byes} Spieler haben in der ersten Runde frei. Das sind alle, die am Ende übrig bleiben.`, `${byes} players have a bye in the first round: everyone who is left over.`) : t(`${byes} Teams haben in der ersten Runde frei. Das sind alle, die am Ende übrig bleiben.`, `${byes} teams have a bye in the first round: everyone who is left over.`)}</p>` : ""}
      <div class="r" style="margin:14px 0 4px"><button class="ch" data-rnd>${t("Rest auslosen", "Draw the rest")}</button><button class="ch" data-clr>${t("Alles leeren", "Clear all")}</button></div>
      ${P.map((p, j) => `<div class="li"><b class="n">${j + 1}</b><span class="r" style="gap:6px;align-items:center">${[0, 1].map(k => `<button class="sw" style="margin:0" data-sl="${j}-${k}" aria-pressed="${!!cur && cur[0] === j && cur[1] === k}">${p[k] ? nm(p[k]) : t("offen", "open")}</button>`).join("<i style='font-style:normal'>–</i>")}</span></div>`).join("")}`, `<button class="bt go" data-ok>${t("Speichern", "Save")}</button>${X}`, on); dlg.querySelector(".bd").scrollTop = top; };
  const on = d => {
    if (d.in) { const c = at || gap(); if (c) P[c[0]][c[1]] = +d.in; at = null; return show(); }
    if (d.sl) { const [j, k] = d.sl.split("-").map(Number); P[j][k] = null; at = [j, k]; return show(); }
    if (d.rnd !== undefined) { const on2 = new Set(P.flat()), R = L.filter(n => !on2.has(n)).map(n => [Math.random(), n]).sort((a, b) => a[0] - b[0]).map(z => z[1]); for (const p of P) for (const k of [0, 1]) if (!p[k]) p[k] = R.shift(); at = null; return show(); }
    if (d.clr !== undefined) { P.forEach(p => p.fill(null)); at = null; return show(); }
    if (d.ok !== undefined) { f.r1 = P.map(p => p.map(n => n ? tKey(T[n - 1]) : null)); f.seed_by = "hand"; shut(); draw(); }
  };
  show();
}
// Spielplan ändern: welche Gruppe auf welchem Feld spielt und welches Spiel als Nächstes kommt
function planDlg(y) {
  const C = y.courts.map(c => c.id), live = y.ms.filter(m => m.s === "laeuft"), wait = y.ms.filter(m => m.s === "wartet"), keys = y.ph.mode === "jeder" ? [] : [...new Set([...wait, ...live].map(m => m.g).filter(Boolean))].sort((a, b) => a - b), cup = wait.some(m => m.kd === "ko"), name = g => cup ? V.cupName(g) : gName(g);
  const map = Object.fromEntries(keys.map(g => [g, (wait.find(m => m.g === g) || live.find(m => m.g === g)).cs?.filter(id => C.includes(id)) || []])), first = V.upcoming(y); let L = first.slice(), move = !y.ms.some(m => ["fertig", "gemeldet", "strittig"].includes(m.s) && (m.kd !== "gruppe") === cup);
  const wrong = () => live.filter(m => map[m.g]?.length && !map[m.g].includes(m.cid)), at = m => (map[m.g] || []).map(courtName).join(", ");
  const show = () => { const st = dlg?.open ? dlg.querySelector(".bd").scrollTop : 0, W = wrong();
    open(`<h2>${t("Spielplan ändern", "Change the schedule")}</h2>${keys.length > 1 ? `<h3>${t("Wer spielt auf welchem Feld?", "Who plays on which court?")}</h3><div class="r" style="margin-bottom:12px"><button class="ch" data-set="own">${cup ? t("Jede Runde auf ihr eigenes Feld", "Each bracket on its own court") : t("Jede Gruppe auf ihr eigenes Feld", "Each group on its own court")}</button><button class="ch" data-set="all">${t("Alle auf allen Feldern", "All on any court")}</button></div>${courtsPerGroup(keys.map(g => [g, name(g), map[g]]), C, "gc")}<p class="tv-p">${t("Ist kein Feld angetippt, nimmt jedes freie Feld das nächste Spiel.", "If no court is selected, any free court takes the next match.")}</p>
      ${W.length ? `<div class="nb">${t(`${W.length} ${W.length === 1 ? "laufendes Spiel steht" : "laufende Spiele stehen"} auf einem anderen Feld.`, `${W.length} running ${W.length === 1 ? "match is" : "matches are"} on another court.`)}<div class="r" style="margin-top:8px"><button class="ch" data-mv="1" aria-pressed="${move}">${t("Gleich umlegen", "Move now")}</button><button class="ch" data-mv="0" aria-pressed="${!move}">${t("Zu Ende spielen", "Let them finish")}</button></div></div>` : ""}` : ""}
      ${L.length ? `<h3>${t("Reihenfolge", "Order")}</h3>${L.map((m, i) => `<div class="li"><b class="n">${i + 1}</b><span>${esc(S.D.team(m.a))} – ${esc(S.D.team(m.b))}<small>${esc([V.stage(y, m), at(m)].filter(Boolean).join(", "))}</small></span>${i ? `<button class="up" data-top="${m.id}">${t("Zuerst", "First")}</button><button class="up" data-up="${m.id}" aria-label="${t("Eins nach oben", "Move up one")}">↑</button>` : ""}</div>`).join("")}` : ""}`, `<button class="bt go" data-ok>${t("Speichern", "Save")}</button>${X}`, on); dlg.querySelector(".bd").scrollTop = st; };
  const on = async (d, b) => {
    if (d.set) { const S2 = spread(C, keys.length); keys.forEach((g, i) => map[g] = d.set === "own" ? S2[i] : []); return show(); }
    if (d.gc) { const g = d.gc; map[g] = map[g].includes(d.id) ? map[g].filter(z => z !== d.id) : C.filter(z => z === d.id || map[g].includes(z)); return show(); }
    if (d.mv) { move = d.mv === "1"; return show(); }
    if (d.up || d.top) { const i = L.findIndex(m => m.id === (d.up || d.top)), [m] = L.splice(i, 1); L.splice(d.up ? i - 1 : 0, 0, m); return show(); }
    if (d.ok !== undefined) { b.disabled = true; if (await act("tour_plan", { p_t: y.id, p_key: KEY, p_courts: keys.length > 1 ? map : null, p_order: L.some((m, i) => m !== first[i]) ? L.map(m => m.id) : null, p_move: move && wrong().length > 0 }, t("Spielplan gespeichert", "Schedule saved"))) shut(); else b.disabled = false; }
  };
  show();
}
function teamsDlg(y) {
  const f = form(y); let T = teamsFor(y, f).teams.map(q => q.slice()), sel = null;
  const show = () => { const on = new Set(T.flat()), rest = y.active.filter(p => !on.has(p.no)), b = n => `<button class="sw" data-no="${n}" aria-pressed="${sel === n}">${esc(S.D.name(n))}</button>`;
    open(`<h2>${t("Teams ändern", "Change teams")}</h2><p>${t("Zwei Namen antippen, dann tauschen sie die Plätze.", "Tap two names to swap their places.")}</p>${T.map((q, i) => `<div class="li"><b class="n">${i + 1}</b><span>${q.map(b).join("")}</span></div>`).join("")}${rest.length ? `<h3>${t("Ohne Partner", "Without a partner")}</h3><div>${rest.map(p => b(p.no)).join("")}</div>${rest.length > 1 ? `<button class="bt" data-pair>${t("Diese miteinander paaren", "Pair these up")}</button>` : ""}` : ""}`, `<button class="bt go" data-ok>${t("Speichern", "Save")}</button>${X}`, on2); };
  const on2 = async d => { const st = dlg.querySelector(".bd").scrollTop;
    if (d.no) { const n = +d.no; if (sel === null) sel = n; else { if (sel !== n) T = T.map(q => q.map(z => z === n ? sel : z === sel ? n : z)); sel = null; } show(); dlg.querySelector(".bd").scrollTop = st; }
    if (d.pair !== undefined) { const on = new Set(T.flat()), r = y.active.filter(p => !on.has(p.no)).map(p => p.no); while (r.length > 1) T.push([r.shift(), r.shift()]); show(); }
    if (d.ok !== undefined) { if (y.final) { f.teams = T; shut(); draw(); return; } S.busy = true; try { await call("tour_set_teams", { p_t: y.id, p_key: KEY, p_teams: T }); f.fixed = true; await load(true); draw(); shut(); } catch (e) { dlgErr(e.message); } finally { S.busy = false; } } };
  show();
}
function addDlg(y) {
  open(`<h2>${t("Spieler hinzufügen", "Add player")}</h2><p>${t("Wird sofort eingecheckt und ab der nächsten Runde ausgelost.", "Is checked in right away and drawn from the next round.")}</p><div class="g2"><label class="f"><span>${t("Vorname", "First name")}</span><input id="tl-f" maxlength="40"></label><label class="f"><span>${t("Nachname (freiwillig)", "Last name (optional)")}</span><input id="tl-l" maxlength="40"></label>${y.category === "mixed" ? `<label class="f"><span>${t("Spielt als", "Plays as")}</span><select id="tl-g"><option value="w">${t("Frau", "Woman")}</option><option value="m">${t("Mann", "Man")}</option></select></label>` : ""}</div>`, `<button class="bt go" data-ok>${t("Eintragen", "Add")}</button>${X}`,
    async (d, b) => { if (d.ok === undefined) return; const v = i => dlg.querySelector(i)?.value || ""; b.disabled = true; if (await act("tour_lead_add", { p_t: y.id, p_key: KEY, p_people: [{ first_name: v("#tl-f"), last_name: v("#tl-l"), gender: v("#tl-g") }] }, t("Spieler eingetragen", "Player added"))) shut(); else b.disabled = false; });
}
function finalDlg(y) {                                     // nach Americano & Co.: Top 4/8/16 spielen ein KO
  const R = V.rankRows(S.D, y).filter(r => r.rank && r.nos.every(n => y.active.some(p => p.no === n))), fx = !!y.ph.set.fixed, unit = fx ? 1 : 2, opts = [4, 8, 16, 32].filter(n => n / (fx ? 2 : 1) <= R.length); let n = opts.includes(8) ? 8 : opts.at(-1), how = "stark", f = { ...form(y), ...{ type: y.ph.set.score.type, points: y.ph.set.score.points || 21, sets: y.ph.set.score.sets || 1, minutes: y.ph.set.score.minutes || 12, unit: y.ph.set.score.unit || "points" } };
  if (!n) return msg(t("Dafür sind es zu wenige Spieler.", "Not enough players for that."));
  const teams = () => { const L = R.slice(0, n / (fx ? 2 : 1)).map(r => r.nos); if (fx) return L; const P = L.flat(); if (y.category === "mixed") { const g = z => P.filter(q => S.D.byNo[q].gender === z), w = g("w"), m = g("m").reverse(); if (w.length === m.length) return w.map((q, i) => [q, m[i]]); }
    return how === "stark" ? P.slice(0, n / 2).map((q, i) => [q, P[n - 1 - i]]) : Array.from({ length: n / 2 }, (_, i) => [P[2 * i], P[2 * i + 1]]); };
  const c = (k, L, v) => `<div class="r">${L.map(([a, l]) => `<button class="ch" data-${k}="${a}" aria-pressed="${String(a) === String(v)}">${l}</button>`).join("")}</div>`;
  const show = () => open(`<h2>${t("Finalrunde", "Final round")}</h2><p>${t("Die Besten der Rangliste spielen im KO um den Sieg. Alle anderen behalten ihren Platz.", "The best of the ranking play a knockout. Everyone else keeps their rank.")}</p>${c("n", opts.map(o => [o, `Top ${o}`]), n)}${fx || y.category === "mixed" ? "" : `<h3>${t("Wer spielt zusammen?", "Who plays together?")}</h3>${c("how", [["stark", t(`Platz 1 mit ${n}, 2 mit ${n - 1} …`, `1 with ${n}, 2 with ${n - 1} …`)], ["neben", t("Platz 1 mit 2, 3 mit 4 …", "1 with 2, 3 with 4 …")]], how)}`}<h3>Teams</h3>${teams().map((q, i) => `<div class="li"><b class="n">${i + 1}</b><span>${esc(S.D.team(q))}</span></div>`).join("")}`, `<button class="bt go" data-ok>${t("Finalrunde starten", "Start final round")}</button>${X}`,
    async (d, b) => { if (d.n) { n = +d.n; show(); } if (d.how) { how = d.how; show(); } if (d.ok !== undefined) { b.disabled = true; const T = teams(), ord = T.map((_, i) => i + 1); if (await act("tour_start", { p_t: y.id, p_key: KEY, p_no: y.ph.no + 1, p_mode: "ko", p_settings: { score: y.ph.set.score, fixed: true, third: true }, p_teams: T, p_seed: f.seed, p_courts: y.courts.map(z => z.id), p_matches: E.bracket(T, ord, { third: true }) }, t("Finalrunde läuft", "Final round started"))) shut(); else b.disabled = false; } });
  show();
}
const results = y => { const Z = E.totals(y.all); return V.rankRows(S.D, y).flatMap(r => r.nos.map(no => ({ no, rank: r.rank, ...(Z[no] || { games: 0, wins: 0, pts: 0 }) }))); };   // Platz aus der letzten Phase, Spiele aus dem ganzen Turnier
async function finish(y) {
  const open2 = y.ms.filter(m => ["laeuft", "strittig", "wartet"].includes(m.s)).length;
  if (!await ask(t("Turnier beenden?", "Finish tournament?"), open2 ? t(`${open2} Spiele sind noch nicht gespielt und zählen dann nicht. Der Endstand wird gespeichert.`, `${open2} matches haven't been played and won't count. The final ranking is saved.`) : t("Der Endstand wird gespeichert, und der Beamer zeigt die Siegerehrung.", "The final ranking is saved and the projector shows the winners."), t("Beenden", "Finish"))) return;
  if (await act("tour_finish", { p_t: y.id, p_key: KEY, p_results: results(y) })) podiumDlg(x());
}

/* ------------------------------------------------------------ Siegerbild, Tabelle, Druck */
const file = s => String(s).replace(/[^\p{L}\p{N} _-]/gu, "").trim();
async function winnerImg(y, story) {
  await Promise.all([document.fonts?.load?.('800 80px "Bricolage Grotesque"'), document.fonts?.load?.("800 80px Bricolage"), document.fonts?.load?.('700 40px "Barlow Condensed"')]).catch(() => {});
  const W = 1080, H = story ? 1920 : 1350, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), dis = '"Bricolage Grotesque",Bricolage,"Arial Black",sans-serif', con = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
  const cw = V.cupWinners(S.D, y), R = cw.length ? cw : V.rankRows(S.D, y).filter(r => r.rank && r.rank <= 3).slice(0, 4), ev = S.D.S.event, fit = (s, px, w, f, max) => { let z = px; do { g.font = `${w} ${z}px ${f}`; z -= 3; } while (g.measureText(s).width > max && z > 22); };
  g.fillStyle = "#C6693A"; g.fillRect(0, 0, W, H); g.textAlign = "center"; g.fillStyle = "#fff"; const o0 = story ? 260 : 110;
  fit(ev.title, 92, 800, dis, W - 120); g.fillText(ev.title, W / 2, o0 + 60);
  const sub = [V.tName(y), new Intl.DateTimeFormat(o.lang === "en" ? "en-GB" : "de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Berlin" }).format(new Date(ev.starts_at))].filter(Boolean).join(" · "); fit(sub, 42, 600, con, W - 120); g.fillText(sub, W / 2, o0 + 125);
  const box = (r, by, bh, big) => { g.fillStyle = "#fff"; g.beginPath(); g.roundRect(70, by, W - 140, bh, 36); g.fill(); g.fillStyle = "#C6693A"; g.textAlign = "left"; g.font = `800 ${r.cup ? big ? 76 : 50 : big ? 210 : 110}px ${dis}`; g.fillText(r.cup ? V.cupName(r.cup) : r.rank, r.cup ? 110 : 120, by + bh / 2 + (r.cup ? big ? 26 : 17 : big ? 72 : 38)); const nx = r.cup ? big ? 350 : 330 : 120 + (big ? 170 : 110); g.fillStyle = "#111"; const N = r.nos.map(S.D.name), px = big ? 84 : 54; N.forEach((nm, i) => { fit(nm, px, 800, dis, W - nx - 110); g.fillText(nm, nx, by + bh / 2 + px * .34 + (i - (N.length - 1) / 2) * px * 1.12); }); g.textAlign = "center"; };
  let yy = o0 + 190; const first = R.find(r => r.cup ? r.cup === 1 : r.rank === 1); if (first) { box(first, yy, story ? 380 : 330, true); yy += (story ? 380 : 330) + 30; } for (const r of R.filter(z => z !== first)) { box(r, yy, story ? 230 : 190, false); yy += (story ? 230 : 190) + 24; }
  if (ev.has_logo) { try { const src = await call("tour_logo", { p_slug: ev.slug }), im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }), k = Math.min(420 / im.width, 110 / im.height), w = im.width * k, h = im.height * k, by = H - (story ? 330 : 190); if (!ev.logo_dark) { g.fillStyle = "#fff"; g.beginPath(); g.roundRect(W / 2 - w / 2 - 28, by - 20, w + 56, h + 40, 20); g.fill(); } g.drawImage(im, W / 2 - w / 2, by, w, h); } catch (e) {} }
  g.fillStyle = "#fff"; g.font = `800 40px ${dis}`; g.fillText("PadelBros.", W / 2, H - (story ? 130 : 34)); return c.toDataURL("image/png");
}
async function podiumDlg(y, story = false) {
  const img = await winnerImg(y, story), nm = `${t("Sieger", "Winners")} ${file(S.D.S.event.title)}`;
  open(`<h2>${t("Siegerehrung", "Winners")}</h2><div class="r" style="margin-top:12px"><button class="ch" data-f="0" aria-pressed="${!story}">${t("Beitrag", "Post")}</button><button class="ch" data-f="1" aria-pressed="${story}">Story</button></div><img src="${img}" alt="${nm}">`, `<a class="bt go" style="text-decoration:none;text-align:center;display:grid;place-items:center" href="${img}" download="${nm}.png">${t("Siegerbild speichern", "Save winner image")}</a>${XC}`, d => { if (d.f) podiumDlg(y, d.f === "1"); });
}
function csv(y) {
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`, n = v => q(String(v).replace(".", ",")), full = no => { const p = S.D.byNo[no]; return p ? whole(p) : no; };
  const safe = s => /^[=+\-@]/.test(s) ? "'" + s : s;         // Namen dürfen in Excel keine Formel werden
  const mates = Object.fromEntries(V.rankRows(S.D, y).flatMap(r => r.nos.map(n => [n, r.nos.filter(k => k !== n)])));
  const L = [[t("Platz", "Rank"), t("Name", "Name"), "Partner", t("Spiele", "Played"), t("Siege", "Wins"), t("Punkte", "Points"), t("Punkte pro Spiel", "Points per match")].map(q).join(";"), ...results(y).map(r => [q(r.rank ?? ""), q(safe(full(r.no))), q(safe(mates[r.no].map(full).join(", "))), n(r.games), n(r.wins), n(r.pts), n(r.games ? Math.round(r.pts / r.games * 100) / 100 : "")].join(";")), "", [t("Runde", "Round"), t("Feld", "Court"), "Team A", "Team B", t("Ergebnis", "Score")].map(q).join(";"),
    ...y.all.filter(m => m.s === "fertig").map(m => [q(m.rn ? m.rn : V.stage(y, m)), q(m.c || ""), q(safe((m.a || []).map(full).join(" & "))), q(safe((m.b || []).map(full).join(" & "))), q(" " + V.scoreText(m))].join(";"))];
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + L.join("\r\n")], { type: "text/csv;charset=utf-8" })); a.download = `${file(S.D.S.event.title)} ${file(V.tName(y))}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function print(y, rank) {
  const f = document.createElement("iframe"); f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0"; document.body.appendChild(f);
  const css = document.getElementById("tv-css").textContent, cur = V.current(y), body = rank ? (y.ph && !roundMode(y.ph.mode) ? V.bracket(S.D, y) + V.tables(S.D, y) + V.rankTable(S.D, y) : V.rankTable(S.D, y)) : V.courts(S.D, y) + V.benchText(S.D, y) + (V.upcoming(y).length ? `<h3 class="tv-h" style="margin-top:20px">${t("Als Nächstes", "Up next")}</h3><table class="tv-t"><tbody>${V.upcoming(y).map((m, i) => `<tr><td>${i + 1}</td><td>${esc(S.D.team(m.a))} – ${esc(S.D.team(m.b))}</td><td>${esc(V.stage(y, m))}</td></tr>`).join("")}</tbody></table>` : "");
  f.contentDocument.write(`<!DOCTYPE html><meta charset="utf-8"><title>${esc(S.D.S.event.title)}</title><style>${css}body{font:16px Arial,sans-serif;margin:24px;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1{font-size:26px;margin:0}p{margin:4px 0 18px}.tv-c,tr{break-inside:avoid}.tv-courts{grid-template-columns:1fr 1fr}.tv-b{overflow:visible;flex-wrap:wrap}</style><div class="tv"><h1>${esc(S.D.S.event.title)}</h1><p>${esc(V.tName(y))}, ${esc(V.phaseTitle(y))}</p>${body}</div>`); f.contentDocument.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 250);
}

/* ------------------------------------------------------------ Klicks */
async function click(e) {
  const b = e.target.closest("[data-tl]"); if (!b || !root.contains(b)) return; e.stopPropagation(); const d = b.dataset, y = x(), f = y && y.play === "bereit" ? form(y) : null;
  switch (d.tl) {
    case "tour": S.tid = d.id; S.q = ""; return draw();
    case "tab": S.tab = d.k; return draw();
    case "f": f[d.k] = d.v === "true" ? true : d.v === "false" ? false : isNaN(d.v) || d.v === "" ? d.v : +d.v; if (d.k === "type") f.points = d.v === "race" ? 11 : 21; if (d.k === "mode" && d.v === "champions" && y.active.length / 2 < 12) f.opponents = 3; if (d.k === "mode" && f.seed_by === "hand") f.seed_by = firstSeed(y); draw(); if (d.k === "seed_by" && d.v === "hand") { const n = teamsFor(y, f).teams.length; if (E.isKo(f.mode)) { if (n > 2) firstDlg(y); } else if (n > 3) groupDlg(y); } return;
    case "tg": f[d.k] = !f[d.k]; return draw();
    case "court": f.courts = S.D.S.courts.map(c => c.id).filter(i => i === d.id ? !f.courts.includes(i) : f.courts.includes(i)); return draw();
    case "allin": return act("tour_checkin_all", { p_t: y.id, p_key: KEY }, t("Alle sind eingecheckt", "Everyone is checked in"));
    case "pool": { const P = S.D.T.filter(z => !z.final && z.ph).flatMap(z => V.rankRows(S.D, z).filter(r => r.rank).flatMap(r => r.nos).filter(n => { const p = S.D.byNo[n]; return p && p.status === "angemeldet" && !p.away; }).slice(0, +f.top)); if (!P.length) return msg(t("Es gibt noch keine Ranglisten.", "There are no rankings yet.")); return act("tour_set_pool", { p_t: y.id, p_key: KEY, p_pool: P }, t("Übernommen", "Done")); }
    case "gc": { const g = d.g, m = ownMap(f, groupN(f, teamsFor(y, f).teams.length))[g - 1]; f.own = true; f.gc[g] = f.courts.filter(i => i === d.id ? !m.includes(i) : m.includes(i)); return draw(); }
    case "gdlg": return groupDlg(y);
    case "r1": return firstDlg(y);
    case "plan": return planDlg(y);
    case "teams": return teamsDlg(y);
    case "draw": if (!f.courts.length) return msg(t("Bitte mindestens ein Feld auswählen.", "Please choose at least one court.")); return preview(t("Auslosung", "Draw"), n => { if (n) f.seed = Math.floor(Math.random() * 1e9); return build(y, f); }, P => act("tour_start", { p_t: y.id, p_key: KEY, p_no: 1, p_mode: P.mode, p_settings: P.set, p_teams: P.teams, p_seed: P.seed, p_courts: f.courts, p_matches: P.matches }, t("Los geht's!", "Here we go!")), { again: f.seed_by !== "hand" });
    case "next": return preview(t(`Runde ${y.round + 1}`, `Round ${y.round + 1}`), n => ({ matches: next(y, n) }), P => act("tour_next_round", { p_t: y.id, p_key: KEY, p_round: y.round + 1, p_matches: P.matches, p_force: !!S.force }, t(`Runde ${y.round + 1} läuft`, `Round ${y.round + 1} started`)).finally(() => { S.force = false; }));
    case "force": if (await ask(t("Trotzdem weiter?", "Continue anyway?"), t("Spiele ohne Ergebnis werden ohne Wertung beendet.", "Matches without a score end without counting."), t("Ohne diese Ergebnisse weiter", "Continue without them"))) { S.force = true; return preview(t(`Runde ${y.round + 1}`, `Round ${y.round + 1}`), n => ({ matches: next(y, n) }), P => act("tour_next_round", { p_t: y.id, p_key: KEY, p_round: y.round + 1, p_matches: P.matches, p_force: true }, t(`Runde ${y.round + 1} läuft`, `Round ${y.round + 1} started`))); } return;
    case "ko": { let cups = y.ph.set.cups || 0; const n = y.ph.teams.length, gr = y.ph.mode === "gruppen_ko" && n >= 4;      // wie es weitergeht, lässt sich hier noch ändern
      return preview(t("KO-Runde", "Knockout"), () => ({ matches: koFrom(y, cups) }), P => act("tour_add_ko", { p_t: y.id, p_key: KEY, p_matches: P.matches }, t("KO-Runde läuft", "Knockout started")), { again: false,
        head: () => gr ? `<div class="r" style="margin:12px 0">${CUP_OPT().filter(([c]) => n >= 2 * c).map(([c, l]) => `<button class="ch" data-cups="${c}" aria-pressed="${c === cups}">${l}</button>`).join("")}</div>${cups ? `<p class="tv-p">${cupText(n, cups)}</p>` : ""}` : "", click: d => { if (d.cups === undefined) return false; cups = +d.cups; return true; } }); }
    case "score": return scoreDlg(d.id);
    case "clock": return clockDlg(y);
    case "say": return sayDlg();
    case "unsay": return act("tour_announce", { p_event: S.D.S.event.id, p_key: KEY, p_text: "" });
    case "swap": return swapDlg(y);
    case "courts": return courtsDlg(y);
    case "print": return print(y, false);
    case "printrank": return print(y, true);
    case "csv": return csv(y);
    case "undo": if (await ask(t("Zurücknehmen?", "Undo?"), roundMode(y.ph.mode) && y.round > 1 ? t(`Runde ${y.round} wird mit allen Ergebnissen gelöscht.`, `Round ${y.round} and its scores are deleted.`) : y.ms.some(m => m.kd === "ko") && !E.isKo(y.ph.mode) ? t("Die KO-Runde wird mit allen Ergebnissen gelöscht.", "The knockout and its scores are deleted.") : t("Alle Spiele dieser Phase werden gelöscht. Die Anmeldungen bleiben.", "All matches of this phase are deleted. Sign-ups stay."), t("Ja, zurücknehmen", "Yes, undo"), true)) return act("tour_undo", { p_t: y.id, p_key: KEY }, t("Zurückgenommen", "Undone")); return;
    case "finalround": return finalDlg(y);
    case "finish": return finish(y);
    case "podium": return podiumDlg(y);
    case "reopen": return act("tour_reopen", { p_t: y.id, p_key: KEY }, t("Wieder geöffnet", "Reopened"));
    case "add": return addDlg(y);
    case "pe": b.disabled = true; return act("tour_lead_entry", { p_event: S.D.S.event.id, p_key: KEY, p_no: +d.no, p_patch: JSON.parse(d.p) });
  }
}
function input(e) { const el = e.target; e.stopPropagation(); if (el.matches("[data-q]")) { S.q = el.value; root.querySelector("[data-rows]").innerHTML = peopleRows(x()); } if (el.dataset.fi) { form(x())[el.dataset.fi] = +el.value || null; const fc = root.querySelector("[data-fc]"); if (fc) fc.innerHTML = forecastHtml(x(), form(x())); } }
root.addEventListener("click", click); root.addEventListener("input", input);
tick();
return { refresh: () => load(true).then(draw), stop() { S.stop = true; clearTimeout(timer); clearInterval(secs); shut(); }, get state() { return S.D; } };
};
