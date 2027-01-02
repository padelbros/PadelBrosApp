/* PadelBros App – Reiter „Turniere“: Anlegen, Namen eintragen, Anmeldung, Check-in, QR-Code, Vorlagen, Statistik.
   Der Spielbetrieb (Auslosung, Ergebnisse, Rangliste) steht in tour/live.js und wird erst beim Öffnen geladen.
   Eigene Datei, damit index.html nicht weiter wächst. index.html lädt sie vor dem Hauptskript,
   ruft create(…) mit seinen Hilfsfunktionen auf und bekommt { view, click } zurück.
   Daten: nur über die tour_-Funktionen der Datenbank (supabase/migrations/…_tournaments.sql).
   Die Gästeseite liegt in turnier/ und hat mit dieser App keine Verbindung. */
window.PBTournaments = (function () {
"use strict";

const CAT = { damen: "Damen", herren: "Herren", mixed: "Mixed", offen: "Offen" };
const MODE = { americano: "Americano", mexicano: "Mexicano", king: "King of the Court", gruppen_ko: "Gruppen + KO", ko: "KO mit Trostrunde", onepoint: "One Point Challenge",
  champions: "Champions-League-Modus", jeder: "Jeder gegen jeden" };
const TEAM_MODES = ["gruppen_ko", "ko", "onepoint", "champions", "jeder"];   // hier spielen feste Teams
const ROUND_MIN = 15;      // Prognose: Minuten pro Runde inklusive Wechsel
const GAMES = 4;           // Prognose: Spiele pro Person

const CSS = `
.pb .tu-top{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
.pb .tu-line{display:flex;justify-content:space-between;gap:12px;margin-top:8px;font-family:var(--cond);font-weight:600;font-size:17px;color:var(--text)}
.pb .tu-line b{font-variant-numeric:tabular-nums;white-space:nowrap}
.pb .tu-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)}
.pb .tu-row:last-child{border-bottom:0}
.pb .tu-no{flex:none;width:34px;text-align:center;font-family:var(--display);font-weight:800;font-size:19px;color:var(--ink)}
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
.pb .tu-nr{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:8px;align-items:center;margin-top:8px}
.pb .tu-nr b{text-align:right;font-family:var(--cond);font-weight:700;font-size:17px;color:var(--muted);font-variant-numeric:tabular-nums}
.pb .tu-nr input{width:100%;min-height:48px;border:1.5px solid var(--line);border-radius:12px;padding:8px 14px;font-size:17px;background:#fff;color:var(--ink)}
.pb .tu-nr input.twice{border-color:var(--need)}
.pb .tu-nr .wm{display:flex;gap:4px}.pb .tu-nr .wm .tu-btn{min-width:44px;padding:4px 6px}.pb .tu-nr .wm .tu-btn[aria-pressed="true"]{background:var(--ink);border-color:var(--ink)}
.pb .tu-nr .lv{width:74px;padding:8px 6px;text-align:center}.pb .tu-nr .ex{display:flex;gap:6px;align-items:center}.pb .tu-nr.two .ex{grid-column:2/-1}
.pb .tu-team{margin:18px 0 0;font-family:var(--cond);font-weight:700;font-size:18px;color:var(--ink)}
.pb .tu-step{display:grid;grid-template-columns:56px minmax(0,110px) 56px;gap:8px}
.pb .tu-step button{min-height:56px;border:1.5px solid var(--line);border-radius:14px;background:#fff;font-family:var(--display);font-weight:800;font-size:26px;color:var(--ink)}
.pb .tu-step input{width:100%;min-height:56px;text-align:center;border:1.5px solid var(--line);border-radius:14px;font-family:var(--display);font-weight:800;font-size:26px;color:var(--ink);background:#fff}
.pb .tu-big{font-family:var(--display);font-weight:800;font-size:30px;letter-spacing:.04em;color:var(--ink)}
.pb .tu-back{background:none;border:0;padding:8px 0;font-family:var(--cond);font-weight:700;font-size:17px;color:var(--ink)}`;

/* ---------------------------------------------------------------- reine Funktionen (ohne Oberfläche) */
// „Mika“, „Mika Schmidt“ oder „Mika Schmidt, w“ – auch aus Excel (Tabulatoren) oder WhatsApp mit Nummerierung.
// „Mika Schmidt, 2,4“ liefert auch das Level, gebraucht wird es nur, wenn es beim Turnier eingeschaltet ist. Telefon und E-Mail fallen weg. Gleiche Regeln in turnier/index.html.
function parseLine(line) {
  let s = String(line).replace(/\S+@\S+/g, " ").replace(/\+?\d[\d /-]{6,}/g, " ").replace(/\t+/g, " , ").replace(/^\s*(?:\d{1,3}\s*[.)]?\s+|\d{1,3}[.)]|[-–•*]\s*)/, "").trim(), gender = null, level = "", m;
  const words = x => x.replace(/[,;()]/g, " ").trim().split(/\s+/).filter(Boolean);
  const takeG = () => {                                     // „Mika M“ ist ein Name, „Mika Meier M“ und „Mika, m“ nicht
    if (gender || !(m = s.match(/(^|[\s,;(])([wmf])\)?[\s,;]*$/i))) return;
    if (!/[,;(]\s*$/.test(s.slice(0, m.index + m[1].length)) && words(s.slice(0, m.index).replace(/\d[.,]\d{1,2}/g, " ")).length < 2) return;
    gender = m[2].toLowerCase() === "m" ? "m" : "w"; s = s.slice(0, m.index).trim();
  };
  const takeL = (_, l) => { if (+l.replace(",", ".") <= 7) level = l.replace(",", "."); return ""; };
  takeG(); s = s.replace(/[\s,;(]*\b(\d[.,]\d{1,2})\)?[\s,;]*$/, takeL).replace(/\s*[,;(]\s*(\d)\)?[\s,;]*$/, takeL); takeG();
  const w = words(s), v = w.findIndex((x, i) => i > 0 && i < w.length - 1 && /^(von|van|vom|zu|zum|zur|de|del|di|da|dos|el|al|la|le)$/i.test(x)), cut = w.length < 2 ? w.length : v > 0 ? v : w.length - 1;   // „von der Heide“
  return w.length ? { first_name: w.slice(0, cut).join(" "), last_name: w.slice(cut).join(" "), gender, level } : null;
}
// Eine eingefügte Liste: ein Name pro Zeile, Paare mit & dazwischen, oder alles mit Kommas in einer Zeile
function parseList(t) {
  let L = String(t).split(/\r?\n/).filter(l => l.trim()); const K = L.length === 1 ? L[0].split(/[,;]/).map(x => x.trim()).filter(Boolean) : [];
  if (K.length > 2 && K.every(x => /\p{L}{2}/u.test(x))) L = K;
  return L.flatMap(l => l.split(/\s+(?:&|\+|und)\s+|\s*&\s*/)).map(parseLine).filter(Boolean);
}
const num = v => v == null || v === "" ? "" : String(Number(v)).replace(".", ",");      // 2.4 → „2,4“
const fullName = e => [e.first_name, e.last_name].filter(Boolean).join(" ");
// Wie lange dauert es, bis alle GAMES Spiele haben? 4 Personen pro Feld.
function forecast(players, courts, games = GAMES) {
  const c = Math.min(courts, Math.floor(players / 4)); if (c < 1) return null;
  const rounds = Math.max(games, Math.ceil(players * games / (4 * c)));
  return { rounds, minutes: rounds * ROUND_MIN };
}
/* ---------------------------------------------------------------- Oberfläche */
function create(X) {
  const { st, esc, fmt, fTime, berlin, isoParts, openSheet, closeSheet, toast, friendly, render, canManage, toTop } = X;
  const $ = s => document.querySelector(".pb " + s);
  const T = st.tour = { tab: "next", list: null, courts: [], id: null, det: null, tid: null, f: "alle", q: "", pq: "", form: null, seg: "leute", tpl: [], names: null };
  document.head.appendChild(Object.assign(document.createElement("style"), { textContent: CSS }));

  const rpc = async (fn, args) => { const { data, error } = await st.api.sb.rpc(fn, args); if (error) throw error; return data; };
  const base = () => String(window.PB_CONFIG?.tournamentUrl || "").replace(/\/+$/, "");
  const linkSign = ev => `${base()}/?e=${ev.slug}`,
    linkList = l => `${base()}/#l=${l.token}`, linkOwn = e => `${base()}/#p=${e.token}`, linkBeamer = ev => `${base()}/beamer.html?e=${ev.slug}`, linkHelp = h => `${base()}/leitung.html#h=${h.token}`;
  const fDate = d => fmt(d, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
  const endOf = ev => new Date(ev.ends_at || new Date(ev.starts_at).getTime() + 8 * 36e5);
  const phase = ev => ev.status !== "geplant" ? "past" : ev.tournaments.some(t => t.play === "laeuft") && endOf(ev) > new Date(Date.now() - 12 * 36e5) ? "live" : endOf(ev) < new Date() ? "past" : new Date(ev.starts_at) <= new Date() ? "live" : "next";
  const evOf = id => T.list?.find(e => e.id === id);
  const sum = (ev, k) => ev.tournaments.reduce((n, t) => n + Number(t[k]), 0);
  const tName = t => t.final ? "Finale" : t.label ? (t.category === "offen" ? t.label : `${t.label}, ${CAT[t.category]}`) : CAT[t.category];
  const head = t => `<span>${esc(tName(t))}</span> · <span>${MODE[t.mode]}</span>`;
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
      .finally(() => { T.loading = false; if (st.view === "turniere" || st.view === "club") render(true); });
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
    if (T.missing) return '<div class="wrap"><div class="empty"><b>Turniere sind noch nicht eingerichtet.</b>Das Datenbank-Update für Turniere fehlt noch.</div></div>';
    const ev = T.id && evOf(T.id); if (ev) return detail(ev);
    T.id = null;
    const by = { next: [], live: [], past: [] }; for (const e of T.list) by[phase(e)].push(e);
    by.past.reverse();
    const q = T.pq.trim().toLowerCase(), L = T.tab === "past" && q ? by.past.filter(e => (e.title + " " + fDate(e.starts_at)).toLowerCase().includes(q)) : by[T.tab];
    const tab = (k, l) => `<button class="chip" aria-pressed="${T.tab === k}" data-tutab="${k}">${l}${by[k].length && k !== "past" ? ` (${by[k].length})` : ""}</button>`;
    return `<div class="wrap">
      <div class="chips" style="margin:0 0 12px">${tab("next", "Kommende")}${tab("live", "Läuft")}${tab("past", "Vergangene")}</div>
      ${canManage() ? '<div class="tu-top"><button class="cta small primary" data-tunew="1">Neues Turnier</button><button class="cta small ghost" data-tucourts="1">Felder</button><button class="cta small ghost" data-tustats="1">Statistik</button></div>' : '<div class="tu-top"><button class="cta small ghost" data-tustats="1">Statistik</button></div>'}
      ${T.tab === "past" && by.past.length > 5 ? `<input class="search" data-tupq placeholder="Vergangene Turniere suchen" value="${esc(T.pq)}">` : ""}
      <div id="tu-cards">${cards(L)}</div></div>`;
  }
  const cards = L => L.length ? L.map(card).join("") : `<div class="empty"><b>${{ next: "Noch nichts geplant.", live: "Gerade läuft kein Turnier.", past: "Noch keine vergangenen Turniere." }[T.tab]}</b>${T.tab === "next" && canManage() ? "Lege das nächste Turnier an und trage die Namen ein." : ""}</div>`;
  function card(ev) {
    const p = phase(ev), stat = ev.status === "abgesagt" ? "Abgesagt" : p === "past" ? "Beendet" : p === "live" ? "Läuft gerade" : signOpen(ev) ? "Anmeldung offen" : "Geplant";
    return `<button class="card ${ev.status === "abgesagt" ? "st-abgesagt" : p === "live" ? "st-bewerber" : p === "past" ? "st-ersetzt" : "st-voll"}" data-tuopen="${ev.id}"><span class="edge"></span>${X.photosOf("tour_event_id", ev.id).slice(0, 1).map(p => `<span class="cover"><img data-ph="${esc(p.path)}" alt=""></span>`).join("")}
      <span class="body" style="display:block"><span class="eyebrow" style="display:block">${fDate(ev.starts_at)}, ${fTime(ev.starts_at)} Uhr</span>
      <span class="team" style="display:block;margin-top:4px" data-notr>${esc(ev.title)}</span>
      ${ev.tournaments.map(t => `<span class="tu-line"><span>${esc(tName(t))}</span><b>${t.play === "laeuft" ? "<span>läuft</span>" : t.play === "fertig" ? "<span>beendet</span>" : t.final ? "" : `${t.signed}/${t.max_players}${+t.waiting ? ` +${t.waiting}` : ""}`}</b></span>`).join("")}
      <span class="status"><i></i>${stat}</span></span></button>`;
  }
  const signOpen = ev => ev.status === "geplant" && ev.signup_open && (!ev.signup_until || new Date(ev.signup_until) > new Date());

  // ---------- Ein Event mit Teilnehmern
  function detail(ev) {
    if (!T.det) { start(); return '<div class="loading">Lädt …</div>'; }
    if (!ev.tournaments.some(t => t.id === T.tid)) T.tid = ev.tournaments[0]?.id;
    const has = st => mine().some(e => e.status === st);
    const m = canManage(), f = (k, l) => `<button class="chip" aria-pressed="${T.f === k}" data-tuf="${k}">${l}</button>`;
    const seg = `<div class="chips" style="margin:0 0 16px"><button class="chip" aria-pressed="${T.seg === "leute"}" data-tuseg="leute">Teilnehmer</button><button class="chip" aria-pressed="${T.seg === "spiel"}" data-tuseg="spiel">Spielbetrieb</button></div>`;
    if (T.seg === "spiel") { queueMicrotask(mountLive); return `<div class="wrap"><button class="tu-back" data-tuback="1">‹ Alle Turniere</button><h1 class="display sm" data-notr style="overflow-wrap:anywhere;font-size:clamp(30px,7vw,46px)">${esc(ev.title)}</h1>${seg}<div id="tu-live"></div></div>`; }
    return `<div class="wrap"><button class="tu-back" data-tuback="1">‹ Alle Turniere</button>
      <h1 class="display sm" data-notr style="overflow-wrap:anywhere">${esc(ev.title)}</h1>
      <p class="intro">${fDate(ev.starts_at)}, ${fTime(ev.starts_at)}${ev.ends_at ? `–${fTime(ev.ends_at)}` : ""} Uhr</p>
      <div class="tu-top"><button class="cta primary small" data-tuqr="${ev.id}">QR-Code</button><button class="cta dark small" data-tushare="${ev.id}">Links und Beamer</button>
        ${m ? `<button class="cta ghost small" data-tuedit="${ev.id}">Bearbeiten</button><button class="cta ghost small" data-tucopy="${ev.id}">Für neues Datum kopieren</button><button class="cta ghost small" data-tulogo="${ev.id}">Logo und Fotos</button>` : ""}</div>${seg}
      ${ev.status === "abgesagt" ? '<p class="note">Dieses Turnier ist abgesagt.</p>' : ""}
      ${ev.tournaments.length > 1 ? `<div class="chips" style="margin:0 0 14px;flex-wrap:wrap">${ev.tournaments.map(t => `<button class="chip" aria-pressed="${T.tid === t.id}" data-tut="${t.id}">${esc(tName(t))}${new Date(t.starts_at).getTime() !== new Date(ev.starts_at).getTime() ? `, ${fTime(t.starts_at)}` : ""}</button>`).join("")}</div>` : ""}
      <div id="tu-sum">${sums()}</div>
      ${cur()?.final ? "" : `<div class="tu-top" style="margin-top:14px"><button class="cta primary small" data-tuadd="1">${mine().length ? "Namen bearbeiten" : "Namen eintragen"}</button>${mine().length ? '<button class="cta ghost small" data-tunames="1">Namen kopieren</button>' : ""}</div>
      ${mine().length > 12 ? `<input class="search" data-tuq placeholder="Name oder Startnummer suchen" value="${esc(T.q)}" autocomplete="off">` : ""}
      ${mine().length ? `<div class="chips" style="margin:0 0 12px;flex-wrap:wrap">${f("alle", "Alle")}${f("fehlt", "Noch nicht da")}${f("da", "Eingecheckt")}${has("warteliste") || T.f === "warte" ? f("warte", "Warteliste") : ""}${has("abgemeldet") || T.f === "ab" ? f("ab", "Abgemeldet") : ""}</div>` : ""}
      <div class="list" id="tu-rows">${rows()}</div>`}</div>`;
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
    return `<p class="lead" style="margin-bottom:10px">${head(t)}</p><div class="tsum"${+t.waiting ? "" : ' style="grid-template-columns:1fr 1fr"'}><div><b>${t.signed}/${t.max_players}</b><span>Spieler</span></div>
      ${+t.waiting ? `<div><b class="bad">${t.waiting}</b><span>warten</span></div>` : ""}<div><b class="${+t.checked_in && t.checked_in === t.signed ? "ok" : ""}">${t.checked_in}</b><span>eingecheckt</span></div></div>`;
  }
  const mate = e => e.team_no && T.det.entries.find(x => x.id !== e.id && x.team_no === e.team_no && x.tournament_id === e.tournament_id);
  const mine = () => (T.det?.entries || []).filter(e => e.tournament_id === T.tid);
  function rows() {
    const t = cur(), q = T.q.trim().toLowerCase(), wait = mine().filter(e => e.status === "warteliste").sort((a, b) => a.created_at.localeCompare(b.created_at) || a.start_no - b.start_no);
    let L = T.f === "warte" ? wait : mine().filter(e => ({ alle: e.status !== "abgemeldet", fehlt: e.status === "angemeldet" && !e.checked_in_at, da: !!e.checked_in_at, ab: e.status === "abgemeldet" })[T.f]);
    if (q) L = L.filter(e => String(e.start_no) === q || fullName(e).toLowerCase().includes(q));
    if (!L.length) return `<div class="li"><span class="n" style="color:var(--muted)">${q ? "Niemand gefunden." : { alle: "Noch keine Namen eingetragen.", fehlt: "Alle sind da.", da: "Noch niemand eingecheckt.", warte: "Die Warteliste ist leer.", ab: "Niemand hat sich abgemeldet." }[T.f]}</span></div>`;
    const lists = Object.fromEntries((T.det.lists || []).map(l => [l.id, l.name]));
    return L.map(e => {
      const w = e.status === "warteliste" ? wait.indexOf(e) + 1 : 0;
      const sub = [t.use_level && e.level != null ? `<span>Level ${num(e.level)}</span>` : "", t.category === "mixed" || t.category === "offen" ? (e.gender ? `<span>${e.gender === "w" ? "Frau" : "Mann"}</span>` : "") : "", w ? `<span>Warteliste Platz ${w}</span>` : "",
        t.partner === "fest" && e.status !== "abgemeldet" ? (mate(e) ? `<span>mit</span> <span data-notr>${esc(fullName(mate(e)))}</span>` : '<span class="warn">Partner fehlt</span>') : "",
        e.list_id && lists[e.list_id] ? `<span data-notr>${esc(lists[e.list_id])}</span>` : ""].filter(Boolean).join(" · ");
      return `<div class="tu-row${e.status === "abgemeldet" ? " out" : ""}"><span class="tu-no">${e.start_no}</span>
        <button class="tu-name" data-tuentry="${e.id}"><span data-notr>${esc(fullName(e))}</span>${sub ? `<small>${sub}</small>` : ""}</button>
        ${e.status === "angemeldet" ? `<button class="tu-btn" aria-pressed="${e.paid}" data-tupaid="${e.id}" aria-label="Bezahlt">€</button><button class="tu-btn" aria-pressed="${!!e.checked_in_at}" data-tucheck="${e.id}">Da</button>`
          : e.status === "warteliste" ? `<button class="tu-btn" data-tuup="${e.id}">Nachrücken</button>` : ""}</div>`;
    }).join("");
  }

  // ---------- Einen Spieler bearbeiten
  function entrySheet(id) {
    const e = T.det.entries.find(x => x.id === id), ev = evOf(T.id); if (!e) return;
    openSheet(`<h2 data-notr style="font-size:34px;overflow-wrap:anywhere">${esc(fullName(e))}</h2>
      <p class="sub">Startnummer ${e.start_no}</p>
      <div class="tu-two"><label class="field"><span>Vorname</span><input id="tue-first" maxlength="40" value="${esc(e.first_name)}"></label>
        <label class="field"><span>Nachname (freiwillig)</span><input id="tue-last" maxlength="40" value="${esc(e.last_name)}"></label></div>
      ${ev.tournaments.some(t => t.use_level) ? `<label class="field"><span>Playtomic-Level</span><input id="tue-level" inputmode="decimal" maxlength="4" value="${num(e.level)}"></label>` : ""}
      ${ev.tournaments.some(t => t.category === "mixed") || e.gender ? `<label class="field"><span>Spielt als</span><select id="tue-gender"><option value="">–</option><option value="w" ${e.gender === "w" ? "selected" : ""}>Frau</option><option value="m" ${e.gender === "m" ? "selected" : ""}>Mann</option></select></label>` : ""}
      ${ev.tournaments.length > 1 ? `<label class="field"><span>Turnier</span><select id="tue-t">${ev.tournaments.filter(t => !t.final).map(t => `<option value="${t.id}" ${t.id === e.tournament_id ? "selected" : ""}>${esc(tName(t))}</option>`).join("")}</select></label>` : ""}
      <label class="field"><span>Kontakt (Handy oder E-Mail)</span><input id="tue-contact" maxlength="120" value="${esc(e.contact || "")}"></label>
      ${base() && e.source === "link" ? `<button class="cta ghost block" data-tuown="${e.id}">Persönlichen Link kopieren</button>` : ""}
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

  // ---------- Namen eintragen: Spielerzahl festlegen, dann erscheint für jeden ein Feld
  function namesSheet(tid = T.tid, next = false) {
    const t = evOf(T.id)?.tournaments.find(x => x.id === tid); if (!t || t.final) return;
    const L = T.det.entries.filter(e => e.tournament_id === t.id && e.status === "angemeldet");
    if (t.partner === "fest") L.sort((a, b) => (a.team_no ?? 1e9) - (b.team_no ?? 1e9) || a.start_no - b.start_no);
    const rows = L.map(e => ({ id: e.id, name: fullName(e), was: e, gender: e.gender || "", level: num(e.level) }));
    T.names = { t, next, n: Math.max(t.max_players, rows.length), rows }; while (T.names.rows.length < T.names.n) rows.push({ id: "", name: "", gender: "" });
    openSheet(`<h2>Wer spielt mit?</h2><p class="sub">${head(t)}</p>
      <label class="field" style="margin-bottom:6px" for="tun-n"><span>Anzahl Spieler</span></label>
      <div class="tu-step"><button data-tunstep="-1" aria-label="Weniger Spieler">−</button><input id="tun-n" type="number" inputmode="numeric" min="4" max="200" value="${T.names.n}"><button data-tunstep="1" aria-label="Mehr Spieler">+</button></div>
      <p class="tu-prev" style="margin-top:12px">Der Vorname reicht. Eine ganze Liste aus WhatsApp, Excel oder Playtomic kannst du in das erste Feld einfügen.</p>${t.use_level ? '<p class="tu-prev" style="margin-top:6px">Hinter den Namen kommt das Playtomic-Level, wenn du es kennst.</p>' : ""}
      <div id="tun-rows">${nameRows()}</div>
      <p class="tu-prev" id="tun-count" style="margin-top:12px">${nameCount()}</p><p class="err hidden" id="tun-err"></p>
      <div class="actions"><button class="cta primary" data-tunok="1">Speichern</button><button class="cta ghost" data-close>Abbrechen</button></div>`);
  }
  const even = t => t.category === "mixed" || t.partner === "fest";
  function nameRows() {
    const { t, rows } = T.names;
    return rows.map((r, i) => `${t.partner === "fest" && i % 2 === 0 ? `<p class="tu-team">Team ${i / 2 + 1}</p>` : ""}<div class="tu-nr${t.use_level && t.category === "mixed" ? " two" : ""}"><b>${i + 1}</b><input data-tunr="${i}" maxlength="81" value="${esc(r.name)}" aria-label="Name ${i + 1}" autocomplete="off" autocapitalize="words" enterkeyhint="next" data-notr>
      <span class="ex">${t.use_level ? `<input class="lv" data-tunl="${i}" inputmode="decimal" maxlength="4" value="${esc(r.level || "")}" placeholder="Level" aria-label="Level ${i + 1}" data-notr>` : ""}${t.category === "mixed" ? `<span class="wm">${[["w", "Frau"], ["m", "Mann"]].map(([k, l]) => `<button class="tu-btn" data-tung="${k}" data-i="${i}" aria-pressed="${r.gender === k}" aria-label="${l}">${k.toUpperCase()}</button>`).join("")}</span>` : ""}</span></div>`).join("");
  }
  const nameCount = () => { const k = T.names.rows.filter(r => r.name.trim()).length; return `${k} von ${T.names.n} Namen eingetragen`; };
  function setCount(n) {                                   // Felder dazu oder weg. Ausgefüllte Felder verschwinden nie von allein.
    const N = T.names, full = N.rows.filter(r => r.name.trim() || r.id).length; n = Math.round(+n) || N.n; if (even(N.t) && n % 2) n += n > N.n ? 1 : -1; n = Math.min(200, Math.max(4, n));
    const e = $("#tun-err"); e.classList.add("hidden");
    if (n < full) { err("#tun-err", `Es stehen schon ${full} Namen da. Leere zuerst ein Feld.`); n = Math.max(full + (even(N.t) ? full % 2 : 0), 4); }
    for (let i = N.rows.length - 1; i >= 0 && N.rows.length > n; i--) if (!N.rows[i].name.trim() && !N.rows[i].id) N.rows.splice(i, 1);
    while (N.rows.length < n) N.rows.push({ id: "", name: "", gender: "" });
    N.n = n; $("#tun-n").value = n; $("#tun-rows").innerHTML = nameRows(); $("#tun-count").textContent = nameCount();
  }
  function pasteNames(i, text) {                            // ab dem Feld, in das eingefügt wurde, der Reihe nach in die leeren Felder
    const L = parseList(text); if (L.length < 2) return false; const N = T.names;
    const free = N.rows.map((r, k) => k).filter(k => k >= i && (k === i || !N.rows[k].name.trim())), need = N.rows.length + L.length - free.length;
    if (need > 200) { err("#tun-err", "Mehr als 200 Spieler gehen nicht."); return true; }
    if (L.length > free.length) { const was = N.n; setCount(need); free.push(...N.rows.map((r, k) => k).slice(was)); toast(`Anzahl auf ${N.n} erhöht`); }
    L.forEach((p, k) => { const r = N.rows[free[k]]; r.name = fullName(p); if (p.gender) r.gender = p.gender; if (p.level) r.level = num(p.level); });
    $("#tun-rows").innerHTML = nameRows(); $("#tun-count").textContent = nameCount(); return true;
  }
  function saveNames() {
    const { t, rows, next } = T.names, n = +$("#tun-n").value; if (n !== T.names.n) setCount(n);
    const seen = new Map(), key = r => r.name.trim().replace(/\s+/g, " ").toLowerCase(); let twice = null;
    rows.forEach((r, i) => { const k = key(r); if (!k) return; if (seen.has(k)) twice ??= [seen.get(k), i]; else seen.set(k, i); });
    document.querySelectorAll("#tun-rows [data-tunr]").forEach((el, i) => el.classList.toggle("twice", !!twice?.includes(i)));
    if (twice) { const v = rows[twice[1]].name.trim(); err("#tun-err", `${v} steht zweimal da. Schreib zum Unterscheiden einen Buchstaben dazu, zum Beispiel „${v} S.“`); return document.querySelector(`[data-tunr="${twice[1]}"]`)?.focus(); }
    if (t.category === "mixed") { const k = rows.findIndex(r => r.name.trim() && !r.gender); if (k >= 0) return err("#tun-err", `Bitte bei ${rows[k].name.trim()} noch W oder M antippen.`); }
    if (t.use_level) { const k = rows.findIndex(r => r.name.trim() && r.level && !(/^\d([.,]\d{1,2})?$/.test(r.level.trim()) && +r.level.replace(",", ".") <= 7)); if (k >= 0) { err("#tun-err", "Das Level muss zwischen 0 und 7 liegen, zum Beispiel 2,4."); return document.querySelector(`[data-tunl="${k}"]`)?.focus(); } }
    const people = rows.map((r, i) => { const nm = r.name.trim(), same = r.was && fullName(r.was) === nm, p = same ? r.was : parseLine(nm) || { first_name: "", last_name: "" };
      return { id: r.id, first_name: p.first_name, last_name: p.last_name, gender: r.gender, level: t.use_level ? r.level || p.level || "" : "", team: t.partner === "fest" && rows[i ^ 1]?.name.trim() ? `t${i >> 1}` : "" }; }).filter(p => p.id || p.first_name);
    const more = next && evOf(T.id).tournaments.find(x => !x.final && x.id !== t.id && !+x.signed && x.sort > t.sort);
    sheetSave("#tun-err", () => rpc("tour_save_names", { p_t: t.id, p_count: T.names.n, p_people: people }), "Namen gespeichert").then(() => { if (!$("#scrim") && more) { T.tid = more.id; render(true); namesSheet(more.id, true); } });
  }

  // ---------- Links verschicken
  const noBase = '<p class="note">Die Adresse der Gästeseite fehlt noch. Trage sie in app/config.js bei tournamentUrl ein (Anleitung im README unter „Turniere“).</p>';
  function message(ev) {
    const free = ev.tournaments.filter(t => !t.final).reduce((n, t) => n + Number(t.free), 0), self = signOpen(ev);
    return [`🎾 ${ev.title}`, `${fmt(ev.starts_at, { weekday: "long", day: "numeric", month: "long" })}, ${fTime(ev.starts_at)} Uhr`,
      ...(ev.tournaments.length > 1 ? ev.tournaments.map(t => `• ${tName(t)} (${MODE[t.mode]})${new Date(t.starts_at).getTime() !== new Date(ev.starts_at).getTime() ? `, Start ${fTime(t.starts_at)} Uhr` : ""}`) : []),
      ...(self ? [free > 0 ? `Noch ${free} ${free === 1 ? "Platz" : "Plätze"} frei.` : "Alle Plätze sind belegt, es gibt eine Warteliste."] : []), "",
      self ? `Hier anmelden: ${linkSign(ev)}` : `Am Turniertag hier den eigenen Namen auswählen: ${linkSign(ev)}`].join("\n");
  }
  function shareSheet(id) {
    const ev = evOf(id), L = T.det?.lists || [], tOf = l => ev.tournaments.find(t => t.id === l.tournament_id);
    const used = l => T.det.entries.filter(e => e.list_id === l.id && e.status === "angemeldet").length;
    openSheet(`<h2>Links und Beamer</h2>${base() ? `
      <h3 class="sec">Link für die Spieler</h3><p class="tu-prev" style="margin-bottom:10px">${signOpen(ev) ? "Hier melden sich die Spieler selbst an. Am Turniertag wählen sie hier ihren Namen aus." : "Am Turniertag wählen die Spieler hier ihren Namen aus und sehen dann ihr Feld. Der QR-Code führt auf dieselbe Seite."}</p><span class="tu-link" data-notr>${esc(linkSign(ev))}</span>
      <div class="tu-top" style="margin-top:10px"><button class="cta primary small" data-tucp="sign">Link kopieren</button><button class="cta ghost small" data-tucp="msg">Nachricht kopieren</button>
        <a class="cta ghost small" style="text-decoration:none" href="https://wa.me/?text=${encodeURIComponent(message(ev))}" target="_blank" rel="noopener">WhatsApp öffnen</a></div>` : noBase}
      ${base() ? `<h3 class="sec">Beamer</h3><p class="tu-prev">Auf dem Rechner am Beamer öffnen. Die Seiten wechseln von allein.</p><div class="tu-top" style="margin-top:10px"><button class="cta ghost small" data-tucp="beamer">Link kopieren</button><a class="cta ghost small" style="text-decoration:none" href="${esc(linkBeamer(ev))}" target="_blank" rel="noopener">Beamer öffnen</a></div>
      <h3 class="sec">Helfer ohne App</h3><p class="tu-prev">Leiten das Turnier am Handy: Check-in, Ergebnisse, nächste Runde. Link und PIN am besten getrennt verschicken.</p>
      ${T.det?.helpers?.length ? `<div class="list" style="margin-top:10px">${T.det.helpers.map(h => `<div class="li"><span class="n"><span data-notr>${esc(h.name)}</span><small>${h.active ? `<span>PIN ${esc(h.pin)}</span>${h.tries >= 5 ? " · <span>gesperrt</span>" : ""}` : "<span>Zugang beendet</span>"}</small></span>${h.active ? `<button class="tu-btn" data-tuhcp="${h.id}">Link kopieren</button>` : ""}${canManage() ? `<button class="tu-btn" data-tuhact="${h.id}">${!h.active ? "Freigeben" : h.tries >= 5 ? "Entsperren" : "Beenden"}</button>` : ""}</div>`).join("")}</div>` : ""}
      ${canManage() ? '<div class="tu-two" style="align-items:end"><label class="field"><span>Name des Helfers</span><input id="tuh-name" maxlength="60"></label><button class="cta ghost" style="margin-bottom:2px" data-tuhadd="1">Zugang anlegen</button></div>' : ""}` : ""}
      <h3 class="sec">Namenslisten für Firmen und Gruppen</h3>
      <p class="tu-prev">Eine Person bekommt den Link und füllt alle Namen aus. Die Plätze sind so lange reserviert.</p>
      ${L.length ? `<div class="list" style="margin-top:10px">${L.map(l => `<div class="li"><span class="n"><span data-notr>${esc(l.name)}</span><small><span>${used(l)} von ${l.places} eingetragen</span>${l.locked ? " · <span>geschlossen</span>" : ""}${ev.tournaments.length > 1 && tOf(l) ? ` · <span>${esc(tName(tOf(l)))}</span>` : ""}</small></span>
        ${base() ? `<button class="tu-btn" data-tulcp="${l.id}">Link kopieren</button>` : ""}${canManage() ? `<button class="tu-btn" data-tuledit="${l.id}">Ändern</button>` : ""}</div>`).join("")}</div>` : ""}
      ${canManage() ? '<button class="cta ghost block" style="margin-top:12px" data-tulnew="1">Neue Namensliste</button>' : ""}
      <div class="actions"><button class="cta ghost" data-close>Schließen</button></div>`);
  }
  function listSheet(id) {
    const l = id ? T.det.lists.find(x => x.id === id) : null, ev = evOf(T.id);
    openSheet(`<h2>${l ? "Namensliste" : "Neue Namensliste"}</h2>
      <label class="field"><span>Für wen?</span><input id="tul-name" maxlength="80" value="${esc(l?.name || "")}" placeholder="z. B. Firma Müller"></label>
      ${!l && ev.tournaments.filter(t => !t.final).length > 1 ? `<label class="field"><span>Turnier</span><select id="tul-t">${ev.tournaments.filter(t => !t.final).map(t => `<option value="${t.id}" ${t.id === T.tid ? "selected" : ""}>${esc(tName(t))}</option>`).join("")}</select></label>` : ""}
      <label class="field"><span>Reservierte Plätze</span><input id="tul-n" type="number" inputmode="numeric" min="1" max="200" value="${l?.places || 8}"></label>
      ${l ? `<div class="chips"><button class="chip toggle" aria-pressed="${l.locked}" data-tullock="1">Liste geschlossen</button></div><p class="tu-prev" style="margin-top:8px">Geschlossen: Niemand kann die Liste mehr ändern, und nicht genutzte Plätze werden wieder frei.</p>` : ""}
      <p class="err hidden" id="tul-err"></p>
      <div class="actions"><button class="cta primary" data-tulsave="${l?.id || "new"}">Speichern</button><button class="cta ghost" data-tushare="${T.id}">Zurück</button></div>`);
  }

  // ---------- QR-Aushang (Bild in A4 zum Ausdrucken oder für den Beamer)
  function qrLib() {
    return window.qrcode ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement("script"); s.src = "vendor/qrcode.js"; s.onload = res; s.onerror = () => rej(new Error("QR-Code konnte nicht geladen werden.")); document.head.appendChild(s); });
  }
  async function poster(ev) {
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
    const self = signOpen(ev); g.fillStyle = "#111"; fit(self ? (en ? "Scan to join" : "Scannen und mitspielen") : (en ? "Scan and pick your name" : "Scannen und Namen auswählen"), 560, 88, dis, 800);
    const qr = window.qrcode(0, "M"); qr.addData(linkSign(ev)); qr.make();
    const n = qr.getModuleCount(), px = Math.floor(840 / n), s = px * n, x0 = Math.round((W - s) / 2), y0 = 640;
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect(x0 + k * px, y0 + r * px, px, px);
    g.fillStyle = "#6F6F6F";
    fit(en ? "See your court and enter scores. No app needed." : "Feld sehen, Ergebnis eintragen. Ohne App.", y0 + s + 90, 46, con, 600);
    g.fillStyle = "#C6693A"; g.font = `800 52px ${dis}`; g.fillText("PadelBros.", W / 2, H - 70);
    return c.toDataURL("image/png");
  }
  async function qrSheet(id) {
    const ev = evOf(id); if (!base()) return openSheet(`<h2>QR-Code</h2>${noBase}<div class="actions"><button class="cta ghost" data-close>Schließen</button></div>`);
    let img; try { img = await poster(ev); } catch (e) { return toast(friendly(e)); }
    openSheet(`<h2>QR-Code</h2>
      <p class="tu-prev" style="margin-top:10px">${signOpen(ev) ? "Für alles: Damit melden sich die Spieler an und wählen am Turniertag ihren Namen aus." : "Die Spieler scannen ihn, tippen ihren Namen an und sind eingecheckt. Er steht auch auf dem Beamer."}</p>
      <img class="tu-poster" src="${img}" alt="QR-Code">
      <div class="actions"><a class="cta primary" style="text-decoration:none" href="${img}" download="QR-Code ${esc(ev.title).replace(/[^\p{L}\p{N} _-]/gu, "")}.png">Als Bild speichern</a><button class="cta ghost" data-close>Schließen</button></div>`);
  }

  // ---------- Anlegen und Bearbeiten
  const blank = () => ({ category: "offen", label: "", mode: "americano", partner: "wechselnd", use_level: false, final: false, max_players: 16, courts: doubles() || 6, time: "" });
  function form(ev, copyOf) {
    const s = ev || copyOf, p = ev ? isoParts(ev.starts_at) : { d: "", t: copyOf ? isoParts(copyOf.starts_at).t : "18:00" }, u = ev?.signup_until ? isoParts(ev.signup_until) : { d: "", t: "" };
    T.form = { id: ev?.id || null, open: s ? !!s.signup_open : false, listed: s?.listed || false,
      ts: s ? s.tournaments.map(t => { const h = isoParts(t.starts_at).t; return { ...t, id: ev ? t.id : null, time: h === isoParts(s.starts_at).t ? "" : h }; }) : [blank()] };
    const evs = (st.events?.list || []).filter(x => new Date(x.starts_at) > Date.now() - 30 * 864e5 || x.id === ev?.event_id);
    openSheet(`<h2>${ev ? "Turnier bearbeiten" : "Neues Turnier"}</h2>${!s && T.tpl.length ? `<div class="chips" style="margin-top:12px;flex-wrap:wrap">${T.tpl.map(x => `<button class="chip" data-tutpl="${x.id}"><span>Vorlage:</span>&nbsp;<span data-notr>${esc(x.name)}</span></button>`).join("")}</div>` : ""}
      <label class="field"><span>Titel</span><input id="tuf-title" maxlength="120" value="${esc(s?.title || "")}" placeholder="z. B. Americano-Abend"></label>
      <label class="field"><span>Datum</span><input id="tuf-date" type="date" value="${p.d}"></label>
      <div class="tu-two"><label class="field"><span>Beginn</span><input id="tuf-from" type="time" value="${p.t}"></label>
        <label class="field"><span>Ende (optional)</span><input id="tuf-to" type="time" value="${s?.ends_at ? isoParts(s.ends_at).t : ""}"></label></div>
      <div id="tuf-ts">${formTs()}</div>
      <button class="cta ghost block" data-tutadd="1">Weiteres Turnier am selben Tag</button><button class="cta ghost block" style="margin-top:8px" data-tufinal="1">Finale mit den Besten anhängen</button>
      <p class="tu-prev" style="margin-top:8px">Zum Beispiel Anfänger und Fortgeschrittene oder ein späterer Zeitblock. Höchstens 3 starten zur selben Zeit.</p>
      <h3 class="sec">Für die Spieler</h3>
      <div class="chips" style="flex-wrap:wrap"><button class="chip toggle" aria-pressed="${T.form.open}" data-tufo="open">Spieler melden sich selbst an</button><button class="chip toggle" aria-pressed="${T.form.listed}" data-tufo="listed">Auf der Startseite zeigen</button></div>
      <p class="tu-prev" style="margin-top:8px" id="tuf-self">${selfText()}</p>
      <div class="tu-two${T.form.open ? "" : " hidden"}" id="tuf-dead"><label class="field"><span>Anmeldeschluss</span><input id="tuf-ud" type="date" value="${u.d}"></label><label class="field"><span>Uhrzeit</span><input id="tuf-ut" type="time" value="${u.t}"></label></div>
      <label class="field"><span>Infos für die Spieler</span><textarea id="tuf-desc" maxlength="2000" placeholder="z. B. Startgeld, Treffpunkt, Bälle">${esc(s?.description || "")}</textarea></label>
      ${evs.length ? `<label class="field"><span>Mit Event verknüpfen (optional)</span><select id="tuf-ev" data-notr><option value="">–</option>${evs.map(x => `<option value="${x.id}" ${x.id === ev?.event_id ? "selected" : ""}>${esc(x.title)}, ${fDate(x.starts_at)}</option>`).join("")}</select></label>` : ""}
      <p class="err hidden" id="tuf-err"></p>
      <div class="actions"><button class="cta primary" data-tusave="1">${ev ? "Speichern" : "Weiter zu den Namen"}</button>
        ${ev ? `${ev.status === "geplant" ? `<button class="cta ghost" data-tustat="beendet">Turnier beenden</button><button class="cta ghost" data-tustat="abgesagt">Turnier absagen</button>` : '<button class="cta ghost" data-tustat="geplant">Wieder öffnen</button>'}<button class="cta danger" data-tudel="${ev.id}">Löschen</button>` : ""}
        <button class="cta ghost" data-tutplsave="1">Als Vorlage speichern</button><button class="cta ghost" data-close>Abbrechen</button></div>`);
  }
  const selfText = () => T.form.open ? "Die Spieler tragen sich über den Link selbst ein. Du kannst trotzdem Namen ergänzen." : "Du trägst die Namen ein. Die Spieler scannen am Turniertag den QR-Code und tippen ihren Namen an.";
  function formTs() {
    const F = T.form;
    return F.ts.map((t, i) => {
      if (t.final) return `<div class="tu-box" data-ti="${i}"><h3 class="sec" style="display:flex;justify-content:space-between;align-items:center"><span>Finale</span><button class="tu-btn" data-tutdel="${i}">Entfernen</button></h3>
        <p class="tu-prev">Hier spielen die Besten aus den anderen Turnieren. Eine eigene Anmeldung gibt es dafür nicht.</p><label class="field"><span>Startzeit</span><input data-k="time" type="time" value="${t.time || ""}"></label></div>`;
      const pl = t.play && t.play !== "bereit";
      const pr = forecast(+t.max_players, +t.courts);
      return `<div class="tu-box" data-ti="${i}"><h3 class="sec" style="display:flex;justify-content:space-between;align-items:center"><span>${F.ts.length > 1 ? `Turnier ${i + 1}` : "Wer spielt?"}</span>${F.ts.length > 1 ? `<button class="tu-btn" data-tutdel="${i}">Entfernen</button>` : ""}</h3>
        <div class="chips">${Object.entries(CAT).map(([k, l]) => `<button class="chip" aria-pressed="${t.category === k}" data-tucat="${k}">${l}</button>`).join("")}</div>
        ${t.category === "mixed" ? '<p class="tu-prev" style="margin-top:8px">Jedes Team besteht aus einer Frau und einem Mann. Die Plätze werden je zur Hälfte vergeben.</p>' : ""}
        ${F.ts.length > 1 ? `<label class="field"><span>Bezeichnung (freiwillig)</span><input data-k="label" maxlength="40" value="${esc(t.label || "")}" placeholder="z. B. Anfänger"></label>` : ""}
        <div class="tu-two"><label class="field"><span>Anzahl Spieler</span><input data-k="max_players" type="number" inputmode="numeric" min="4" max="200" value="${t.max_players}"></label>
          <label class="field"><span>Doppelfelder</span><input data-k="courts" type="number" inputmode="numeric" min="1" max="40" value="${t.courts ?? ""}"></label></div>
        <label class="field"><span>Modus</span><select data-k="mode">${Object.entries(MODE).map(([k, l]) => `<option value="${k}" ${k === t.mode ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <div class="chips" style="flex-wrap:wrap"><button class="chip" aria-pressed="${t.partner === "wechselnd"}" data-tupart="wechselnd">${TEAM_MODES.includes(t.mode) ? "Teams auslosen" : "Partner wechseln"}</button><button class="chip" aria-pressed="${t.partner === "fest"}" data-tupart="fest">Feste Teams</button>${t.mode === "onepoint" ? `<button class="chip" aria-pressed="${t.partner === "einzeln"}" data-tupart="einzeln">Jeder für sich</button>` : ""}</div>
        <p class="tu-prev" style="margin-top:8px">${pl ? "Das Turnier läuft schon. Kategorie, Modus und Partner lassen sich nicht mehr ändern." : t.partner === "einzeln" ? "Es gibt keine Teams, jeder spielt allein." : t.partner === "fest" ? "Die Teams trägst du zusammen ein. Wer allein kommt, wird vor Ort gepaart." : TEAM_MODES.includes(t.mode) ? "Die Teams werden beim Start ausgelost." : "Jede Runde ein neuer Partner."}</p>
        <div class="chips" style="margin-top:12px"><button class="chip toggle" aria-pressed="${!!t.use_level}" data-tulevel="1">Mit Playtomic-Level</button></div>${t.use_level ? '<p class="tu-prev" style="margin-top:8px">Bei den Namen gibt es dann ein Feld für das Level, und du kannst nach Level auslosen.</p>' : ""}
        ${F.ts.length > 1 ? `<label class="field"><span>Eigene Startzeit (sonst Beginn)</span><input data-k="time" type="time" value="${t.time || ""}"></label>` : ""}
        ${t.mode === "onepoint" ? '<p class="note">Jedes Spiel ist genau ein Punkt. Wer ihn verliert, ist raus.</p>' : `<p class="note" data-prog>${prog(pr)}</p>`}</div>`;
    }).join("");
  }
  const prog = p => p ? `Bei ${GAMES} Spielen pro Person dauert das etwa ${Math.floor(p.minutes / 60)}:${String(p.minutes % 60).padStart(2, "0")} Stunden (${p.rounds} Runden zu ${ROUND_MIN} Minuten).` : "Trage Spieler und Felder ein, dann rechnet die App die Dauer aus.";
  function readTs() {
    document.querySelectorAll("#tuf-ts [data-ti]").forEach(b => { const t = T.form.ts[+b.dataset.ti]; if (!t) return;
      b.querySelectorAll("[data-k]").forEach(i => { t[i.dataset.k] = i.value.trim(); }); });
  }
  const redrawTs = () => { $("#tuf-ts").innerHTML = formTs(); };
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
      const n = Number(t.max_players), c = t.courts === "" || t.courts == null ? null : Number(t.courts);
      if (!Number.isInteger(n) || n < 4 || n > 200) return E("Ein Turnier braucht 4 bis 200 Spieler.");
      if (t.partner === "fest" && n % 2) return E("Feste Teams brauchen eine gerade Zahl an Spielern.");
      if (t.category === "mixed" && n % 2) return E("Mixed braucht eine gerade Zahl an Spielern.");
      if (F.ts.some(x => x !== t && !x.final && tName(x) === tName(t) && (x.time || "") === (t.time || ""))) return E("Zwei Turniere heißen gleich. Gib ihnen eine Bezeichnung, zum Beispiel Anfänger und Fortgeschrittene.");
      if (c !== null && !(Number.isInteger(c) && c >= 1 && c <= 40)) return E("Bitte eine gültige Zahl an Feldern eintragen.");
    }
    const starts_at = at(d, from);
    const evt = { title, description: val("#tuf-desc"), starts_at, ends_at: to ? at(d, to, starts_at) : null, signup_open: F.open, listed: F.listed,
      signup_until: F.open && ud ? at(ud, ut || "23:59") : null, event_id: val("#tuf-ev") || null };
    const ts = F.ts.map(t => ({ id: t.id || null, category: t.category, label: F.ts.length > 1 ? t.label || "" : "", mode: t.mode, partner: t.partner === "einzeln" && t.mode !== "onepoint" ? "fest" : t.partner || "wechselnd", use_level: !!t.use_level, final: !!t.final, max_players: t.final ? 200 : Number(t.max_players),
      courts: t.courts === "" || t.courts == null ? null : Number(t.courts), starts_at: t.time ? at(d, t.time) : starts_at }));
    sheetSave("#tuf-err", async () => { const id = await rpc("tour_save_event", { p_id: F.id, p_event: evt, p_tournaments: ts }); if (T.id !== id) { T.id = id; T.det = null; T.tid = null; T.f = "alle"; T.q = ""; T.seg = "leute"; } }, "Turnier gespeichert")
      .then(() => { if (!F.id && !$("#scrim") && T.det) namesSheet(evOf(T.id)?.tournaments[0]?.id, true); });      // neues Turnier: gleich weiter zu den Namen
  }

  // ---------- Vorlagen, Logo, Statistik
  function applyTemplate(id) { const x = T.tpl.find(y => y.id === id)?.data; if (!x) return; form(null, { ...x, signup_open: !!x.open, starts_at: at("2026-01-10", x.from || "18:00"), ends_at: x.to ? at("2026-01-10", x.to, at("2026-01-10", x.from || "18:00")) : null, tournaments: x.ts.map(t => ({ ...t, starts_at: at("2026-01-10", t.time || x.from || "18:00") })) }); }
  function templateSheet() {
    readTs(); const x = { title: val("#tuf-title"), description: val("#tuf-desc"), from: val("#tuf-from"), to: val("#tuf-to"), listed: T.form.listed, open: T.form.open, ts: T.form.ts.map(({ category, label, mode, partner, use_level, final, max_players, courts, time }) => ({ category, label, mode, partner, use_level, final, max_players, courts, time })) };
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
      <div class="actions"><button class="cta primary" data-tulogook="${id}">Speichern</button>${ev.has_logo ? `<button class="cta danger" data-tulogodel="${id}">Logo entfernen</button>` : ""}<button class="cta ghost" data-close>Abbrechen</button></div>
      ${X.photoBlock("tour_event_id", id, canManage(), "Nur für euch in der App. Das erste Foto steht groß auf der Karte.")}`);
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
    openSheet(`<h2>Statistik</h2><p class="sub">Aus allen beendeten Turnieren. Gleiche Namen zählen als eine Person. Genau wird das nur, wenn du auch Nachnamen einträgst.</p><div class="chips" style="margin:14px 0">${[[90, "3 Monate"], [365, "1 Jahr"], [730, "2 Jahre"]].map(([d, l]) => `<button class="chip" aria-pressed="${d === days}" data-tustats="${d}">${l}</button>`).join("")}</div>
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
    if (D.nav === "turniere" || (D.nav === "termine" && st.view === "turniere")) { T.id = null; T.det = null; if (T.list) load().then(c => { if (c) paint(); }).catch(() => {}); return false; }
    if (D.nav === "club" && T.list && !T.missing) load().then(c => { if (c && st.view === "club") render(true); }).catch(() => {});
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
    if (D.tulevel) { readTs(); T.form.ts[ti].use_level = !T.form.ts[ti].use_level; redrawTs(); return true; }
    if (D.tupart) { readTs(); T.form.ts[ti].partner = D.tupart; redrawTs(); return true; }
    if (D.tufo) { T.form[D.tufo] = !T.form[D.tufo]; b.setAttribute("aria-pressed", T.form[D.tufo]); $("#tuf-self").textContent = selfText(); $("#tuf-dead").classList.toggle("hidden", !T.form.open); return true; }
    if (D.tusave) { saveForm(); return true; }
    if (D.tustat) { const id = T.form.id; closeSheet(); act(() => rpc("tour_set_status", { p_event: id, p_status: D.tustat }), "Gespeichert ✓"); return true; }
    if (D.tudel) { const ev = evOf(D.tudel), n = sum(ev, "signed") + sum(ev, "waiting");
      openSheet(`<h2>Turnier löschen?</h2><p class="sub"><span data-notr>„${esc(ev.title)}“</span></p><p class="note">${n === 1 ? "Ein Name wird" : `${n} Namen werden`} mit gelöscht. Das lässt sich nicht rückgängig machen. Wenn das Turnier nur vorbei ist, wähle „Turnier beenden“, dann bleibt es unter Vergangene gespeichert.</p>
        <div class="actions"><button class="cta danger" data-tudelok="${ev.id}">Ja, löschen</button><button class="cta ghost" data-tuedit="${ev.id}">Zurück</button></div>`); return true; }
    if (D.tudelok) { closeSheet(); T.id = null; T.det = null; act(() => rpc("tour_delete_event", { p_event: D.tudelok }), "Turnier gelöscht"); return true; }
    if (D.tushare) { shareSheet(D.tushare); return true; }
    if (D.tuqr) { qrSheet(D.tuqr); return true; }
    if (D.tucp) { const ev = evOf(T.id); copy(D.tucp === "sign" ? linkSign(ev) : D.tucp === "beamer" ? linkBeamer(ev) : message(ev), D.tucp === "msg" ? "Nachricht kopiert ✓" : "Link kopiert ✓"); return true; }
    if (D.tulcp) { copy(linkList(T.det.lists.find(l => l.id === D.tulcp)), "Link kopiert ✓"); return true; }
    if (D.tulnew) { listSheet(null); return true; }
    if (D.tuledit) { listSheet(D.tuledit); return true; }
    if (D.tullock) { b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); return true; }
    if (D.tulsave) { const nw = D.tulsave === "new", locked = $("[data-tullock]")?.getAttribute("aria-pressed") === "true";
      if (!val("#tul-name")) { err("#tul-err", "Bitte einen Namen für die Liste angeben."); return true; }
      if (!(+val("#tul-n") >= 1)) { err("#tul-err", "Bitte die Zahl der Plätze angeben."); return true; }
      sheetSave("#tul-err", () => rpc("tour_save_list", { p_id: nw ? null : D.tulsave, p_tournament: val("#tul-t") || T.tid, p_name: val("#tul-name"), p_places: Math.round(+val("#tul-n")), p_locked: locked }), "Namensliste gespeichert").then(() => { if (!$("#scrim")) shareSheet(T.id); }); return true; }
    if (D.tuadd) { namesSheet(); return true; }
    if (D.tunstep) { setCount(T.names.n + +D.tunstep * (even(T.names.t) ? 2 : 1)); return true; }
    if (D.tung) { const r = T.names.rows[+D.i]; r.gender = D.tung; b.parentElement.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); return true; }
    if (D.tunok) { saveNames(); return true; }
    if (D.tunames) { const L = mine().filter(e => e.status === "angemeldet"); if (!L.length) toast("Noch keine Namen eingetragen."); else copy(L.map(fullName).join("\n"), "Namen kopiert ✓"); return true; }
    if (D.tuentry) { entrySheet(D.tuentry); return true; }
    if (D.tuesave) { const p = { first_name: val("#tue-first"), last_name: val("#tue-last"), contact: val("#tue-contact") }; if ($("#tue-level")) p.level = val("#tue-level");
      if ($("#tue-gender")) p.gender = val("#tue-gender");
      if ($("#tue-t")) p.tournament_id = val("#tue-t");
      sheetSave("#tue-err", () => rpc("tour_update_entry", { p_id: D.tuesave, p_patch: p }), "Gespeichert ✓"); return true; }
    const upd = (id, p, msg) => act(() => rpc("tour_update_entry", { p_id: id, p_patch: p }), msg), en = id => T.det.entries.find(e => e.id === id);
    if (D.tucheck) { const e = en(D.tucheck); e.checked_in_at = e.checked_in_at ? null : new Date().toISOString(); b.setAttribute("aria-pressed", !!e.checked_in_at); upd(e.id, { checked_in: !!e.checked_in_at }); return true; }
    if (D.tupaid) { const e = en(D.tupaid); e.paid = !e.paid; b.setAttribute("aria-pressed", e.paid); upd(e.id, { paid: e.paid }); return true; }
    if (D.tuup) { closeSheet(); upd(D.tuup, { status: "angemeldet" }, "Ist dabei ✓"); return true; }
    if (D.tuout) { closeSheet(); upd(D.tuout, { status: "abgemeldet" }, "Abgemeldet – die Warteliste rückt nach"); return true; }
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
    else if (el.id === "tun-n") setCount(el.value);
    else if (el.matches('#tuf-ts [data-k="mode"]')) { readTs(); const t = T.form.ts[+el.closest("[data-ti]").dataset.ti]; t.partner = TEAM_MODES.includes(t.mode) ? "fest" : "wechselnd"; redrawTs(); }
  });
  document.addEventListener("input", e => {
    const el = e.target; if (!el.closest(".pb")) return;
    if (el.matches("[data-tuq]")) { T.q = el.value; $("#tu-rows").innerHTML = rows(); }
    else if (el.matches("[data-tupq]")) { T.pq = el.value; const q = T.pq.trim().toLowerCase(); $("#tu-cards").innerHTML = cards(T.list.filter(x => phase(x) === "past" && (x.title + " " + fDate(x.starts_at)).toLowerCase().includes(q)).reverse()); }
    else if (el.matches("[data-tunl]")) T.names.rows[+el.dataset.tunl].level = el.value;
    else if (el.matches("[data-tunr]")) { T.names.rows[+el.dataset.tunr].name = el.value; el.classList.remove("twice"); $("#tun-count").textContent = nameCount(); }
    else if (el.closest("[data-ti]") && (el.dataset.k === "max_players" || el.dataset.k === "courts")) {
      const box = el.closest("[data-ti]"), pr = forecast(+box.querySelector('[data-k="max_players"]').value, +box.querySelector('[data-k="courts"]').value);
      const pg = box.querySelector("[data-prog]"); if (pg) pg.textContent = prog(pr);
    }
  });
  document.addEventListener("paste", e => {                 // ganze Liste auf die Felder verteilen
    const el = e.target; if (!el.matches?.(".pb [data-tunr]")) return;
    if (pasteNames(+el.dataset.tunr, e.clipboardData?.getData("text") || "")) e.preventDefault();
  });
  document.addEventListener("keydown", e => {               // Enter springt ins nächste Feld
    const el = e.target; if (e.key !== "Enter" || !el.matches?.(".pb [data-tunr], .pb #tun-n")) return; e.preventDefault();
    if (el.id === "tun-n") { setCount(el.value); return $("[data-tunr]")?.focus(); }
    const nx = document.querySelector(`.pb [data-tunr="${+el.dataset.tunr + 1}"]`); if (nx) nx.focus(); else el.blur();
  });
  // Für die Club-Übersicht: kommende und laufende Turniere (beim ersten Mal wird geladen)
  function upcoming() {
    if (!T.list) { start(); return []; }
    return T.list.filter(e => e.status === "geplant" && phase(e) !== "past").map(e => ({ id: e.id, at: e.starts_at, title: e.title, live: phase(e) === "live", signed: sum(e, "signed"), max: sum(e, "max_players") }));
  }
  return { view, click, upcoming, photos: logoSheet, inside: () => !!(T.id && T.list && evOf(T.id)) };
}

