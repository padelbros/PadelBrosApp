/* PadelBros App – Reiter „Turniere“: Anlegen, Anmeldung, Warteliste, Check-in, Links, Vorlagen, Statistik.
   Der Spielbetrieb (Auslosung, Ergebnisse, Rangliste) steht in tour/live.js und wird erst beim Öffnen geladen.
   Eigene Datei, damit index.html nicht weiter wächst. index.html lädt sie vor dem Hauptskript,
   ruft create(…) mit seinen Hilfsfunktionen auf und bekommt { view, click } zurück.
   Daten: nur über die tour_-Funktionen der Datenbank (supabase/migrations/…_tournaments.sql).
   Die Gästeseite liegt in turnier/ und hat mit dieser App keine Verbindung. */
window.PBTournaments = (function () {
"use strict";

const CAT = { damen: "Damen", herren: "Herren", mixed: "Mixed", offen: "Offen" };
const MODE = { americano: "Americano", mexicano: "Mexicano", king: "King of the Court", gruppen_ko: "Gruppen + KO", ko: "KO mit Trostrunde",
  champions: "Champions-League-Modus", jeder: "Jeder gegen jeden" };
// Level-Stufen nach Playtomic (Untergrenze einschließlich, Obergrenze ausschließlich) – Startwerte, pro Turnier änderbar
const STAGES = [["Alle Level", null, null], ["Einsteiger", null, 2], ["Mittelstufe", 2, 3], ["Fortgeschritten", 3, 4], ["Stark", 4, null]];
const TEAM_MODES = ["gruppen_ko", "ko", "champions", "jeder"];   // hier spielen feste Teams
const ROUND_MIN = 15;      // Prognose: Minuten pro Runde inklusive Wechsel
const GAMES = 4;           // Prognose: Spiele pro Person

const CSS = `
.pb .tu-top{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
.pb .tu-line{display:flex;justify-content:space-between;gap:12px;margin-top:8px;font-family:var(--cond);font-weight:600;font-size:17px;color:var(--text)}
.pb .tu-line b{font-variant-numeric:tabular-nums;white-space:nowrap}
.pb .tu-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)}
.pb .tu-row:last-child{border-bottom:0}
.pb .tu-no{flex:none;width:34px;text-align:center;font-family:var(--display);font-weight:800;font-size:19px;color:var(--orange)}
.pb .tu-name{all:unset;box-sizing:border-box;flex:1;min-width:0;cursor:pointer;padding:4px 0;overflow-wrap:anywhere;font-size:16.5px}
.pb .tu-name:focus-visible{outline:3px solid var(--orange);outline-offset:2px;border-radius:8px}
.pb .tu-name small{display:block;color:var(--muted);font-size:14px}
.pb .tu-name small .warn{color:var(--need);font-weight:600}
.pb .tu-row.out .tu-name{color:var(--off);text-decoration:line-through}
.pb .tu-row.out .tu-name small{text-decoration:none}
.pb .tu-btn{flex:none;min-width:52px;min-height:44px;border-radius:12px;border:1.5px solid var(--line);background:#fff;font-family:var(--cond);font-weight:700;font-size:16px;padding:4px 10px;color:var(--ink)}
.pb .tu-btn[aria-pressed="true"]{background:var(--ok);border-color:var(--ok);color:#fff}
.pb .tu-link{display:block;border:1.5px solid var(--line);border-radius:var(--r-md);padding:12px 14px;font-size:15px;overflow-wrap:anywhere;background:var(--soft)}
.pb .tu-box{border:1.5px solid var(--line);border-radius:var(--r-md);padding:4px 16px 14px;margin:14px 0}
.pb .tu-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:0 12px}
.pb .tu-poster{display:block;width:min(100%,360px);height:auto;margin:14px auto;border:1px solid var(--line);border-radius:12px}
.pb .tu-prev{margin:0;font-size:15px;color:var(--muted)}
.pb .tu-prev .warn{color:var(--need);font-weight:600}
.pb .tu-big{font-family:var(--display);font-weight:800;font-size:30px;letter-spacing:.04em;color:var(--ink)}
.pb .tu-back{background:none;border:0;padding:8px 0;font-family:var(--cond);font-weight:700;font-size:17px;color:var(--orange)}`;

/* ---------------------------------------------------------------- reine Funktionen (ohne Oberfläche) */
// „Anna Schmidt, 2,4, w“ – auch aus Excel (Tabulatoren) oder WhatsApp mit Nummerierung
function parseLine(line) {
  let s = String(line).replace(/\t+/g, " , ").replace(/^\s*(?:\d{1,3}\s*[.)]?\s+|\d{1,3}[.)]|[-–•*]\s*)/, "").trim(), level = null, gender = null, m;
  if (!s) return null;
  const words = x => x.replace(/[,;()]/g, " ").trim().split(/\s+/).filter(Boolean);
  const takeG = () => {                                     // „Mika M“ ist ein Name, „Mika Meier M“ und „Mika Meier, m“ nicht
    if (gender || !(m = s.match(/(^|[\s,;(])([wmf])\)?[\s,;]*$/i))) return;
    if (!/[,;(]\s*$/.test(s.slice(0, m.index + m[1].length)) && words(s.slice(0, m.index).replace(/\d(?:[.,]\d{1,2})?/g, " ")).length < 2) return;
    gender = m[2].toLowerCase() === "m" ? "m" : "w"; s = s.slice(0, m.index).trim();
  };
  takeG();
  if ((m = s.match(/[\s,;(]*\b(\d(?:[.,]\d{1,2})?)\)?[\s,;]*$/))) { level = m[1].replace(",", "."); s = s.slice(0, m.index); }
  takeG();
  const w = words(s), v = w.findIndex((x, i) => i > 0 && i < w.length - 1 && /^(von|van|vom|zu|zum|zur|de|del|di|da|dos|el|al|la|le)$/i.test(x)), cut = v > 0 ? v : w.length - 1;   // „von der Heide“
  return { first_name: w.slice(0, cut).join(" "), last_name: w.slice(cut).join(" "), level, gender, ok: w.length > 1 };
}
const parseList = t => String(t).split(/\r?\n/).map(parseLine).filter(Boolean);
// Wie lange dauert es, bis alle GAMES Spiele haben? 4 Personen pro Feld.
function forecast(players, courts, games = GAMES) {
  const c = Math.min(courts, Math.floor(players / 4)); if (c < 1) return null;
  const rounds = Math.max(games, Math.ceil(players * games / (4 * c)));
  return { rounds, minutes: rounds * ROUND_MIN };
}
const num = v => v == null || v === "" ? "" : isNaN(v) ? String(v) : String(Number(v)).replace(".", ",");   // 2.40 → 2,4; Eingaben wie „2,4“ bleiben
function levelText(t) {
  const a = t.level_min, b = t.level_max;
  if (a == null && b == null) return "alle Level";
  if (a == null) return `Level unter ${num(b)}`;
  if (b == null) return `Level ab ${num(a)}`;
  return `Level ${num(a)} bis unter ${num(b)}`;
}
// Feste Teams: „Anna Schmidt, 2,4 & Ben Krause, 3,1“ – beide bekommen dieselbe Team-Kennung
const parsePairs = t => String(t).split(/\r?\n/).flatMap((l, i) => { const h = l.split(/\s*(?:&|\+|\/|\bund\b)\s*/).map(parseLine).filter(Boolean); return h.map(p => ({ ...p, team: h.length === 2 ? `z${i}` : "" })); });
const fits = (e, t) => e.level == null || ((t.level_min == null || +e.level >= +t.level_min) && (t.level_max == null || +e.level < +t.level_max));

/* ---------------------------------------------------------------- Oberfläche */
function create(X) {
  const { st, esc, fmt, fTime, berlin, isoParts, openSheet, closeSheet, toast, friendly, render, canManage, toTop } = X;
  const $ = s => document.querySelector(".pb " + s);
  const T = st.tour = { tab: "next", list: null, courts: [], id: null, det: null, tid: null, f: "alle", q: "", pq: "", form: null, seg: "leute", tpl: [] };
  document.head.appendChild(Object.assign(document.createElement("style"), { textContent: CSS }));

  const rpc = async (fn, args) => { const { data, error } = await st.api.sb.rpc(fn, args); if (error) throw error; return data; };
  const base = () => String(window.PB_CONFIG?.tournamentUrl || "").replace(/\/+$/, "");
  const linkSign = ev => `${base()}/?e=${ev.slug}`, linkHall = ev => `${linkSign(ev)}&c=${ev.checkin_code}`,
    linkList = l => `${base()}/#l=${l.token}`, linkOwn = e => `${base()}/#p=${e.token}`, linkBeamer = ev => `${base()}/beamer.html?e=${ev.slug}`, linkHelp = h => `${base()}/leitung.html#h=${h.token}`;
  const fDate = d => fmt(d, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
  const endOf = ev => new Date(ev.ends_at || new Date(ev.starts_at).getTime() + 8 * 36e5);
  const phase = ev => ev.status !== "geplant" ? "past" : ev.tournaments.some(t => t.play === "laeuft") && endOf(ev) > new Date(Date.now() - 12 * 36e5) ? "live" : endOf(ev) < new Date() ? "past" : new Date(ev.starts_at) <= new Date() ? "live" : "next";
  const evOf = id => T.list?.find(e => e.id === id);
  const sum = (ev, k) => ev.tournaments.reduce((n, t) => n + Number(t[k]), 0);
  const tName = t => t.final ? "Finale" : `${CAT[t.category]}, ${levelText(t)}`;
  const doubles = () => T.courts.filter(c => c.active && c.kind === "double").length;

  // ---------- Laden
  let sig = "";
  async function load() {
    const sel = (t, o) => st.api.sb.from(t).select("*").order(o).then(r => { if (r.error) throw r.error; return r.data; });
    const [list, courts, tpl] = await Promise.all([rpc("tour_overview"), sel("tour_courts", "sort"), sel("tour_templates", "name")]);
    const det = T.id ? await rpc("tour_detail", { p_event: T.id }) : null;
    T.list = list; T.courts = courts; T.tpl = tpl; T.missing = false; if (T.id) T.det = det;
    const s = JSON.stringify([list, courts, det, tpl]), changed = s !== sig; sig = s; return changed;
  }
  function start() {                                       // erstes Laden beim Öffnen des Reiters
    if (T.loading) return; T.loading = true;
    load().catch(e => { console.error(e); T.list = T.list || []; T.missing = /tour_|schema cache|does not exist/i.test(String(e?.message)); if (!T.missing) toast(friendly(e)); })
      .finally(() => { T.loading = false; if (st.view === "turniere") render(true); });
  }
  // Neue Anmeldungen: alle 10 Sekunden nachsehen, solange der Reiter offen ist
  setInterval(() => {
    if (st.view !== "turniere" || !st.me || document.hidden || T.loading || T.missing || !T.list) return;
    load().then(c => { if (c) paint(); }).catch(() => {});
  }, 10000);
  function paint() {                                       // während jemand sucht nur die Liste austauschen
    if (st.view !== "turniere") return;
    if (T.seg === "spiel" && T.id && live) return;           // der Spielbetrieb aktualisiert sich selbst
    const r = $("#tu-rows"); if (r && document.activeElement?.matches("[data-tuq]")) { r.innerHTML = rows(); const s = $("#tu-sum"); if (s) s.innerHTML = sums(); return; }
    render(true);
  }
  async function act(fn, msg) {
    try { await fn(); if (msg) toast(msg); } catch (e) { console.error(e); toast(friendly(e)); return false; }
    await load().catch(e => toast(friendly(e))); render(true); return true;
  }
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg || "Kopiert ✓"); }
    catch (e) { openSheet(`<h2>Kopieren</h2><p class="sub">Text markieren und kopieren.</p><label class="field"><textarea readonly rows="8" data-notr>${esc(text)}</textarea></label><div class="actions"><button class="cta ghost" data-close>Schließen</button></div>`); }
  }

  // ---------- Übersicht
  function view() {
    if (!T.list) { start(); return '<div class="loading">Lädt …</div>'; }
    if (T.missing) return '<div class="wrap"><h1 class="display sm">Turniere.</h1><div class="empty"><b>Turniere sind noch nicht eingerichtet.</b>Das Datenbank-Update für Turniere fehlt noch.</div></div>';
    const ev = T.id && evOf(T.id); if (ev) return detail(ev);
    T.id = null;
    const by = { next: [], live: [], past: [] }; for (const e of T.list) by[phase(e)].push(e);
    by.past.reverse();
    const q = T.pq.trim().toLowerCase(), L = T.tab === "past" && q ? by.past.filter(e => (e.title + " " + fDate(e.starts_at)).toLowerCase().includes(q)) : by[T.tab];
    const tab = (k, l) => `<button class="chip" aria-pressed="${T.tab === k}" data-tutab="${k}">${l}${by[k].length && k !== "past" ? ` (${by[k].length})` : ""}</button>`;
    return `<div class="wrap"><h1 class="display sm">Turniere.</h1>
      <div class="chips" style="margin:6px 0 14px;flex-wrap:wrap">${tab("next", "Kommende")}${tab("live", "Läuft gerade")}${tab("past", "Vergangene")}</div>
      ${canManage() ? '<div class="tu-top"><button class="cta primary" data-tunew="1">Neues Turnier</button><button class="cta ghost" data-tucourts="1">Felder</button><button class="cta ghost" data-tustats="1">Statistik</button></div>' : '<div class="tu-top"><button class="cta ghost" data-tustats="1">Statistik</button></div>'}
      ${T.tab === "past" && by.past.length > 5 ? `<input class="search" data-tupq placeholder="Vergangene Turniere suchen" value="${esc(T.pq)}">` : ""}
      <div id="tu-cards">${cards(L)}</div></div>`;
  }
  const cards = L => L.length ? L.map(card).join("") : `<div class="empty"><b>${{ next: "Noch nichts geplant.", live: "Gerade läuft kein Turnier.", past: "Noch keine vergangenen Turniere." }[T.tab]}</b>${T.tab === "next" && canManage() ? "Lege das nächste Turnier an und verschicke den Anmelde-Link." : ""}</div>`;
  function card(ev) {
    const p = phase(ev), stat = ev.status === "abgesagt" ? "Abgesagt" : p === "past" ? "Beendet" : p === "live" ? "Läuft gerade" : signOpen(ev) ? "Anmeldung offen" : "Anmeldung geschlossen";
    return `<button class="card ${ev.status === "abgesagt" ? "st-abgesagt" : p === "live" ? "st-bewerber" : p === "past" ? "st-ersetzt" : "st-voll"}" data-tuopen="${ev.id}"><span class="edge"></span>
      <span class="body" style="display:block"><span class="eyebrow" style="display:block">${fDate(ev.starts_at)}, ${fTime(ev.starts_at)} Uhr</span>
      <span class="team" style="display:block;font-size:24px;margin-top:4px" data-notr>${esc(ev.title)}</span>
      ${ev.tournaments.map(t => `<span class="tu-line"><span>${tName(t)}</span><b>${t.play === "laeuft" ? "<span>läuft</span>" : t.play === "fertig" ? "<span>beendet</span>" : t.final ? "" : `${t.signed}/${t.max_players}${+t.waiting ? ` +${t.waiting}` : ""}`}</b></span>`).join("")}
      <span class="status"><i></i>${stat}</span></span></button>`;
  }
  const signOpen = ev => ev.status === "geplant" && ev.signup_open && (!ev.signup_until || new Date(ev.signup_until) > new Date());

  // ---------- Ein Event mit Teilnehmern
  function detail(ev) {
    if (!T.det) { start(); return '<div class="loading">Lädt …</div>'; }
    if (!ev.tournaments.some(t => t.id === T.tid)) T.tid = ev.tournaments[0]?.id;
    const m = canManage(), f = (k, l) => `<button class="chip" aria-pressed="${T.f === k}" data-tuf="${k}">${l}</button>`;
    const seg = `<div class="chips" style="margin:0 0 16px"><button class="chip" aria-pressed="${T.seg === "leute"}" data-tuseg="leute">Teilnehmer</button><button class="chip" aria-pressed="${T.seg === "spiel"}" data-tuseg="spiel">Spielbetrieb</button></div>`;
    if (T.seg === "spiel") { queueMicrotask(mountLive); return `<div class="wrap"><button class="tu-back" data-tuback="1">‹ Alle Turniere</button><h1 class="display sm" data-notr style="overflow-wrap:anywhere;font-size:clamp(30px,7vw,46px)">${esc(ev.title)}</h1>${seg}<div id="tu-live"></div></div>`; }
    return `<div class="wrap"><button class="tu-back" data-tuback="1">‹ Alle Turniere</button>
      <h1 class="display sm" data-notr style="overflow-wrap:anywhere">${esc(ev.title)}</h1>
      <p class="intro">${fDate(ev.starts_at)}, ${fTime(ev.starts_at)}${ev.ends_at ? `–${fTime(ev.ends_at)}` : ""} Uhr</p>
      <div class="tu-top"><button class="cta primary small" data-tushare="${ev.id}">Links verschicken</button><button class="cta dark small" data-tuqr="${ev.id}">QR-Aushang</button>
        ${m ? `<button class="cta ghost small" data-tuedit="${ev.id}">Bearbeiten</button><button class="cta ghost small" data-tucopy="${ev.id}">Für neues Datum kopieren</button><button class="cta ghost small" data-tulogo="${ev.id}">Sponsor-Logo</button>` : ""}</div>${seg}
      ${ev.status === "abgesagt" ? '<p class="note">Dieses Turnier ist abgesagt.</p>' : !signOpen(ev) && phase(ev) === "next" ? '<p class="note">Die Anmeldung ist geschlossen. Neue Spieler kannst du hier weiter selbst eintragen.</p>' : ""}
      ${ev.tournaments.length > 1 ? `<div class="chips" style="margin:0 0 14px;flex-wrap:wrap">${ev.tournaments.map(t => `<button class="chip" aria-pressed="${T.tid === t.id}" data-tut="${t.id}">${tName(t)}${new Date(t.starts_at).getTime() !== new Date(ev.starts_at).getTime() ? `, ${fTime(t.starts_at)}` : ""}</button>`).join("")}</div>` : ""}
      <div id="tu-sum">${sums()}</div>
      <div class="tu-top" style="margin-top:14px"><button class="cta ghost small" data-tuadd="1">Spieler hinzufügen</button><button class="cta ghost small" data-tunames="1">Namen kopieren</button></div>
      <input class="search" data-tuq placeholder="Name oder Startnummer suchen" value="${esc(T.q)}" autocomplete="off">
      <div class="chips" style="margin:0 0 12px;flex-wrap:wrap">${f("alle", "Alle")}${f("fehlt", "Noch nicht da")}${f("da", "Eingecheckt")}${f("warte", "Warteliste")}${f("ab", "Abgemeldet")}</div>
      <div class="list" id="tu-rows">${rows()}</div></div>`;
  }
  // ---------- Spielbetrieb: tour/live.js in einem eigenen Element, das beim Neuzeichnen der Seite erhalten bleibt
  let live = null, liveBox = null, liveId = null;
  const script = src => new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)?.dataset.ok) return res(); const s = document.createElement("script"); s.src = src; s.onload = () => { s.dataset.ok = "1"; res(); }; s.onerror = () => rej(new Error("Der Spielbetrieb konnte nicht geladen werden. Prüf deine Verbindung.")); document.head.appendChild(s); });
  function stopLive() { live?.stop(); live = liveBox = liveId = null; }
  async function mountLive() {
    const host = $("#tu-live"); if (!host || !T.id) return;
    if (liveId === T.id && liveBox) { if (liveBox.parentNode !== host) host.replaceChildren(liveBox); return; }
    stopLive(); liveId = T.id; liveBox = document.createElement("div"); host.replaceChildren(liveBox);
    try { for (const f of ["engine", "views", "live"]) await script(`tour/${f}.js`); } catch (e) { toast(friendly(e)); return; }
    if (liveId !== T.id) return;
    live = window.TourLive({ root: liveBox, event: T.id, lang: X.LANG, rpc: async (fn, a) => { try { return await rpc(fn, a); } catch (e) { throw new Error(friendly(e)); } } });
  }
  const cur = () => evOf(T.id)?.tournaments.find(t => t.id === T.tid);
  function sums() {
    const t = cur(); if (!t) return "";
    if (t.final) return `<p class="lead">Die Besten aus den anderen Turnieren spielen hier weiter. Du wählst sie im Spielbetrieb aus, wenn die Turniere davor beendet sind.</p>`;
    return `<p class="lead" style="margin-bottom:10px">${tName(t)} · ${MODE[t.mode]}</p><div class="tsum"><div><b>${t.signed}/${t.max_players}</b><span>angemeldet</span></div>
      <div><b class="${+t.waiting ? "bad" : ""}">${t.waiting}</b><span>warten</span></div><div><b class="${+t.checked_in && t.checked_in === t.signed ? "ok" : ""}">${t.checked_in}</b><span>eingecheckt</span></div></div>`;
  }
  const mate = e => e.team_no && T.det.entries.find(x => x.id !== e.id && x.team_no === e.team_no && x.tournament_id === e.tournament_id);
  const mine = () => (T.det?.entries || []).filter(e => e.tournament_id === T.tid);
  function rows() {
    const t = cur(), q = T.q.trim().toLowerCase(), wait = mine().filter(e => e.status === "warteliste").sort((a, b) => a.created_at.localeCompare(b.created_at) || a.start_no - b.start_no);
    let L = T.f === "warte" ? wait : mine().filter(e => ({ alle: e.status !== "abgemeldet", fehlt: e.status === "angemeldet" && !e.checked_in_at, da: !!e.checked_in_at, ab: e.status === "abgemeldet" })[T.f]);
    if (q) L = L.filter(e => String(e.start_no) === q || `${e.first_name} ${e.last_name}`.toLowerCase().includes(q));
    if (!L.length) return `<div class="li"><span class="n" style="color:var(--muted)">${q ? "Niemand gefunden." : { alle: "Noch keine Anmeldungen.", fehlt: "Alle sind da.", da: "Noch niemand eingecheckt.", warte: "Die Warteliste ist leer.", ab: "Niemand hat sich abgemeldet." }[T.f]}</span></div>`;
    const lists = Object.fromEntries((T.det.lists || []).map(l => [l.id, l.name]));
    return L.map(e => {
      const w = e.status === "warteliste" ? wait.indexOf(e) + 1 : 0;
      const sub = [e.level != null ? `<span${fits(e, t) ? "" : ' class="warn"'}>Level ${num(e.level)}${fits(e, t) ? "" : " passt nicht"}</span>` : "<span>Level fehlt</span>",
        t.category === "mixed" || t.category === "offen" ? (e.gender ? `<span>${e.gender === "w" ? "Frau" : "Mann"}</span>` : "") : "", w ? `<span>Warteliste Platz ${w}</span>` : "",
        t.partner === "fest" && e.status !== "abgemeldet" ? (mate(e) ? `<span>mit</span> <span data-notr>${esc(mate(e).first_name)} ${esc(mate(e).last_name)}</span>` : '<span class="warn">Partner fehlt</span>') : "",
        e.list_id && lists[e.list_id] ? `<span data-notr>${esc(lists[e.list_id])}</span>` : ""].filter(Boolean).join(" · ");
      return `<div class="tu-row${e.status === "abgemeldet" ? " out" : ""}"><span class="tu-no">${e.start_no}</span>
        <button class="tu-name" data-tuentry="${e.id}"><span data-notr>${esc(e.first_name)} ${esc(e.last_name)}</span><small>${sub}</small></button>
        ${e.status === "angemeldet" ? `<button class="tu-btn" aria-pressed="${e.paid}" data-tupaid="${e.id}" aria-label="Bezahlt">€</button><button class="tu-btn" aria-pressed="${!!e.checked_in_at}" data-tucheck="${e.id}">Da</button>`
          : e.status === "warteliste" ? `<button class="tu-btn" data-tuup="${e.id}">Nachrücken</button>` : ""}</div>`;
    }).join("");
  }

  // ---------- Einen Spieler bearbeiten
  function entrySheet(id) {
    const e = T.det.entries.find(x => x.id === id), ev = evOf(T.id); if (!e) return;
    openSheet(`<h2 data-notr style="font-size:34px">${esc(e.first_name)} ${esc(e.last_name)}</h2>
      <p class="sub">Startnummer ${e.start_no}</p>
      <div class="tu-two"><label class="field"><span>Vorname</span><input id="tue-first" maxlength="40" value="${esc(e.first_name)}"></label>
        <label class="field"><span>Nachname</span><input id="tue-last" maxlength="40" value="${esc(e.last_name)}"></label>
        <label class="field"><span>Playtomic-Level</span><input id="tue-level" inputmode="decimal" maxlength="4" value="${num(e.level)}"></label>
        <label class="field"><span>Spielt als</span><select id="tue-gender"><option value="">–</option><option value="w" ${e.gender === "w" ? "selected" : ""}>Frau</option><option value="m" ${e.gender === "m" ? "selected" : ""}>Mann</option></select></label></div>
      ${ev.tournaments.length > 1 ? `<label class="field"><span>Turnier</span><select id="tue-t">${ev.tournaments.map(t => `<option value="${t.id}" ${t.id === e.tournament_id ? "selected" : ""}>${tName(t)}</option>`).join("")}</select></label>` : ""}
      <label class="field"><span>Kontakt (Handy oder E-Mail)</span><input id="tue-contact" maxlength="120" value="${esc(e.contact || "")}"></label>
      <p class="note">Handy verloren oder gewechselt? Mit Startnummer ${e.start_no} und diesem Code kommt der Spieler wieder an seine Anmeldung: <b data-notr>${esc(e.code)}</b></p>
      ${e.code_tries >= 5 ? `<p class="note">Der Code ist nach 5 falschen Versuchen gesperrt.</p><button class="cta ghost block" data-tuunlock="${e.id}">Code entsperren</button>` : ""}
      ${base() ? `<button class="cta ghost block" data-tuown="${e.id}">Persönlichen Link kopieren</button>` : ""}
      <p class="err hidden" id="tue-err"></p>
      <div class="actions"><button class="cta primary" data-tuesave="${e.id}">Speichern</button>
        ${e.status === "abgemeldet" ? `<button class="cta ghost" data-tuup="${e.id}">Wieder anmelden</button>` : `<button class="cta danger" data-tuout="${e.id}">Abmelden</button>`}
        <button class="cta ghost" data-close>Schließen</button></div>`);
  }
  const val = s => ($(s)?.value || "").trim();
  function err(sel, m) { const p = $(sel); if (p) { p.textContent = m; p.classList.remove("hidden"); p.scrollIntoView({ block: "nearest" }); } }
  async function sheetSave(errSel, fn, msg) {              // Fehler im Fenster zeigen, bei Erfolg schließen
    const btns = document.querySelectorAll("#scrim .actions .cta"); btns.forEach(b => b.disabled = true);
    try { await fn(); } catch (e) { console.error(e); btns.forEach(b => b.disabled = false); return err(errSel, friendly(e)); }
    closeSheet(); toast(msg); await load().catch(e => toast(friendly(e))); render(true);
  }

  // ---------- Spieler hinzufügen (einer oder eine ganze Liste)
  function addSheet() {
    const t = cur(); if (!t) return;
    openSheet(`<h2>Spieler hinzufügen</h2><p class="sub">${tName(t)}</p>
      <label class="field"><span>Ein Name pro Zeile</span><textarea id="tua-text" rows="7" data-tuparse placeholder="Anna Schmidt, 2,4${t.category === "mixed" ? ", w" : ""}&#10;Ben Krause, 3,1${t.category === "mixed" ? ", m" : ""}"></textarea></label>
      <p class="tu-prev">Vorname Nachname, dahinter das Playtomic-Level. ${t.category === "mixed" ? "Beim Mixed am Ende w oder m. " : ""}Du kannst auch eine ganze Liste aus WhatsApp oder Excel einfügen.</p>${t.partner === "fest" ? '<p class="tu-prev">Partner kommen in dieselbe Zeile, mit & dazwischen: Anna Schmidt, 2,4 & Ben Krause, 3,1</p>' : ""}
      <p class="tu-prev" id="tua-prev" style="margin-top:8px"></p>
      <div class="chips" style="margin-top:12px"><button class="chip toggle" aria-pressed="false" data-tuforce="1">Auch ohne freien Platz eintragen</button></div>
      <p class="err hidden" id="tua-err"></p>
      <div class="actions"><button class="cta primary" data-tuaddok="${t.id}">Eintragen</button><button class="cta ghost" data-close>Abbrechen</button></div>`);
    $("#tua-text").focus();
  }
  function addPreview() {
    const P = (cur()?.partner === "fest" ? parsePairs : parseList)($("#tua-text")?.value || ""), bad = P.filter(p => !p.ok), el = $("#tua-prev"); if (!el) return;
    el.innerHTML = P.length ? `<span>${P.length} ${P.length === 1 ? "Person" : "Personen"} erkannt</span>${bad.length ? `<br><span class="warn">Nachname fehlt: </span><span class="warn" data-notr>${esc(bad.map(b => b.last_name).join(", "))}</span>` : ""}` : "";
  }

  // ---------- Links verschicken
  const noBase = '<p class="note">Die Adresse der Gästeseite fehlt noch. Trage sie in app/config.js bei tournamentUrl ein (Anleitung im README unter „Turniere“).</p>';
  function message(ev) {
    const free = ev.tournaments.reduce((n, t) => n + Number(t.free), 0);
    return [`🎾 ${ev.title}`, `${fmt(ev.starts_at, { weekday: "long", day: "numeric", month: "long" })}, ${fTime(ev.starts_at)} Uhr`,
      ...ev.tournaments.map(t => `• ${tName(t)} (${MODE[t.mode]})${new Date(t.starts_at).getTime() !== new Date(ev.starts_at).getTime() ? `, Start ${fTime(t.starts_at)} Uhr` : ""}`),
      free > 0 ? `Noch ${free} ${free === 1 ? "Platz" : "Plätze"} frei.` : "Alle Plätze sind belegt, es gibt eine Warteliste.", "", `Hier anmelden: ${linkSign(ev)}`].join("\n");
  }
  function shareSheet(id) {
    const ev = evOf(id), L = T.det?.lists || [], tOf = l => ev.tournaments.find(t => t.id === l.tournament_id);
    const used = l => T.det.entries.filter(e => e.list_id === l.id && e.status === "angemeldet").length;
    openSheet(`<h2>Links</h2>${base() ? `
      <h3 class="sec">Anmelde-Link für alle</h3><span class="tu-link" data-notr>${esc(linkSign(ev))}</span>
      <div class="tu-top" style="margin-top:10px"><button class="cta primary small" data-tucp="sign">Link kopieren</button><button class="cta ghost small" data-tucp="msg">Nachricht kopieren</button>
        <a class="cta ghost small" style="text-decoration:none" href="https://wa.me/?text=${encodeURIComponent(message(ev))}" target="_blank" rel="noopener">WhatsApp öffnen</a></div>` : noBase}
      ${base() ? `<h3 class="sec">Beamer</h3><p class="tu-prev">Auf dem Rechner am Beamer öffnen. Die Seiten wechseln von allein.</p><div class="tu-top" style="margin-top:10px"><button class="cta ghost small" data-tucp="beamer">Link kopieren</button><a class="cta ghost small" style="text-decoration:none" href="${esc(linkBeamer(ev))}" target="_blank" rel="noopener">Beamer öffnen</a></div>
      <h3 class="sec">Helfer ohne App</h3><p class="tu-prev">Leiten das Turnier am Handy: Check-in, Ergebnisse, nächste Runde. Link und PIN am besten getrennt verschicken.</p>
      ${T.det?.helpers?.length ? `<div class="list" style="margin-top:10px">${T.det.helpers.map(h => `<div class="li"><span class="n"><span data-notr>${esc(h.name)}</span><small>${h.active ? `<span>PIN ${esc(h.pin)}</span>${h.tries >= 5 ? " · <span>gesperrt</span>" : ""}` : "<span>Zugang beendet</span>"}</small></span>${h.active ? `<button class="tu-btn" data-tuhcp="${h.id}">Link kopieren</button>` : ""}${canManage() ? `<button class="tu-btn" data-tuhact="${h.id}">${!h.active ? "Freigeben" : h.tries >= 5 ? "Entsperren" : "Beenden"}</button>` : ""}</div>`).join("")}</div>` : ""}
      ${canManage() ? '<div class="tu-two" style="align-items:end"><label class="field"><span>Name des Helfers</span><input id="tuh-name" maxlength="60"></label><button class="cta ghost" style="margin-bottom:2px" data-tuhadd="1">Zugang anlegen</button></div>' : ""}` : ""}
      <h3 class="sec">Namenslisten für Firmen und Gruppen</h3>
      <p class="tu-prev">Eine Person bekommt den Link und füllt alle Namen aus. Die Plätze sind so lange reserviert.</p>
      ${L.length ? `<div class="list" style="margin-top:10px">${L.map(l => `<div class="li"><span class="n"><span data-notr>${esc(l.name)}</span><small><span>${used(l)} von ${l.places} eingetragen</span>${l.locked ? " · <span>geschlossen</span>" : ""}${ev.tournaments.length > 1 && tOf(l) ? ` · <span>${tName(tOf(l))}</span>` : ""}</small></span>
        ${base() ? `<button class="tu-btn" data-tulcp="${l.id}">Link kopieren</button>` : ""}${canManage() ? `<button class="tu-btn" data-tuledit="${l.id}">Ändern</button>` : ""}</div>`).join("")}</div>` : ""}
      ${canManage() ? '<button class="cta ghost block" style="margin-top:12px" data-tulnew="1">Neue Namensliste</button>' : ""}
      <div class="actions"><button class="cta ghost" data-close>Schließen</button></div>`);
  }
  function listSheet(id) {
    const l = id ? T.det.lists.find(x => x.id === id) : null, ev = evOf(T.id);
    openSheet(`<h2>${l ? "Namensliste" : "Neue Namensliste"}</h2>
      <label class="field"><span>Für wen?</span><input id="tul-name" maxlength="80" value="${esc(l?.name || "")}" placeholder="z. B. Firma Müller"></label>
      ${!l && ev.tournaments.length > 1 ? `<label class="field"><span>Turnier</span><select id="tul-t">${ev.tournaments.map(t => `<option value="${t.id}" ${t.id === T.tid ? "selected" : ""}>${tName(t)}</option>`).join("")}</select></label>` : ""}
      <label class="field"><span>Reservierte Plätze</span><input id="tul-n" type="number" inputmode="numeric" min="1" max="200" value="${l?.places || 8}"></label>
      ${l ? `<div class="chips"><button class="chip toggle" aria-pressed="${l.locked}" data-tullock="1">Liste geschlossen</button></div><p class="tu-prev" style="margin-top:8px">Geschlossen: Niemand kann die Liste mehr ändern, und nicht genutzte Plätze werden wieder frei.</p>` : ""}
      <p class="err hidden" id="tul-err"></p>
      <div class="actions"><button class="cta primary" data-tulsave="${l?.id || "new"}">Speichern</button><button class="cta ghost" data-tushare="${T.id}">Zurück</button></div>`);
  }

  // ---------- QR-Aushang (Bild in A4 zum Ausdrucken oder für den Beamer)
  function qrLib() {
    return window.qrcode ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement("script"); s.src = "vendor/qrcode.js"; s.onload = res; s.onerror = () => rej(new Error("QR-Code konnte nicht geladen werden.")); document.head.appendChild(s); });
  }
  async function poster(ev, hall) {
    await qrLib(); await Promise.all([document.fonts?.load?.('800 80px "Bricolage Grotesque"'), document.fonts?.load?.('600 40px "Barlow Condensed"')]).catch(() => {});
    const W = 1240, H = 1754, c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d"), dis = '"Bricolage Grotesque","Arial Black",sans-serif', con = '"Barlow Condensed","Arial Narrow",Arial,sans-serif';
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.fillStyle = "#C6693A"; g.fillRect(0, 0, W, 430); g.textAlign = "center"; g.textBaseline = "alphabetic";
    const fit = (txt, y, size, font, wt, maxLines = 1) => {   // Schrift verkleinern, bis der Text passt
      for (; size > 28; size -= 4) {
        g.font = `${wt} ${size}px ${font}`; const lines = [""];
        for (const w of String(txt).split(/\s+/)) { const t = (lines.at(-1) + " " + w).trim(); if (g.measureText(t).width <= W - 160 || !lines.at(-1)) lines[lines.length - 1] = t; else lines.push(w); }
        if (lines.length <= maxLines && lines.every(l => g.measureText(l).width <= W - 160)) { lines.forEach((l, i) => g.fillText(l, W / 2, y + (i - (lines.length - 1) / 2) * size * 1.02)); return; }
      }
      g.fillText(String(txt).slice(0, 60), W / 2, y);
    };
    const en = X.LANG === "en";
    g.fillStyle = "#fff"; fit(ev.title, 215, 120, dis, 800, 2);
    fit(`${fmt(ev.starts_at, { weekday: "long", day: "numeric", month: "long" })}, ${fTime(ev.starts_at)}${en ? "" : " Uhr"}`, 370, 54, con, 600);
    g.fillStyle = "#111"; fit(hall ? (en ? "Scan to check in" : "Scannen und einchecken") : (en ? "Scan to sign up" : "Scannen und anmelden"), 560, 88, dis, 800);
    const qr = window.qrcode(0, "M"); qr.addData(hall ? linkHall(ev) : linkSign(ev)); qr.make();
    const n = qr.getModuleCount(), px = Math.floor(840 / n), s = px * n, x0 = Math.round((W - s) / 2), y0 = 640;
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect(x0 + k * px, y0 + r * px, px, px);
    g.fillStyle = "#6F6F6F";
    fit(hall ? (en ? "Not signed up yet? You can do it here too." : "Noch nicht angemeldet? Geht hier auch.") : (en ? "No app, no account." : "Ohne App, ohne Konto."), y0 + s + 90, 46, con, 600);
    g.fillStyle = "#C6693A"; g.font = `800 52px ${dis}`; g.fillText("PadelBros.", W / 2, H - 70);
    return c.toDataURL("image/png");
  }
  async function qrSheet(id, hall = phase(evOf(id)) === "live") {
    const ev = evOf(id); if (!base()) return openSheet(`<h2>QR-Aushang</h2>${noBase}<div class="actions"><button class="cta ghost" data-close>Schließen</button></div>`);
    let img; try { img = await poster(ev, hall); } catch (e) { return toast(friendly(e)); }
    openSheet(`<h2>QR-Aushang</h2>
      <div class="chips" style="margin-top:14px"><button class="chip" aria-pressed="${!hall}" data-tuqr="${id}" data-hall="0">Anmeldung</button><button class="chip" aria-pressed="${hall}" data-tuqr="${id}" data-hall="1">Check-in in der Halle</button></div>
      <p class="tu-prev" style="margin-top:10px">${hall ? "Nur in der Halle aufhängen: Wer ihn am Turniertag scannt, ist eingecheckt. Neue Spieler können sich darüber auch anmelden." : "Für Plakate, Instagram und Beamer. Führt auf dieselbe Seite wie der Anmelde-Link."}</p>
      <img class="tu-poster" src="${img}" alt="QR-Aushang">
      <div class="actions"><a class="cta primary" style="text-decoration:none" href="${img}" download="${hall ? "Check-in" : "Anmeldung"} ${esc(ev.title).replace(/[^\p{L}\p{N} _-]/gu, "")}.png">Als Bild speichern</a><button class="cta ghost" data-close>Schließen</button></div>`);
  }

  // ---------- Anlegen und Bearbeiten
  const blank = () => ({ category: "offen", level_min: null, level_max: null, mode: "americano", partner: "wechselnd", final: false, max_players: 24, courts: doubles() || 6, time: "" });
  function form(ev, copyOf) {
    const s = ev || copyOf, p = ev ? isoParts(ev.starts_at) : { d: "", t: copyOf ? isoParts(copyOf.starts_at).t : "18:00" }, u = ev?.signup_until ? isoParts(ev.signup_until) : { d: "", t: "" };
    T.form = { id: ev?.id || null, open: ev ? ev.signup_open : true, listed: s?.listed || false,
      ts: s ? s.tournaments.map(t => { const h = isoParts(t.starts_at).t; return { ...t, id: ev ? t.id : null, time: h === isoParts(s.starts_at).t ? "" : h }; }) : [blank()] };
    const evs = (st.events?.list || []).filter(x => new Date(x.starts_at) > Date.now() - 30 * 864e5 || x.id === ev?.event_id);
    openSheet(`<h2>${ev ? "Turnier bearbeiten" : "Neues Turnier"}</h2>${!s && T.tpl.length ? `<div class="chips" style="margin-top:12px;flex-wrap:wrap">${T.tpl.map(x => `<button class="chip" data-tutpl="${x.id}"><span>Vorlage:</span>&nbsp;<span data-notr>${esc(x.name)}</span></button>`).join("")}</div>` : ""}
      <label class="field"><span>Titel</span><input id="tuf-title" maxlength="120" value="${esc(s?.title || "")}" placeholder="z. B. Americano-Abend"></label>
      <label class="field"><span>Datum</span><input id="tuf-date" type="date" value="${p.d}"></label>
      <div class="tu-two"><label class="field"><span>Beginn</span><input id="tuf-from" type="time" value="${p.t}"></label>
        <label class="field"><span>Ende (optional)</span><input id="tuf-to" type="time" value="${s?.ends_at ? isoParts(s.ends_at).t : ""}"></label></div>
      <div id="tuf-ts">${formTs()}</div>
      <button class="cta ghost block" data-tutadd="1">Weiteres Turnier am selben Tag</button><button class="cta ghost block" style="margin-top:8px" data-tufinal="1">Finale mit den Besten anhängen</button>
      <p class="tu-prev" style="margin-top:8px">Zum Beispiel ein zweites Level oder ein späterer Zeitblock. Höchstens 3 starten zur selben Zeit.</p>
      <h3 class="sec">Anmeldung</h3>
      <div class="chips"><button class="chip toggle" aria-pressed="${T.form.open}" data-tufo="open">Anmeldung offen</button><button class="chip toggle" aria-pressed="${T.form.listed}" data-tufo="listed">Auf der Startseite zeigen</button></div>
      <div class="tu-two"><label class="field"><span>Anmeldeschluss</span><input id="tuf-ud" type="date" value="${u.d}"></label><label class="field"><span>Uhrzeit</span><input id="tuf-ut" type="time" value="${u.t}"></label></div>
      <label class="field"><span>Infos für die Spieler</span><textarea id="tuf-desc" maxlength="2000" placeholder="z. B. Startgeld, Treffpunkt, Bälle">${esc(s?.description || "")}</textarea></label>
      ${evs.length ? `<label class="field"><span>Mit Event verknüpfen (optional)</span><select id="tuf-ev" data-notr><option value="">–</option>${evs.map(x => `<option value="${x.id}" ${x.id === ev?.event_id ? "selected" : ""}>${esc(x.title)}, ${fDate(x.starts_at)}</option>`).join("")}</select></label>` : ""}
      <p class="err hidden" id="tuf-err"></p>
      <div class="actions"><button class="cta primary" data-tusave="1">Speichern</button>
        ${ev ? `${ev.status === "geplant" ? `<button class="cta ghost" data-tustat="beendet">Turnier beenden</button><button class="cta ghost" data-tustat="abgesagt">Turnier absagen</button>` : '<button class="cta ghost" data-tustat="geplant">Wieder öffnen</button>'}<button class="cta danger" data-tudel="${ev.id}">Löschen</button>` : ""}
        <button class="cta ghost" data-tutplsave="1">Als Vorlage speichern</button><button class="cta ghost" data-close>Abbrechen</button></div>`);
  }
  function formTs() {
    const F = T.form;
    return F.ts.map((t, i) => {
      if (t.final) return `<div class="tu-box" data-ti="${i}"><h3 class="sec" style="display:flex;justify-content:space-between;align-items:center"><span>Finale</span><button class="tu-btn" data-tutdel="${i}">Entfernen</button></h3>
        <p class="tu-prev">Hier spielen die Besten aus den anderen Turnieren. Eine eigene Anmeldung gibt es dafür nicht.</p><label class="field"><span>Startzeit</span><input data-k="time" type="time" value="${t.time || ""}"></label></div>`;
      const pl = t.play && t.play !== "bereit";
      const st0 = STAGES.findIndex(s => s[1] === lv(t.level_min) && s[2] === lv(t.level_max));
      const pr = forecast(+t.max_players, +t.courts);
      return `<div class="tu-box" data-ti="${i}"><h3 class="sec" style="display:flex;justify-content:space-between;align-items:center"><span>${F.ts.length > 1 ? `Turnier ${i + 1}` : "Wer spielt?"}</span>${F.ts.length > 1 ? `<button class="tu-btn" data-tutdel="${i}">Entfernen</button>` : ""}</h3>
        <div class="chips">${Object.entries(CAT).map(([k, l]) => `<button class="chip" aria-pressed="${t.category === k}" data-tucat="${k}">${l}</button>`).join("")}</div>
        ${t.category === "mixed" ? '<p class="tu-prev" style="margin-top:8px">Jedes Team besteht aus einer Frau und einem Mann. Die Plätze werden je zur Hälfte vergeben.</p>' : ""}
        <label class="field" style="margin-bottom:6px"><span>Playtomic-Level</span></label>
        <div class="chips">${STAGES.map((s, k) => `<button class="chip" aria-pressed="${k === st0}" data-tustage="${k}">${s[0]}</button>`).join("")}</div>
        <div class="tu-two"><label class="field"><span>ab Level</span><input data-k="level_min" inputmode="decimal" maxlength="4" value="${num(t.level_min)}" placeholder="egal"></label>
          <label class="field"><span>unter Level</span><input data-k="level_max" inputmode="decimal" maxlength="4" value="${num(t.level_max)}" placeholder="egal"></label>
          <label class="field"><span>Plätze</span><input data-k="max_players" type="number" inputmode="numeric" min="4" max="200" value="${t.max_players}"></label>
          <label class="field"><span>Doppelfelder</span><input data-k="courts" type="number" inputmode="numeric" min="1" max="40" value="${t.courts ?? ""}"></label></div>
        <label class="field"><span>Modus</span><select data-k="mode">${Object.entries(MODE).map(([k, l]) => `<option value="${k}" ${k === t.mode ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <div class="chips"><button class="chip" aria-pressed="${t.partner !== "fest"}" data-tupart="wechselnd">Einzeln anmelden</button><button class="chip" aria-pressed="${t.partner === "fest"}" data-tupart="fest">Zu zweit anmelden</button></div>
        <p class="tu-prev" style="margin-top:8px">${pl ? "Das Turnier läuft schon. Kategorie, Modus und Partner lassen sich nicht mehr ändern." : t.partner === "fest" ? "Feste Teams: Spieler tragen ihren Partner gleich mit ein. Wer allein kommt, wird vor Ort gepaart." : TEAM_MODES.includes(t.mode) ? "Die Teams lost die Turnierleitung beim Start aus." : "Partner wechseln in jeder Runde."}</p>
        ${F.ts.length > 1 ? `<label class="field"><span>Eigene Startzeit (sonst Beginn)</span><input data-k="time" type="time" value="${t.time || ""}"></label>` : ""}
        <p class="note" data-prog>${prog(pr)}</p></div>`;
    }).join("");
  }
  const prog = p => p ? `Bei ${GAMES} Spielen pro Person dauert das etwa ${Math.floor(p.minutes / 60)}:${String(p.minutes % 60).padStart(2, "0")} Stunden (${p.rounds} Runden zu ${ROUND_MIN} Minuten).` : "Trage Plätze und Felder ein, dann rechnet die App die Dauer aus.";
  function readTs() {
    document.querySelectorAll("#tuf-ts [data-ti]").forEach(b => { const t = T.form.ts[+b.dataset.ti]; if (!t) return;
      b.querySelectorAll("[data-k]").forEach(i => { t[i.dataset.k] = i.value.trim(); }); });
  }
  const redrawTs = () => { $("#tuf-ts").innerHTML = formTs(); };
  const lv = v => { const s = String(v ?? "").replace(",", ".").trim(); return s === "" ? null : Number(s); };
  function at(d, t, notBefore) {                            // Datum + Uhrzeit (Berlin) → ISO; nach Mitternacht = nächster Tag
    const [y, m, dd] = d.split("-").map(Number), [h, mi] = t.split(":").map(Number); let r = berlin(y, m, dd, h, mi);
    if (notBefore && r <= notBefore) { const n = new Date(Date.UTC(y, m - 1, dd + 1)); r = berlin(n.getUTCFullYear(), n.getUTCMonth() + 1, n.getUTCDate(), h, mi); }
    return r;
  }
  function saveForm() {
    readTs();
    if (T.form.ts.every(t => t.final)) return err("#tuf-err", "Ein Finale braucht mindestens ein Turnier davor.");
    const F = T.form, title = val("#tuf-title"), d = val("#tuf-date"), from = val("#tuf-from"), to = val("#tuf-to"), ud = val("#tuf-ud"), ut = val("#tuf-ut"), E = m => err("#tuf-err", m);
    if (!title) return E("Bitte einen Titel eingeben.");
    if (!d || !from) return E("Bitte Datum und Beginn angeben.");
    for (const t of F.ts) {
      if (t.final) { if (!t.time) return E("Bitte eine Startzeit für das Finale angeben."); continue; }
      const a = lv(t.level_min), b = lv(t.level_max), n = Number(t.max_players), c = t.courts === "" || t.courts == null ? null : Number(t.courts);
      if ([a, b].some(x => x !== null && !(x >= 0 && x <= 7))) return E("Das Level muss zwischen 0 und 7 liegen.");
      if (a !== null && b !== null && a >= b) return E("Beim Level muss „ab“ kleiner sein als „unter“.");
      if (!Number.isInteger(n) || n < 4 || n > 200) return E("Ein Turnier braucht 4 bis 200 Plätze.");
      if (t.partner === "fest" && n % 2) return E("Feste Teams brauchen eine gerade Zahl an Plätzen.");
      if (t.category === "mixed" && n % 2) return E("Mixed braucht eine gerade Zahl an Plätzen.");
      if (c !== null && !(Number.isInteger(c) && c >= 1 && c <= 40)) return E("Bitte eine gültige Zahl an Feldern eintragen.");
    }
    const starts_at = at(d, from);
    const evt = { title, description: val("#tuf-desc"), starts_at, ends_at: to ? at(d, to, starts_at) : null, signup_open: F.open, listed: F.listed,
      signup_until: ud ? at(ud, ut || "23:59") : null, event_id: val("#tuf-ev") || null };
    const ts = F.ts.map(t => ({ id: t.id || null, category: t.category, level_min: lv(t.level_min), level_max: lv(t.level_max), mode: t.mode, partner: t.partner || "wechselnd", final: !!t.final, max_players: t.final ? 200 : Number(t.max_players),
      courts: t.courts === "" || t.courts == null ? null : Number(t.courts), starts_at: t.time ? at(d, t.time) : starts_at }));
    sheetSave("#tuf-err", async () => { const id = await rpc("tour_save_event", { p_id: F.id, p_event: evt, p_tournaments: ts }); if (T.id !== id) { T.id = id; T.det = null; T.tid = null; T.f = "alle"; T.q = ""; } }, "Turnier gespeichert");
  }

  // ---------- Vorlagen, Logo, Statistik
  function applyTemplate(id) { const x = T.tpl.find(y => y.id === id)?.data; if (!x) return; form(null, { ...x, starts_at: at("2026-01-10", x.from || "18:00"), ends_at: x.to ? at("2026-01-10", x.to, at("2026-01-10", x.from || "18:00")) : null, tournaments: x.ts.map(t => ({ ...t, starts_at: at("2026-01-10", t.time || x.from || "18:00") })) }); }
  function templateSheet() {
    readTs(); const x = { title: val("#tuf-title"), description: val("#tuf-desc"), from: val("#tuf-from"), to: val("#tuf-to"), listed: T.form.listed, ts: T.form.ts.map(({ category, level_min, level_max, mode, partner, final, max_players, courts, time }) => ({ category, level_min: lv(level_min), level_max: lv(level_max), mode, partner, final, max_players, courts, time })) };
    T.tplData = x;
    openSheet(`<h2>Als Vorlage speichern</h2><p class="sub">Beim nächsten Mal wählst du sie bei „Neues Turnier“ aus und trägst nur noch das Datum ein.</p><label class="field"><span>Name der Vorlage</span><input id="tup-name" maxlength="80" value="${esc(x.title)}"></label>
      ${T.tpl.length ? `<h3 class="sec">Gespeicherte Vorlagen</h3><div class="list">${T.tpl.map(y => `<div class="li"><span class="n" data-notr>${esc(y.name)}</span><button class="tu-btn" data-tutpldel="${y.id}">Löschen</button></div>`).join("")}</div>` : ""}<p class="err hidden" id="tup-err"></p>
      <div class="actions"><button class="cta primary" data-tutplok="1">Speichern</button><button class="cta ghost" data-close>Abbrechen</button></div>`);
  }
  const okImg = u => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(u || "");
  async function logoSheet(id) {
    const ev = evOf(id), old = ev.has_logo ? await rpc("tour_logo", { p_slug: ev.slug }).catch(() => null) : null; T.logo = null;
    openSheet(`<h2>Sponsor-Logo</h2><p class="sub">Erscheint auf Beamer, Anmeldeseite und Siegerbild. Am besten ein PNG mit durchsichtigem Hintergrund.</p>
      <div id="tug-prev" data-notr style="border-radius:14px;padding:18px;display:grid;place-items:center;min-height:110px;margin-top:14px;background:${ev.logo_dark ? "#111" : "#F7F5F3"}">${okImg(old) ? `<img src="${old}" alt="" style="max-width:100%;max-height:90px">` : ""}</div>
      <label class="field"><span>Bild auswählen</span><input type="file" id="tug-file" data-tulogof="1" accept="image/png,image/jpeg,image/webp"></label><p class="tu-prev">Helle Logos bekommen automatisch eine dunkle Fläche.</p><p class="err hidden" id="tug-err"></p>
      <div class="actions"><button class="cta primary" data-tulogook="${id}">Speichern</button>${ev.has_logo ? `<button class="cta danger" data-tulogodel="${id}">Logo entfernen</button>` : ""}<button class="cta ghost" data-close>Abbrechen</button></div>`);
  }
  async function readLogo(file) {                            // verkleinern und prüfen, ob das Logo hell ist
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Dieses Bild lässt sich nicht öffnen.")); i.src = URL.createObjectURL(file); });
    let k = Math.min(1, 640 / im.width, 320 / im.height), url, c, g;
    for (;;) { c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); g = c.getContext("2d"); g.drawImage(im, 0, 0, c.width, c.height); url = c.toDataURL("image/png"); if (url.length < 380000 || k < .05) break; k *= .8; }
    const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0, light = 0, clear = 0; for (let i = 0; i < d.length; i += 16) { if (d[i + 3] < 40) { clear++; continue; } n++; if (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2] > 200) light++; }
    return { url, dark: clear > n * .1 && light > n * .45 };
  }
  async function statsSheet(days = 365) {
    let L; try { L = await rpc("tour_stats", { p_days: days }); } catch (e) { return toast(friendly(e)); }
    openSheet(`<h2>Statistik</h2><p class="sub">Aus allen beendeten Turnieren. Gleiche Namen zählen als eine Person.</p><div class="chips" style="margin:14px 0">${[[90, "3 Monate"], [365, "1 Jahr"], [730, "2 Jahre"]].map(([d, l]) => `<button class="chip" aria-pressed="${d === days}" data-tustats="${d}">${l}</button>`).join("")}</div>
      ${L.length ? `<div class="list">${L.slice(0, 100).map((p, i) => `<div class="li"><span class="tu-no">${i + 1}</span><span class="n"><span data-notr>${esc(p.name)}</span><small><span>${p.events} ${p.events === 1 ? "Abend" : "Abende"}, ${p.games} Spiele, ${p.won} gewonnen</span></small></span><b style="white-space:nowrap"><span>${p.wins ? `${p.wins}× Platz 1` : p.podium ? `${p.podium}× Top 3` : ""}</span></b></div>`).join("")}</div>` : '<div class="empty"><b>Noch keine beendeten Turniere.</b>Beende ein Turnier im Spielbetrieb, dann steht es hier.</div>'}
      <div class="actions"><button class="cta ghost" data-close>Schließen</button></div>`);
  }

  // ---------- Felder
  function courtsSheet() {
    openSheet(`<h2>Felder</h2><p class="sub">${doubles()} Doppelfelder sind aktiv.</p>
      <div class="list" style="margin-top:14px">${T.courts.map(c => `<div class="li"><span class="n"><span data-notr>${esc(c.name)}</span><small>${c.kind === "double" ? "Doppelfeld" : "Einzelfeld"}${c.active ? "" : " · <span>gesperrt</span>"}</small></span>
        <button class="tu-btn" data-tucact="${c.id}">${c.active ? "Sperren" : "Freigeben"}</button><button class="tu-btn" data-tucdel="${c.id}" aria-label="Feld löschen">✕</button></div>`).join("")}</div>
      <h3 class="sec">Neues Feld</h3><div class="tu-two"><label class="field"><span>Name</span><input id="tuc-name" maxlength="40" placeholder="z. B. Feld 7"></label>
        <label class="field"><span>Art</span><select id="tuc-kind"><option value="double">Doppelfeld</option><option value="single">Einzelfeld</option></select></label></div>
      <button class="cta ghost block" data-tucadd="1">Feld hinzufügen</button><div class="actions"><button class="cta ghost" data-close>Schließen</button></div>`);
  }

  // ---------- Klicks (von index.html aufgerufen; true = erledigt)
  function click(D, b) {
    if (D.nav) stopLive();
    if (D.nav === "turniere") { T.id = null; T.det = null; if (T.list) load().then(c => { if (c) paint(); }).catch(() => {}); return false; }
    if (!Object.keys(D).some(k => k.startsWith("tu"))) return false;
    if (D.tutab) { T.tab = D.tutab; render(true); return true; }
    if (D.tuopen) { T.id = D.tuopen; T.det = null; T.tid = null; T.f = "alle"; T.q = ""; T.seg = evOf(T.id)?.tournaments.some(t => t.play !== "bereit") ? "spiel" : "leute"; render(); toTop(); return true; }
    if (D.tuseg) { T.seg = D.tuseg; if (T.seg === "leute") { stopLive(); load().then(c => { if (c) paint(); }).catch(() => {}); } render(true); return true; }
    if (D.tuback) { stopLive(); load().then(c => { if (c) paint(); }).catch(() => {}); T.id = null; T.det = null; render(); toTop(); return true; }
    if (D.tut) { T.tid = D.tut; render(true); return true; }
    if (D.tuf && T.id) { T.f = D.tuf; render(true); return true; }
    if (D.tunew) { form(null); return true; }
    if (D.tuedit) { form(evOf(D.tuedit)); return true; }
    if (D.tucopy) { form(null, evOf(D.tucopy)); return true; }
    if (D.tutadd) { readTs(); T.form.ts.push({ ...blank(), category: T.form.ts.at(-1)?.category || "offen" }); redrawTs(); return true; }
    if (D.tufinal) { readTs(); if (T.form.ts.some(t => t.final)) { toast("Ein Finale ist schon dabei."); return true; } T.form.ts.push({ ...blank(), final: true, mode: "ko", max_players: 200 }); redrawTs(); return true; }
    if (D.tutpl) { applyTemplate(D.tutpl); return true; }
    if (D.tutplsave) { templateSheet(); return true; }
    if (D.tutplok) { if (!val("#tup-name")) { err("#tup-err", "Bitte einen Namen eingeben."); return true; } sheetSave("#tup-err", () => rpc("tour_save_template", { p_name: val("#tup-name"), p_data: T.tplData }), "Vorlage gespeichert"); return true; }
    if (D.tutpldel) { act(() => rpc("tour_delete_template", { p_id: D.tutpldel }), "Vorlage gelöscht"); b.closest(".li").remove(); return true; }
    if (D.tulogo) { logoSheet(D.tulogo); return true; }
    if (D.tulogook) { if (!T.logo) { err("#tug-err", "Bitte zuerst ein Bild auswählen."); return true; } sheetSave("#tug-err", () => rpc("tour_save_logo", { p_event: D.tulogook, p_logo: T.logo.url, p_dark: T.logo.dark }), "Logo gespeichert"); return true; }
    if (D.tulogodel) { sheetSave("#tug-err", () => rpc("tour_save_logo", { p_event: D.tulogodel, p_logo: null, p_dark: false }), "Logo entfernt"); return true; }
    if (D.tustats) { statsSheet(+D.tustats > 1 ? +D.tustats : 365); return true; }
    if (D.tuhadd) { const n = val("#tuh-name"); if (!n) { toast("Bitte einen Namen eingeben."); return true; } act(() => rpc("tour_save_helper", { p_event: T.id, p_id: null, p_name: n, p_active: true }), "Zugang angelegt").then(ok => ok && shareSheet(T.id)); return true; }
    if (D.tuhact) { const h = T.det.helpers.find(x => x.id === D.tuhact); act(() => rpc("tour_save_helper", { p_event: T.id, p_id: h.id, p_name: h.name, p_active: !h.active || h.tries >= 5 }), "Gespeichert ✓").then(ok => ok && shareSheet(T.id)); return true; }
    if (D.tuhcp) { copy(linkHelp(T.det.helpers.find(h => h.id === D.tuhcp)), "Link kopiert ✓"); return true; }
    if (D.tutdel) { readTs(); T.form.ts.splice(+D.tutdel, 1); redrawTs(); return true; }
    const box = b.closest("[data-ti]"), ti = box ? +box.dataset.ti : -1;
    if (D.tucat) { readTs(); T.form.ts[ti].category = D.tucat; redrawTs(); return true; }
    if (D.tupart) { readTs(); T.form.ts[ti].partner = D.tupart; redrawTs(); return true; }
    if (D.tustage) { readTs(); const s = STAGES[+D.tustage]; T.form.ts[ti].level_min = s[1]; T.form.ts[ti].level_max = s[2]; redrawTs(); return true; }
    if (D.tufo) { T.form[D.tufo] = !T.form[D.tufo]; b.setAttribute("aria-pressed", T.form[D.tufo]); return true; }
    if (D.tusave) { saveForm(); return true; }
    if (D.tustat) { const id = T.form.id; closeSheet(); act(() => rpc("tour_set_status", { p_event: id, p_status: D.tustat }), "Gespeichert ✓"); return true; }
    if (D.tudel) { const ev = evOf(D.tudel), n = sum(ev, "signed") + sum(ev, "waiting");
      openSheet(`<h2>Turnier löschen?</h2><p class="sub"><span data-notr>„${esc(ev.title)}“</span></p><p class="note">${n === 1 ? "Eine Anmeldung wird" : `${n} Anmeldungen werden`} mit gelöscht. Das lässt sich nicht rückgängig machen. Wenn das Turnier nur vorbei ist, wähle „Turnier beenden“, dann bleibt es unter Vergangene gespeichert.</p>
        <div class="actions"><button class="cta danger" data-tudelok="${ev.id}">Ja, löschen</button><button class="cta ghost" data-tuedit="${ev.id}">Zurück</button></div>`); return true; }
    if (D.tudelok) { closeSheet(); T.id = null; T.det = null; act(() => rpc("tour_delete_event", { p_event: D.tudelok }), "Turnier gelöscht"); return true; }
    if (D.tushare) { shareSheet(D.tushare); return true; }
    if (D.tuqr) { qrSheet(D.tuqr, D.hall === undefined ? undefined : D.hall === "1"); return true; }
    if (D.tucp) { const ev = evOf(T.id); copy(D.tucp === "sign" ? linkSign(ev) : D.tucp === "beamer" ? linkBeamer(ev) : message(ev), D.tucp === "msg" ? "Nachricht kopiert ✓" : "Link kopiert ✓"); return true; }
    if (D.tulcp) { copy(linkList(T.det.lists.find(l => l.id === D.tulcp)), "Link kopiert ✓"); return true; }
    if (D.tulnew) { listSheet(null); return true; }
    if (D.tuledit) { listSheet(D.tuledit); return true; }
    if (D.tullock || D.tuforce) { b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); return true; }
    if (D.tulsave) { const nw = D.tulsave === "new", locked = $("[data-tullock]")?.getAttribute("aria-pressed") === "true";
      if (!val("#tul-name")) { err("#tul-err", "Bitte einen Namen für die Liste angeben."); return true; }
      if (!(+val("#tul-n") >= 1)) { err("#tul-err", "Bitte die Zahl der Plätze angeben."); return true; }
      sheetSave("#tul-err", () => rpc("tour_save_list", { p_id: nw ? null : D.tulsave, p_tournament: val("#tul-t") || T.tid, p_name: val("#tul-name"), p_places: Math.round(+val("#tul-n")), p_locked: locked }), "Namensliste gespeichert").then(() => { if (!$("#scrim")) shareSheet(T.id); }); return true; }
    if (D.tuadd) { addSheet(); return true; }
    if (D.tuaddok) { const P = (cur()?.partner === "fest" ? parsePairs : parseList)($("#tua-text").value);
      if (!P.length) { err("#tua-err", "Bitte mindestens einen Namen eintragen."); return true; }
      if (P.some(p => !p.ok)) { err("#tua-err", "Bitte bei allen Vor- und Nachnamen eintragen."); return true; }
      sheetSave("#tua-err", () => rpc("tour_staff_add", { p_tournament: D.tuaddok, p_people: P.map(({ ok, ...p }) => p), p_force: $("[data-tuforce]").getAttribute("aria-pressed") === "true" }), P.length === 1 ? "Spieler eingetragen" : `${P.length} Spieler eingetragen`); return true; }
    if (D.tunames) { const L = mine().filter(e => e.status === "angemeldet"); if (!L.length) toast("Noch keine Anmeldungen."); else copy(L.map(e => `${e.first_name} ${e.last_name}`).join("\n"), "Namen kopiert ✓"); return true; }
    if (D.tuentry) { entrySheet(D.tuentry); return true; }
    if (D.tuesave) { const p = { first_name: val("#tue-first"), last_name: val("#tue-last"), level: val("#tue-level"), gender: val("#tue-gender"), contact: val("#tue-contact") };
      if ($("#tue-t")) p.tournament_id = val("#tue-t");
      sheetSave("#tue-err", () => rpc("tour_update_entry", { p_id: D.tuesave, p_patch: p }), "Gespeichert ✓"); return true; }
    const upd = (id, p, msg) => act(() => rpc("tour_update_entry", { p_id: id, p_patch: p }), msg), en = id => T.det.entries.find(e => e.id === id);
    if (D.tucheck) { const e = en(D.tucheck); e.checked_in_at = e.checked_in_at ? null : new Date().toISOString(); b.setAttribute("aria-pressed", !!e.checked_in_at); upd(e.id, { checked_in: !!e.checked_in_at }); return true; }
    if (D.tupaid) { const e = en(D.tupaid); e.paid = !e.paid; b.setAttribute("aria-pressed", e.paid); upd(e.id, { paid: e.paid }); return true; }
    if (D.tuup) { closeSheet(); upd(D.tuup, { status: "angemeldet" }, "Ist dabei ✓"); return true; }
    if (D.tuout) { closeSheet(); upd(D.tuout, { status: "abgemeldet" }, "Abgemeldet – die Warteliste rückt nach"); return true; }
    if (D.tuunlock) { closeSheet(); upd(D.tuunlock, { unlock: true }, "Code entsperrt"); return true; }
    if (D.tuown) { copy(linkOwn(en(D.tuown)), "Link kopiert ✓"); return true; }
    if (D.tucourts) { courtsSheet(); return true; }
    if (D.tucadd) { const n = val("#tuc-name"); if (!n) { toast("Bitte einen Namen eingeben."); return true; } act(() => rpc("tour_save_court", { p_id: null, p_name: n, p_kind: val("#tuc-kind"), p_active: true }), "Feld hinzugefügt").then(ok => ok && courtsSheet()); return true; }
    if (D.tucact) { const c = T.courts.find(x => x.id === D.tucact); act(() => rpc("tour_save_court", { p_id: c.id, p_name: c.name, p_kind: c.kind, p_active: !c.active })).then(ok => ok && courtsSheet()); return true; }
    if (D.tucdel) { if (b.dataset.sure) act(() => rpc("tour_delete_court", { p_id: D.tucdel }), "Feld gelöscht").then(ok => ok && courtsSheet()); else { b.dataset.sure = "1"; b.textContent = "Löschen?"; } return true; }
    return false;
  }
  document.addEventListener("change", async e => {
    const el = e.target; if (!el.closest(".pb")) return;
    if (el.matches("[data-tulogof]") && el.files[0]) { try { T.logo = await readLogo(el.files[0]); const p = $("#tug-prev"); p.style.background = T.logo.dark ? "#111" : "#F7F5F3"; p.innerHTML = `<img src="${T.logo.url}" alt="" style="max-width:100%;max-height:90px">`; } catch (x) { err("#tug-err", x.message); } }
    else if (el.matches('#tuf-ts [data-k="mode"]')) { readTs(); const t = T.form.ts[+el.closest("[data-ti]").dataset.ti]; t.partner = TEAM_MODES.includes(t.mode) ? "fest" : "wechselnd"; redrawTs(); }
  });
  document.addEventListener("input", e => {
    const el = e.target; if (!el.closest(".pb")) return;
    if (el.matches("[data-tuq]")) { T.q = el.value; $("#tu-rows").innerHTML = rows(); }
    else if (el.matches("[data-tupq]")) { T.pq = el.value; const q = T.pq.trim().toLowerCase(); $("#tu-cards").innerHTML = cards(T.list.filter(x => phase(x) === "past" && (x.title + " " + fDate(x.starts_at)).toLowerCase().includes(q)).reverse()); }
    else if (el.matches("[data-tuparse]")) addPreview();
    else if (el.closest("[data-ti]") && (el.dataset.k === "max_players" || el.dataset.k === "courts")) {
      const box = el.closest("[data-ti]"), pr = forecast(+box.querySelector('[data-k="max_players"]').value, +box.querySelector('[data-k="courts"]').value);
      box.querySelector("[data-prog]").textContent = prog(pr);
    }
  });
  return { view, click };
}

/* ---------------------------------------------------------------- Englisch (gleiche Regeln wie I18N_EN in index.html) */
const en = {
  "Turniere": "Tournaments", "Turniere.": "Tournaments.", "Kommende": "Upcoming", "Kommende ({})": "Upcoming ({})", "Läuft gerade": "Live now", "Läuft gerade ({})": "Live now ({})", "Vergangene": "Past",
  "Neues Turnier": "New tournament", "Felder": "Courts", "Vergangene Turniere suchen": "Search past tournaments", "Noch nichts geplant.": "Nothing planned yet.", "Gerade läuft kein Turnier.": "No tournament is running.",
  "Noch keine vergangenen Turniere.": "No past tournaments yet.", "Lege das nächste Turnier an und verschicke den Anmelde-Link.": "Create the next tournament and send out the sign-up link.",
  "Turniere sind noch nicht eingerichtet.": "Tournaments aren't set up yet.", "Das Datenbank-Update für Turniere fehlt noch.": "The database update for tournaments is still missing.",
  "Damen": "Women", "Herren": "Men", "Mixed": "Mixed", "Offen": "Open to all", "{}, alle Level": "{}, all levels", "{}, Level unter {}": "{}, level under {}", "{}, Level ab {}": "{}, level {} and up", "{}, Level {} bis unter {}": "{}, level {} to under {}",
  "{}, Level {} bis unter {}, {}": "{}, level {} to under {}, {}", "{}, alle Level, {}": "{}, all levels, {}", "{}, alle Level · {}": "{}, all levels · {}", "{}, Level unter {} · {}": "{}, level under {} · {}", "{}, Level ab {} · {}": "{}, level {} and up · {}", "{}, Level {} bis unter {} · {}": "{}, level {} to under {} · {}",
  "Alle Level": "All levels", "Einsteiger": "Beginner", "Mittelstufe": "Intermediate", "Fortgeschritten": "Advanced", "Stark": "Strong", "Gruppen + KO": "Groups + knockout", "KO mit Trostrunde": "Knockout with consolation", "Champions-League-Modus": "Champions League format", "Jeder gegen jeden": "Round robin",
  "Abgesagt": "Cancelled", "Beendet": "Finished", "Anmeldung offen": "Sign-up open", "Anmeldung geschlossen": "Sign-up closed", "‹ Alle Turniere": "‹ All tournaments", "Links verschicken": "Send links", "QR-Aushang": "QR poster",
  "Für neues Datum kopieren": "Copy to a new date", "Dieses Turnier ist abgesagt.": "This tournament is cancelled.", "Die Anmeldung ist geschlossen. Neue Spieler kannst du hier weiter selbst eintragen.": "Sign-up is closed. You can still add players here yourself.",
  "angemeldet": "signed up", "warten": "waiting", "eingecheckt": "checked in", "Spieler hinzufügen": "Add players", "Namen kopieren": "Copy names", "Name oder Startnummer suchen": "Search name or start number",
  "Noch nicht da": "Not here yet", "Eingecheckt": "Checked in", "Warteliste": "Waiting list", "Abgemeldet": "Signed off", "Niemand gefunden.": "Nobody found.", "Noch keine Anmeldungen.": "No sign-ups yet.", "Alle sind da.": "Everyone is here.",
  "Noch niemand eingecheckt.": "Nobody checked in yet.", "Die Warteliste ist leer.": "The waiting list is empty.", "Niemand hat sich abgemeldet.": "Nobody has signed off.", "Level {} passt nicht": "Level {} doesn't fit", "Level {}": "Level {}", "Level fehlt": "Level missing",
  "Frau": "Woman", "Mann": "Man", "Warteliste Platz {}": "Waiting list no. {}", "Da": "Here", "Bezahlt": "Paid", "Nachrücken": "Move up", "Startnummer {}": "Start number {}", "Vorname": "First name", "Nachname": "Last name", "Playtomic-Level": "Playtomic level",
  "Spielt als": "Plays as", "Turnier": "Tournament", "Kontakt (Handy oder E-Mail)": "Contact (phone or email)",
  "Handy verloren oder gewechselt? Mit Startnummer {} und diesem Code kommt der Spieler wieder an seine Anmeldung:": "Lost or changed phone? With start number {} and this code the player gets back to their sign-up:",
  "Der Code ist nach 5 falschen Versuchen gesperrt.": "The code is locked after 5 wrong attempts.", "Code entsperren": "Unlock code", "Persönlichen Link kopieren": "Copy personal link", "Wieder anmelden": "Sign up again", "Abmelden": "Sign off",
  "Ein Name pro Zeile": "One name per line", "Vorname Nachname, dahinter das Playtomic-Level. Du kannst auch eine ganze Liste aus WhatsApp oder Excel einfügen.": "First name last name, then the Playtomic level. You can also paste a whole list from WhatsApp or Excel.",
  "Vorname Nachname, dahinter das Playtomic-Level. Beim Mixed am Ende w oder m. Du kannst auch eine ganze Liste aus WhatsApp oder Excel einfügen.": "First name last name, then the Playtomic level. For mixed add w or m at the end. You can also paste a whole list from WhatsApp or Excel.",
  "{} Person erkannt": "{} person recognised", "{} Personen erkannt": "{} people recognised", "Nachname fehlt:": "Last name missing:", "Auch ohne freien Platz eintragen": "Add even if full", "Eintragen": "Add",
  "Die Adresse der Gästeseite fehlt noch. Trage sie in app/config.js bei tournamentUrl ein (Anleitung im README unter „Turniere“).": "The address of the guest page is still missing. Enter it in app/config.js as tournamentUrl (see README, \"Turniere\").",
  "Links": "Links", "Anmelde-Link für alle": "Sign-up link for everyone", "Link kopieren": "Copy link", "Nachricht kopieren": "Copy message", "WhatsApp öffnen": "Open WhatsApp", "Namenslisten für Firmen und Gruppen": "Name lists for companies and groups",
  "Eine Person bekommt den Link und füllt alle Namen aus. Die Plätze sind so lange reserviert.": "One person gets the link and fills in all names. The spots stay reserved meanwhile.", "{} von {} eingetragen": "{} of {} filled in", "geschlossen": "closed", "Ändern": "Edit",
  "Neue Namensliste": "New name list", "Namensliste": "Name list", "Für wen?": "For whom?", "Reservierte Plätze": "Reserved spots", "Liste geschlossen": "List closed", "Geschlossen: Niemand kann die Liste mehr ändern, und nicht genutzte Plätze werden wieder frei.": "Closed: nobody can change the list any more, and unused spots become free again.",
  "Anmeldung": "Sign-up", "Check-in in der Halle": "Check-in at the venue", "Nur in der Halle aufhängen: Wer ihn am Turniertag scannt, ist eingecheckt. Neue Spieler können sich darüber auch anmelden.": "Only put this up at the venue: whoever scans it on the day is checked in. New players can sign up with it too.",
  "Für Plakate, Instagram und Beamer. Führt auf dieselbe Seite wie der Anmelde-Link.": "For posters, Instagram and the projector. Opens the same page as the sign-up link.", "Als Bild speichern": "Save as image",
  "Turnier bearbeiten": "Edit tournament", "z. B. Americano-Abend": "e.g. Americano night", "Ende (optional)": "End (optional)", "Weiteres Turnier am selben Tag": "Another tournament on the same day", "Zum Beispiel ein zweites Level oder ein späterer Zeitblock. Höchstens 3 starten zur selben Zeit.": "For example a second level or a later time slot. At most 3 can start at the same time.",
  "Auf der Startseite zeigen": "Show on the start page", "Anmeldeschluss": "Sign-up deadline", "Uhrzeit": "Time", "Infos für die Spieler": "Info for the players", "z. B. Startgeld, Treffpunkt, Bälle": "e.g. entry fee, meeting point, balls", "Mit Event verknüpfen (optional)": "Link to an event (optional)",
  "Turnier beenden": "Finish tournament", "Turnier absagen": "Cancel tournament", "Wieder öffnen": "Reopen", "Turnier {}": "Tournament {}", "Wer spielt?": "Who plays?", "Jedes Team besteht aus einer Frau und einem Mann. Die Plätze werden je zur Hälfte vergeben.": "Each team is one woman and one man. Half of the spots go to each.",
  "ab Level": "from level", "unter Level": "under level", "egal": "any", "Plätze": "Spots", "Doppelfelder": "Doubles courts", "Modus": "Format",  "Eigene Startzeit (sonst Beginn)": "Own start time (otherwise start)",
  "Trage Plätze und Felder ein, dann rechnet die App die Dauer aus.": "Enter spots and courts and the app works out the duration.", "Bei {} Spielen pro Person dauert das etwa {} Stunden ({} Runden zu {} Minuten).": "With {} matches per person this takes about {} hours ({} rounds of {} minutes).",
  "Turnier löschen?": "Delete tournament?", "Eine Anmeldung wird mit gelöscht. Das lässt sich nicht rückgängig machen. Wenn das Turnier nur vorbei ist, wähle „Turnier beenden“, dann bleibt es unter Vergangene gespeichert.": "One sign-up is deleted with it. This can't be undone. If the tournament is simply over, choose \"Finish tournament\" and it stays saved under Past.",
  "{} Anmeldungen werden mit gelöscht. Das lässt sich nicht rückgängig machen. Wenn das Turnier nur vorbei ist, wähle „Turnier beenden“, dann bleibt es unter Vergangene gespeichert.": "{} sign-ups are deleted with it. This can't be undone. If the tournament is simply over, choose \"Finish tournament\" and it stays saved under Past.",
  "{} Doppelfelder sind aktiv.": "{} doubles courts are active.", "Doppelfeld": "Doubles court", "Einzelfeld": "Singles court", "gesperrt": "blocked", "Sperren": "Block", "Freigeben": "Unblock", "Feld löschen": "Delete court", "Löschen?": "Delete?", "Neues Feld": "New court", "z. B. Feld 7": "e.g. Court 7", "Name": "Name", "Art": "Type", "Feld hinzufügen": "Add court",
  "Kopieren": "Copy", "Text markieren und kopieren.": "Select the text and copy it.", "Kopiert ✓": "Copied ✓", "Link kopiert ✓": "Link copied ✓", "Nachricht kopiert ✓": "Message copied ✓", "Namen kopiert ✓": "Names copied ✓", "Gespeichert ✓": "Saved ✓", "Ist dabei ✓": "Is in ✓", "Abgemeldet – die Warteliste rückt nach": "Signed off – the waiting list moves up",
  "Code entsperrt": "Code unlocked", "Turnier gespeichert": "Tournament saved", "Turnier gelöscht": "Tournament deleted", "Namensliste gespeichert": "Name list saved", "Spieler eingetragen": "Player added", "{} Spieler eingetragen": "{} players added", "Feld hinzugefügt": "Court added", "Feld gelöscht": "Court deleted", "z. B. Firma Müller": "e.g. Miller Ltd",
  "Bitte einen Titel eingeben.": "Please enter a title.", "Bitte Datum und Beginn angeben.": "Please enter date and start time.", "Das Level muss zwischen 0 und 7 liegen.": "The level must be between 0 and 7.", "Das Level muss zwischen 0 und 7 liegen, zum Beispiel 2,4.": "The level must be between 0 and 7, for example 2.4.", "Beim Level muss „ab“ kleiner sein als „unter“.": "\"From\" must be lower than \"under\".",
  "Ein Turnier braucht 4 bis 200 Plätze.": "A tournament needs 4 to 200 spots.", "Mixed braucht eine gerade Zahl an Plätzen.": "Mixed needs an even number of spots.", "Bitte eine gültige Zahl an Feldern eintragen.": "Please enter a valid number of courts.", "Bitte einen Namen für die Liste angeben.": "Please enter a name for the list.", "Bitte die Zahl der Plätze angeben.": "Please enter the number of spots.",
  "Bitte mindestens einen Namen eintragen.": "Please enter at least one name.", "Bitte bei allen Vor- und Nachnamen eintragen.": "Please enter first and last names for everyone.", "Bitte Vor- und Nachnamen angeben.": "Please enter first and last name.", "Höchstens 3 Turniere können zur selben Zeit starten.": "At most 3 tournaments can start at the same time.",
  "{} ist für dieses Turnier schon eingetragen.": "{} is already in this tournament.", "In diesem Turnier sind nur noch {} Plätze frei.": "Only {} spots are left in this tournament.", "Auf der Liste stehen schon {} Personen.": "There are already {} people on the list.", "Beim Mixed braucht die Liste eine gerade Zahl an Plätzen.": "For mixed the list needs an even number of spots.",
  "Beim Mixed bitte angeben, ob du als Frau oder als Mann spielst.": "For mixed please say whether you play as a woman or a man.", "Dieses Turnier ist nur für Damen.": "This tournament is for women only.", "Dieses Turnier ist nur für Herren.": "This tournament is for men only.", "Bitte zuerst nachrücken lassen.": "Please move them up first.",
  "Ein Turnier mit Anmeldungen kann nicht entfernt werden. Verschiebe die Spieler zuerst.": "A tournament with sign-ups can't be removed. Move the players first.", "Nur Manager und Admins dürfen Turniere bearbeiten.": "Only managers and admins can edit tournaments.", "Finale": "Final", "Statistik": "Statistics", "läuft": "live", "beendet": "finished", "Teilnehmer": "Participants", "Spielbetrieb": "Matches", "Sponsor-Logo": "Sponsor logo", "mit": "with", "Partner fehlt": "Partner missing",
  "Der Spielbetrieb konnte nicht geladen werden. Prüf deine Verbindung.": "The match area couldn't be loaded. Check your connection.",
  "Die Besten aus den anderen Turnieren spielen hier weiter. Du wählst sie im Spielbetrieb aus, wenn die Turniere davor beendet sind.": "The best from the other tournaments play on here. You pick them under Matches once the earlier tournaments are finished.",
  "Partner kommen in dieselbe Zeile, mit & dazwischen: Anna Schmidt, 2,4 & Ben Krause, 3,1": "Put partners on the same line with & in between: Anna Schmidt, 2.4 & Ben Krause, 3.1",
  "Beamer": "Projector", "Auf dem Rechner am Beamer öffnen. Die Seiten wechseln von allein.": "Open it on the computer at the projector. Pages change by themselves.", "Beamer öffnen": "Open projector page",
  "Helfer ohne App": "Helpers without the app", "Leiten das Turnier am Handy: Check-in, Ergebnisse, nächste Runde. Link und PIN am besten getrennt verschicken.": "They run the tournament on their phone: check-in, scores, next round. Best to send link and PIN separately.",
  "Zugang beendet": "Access ended", "Entsperren": "Unlock", "Beenden": "End", "Name des Helfers": "Helper's name", "Zugang anlegen": "Create access", "Zugang angelegt": "Access created",
  "Vorlage:": "Template:", "Finale mit den Besten anhängen": "Add a final with the best", "Als Vorlage speichern": "Save as template", "Hier spielen die Besten aus den anderen Turnieren. Eine eigene Anmeldung gibt es dafür nicht.": "The best from the other tournaments play here. There is no separate sign-up.",
  "Startzeit": "Start time", "Einzeln anmelden": "Sign up alone", "Zu zweit anmelden": "Sign up in pairs", "Das Turnier läuft schon. Kategorie, Modus und Partner lassen sich nicht mehr ändern.": "The tournament is already running. Category, format and partners can't be changed any more.",
  "Feste Teams: Spieler tragen ihren Partner gleich mit ein. Wer allein kommt, wird vor Ort gepaart.": "Fixed teams: players add their partner when signing up. Anyone coming alone is paired at the venue.", "Die Teams lost die Turnierleitung beim Start aus.": "The organisers draw the teams at the start.", "Partner wechseln in jeder Runde.": "Partners change every round.",
  "Bitte eine Startzeit für das Finale angeben.": "Please enter a start time for the final.", "Feste Teams brauchen eine gerade Zahl an Plätzen.": "Fixed teams need an even number of spots.", "Ein Finale braucht mindestens ein Turnier davor.": "A final needs at least one tournament before it.", "Ein Finale ist schon dabei.": "There is already a final.",
  "Beim nächsten Mal wählst du sie bei „Neues Turnier“ aus und trägst nur noch das Datum ein.": "Next time you pick it under \"New tournament\" and only enter the date.", "Name der Vorlage": "Template name", "Gespeicherte Vorlagen": "Saved templates", "Vorlage gespeichert": "Template saved", "Vorlage gelöscht": "Template deleted",
  "Erscheint auf Beamer, Anmeldeseite und Siegerbild. Am besten ein PNG mit durchsichtigem Hintergrund.": "Shown on the projector, sign-up page and winner image. A PNG with a transparent background works best.", "Bild auswählen": "Choose image", "Helle Logos bekommen automatisch eine dunkle Fläche.": "Light logos automatically get a dark background.",
  "Logo entfernen": "Remove logo", "Logo gespeichert": "Logo saved", "Logo entfernt": "Logo removed", "Bitte zuerst ein Bild auswählen.": "Please choose an image first.", "Dieses Bild lässt sich nicht öffnen.": "This image can't be opened.",
  "Aus allen beendeten Turnieren. Gleiche Namen zählen als eine Person.": "From all finished tournaments. Identical names count as one person.", "3 Monate": "3 months", "1 Jahr": "1 year", "2 Jahre": "2 years", "{} Abend, {} Spiele, {} gewonnen": "{} event, {} matches, {} won", "{} Abende, {} Spiele, {} gewonnen": "{} events, {} matches, {} won", "{}× Platz 1": "{}× 1st place", "{}× Top 3": "{}× top 3",
  "Noch keine beendeten Turniere.": "No finished tournaments yet.", "Beende ein Turnier im Spielbetrieb, dann steht es hier.": "Finish a tournament under Matches and it shows up here.",
  "Diese Anmeldung gibt es nicht mehr.": "This sign-up doesn't exist any more.", "Diesen Eintrag gibt es nicht mehr.": "This entry doesn't exist any more.", "Bitte 1 bis 200 Personen eintragen.": "Please enter 1 to 200 people.", "Bitte ein kleineres Bild als PNG oder JPG verwenden.": "Please use a smaller image as PNG or JPG.", "Dieses Turnier gibt es nicht.": "This tournament doesn't exist.", "Dieses Turnier gibt es nicht mehr.": "This tournament doesn't exist any more.", "Dieses Event gibt es nicht mehr.": "This event doesn't exist any more.", "Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.": "This tournament doesn't exist any more. Please reload the page.", "Ein Event braucht 1 bis 12 Turniere.": "An event needs 1 to 12 tournaments.", "Ein Finalblock braucht mindestens ein Turnier davor.": "A final needs at least one tournament before it.", "Der Name ist zu lang (höchstens 40 Zeichen).": "The name is too long (40 characters at most).", "Bitte nur den Namen eintragen, ohne Sonderzeichen oder Links.": "Please enter only the name, without special characters or links.", "Der Kontakt ist zu lang.": "The contact is too long.", "Bitte das Playtomic-Level angeben.": "Please enter the Playtomic level.", "{} {} ist für dieses Turnier schon eingetragen.": "{} {} is already signed up for this tournament.", "Das Turnier und die Warteliste sind voll.": "The tournament and the waiting list are full.", "Diese Liste gibt es nicht mehr.": "This list doesn't exist any more.", "Auf dieser Liste sind nur {} Plätze frei.": "This list only has {} free spots.", "Beim Mixed sind es höchstens {} Frauen und {} Männer.": "For mixed the limit is {} women and {} men.",
  "QR-Code konnte nicht geladen werden.": "The QR code couldn't be loaded.",
};

return { create, en, parseLine, parseList, parsePairs, forecast, levelText };
})();