/* ---------------------------------------------------------------- Englisch (gleiche Regeln wie I18N_EN in index.html) */
const en = {
  "One Point Challenge": "One Point Challenge", "Jeder für sich": "Everyone alone", "Es gibt keine Teams, jeder spielt allein.": "There are no teams, everyone plays alone.", "Jedes Spiel ist genau ein Punkt. Wer ihn verliert, ist raus.": "Every match is a single point. Lose it and you're out.",
  "Mit Playtomic-Level": "With Playtomic level", "Playtomic-Level": "Playtomic level", "Level {}": "Level {}", "Hinter den Namen kommt das Playtomic-Level, wenn du es kennst.": "The Playtomic level goes after the name, if you know it.",
  "Bei den Namen gibt es dann ein Feld für das Level, und du kannst nach Level auslosen.": "There will be a level field next to each name, and you can seed the draw by level.", "Das Level muss zwischen 0 und 7 liegen, zum Beispiel 2,4.": "The level must be between 0 and 7, for example 2.4.",
  "Namen bearbeiten": "Edit names",
  "Kommende ({})": "Upcoming ({})", "Läuft gerade ({})": "Live now ({})", "{} Abend, {} Spiele, {} gewonnen": "{} event, {} matches, {} won", "{} Abende, {} Spiele, {} gewonnen": "{} events, {} matches, {} won",
  "Turniere": "Tournaments", "Turniere.": "Tournaments.", "Kommende": "Upcoming", "Läuft": "Running", "Läuft ({})": "Running ({})", "Logo und Fotos": "Logo and photos", "Läuft gerade": "Live now", "Vergangene": "Past", "Neues Turnier": "New tournament", "Felder": "Courts",
  "Vergangene Turniere suchen": "Search past tournaments", "Noch nichts geplant.": "Nothing planned yet.", "Gerade läuft kein Turnier.": "No tournament is running.", "Noch keine vergangenen Turniere.": "No past tournaments yet.",
  "Turniere sind noch nicht eingerichtet.": "Tournaments aren't set up yet.", "Das Datenbank-Update für Turniere fehlt noch.": "The database update for tournaments is still missing.", "Damen": "Women", "Herren": "Men",
  "Mixed": "Mixed", "Offen": "Open to all", "Fortgeschritten": "Advanced", "Gruppen + KO": "Groups + knockout", "KO mit Trostrunde": "Knockout with consolation", "Champions-League-Modus": "Champions League format",
  "Jeder gegen jeden": "Round robin", "Abgesagt": "Cancelled", "Beendet": "Finished", "Anmeldung offen": "Sign-up open", "‹ Alle Turniere": "‹ All tournaments", "Links verschicken": "Send links", "QR-Aushang": "QR poster",
  "Für neues Datum kopieren": "Copy to a new date", "Dieses Turnier ist abgesagt.": "This tournament is cancelled.", "angemeldet": "signed up", "warten": "waiting", "eingecheckt": "checked in", "Namen kopieren": "Copy names",
  "Name oder Startnummer suchen": "Search name or start number", "Noch nicht da": "Not here yet", "Eingecheckt": "Checked in", "Warteliste": "Waiting list", "Abgemeldet": "Signed off", "Niemand gefunden.": "Nobody found.",
  "Alle sind da.": "Everyone is here.", "Noch niemand eingecheckt.": "Nobody checked in yet.", "Die Warteliste ist leer.": "The waiting list is empty.", "Niemand hat sich abgemeldet.": "Nobody has signed off.", "Frau": "Woman",
  "Mann": "Man", "Warteliste Platz {}": "Waiting list no. {}", "Da": "Here", "Bezahlt": "Paid", "Nachrücken": "Move up", "Startnummer {}": "Start number {}", "Vorname": "First name", "Nachname": "Last name",
  "Spielt als": "Plays as", "Turnier": "Tournament", "Kontakt (Handy oder E-Mail)": "Contact (phone or email)", "Persönlichen Link kopieren": "Copy personal link", "Wieder anmelden": "Sign up again", "Abmelden": "Sign off",
  "Die Adresse der Gästeseite fehlt noch. Trage sie in app/config.js bei tournamentUrl ein (Anleitung im README unter „Turniere“).": "The address of the guest page is still missing. Enter it in app/config.js as tournamentUrl (see README, \"Turniere\").",
  "Links": "Links", "Link kopieren": "Copy link", "Nachricht kopieren": "Copy message", "WhatsApp öffnen": "Open WhatsApp", "Namenslisten für Firmen und Gruppen": "Name lists for companies and groups",
  "Eine Person bekommt den Link und füllt alle Namen aus. Die Plätze sind so lange reserviert.": "One person gets the link and fills in all names. The spots stay reserved meanwhile.", "{} von {} eingetragen": "{} of {} filled in",
  "geschlossen": "closed", "Ändern": "Edit", "Neue Namensliste": "New name list", "Namensliste": "Name list", "Für wen?": "For whom?", "Reservierte Plätze": "Reserved spots", "Liste geschlossen": "List closed",
  "Geschlossen: Niemand kann die Liste mehr ändern, und nicht genutzte Plätze werden wieder frei.": "Closed: nobody can change the list any more, and unused spots become free again.", "Anmeldung": "Sign-up",
  "Als Bild speichern": "Save as image", "Turnier bearbeiten": "Edit tournament", "z. B. Americano-Abend": "e.g. Americano night", "Ende (optional)": "End (optional)",
  "Weiteres Turnier am selben Tag": "Another tournament on the same day", "Auf der Startseite zeigen": "Show on the start page", "Anmeldeschluss": "Sign-up deadline", "Uhrzeit": "Time",
  "Infos für die Spieler": "Info for the players", "z. B. Startgeld, Treffpunkt, Bälle": "e.g. entry fee, meeting point, balls", "Mit Event verknüpfen (optional)": "Link to an event (optional)",
  "Turnier beenden": "Finish tournament", "Turnier absagen": "Cancel tournament", "Wieder öffnen": "Reopen", "Turnier {}": "Tournament {}", "Wer spielt?": "Who plays?",
  "Jedes Team besteht aus einer Frau und einem Mann. Die Plätze werden je zur Hälfte vergeben.": "Each team is one woman and one man. Half of the spots go to each.", "Plätze": "Spots", "Doppelfelder": "Doubles courts",
  "Modus": "Format", "Eigene Startzeit (sonst Beginn)": "Own start time (otherwise start)",
  "Bei {} Spielen pro Person dauert das etwa {} Stunden ({} Runden zu {} Minuten).": "With {} matches per person this takes about {} hours ({} rounds of {} minutes).", "Turnier löschen?": "Delete tournament?",
  "{} Doppelfelder sind aktiv.": "{} doubles courts are active.", "Doppelfeld": "Doubles court", "Einzelfeld": "Singles court", "gesperrt": "blocked", "Sperren": "Block", "Freigeben": "Unblock", "Feld löschen": "Delete court",
  "Löschen?": "Delete?", "Neues Feld": "New court", "z. B. Feld 7": "e.g. Court 7", "Name": "Name", "Art": "Type", "Feld hinzufügen": "Add court", "Kopieren": "Copy", "Text markieren und kopieren.": "Select the text and copy it.",
  "Kopiert ✓": "Copied ✓", "Link kopiert ✓": "Link copied ✓", "Nachricht kopiert ✓": "Message copied ✓", "Namen kopiert ✓": "Names copied ✓", "Gespeichert ✓": "Saved ✓", "Ist dabei ✓": "Is in ✓",
  "Abgemeldet – die Warteliste rückt nach": "Signed off – the waiting list moves up", "Turnier gespeichert": "Tournament saved", "Turnier gelöscht": "Tournament deleted", "Namensliste gespeichert": "Name list saved",
  "Feld hinzugefügt": "Court added", "Feld gelöscht": "Court deleted", "z. B. Firma Müller": "e.g. Miller Ltd", "Bitte einen Titel eingeben.": "Please enter a title.",
  "Bitte Datum und Beginn angeben.": "Please enter date and start time.", "Bitte eine gültige Zahl an Feldern eintragen.": "Please enter a valid number of courts.",
  "Bitte einen Namen für die Liste angeben.": "Please enter a name for the list.", "Bitte die Zahl der Plätze angeben.": "Please enter the number of spots.", "Bitte Vor- und Nachnamen angeben.": "Please enter first and last name.",
  "Höchstens 3 Turniere können zur selben Zeit starten.": "At most 3 tournaments can start at the same time.", "{} ist für dieses Turnier schon eingetragen.": "{} is already in this tournament.",
  "In diesem Turnier sind nur noch {} Plätze frei.": "Only {} spots are left in this tournament.", "Auf der Liste stehen schon {} Personen.": "There are already {} people on the list.",
  "Beim Mixed braucht die Liste eine gerade Zahl an Plätzen.": "For mixed the list needs an even number of spots.",
  "Beim Mixed bitte angeben, ob du als Frau oder als Mann spielst.": "For mixed please say whether you play as a woman or a man.", "Dieses Turnier ist nur für Damen.": "This tournament is for women only.",
  "Dieses Turnier ist nur für Herren.": "This tournament is for men only.", "Bitte zuerst nachrücken lassen.": "Please move them up first.",
  "Ein Turnier mit Anmeldungen kann nicht entfernt werden. Verschiebe die Spieler zuerst.": "A tournament with sign-ups can't be removed. Move the players first.",
  "Nur Manager und Admins dürfen Turniere bearbeiten.": "Only managers and admins can edit tournaments.", "Finale": "Final", "Statistik": "Statistics", "läuft": "live", "beendet": "finished", "Teilnehmer": "Participants",
  "Spielbetrieb": "Matches", "Sponsor-Logo": "Sponsor logo", "mit": "with", "Partner fehlt": "Partner missing",
  "Der Spielbetrieb konnte nicht geladen werden. Prüf deine Verbindung.": "The match area couldn't be loaded. Check your connection.",
  "Die Besten aus den anderen Turnieren spielen hier weiter. Du wählst sie im Spielbetrieb aus, wenn die Turniere davor beendet sind.": "The best from the other tournaments play on here. You pick them under Matches once the earlier tournaments are finished.",
  "Beamer": "Projector", "Auf dem Rechner am Beamer öffnen. Die Seiten wechseln von allein.": "Open it on the computer at the projector. Pages change by themselves.", "Beamer öffnen": "Open projector page",
  "Helfer ohne App": "Helpers without the app",
  "Leiten das Turnier am Handy: Check-in, Ergebnisse, nächste Runde. Link und PIN am besten getrennt verschicken.": "They run the tournament on their phone: check-in, scores, next round. Best to send link and PIN separately.",
  "Zugang beendet": "Access ended", "Entsperren": "Unlock", "Beenden": "End", "Name des Helfers": "Helper's name", "Zugang anlegen": "Create access", "Zugang angelegt": "Access created", "Vorlage:": "Template:",
  "Finale mit den Besten anhängen": "Add a final with the best", "Als Vorlage speichern": "Save as template",
  "Hier spielen die Besten aus den anderen Turnieren. Eine eigene Anmeldung gibt es dafür nicht.": "The best from the other tournaments play here. There is no separate sign-up.", "Startzeit": "Start time",
  "Das Turnier läuft schon. Kategorie, Modus und Partner lassen sich nicht mehr ändern.": "The tournament is already running. Category, format and partners can't be changed any more.",
  "Bitte eine Startzeit für das Finale angeben.": "Please enter a start time for the final.", "Ein Finale braucht mindestens ein Turnier davor.": "A final needs at least one tournament before it.",
  "Ein Finale ist schon dabei.": "There is already a final.", "Beim nächsten Mal wählst du sie bei „Neues Turnier“ aus und trägst nur noch das Datum ein.": "Next time you pick it under \"New tournament\" and only enter the date.",
  "Name der Vorlage": "Template name", "Gespeicherte Vorlagen": "Saved templates", "Vorlage gespeichert": "Template saved", "Vorlage gelöscht": "Template deleted",
  "Erscheint auf Beamer, Anmeldeseite und Siegerbild. Am besten ein PNG mit durchsichtigem Hintergrund.": "Shown on the projector, sign-up page and winner image. A PNG with a transparent background works best.",
  "Bild auswählen": "Choose image", "Helle Logos bekommen automatisch eine dunkle Fläche.": "Light logos automatically get a dark background.", "Logo entfernen": "Remove logo", "Logo gespeichert": "Logo saved",
  "Logo entfernt": "Logo removed", "Bitte zuerst ein Bild auswählen.": "Please choose an image first.", "Dieses Bild lässt sich nicht öffnen.": "This image can't be opened.",
  "Aus allen beendeten Turnieren. Gleiche Namen zählen als eine Person.": "From all finished tournaments. Identical names count as one person.", "3 Monate": "3 months", "1 Jahr": "1 year", "2 Jahre": "2 years",
  "{}× Platz 1": "{}× 1st place", "{}× Top 3": "{}× top 3", "Noch keine beendeten Turniere.": "No finished tournaments yet.",
  "Beende ein Turnier im Spielbetrieb, dann steht es hier.": "Finish a tournament under Matches and it shows up here.", "Diese Anmeldung gibt es nicht mehr.": "This sign-up doesn't exist any more.",
  "Diesen Eintrag gibt es nicht mehr.": "This entry doesn't exist any more.", "Bitte 1 bis 200 Personen eintragen.": "Please enter 1 to 200 people.",
  "Bitte ein kleineres Bild als PNG oder JPG verwenden.": "Please use a smaller image as PNG or JPG.", "Dieses Turnier gibt es nicht.": "This tournament doesn't exist.",
  "Dieses Turnier gibt es nicht mehr.": "This tournament doesn't exist any more.", "Dieses Event gibt es nicht mehr.": "This event doesn't exist any more.",
  "Dieses Turnier gibt es nicht mehr. Bitte lade die Seite neu.": "This tournament doesn't exist any more. Please reload the page.", "Ein Event braucht 1 bis 12 Turniere.": "An event needs 1 to 12 tournaments.",
  "Ein Finalblock braucht mindestens ein Turnier davor.": "A final needs at least one tournament before it.", "Der Name ist zu lang (höchstens 40 Zeichen).": "The name is too long (40 characters at most).",
  "Bitte nur den Namen eintragen, ohne Sonderzeichen oder Links.": "Please enter only the name, without special characters or links.", "Der Kontakt ist zu lang.": "The contact is too long.",
  "{} {} ist für dieses Turnier schon eingetragen.": "{} {} is already signed up for this tournament.", "Das Turnier und die Warteliste sind voll.": "The tournament and the waiting list are full.",
  "Diese Liste gibt es nicht mehr.": "This list doesn't exist any more.", "Auf dieser Liste sind nur {} Plätze frei.": "This list only has {} free spots.",
  "Beim Mixed sind es höchstens {} Frauen und {} Männer.": "For mixed the limit is {} women and {} men.", "QR-Code konnte nicht geladen werden.": "The QR code couldn't be loaded.",
  "Lege das nächste Turnier an und trage die Namen ein.": "Create the next tournament and enter the names.", "Geplant": "Planned", "QR-Code": "QR code", "Links und Beamer": "Links and projector", "Namen eintragen": "Enter names",
  "Spieler": "Players", "Noch keine Namen eingetragen.": "No names entered yet.", "Nachname (freiwillig)": "Last name (optional)", "Wer spielt mit?": "Who is playing?", "Anzahl Spieler": "Number of players",
  "Weniger Spieler": "Fewer players", "Mehr Spieler": "More players", "Team {}": "Team {}", "Name {}": "Name {}",
  "Der Vorname reicht. Eine ganze Liste aus WhatsApp, Excel oder Playtomic kannst du in das erste Feld einfügen.": "First names are enough. You can paste a whole list from WhatsApp, Excel or Playtomic into the first field.",
  "{} von {} Namen eingetragen": "{} of {} names entered", "Es stehen schon {} Namen da. Leere zuerst ein Feld.": "There are already {} names. Clear a field first.",
  "Mehr als 200 Spieler gehen nicht.": "More than 200 players isn't possible.", "Anzahl auf {} erhöht": "Number raised to {}",
  "{} steht zweimal da. Schreib zum Unterscheiden einen Buchstaben dazu, zum Beispiel „{} S.“": "{} is there twice. Add a letter to tell them apart, for example \"{} S.\"",
  "Bitte bei {} noch W oder M antippen.": "Please tap W (woman) or M (man) for {}.", "Namen gespeichert": "Names saved", "Link für die Spieler": "Link for the players",
  "Hier melden sich die Spieler selbst an. Am Turniertag wählen sie hier ihren Namen aus.": "Players sign up here themselves. On the day they pick their name here.",
  "Am Turniertag wählen die Spieler hier ihren Namen aus und sehen dann ihr Feld. Der QR-Code führt auf dieselbe Seite.": "On the day players pick their name here and then see their court. The QR code leads to the same page.",
  "Für alles: Damit melden sich die Spieler an und wählen am Turniertag ihren Namen aus.": "For everything: players sign up with it and pick their name on the day.",
  "Die Spieler scannen ihn, tippen ihren Namen an und sind eingecheckt. Er steht auch auf dem Beamer.": "Players scan it, tap their name and are checked in. It is also shown on the projector.",
  "Zum Beispiel Anfänger und Fortgeschrittene oder ein späterer Zeitblock. Höchstens 3 starten zur selben Zeit.": "For example beginners and advanced, or a later time block. At most 3 start at the same time.",
  "Für die Spieler": "For the players", "Spieler melden sich selbst an": "Players sign up themselves",
  "Die Spieler tragen sich über den Link selbst ein. Du kannst trotzdem Namen ergänzen.": "Players add themselves through the link. You can still add names.",
  "Du trägst die Namen ein. Die Spieler scannen am Turniertag den QR-Code und tippen ihren Namen an.": "You enter the names. On the day, players scan the QR code and tap their name.", "Weiter zu den Namen": "Continue to the names",
  "Bezeichnung (freiwillig)": "Label (optional)", "z. B. Anfänger": "e.g. Beginners", "Teams auslosen": "Draw teams", "Partner wechseln": "Change partners", "Feste Teams": "Fixed teams",
  "Die Teams trägst du zusammen ein. Wer allein kommt, wird vor Ort gepaart.": "You enter teams together. Anyone coming alone is paired at the venue.", "Die Teams werden beim Start ausgelost.": "Teams are drawn at the start.",
  "Jede Runde ein neuer Partner.": "A new partner every round.", "Trage Spieler und Felder ein, dann rechnet die App die Dauer aus.": "Enter players and courts and the app works out the duration.",
  "Ein Turnier braucht 4 bis 200 Spieler.": "A tournament needs 4 to 200 players.", "Feste Teams brauchen eine gerade Zahl an Spielern.": "Fixed teams need an even number of players.",
  "Mixed braucht eine gerade Zahl an Spielern.": "Mixed needs an even number of players.",
  "Zwei Turniere heißen gleich. Gib ihnen eine Bezeichnung, zum Beispiel Anfänger und Fortgeschrittene.": "Two tournaments have the same name. Give them a label, for example Beginners and Advanced.",
  "Aus allen beendeten Turnieren. Gleiche Namen zählen als eine Person. Genau wird das nur, wenn du auch Nachnamen einträgst.": "From all finished tournaments. Identical names count as one person. This is only accurate if you enter last names too.",
  "Ein Name wird mit gelöscht. Das lässt sich nicht rückgängig machen. Wenn das Turnier nur vorbei ist, wähle „Turnier beenden“, dann bleibt es unter Vergangene gespeichert.": "One name will be deleted too. This can't be undone. If the tournament is just over, choose \"End tournament\" and it stays under Past.",
  "{} Namen werden mit gelöscht. Das lässt sich nicht rückgängig machen. Wenn das Turnier nur vorbei ist, wähle „Turnier beenden“, dann bleibt es unter Vergangene gespeichert.": "{} names will be deleted too. This can't be undone. If the tournament is just over, choose \"End tournament\" and it stays under Past.",
  "{} ist für dieses Turnier schon eingetragen. Schreib zum Unterscheiden einen Buchstaben dazu, zum Beispiel „{} S.“": "{} is already in this tournament. Add a letter to tell them apart, for example \"{} S.\"",
  "Bitte einen Vornamen angeben.": "Please enter a first name.", "Hier braucht es eine gerade Zahl an Spielern.": "An even number of players is needed here.",
  "Bitte höchstens 200 Namen eintragen.": "Please enter 200 names at most.",
  "Das Turnier läuft schon. Wer geht, wird im Spielbetrieb unter „Spieler“ abgemeldet.": "The tournament is already running. Sign people off under Matches, tab Players.",
  "Jemand anderes hat die Namen inzwischen geändert. Bitte öffne das Fenster noch einmal.": "Someone else has changed the names. Please open this window again.", "{}, Damen": "{}, Women", "{}, Herren": "{}, Men",
  "{}, Mixed": "{}, Mixed", "{}, Damen, {}": "{}, Women, {}", "{}, Herren, {}": "{}, Men, {}", "Damen, {}": "Women, {}", "Herren, {}": "Men, {}", "Mixed, {}": "Mixed, {}", "Offen, {}": "Open, {}"
};

return { create, en, parseLine, parseList, forecast };
})();
