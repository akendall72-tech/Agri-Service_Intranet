// On-boarding (migration 0190)
//
// An owner makes tracks on Admin → On-boarding: each a list of items with a
// title, a description, how many days from a person's start it's due by and
// a contact from the People list. Then they add people from the People list,
// each with their start date. The Location Dashboard shows the progress of
// everyone on a track at the location, and its On-boarding tab their
// checklists, where the location's admins and the owners tick items off,
// each after a "Mark it done?". A person sees their own under HR, read only.
// The database decides who sees and ticks what; the app says the same
// (Onboarding.swift).

let obTracks = [], obItems = [], obAssigned = [], obChecks = [], obOwn = [];
let obError = null, obMissing = false;
// Admin → On-boarding: the open track ("new" while one is being made), the
// item open in the editor ("new" for one being added), and whether retired
// tracks are listed.
const obAdmin = { track: null, item: null, retired: false };
// The Location Dashboard's On-boarding tab: whose checklists are open, by
// their assignment's id.
const obOpen = new Set();

const OB_PERSON = "id, first_name, last_name, job, email, employee_number, location_id, store, here, left_off_at";

async function loadOnboarding() {
  if (!me || noCompany()) return;
  const [t, i, a, c] = await Promise.all([
    allRows(() => db.from("onboarding_tracks").select("*").order("name").order("id")),
    allRows(() => db.from("onboarding_items").select("*").order("track_id").order("sort_order").order("id")),
    allRows(() => db.from("onboarding_assignments").select("*").order("start_date").order("id")),
    allRows(() => db.from("onboarding_checks").select("*").order("id"))
  ]);
  const failed = [t, i, a, c].find(x => x.error);
  obMissing = !!failed && /does not exist|schema cache/i.test(failed.error.message);
  obError = failed && !obMissing ? failed.error.message : null;
  if (failed) { obTracks = []; obItems = []; obAssigned = []; obChecks = []; obOwn = []; return; }
  obTracks = t.data || [];
  obItems = i.data || [];
  obAssigned = a.data || [];
  obChecks = c.data || [];
  // Owners and admins have the People list (people-list.js). Anyone else
  // reads their own row of it, which is all the database shows them.
  obOwn = [];
  if (!(isOwner() || isLocationAdmin()) && obAssigned.length) {
    const own = await db.from("employees").select(OB_PERSON).in("id", [...new Set(obAssigned.map(x => x.employee_id))]);
    obOwn = own.error ? [] : own.data || [];
  }
}

// ---- reading them --------------------------------------------------------------------------

const obPerson = (id) => plRows.find(e => e.id === id) || obOwn.find(e => e.id === id) || null;
const obName = (e) => e ? plName(e) : "Someone";
const obTrack = (id) => obTracks.find(t => t.id === id) || null;
const obItemsOf = (trackId) => obItems.filter(i => i.track_id === trackId)
  .sort((x, y) => (x.sort_order - y.sort_order) || String(x.created_at).localeCompare(String(y.created_at)));
const obPeopleOn = (trackId) => obAssigned.filter(a => a.track_id === trackId);
const obCheck = (a, i) => obChecks.find(c => c.assignment_id === a.id && c.item_id === i.id) || null;
const obWorking = (e) => !!e && e.here !== false && !e.left_off_at;
// "2026-12-17" moved by some days.
const obDay = (ymd, n) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const obDate = (ymd) => dateOnly(ymd).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const obDone = (at) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const obPhone = (digits) => String(digits || "").replace(/^(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

// Their People list row is the signed-in person's: by employee number, then
// work email, as the database decides.
const obIsMe = (e) => !!e && !!me && ((!!profile && !!profile.employee_number && e.employee_number === profile.employee_number)
  || (!!e.email && !!me.email && e.email.toLowerCase() === me.email.toLowerCase()));

// One person's checklist on one track, as it stands today.
function obList(a) {
  const today = todayISO(), week = obDay(today, 7);
  const list = obItemsOf(a.track_id).map(i => {
    const check = obCheck(a, i), due = obDay(a.start_date, i.due_days);
    const state = check ? "done" : due < today ? "late" : due === today ? "today" : due <= week ? "soon" : "later";
    return { i, check, due, state };
  });
  const done = list.filter(x => x.check).length;
  const open = list.filter(x => !x.check).sort((x, y) => x.due.localeCompare(y.due));
  const finished = list.length > 0 && done === list.length;
  return { a, list, done, total: list.length, late: open.filter(x => x.state === "late"), next: open[0] || null, finished,
    finishedAt: finished ? list.map(x => x.check.done_at).sort().pop() : null };
}

function obStatus(s) {
  if (!s.total) return "No items on the track yet";
  if (s.finished) return `Finished ${obDone(s.finishedAt)}`;
  if (s.late.length) return `${s.late.length} overdue`;
  return s.next.state === "today" ? `${s.next.i.title}, due today` : `Next: ${s.next.i.title}, by ${obDate(s.next.due)}`;
}
const obTone = (s) => s.late.length ? "red" : s.finished ? "green" : s.next && s.next.state === "today" ? "amber" : "teal";
const obBar = (s) => `<span class="ob-bar" role="img" aria-label="${s.done} of ${s.total} done"><i style="width:${
  s.total ? Math.round(s.done / s.total * 100) : 0}%"></i></span>`;

// Everyone on a track at a location, still working there: the overdue first,
// then by start date, the finished last.
function obAt(loc) {
  return obAssigned.map(a => ({ a, e: obPerson(a.employee_id), t: obTrack(a.track_id) }))
    .filter(x => x.t && obWorking(x.e) && x.e.location_id === loc)
    .map(x => ({ ...x, s: obList(x.a) }))
    .sort((x, y) => (x.s.finished - y.s.finished) || (y.s.late.length > 0) - (x.s.late.length > 0)
      || x.a.start_date.localeCompare(y.a.start_date) || obName(x.e).localeCompare(obName(y.e)));
}
// Finished within the last two weeks: still worth seeing on the Overview.
const obRecent = (x) => !x.s.finished || (Date.now() - new Date(x.s.finishedAt)) < 14 * 864e5;

// Who may tick a person's items: an owner, or an admin of their location
// who isn't them. The database holds the same rule.
const obCanTick = (e) => !!e && (isOwner() || (isAdmin() && myLocations().includes(e.location_id) && !obIsMe(e)));

// ---- a checklist -------------------------------------------------------------------------

function obContactHtml(i) {
  if (!i.contact_name && !i.contact_phone) return "";
  return `<span class="ob-contact">${icon("person", 14)}<span>Ask <b>${esc(i.contact_name || "the contact")}</b>${
    i.contact_job ? `, ${esc(i.contact_job)}` : ""}${
    i.contact_email ? ` · <a href="mailto:${esc(i.contact_email)}">${esc(i.contact_email)}</a>` : ""}${
    i.contact_phone ? ` · <a href="tel:${esc(i.contact_phone)}">${esc(obPhone(i.contact_phone))}</a>` : ""}</span></span>`;
}

function obDueText(y) {
  if (y.check) return `Done ${obDone(y.check.done_at)}${y.check.done_by_name ? ` by ${y.check.done_by_name}` : ""}`;
  if (y.state === "late") return `Overdue: due ${obDate(y.due)}`;
  if (y.state === "today") return "Due today";
  return `Due by ${obDate(y.due)}`;
}

function obChecklistHtml(x, canTick) {
  if (!x.s.total) return `<p class="sx-empty">No items on ${esc(x.t.name)} yet.</p>`;
  return `<ol class="ob-list">${x.s.list.map(y => `<li class="ob-item ob-${y.state}">
      ${canTick ? `<button type="button" class="ob-tick${y.check ? " on" : ""}" data-ob-tick="${esc(x.a.id)}|${esc(y.i.id)}"
          aria-pressed="${!!y.check}" aria-label="${y.check ? "Done, untick" : "Mark done"}: ${esc(y.i.title)}">${y.check ? icon("check", 16) : ""}</button>`
        : `<span class="ob-tick${y.check ? " on" : ""}" aria-hidden="true">${y.check ? icon("check", 16) : ""}</span>`}
      <div class="ob-what">
        <div class="ob-line"><b>${esc(y.i.title)}</b><span class="ob-due">${esc(obDueText(y))}</span></div>
        ${y.i.details ? `<p>${esc(y.i.details)}</p>` : ""}
        ${obContactHtml(y.i)}
      </div></li>`).join("")}</ol>`;
}

function obRowHtml(x, attrs) {
  return `<button type="button" class="ob-row" ${attrs} style="${lit(obTone(x.s))}">
    <span class="ob-who"><b>${esc(obName(x.e))}</b><small>${esc(x.t.name)} · started ${esc(obDate(x.a.start_date))}</small></span>
    ${obBar(x.s)}
    <span class="ob-count"><b>${x.s.done}<small>/${x.s.total}</small></b><small title="${esc(obStatus(x.s))}">${esc(obStatus(x.s))}</small></span>
  </button>`;
}

// ---- the Location Dashboard ------------------------------------------------------------------

// The Overview's panel: a bar for each person, opening their checklist.
function obOverviewHtml(loc) {
  const rows = obAt(loc).filter(obRecent);
  if (!rows.length) return "";
  const late = rows.reduce((n, x) => n + x.s.late.length, 0);
  return `<section class="sx-panel sx-full" style="${lit(late ? "red" : "teal")}">
    <header><h3>On-boarding</h3><span>${lxPlural(rows.length, "person", "people")}${late ? ` · ${lxPlural(late, "item")} overdue` : ""}</span>
      <button type="button" class="sx-link" data-lx-tab="locationonboarding">Checklists &rsaquo;</button></header>
    <div class="ob-rows">${rows.map(x => obRowHtml(x, `data-ob-go="${esc(x.a.id)}"`)).join("")}</div>
  </section>`;
}

// For the Overview's To do: everyone with something overdue.
function obTodo(loc) {
  const late = obAt(loc).filter(x => x.s.late.length);
  return late.length && { n: late.length, tone: "red", text: `${late.length === 1 ? "person has" : "people have"} on-boarding overdue`,
    items: late.map(x => `${obName(x.e)} · ${x.s.late.map(y => y.i.title).join(", ")}`), tab: ["locationonboarding", "On-boarding"] };
}

function renderLocationOnboarding() {
  const box = $("lxOnboarding");
  if (!box) return;
  const loc = lxCurrent();
  if (!loc) { box.innerHTML = `<div class="card"><p class="note">You aren't the admin of a location yet.</p></div>`; return; }
  if (obMissing) { box.innerHTML = `<div class="card"><p class="note">On-boarding isn't switched on yet: run migration 0190_onboarding.sql.</p></div>`; return; }
  const rows = obAt(loc), going = rows.filter(x => !x.s.finished), done = rows.filter(x => x.s.finished);
  const card = (x) => {
    const open = obOpen.has(x.a.id);
    return `<div class="ob-card${open ? " open" : ""}" style="${lit(obTone(x.s))}">
      ${obRowHtml(x, `data-ob-toggle="${esc(x.a.id)}" aria-expanded="${open}"`)}
      ${open ? `<div class="ob-body">${obChecklistHtml(x, obCanTick(x.e))}
        ${obCanTick(x.e) ? "" : `<p class="sx-sub">${obIsMe(x.e) ? "Someone else ticks your own on-boarding." : "Only an admin of their location or an owner ticks these."}</p>`}</div>` : ""}
    </div>`;
  };
  box.innerHTML = `<div class="sx cab-admin ob" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">${esc(lxName(loc))} · On-boarding</span>
        <h2>${going.length ? `${lxPlural(going.length, "person", "people")} on-boarding` : "Nobody on-boarding"}</h2>
        <p>Everyone here on an on-boarding track, with each item due by its days from their start. Open someone to see their
          checklist and tick an item off once it's done: you're asked to confirm, and a tick can be taken back. Owners make the
          tracks and add people on Admin → On-boarding.</p>
      </div>
    </section>
    ${obError ? `<p class="error">${esc(obError)}</p>` : ""}
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>In progress</h3><span>${going.length}</span></header>
      ${going.length ? `<div class="ob-cards">${going.map(card).join("")}</div>` : `<p class="sx-empty">Nobody at ${esc(lxName(loc))} is on-boarding.</p>`}
    </section>
    ${done.length ? `<section class="sx-panel" style="${lit("green")}">
      <header><h3>Finished</h3><span>${done.length}</span></header>
      <div class="ob-cards">${done.map(card).join("")}</div>
    </section>` : ""}
  </div>`;
}

// ---- HR: your own ------------------------------------------------------------------------------

function obMine() {
  return obAssigned.map(a => ({ a, e: obPerson(a.employee_id), t: obTrack(a.track_id) }))
    .filter(x => x.t && obIsMe(x.e)).map(x => ({ ...x, s: obList(x.a) }))
    .sort((x, y) => (x.s.finished - y.s.finished) || x.a.start_date.localeCompare(y.a.start_date));
}

// The HR page's card, when there's anything of yours.
function obHrCard() {
  const mine = obMine();
  if (!mine.length) return "";
  const going = mine.filter(x => !x.s.finished), shown = going[0] || mine[0];
  return `<button type="button" class="link-card" data-view="myonboarding"
      style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;${lit("amber")}">
      <span class="well">${icon("userPlus")}</span>
      <span><b>My On-boarding</b><span>${esc(shown.t.name)}: ${shown.s.done} of ${shown.s.total} done. ${esc(obStatus(shown.s))}.</span>
        <span class="go">Open your checklist &rarr;</span></span></button>`;
}

function myOnboardingView() {
  const mine = obMine();
  const head = hero("My On-boarding", "What to get done in your first days and weeks, when each is due, and who to ask.");
  if (!mine.length) return head + comingSoon("You aren't on an on-boarding checklist.");
  return head + `<div class="sx cab-admin ob" style="${lit("amber")}">${mine.map(x => `
    <section class="sx-panel" style="${lit(obTone(x.s))}">
      <header><h3>${esc(x.t.name)}</h3><span>${x.s.done} of ${x.s.total} done · started ${esc(obDate(x.a.start_date))}</span></header>
      ${x.t.details ? `<p class="sx-sub">${esc(x.t.details)}</p>` : ""}
      <div class="ob-mine-bar">${obBar(x.s)}<b>${esc(obStatus(x.s))}</b></div>
      ${obChecklistHtml(x, false)}
      <p class="sx-sub">Your location admin ticks each item off once it's done.</p>
    </section>`).join("")}</div>`;
}

// ---- Admin → On-boarding ---------------------------------------------------------------------

function renderOnboardingAdmin() {
  const box = $("onboardingAdmin");
  if (!box) return;
  if (!isOwner()) { box.innerHTML = ""; return; }
  if (obMissing) {
    box.innerHTML = `<div class="card"><p class="error">Run migration 0190_onboarding.sql in the SQL editor, then reload this page.</p></div>`;
    return;
  }
  const live = obTracks.filter(t => !t.retired_at), retired = obTracks.filter(t => t.retired_at);
  if (obAdmin.track && obAdmin.track !== "new" && !obTrack(obAdmin.track)) obAdmin.track = null;
  if (!obAdmin.track && live.length) obAdmin.track = live[0].id;
  const everyone = obAssigned.map(a => ({ a, e: obPerson(a.employee_id), t: obTrack(a.track_id) }))
    .filter(x => x.t && obWorking(x.e)).map(x => ({ ...x, s: obList(x.a) }));
  const going = everyone.filter(x => !x.s.finished), late = going.reduce((n, x) => n + x.s.late.length, 0);
  const shown = obAdmin.retired ? obTracks : live;
  const t = obAdmin.track === "new" ? null : obTrack(obAdmin.track);

  box.innerHTML = `<div class="sx cab-admin ob" style="${lit("teal")}">
    <section class="sx-hero">
      <div class="sx-hero-text">
        <span class="sx-kicker">People · On-boarding</span>
        <h2>On-boarding checklists</h2>
        <p>A track is a checklist for a kind of new hire, Technicians say. Give it items, each with what to do, how many days from
          someone's start it's due by and who to ask, then add people from the People list with their start date. Their location's
          admins and the owners tick items off on the Location Dashboard and in the app; each person sees their own under HR.</p>
      </div>
    </section>
    ${obError ? `<p class="error">${esc(obError)}</p>` : ""}
    <div class="sx-tiles">
      ${cabTile("Tracks", sxNum(live.length), retired.length ? `${retired.length} retired` : "In use", { colour: "teal" })}
      ${cabTile("On-boarding", sxNum(going.length), going.length === 1 ? "person in progress" : "people in progress", { colour: "slate" })}
      ${cabTile("Overdue", sxNum(late), late === 1 ? "item past its day" : "items past their day", { colour: late ? "red" : "green", hot: late > 0 })}
      ${cabTile("Finished", sxNum(everyone.length - going.length), everyone.length - going.length === 1 ? "person done with a track" : "people done with a track", { colour: "green" })}
    </div>
    <section class="sx-panel" style="${lit("teal")}">
      <header><h3>Tracks</h3><span>${live.length}${retired.length ? ` · ${retired.length} retired` : ""}</span></header>
      <div class="chips ob-tracks">
        ${shown.map(x => `<button type="button" class="chip${x.id === obAdmin.track ? " on" : ""}" data-oba-track="${esc(x.id)}">${esc(x.name)}${
          x.retired_at ? " · retired" : ""} <small>${obPeopleOn(x.id).length}</small></button>`).join("")}
        <button type="button" class="chip${obAdmin.track === "new" ? " on" : ""}" data-oba-track="new">+ New track</button>
        ${retired.length ? `<label class="check ob-show-retired"><input type="checkbox" data-oba-retired${obAdmin.retired ? " checked" : ""}> Show retired</label>` : ""}
      </div>
    </section>
    ${obAdmin.track === "new" ? obTrackFormHtml(null) : t ? obTrackHtml(t) : `<section class="sx-panel"><p class="sx-empty">No tracks yet. Make the first with + New track.</p></section>`}
  </div>`;
}

function obTrackFormHtml(t) {
  return `<section class="sx-panel" style="${lit("teal")}">
    <header><h3>${t ? "The track" : "A new track"}</h3>${t && t.retired_at ? `<span class="badge">Retired</span>` : ""}</header>
    <div class="fields">
      <div class="wide"><label for="obaName">Name</label>
        <input type="text" id="obaName" maxlength="80" placeholder="Technicians" value="${esc(t ? t.name : "")}"></div>
      <div class="wide"><label for="obaDetails">What it's for (optional, shown to the people on it)</label>
        <textarea id="obaDetails" rows="2" maxlength="1000" placeholder="Your first 90 days as a technician">${esc(t ? t.details : "")}</textarea></div>
    </div>
    <div class="row">
      <button type="button" data-oba-act="save-track">${t ? "Save the track" : "Make the track"}</button>
      ${t ? (t.retired_at ? `<button type="button" class="ghost" data-oba-act="unretire">Bring it back</button>`
        : `<button type="button" class="ghost" data-oba-act="retire">Retire it</button>`) : ""}
      ${t && !obPeopleOn(t.id).length ? `<button type="button" class="ghost danger" data-oba-act="delete-track">Delete it</button>` : ""}
      <span class="msg" id="obaTrackMsg" role="status"></span>
    </div>
    ${t && obPeopleOn(t.id).length ? `<p class="sx-sub">Retiring it stops it being offered; everyone on it keeps their checklist. A track
      with nobody on it can be deleted.</p>` : ""}
  </section>`;
}

function obTrackHtml(t) {
  const items = obItemsOf(t.id), on = obPeopleOn(t.id).map(a => ({ a, e: obPerson(a.employee_id), t, s: obList(a) }))
    .sort((x, y) => (x.s.finished - y.s.finished) || x.a.start_date.localeCompare(y.a.start_date));
  const taken = new Set(on.map(x => x.a.employee_id));
  const choices = plRows.filter(e => obWorking(e) && !taken.has(e.id))
    .sort((x, y) => (x.last_name || "").localeCompare(y.last_name || "") || (x.first_name || "").localeCompare(y.first_name || ""));
  const columns = 5;
  return obTrackFormHtml(t) + `
  <section class="sx-panel" style="${lit("amber")}">
    <header><h3>Items</h3><span>${items.length} · in the order they're listed</span></header>
    ${items.length || obAdmin.item === "new" ? `<div class="lc-scroll grows"><table class="lc-table cab-list ob-items">
      <thead><tr><th>#</th><th>Item</th><th>Due</th><th>Contact</th><th></th></tr></thead>
      <tbody>${items.map((i, n) => `<tr class="${obAdmin.item === i.id ? "open" : ""}" data-oba-item="${esc(i.id)}">
          <td>${n + 1}</td>
          <td><b>${esc(i.title)}</b>${i.details ? `<small>${esc(firstLine(i.details))}</small>` : ""}</td>
          <td class="when">${i.due_days === 0 ? "First day" : `Within ${lxPlural(i.due_days, "day")}`}</td>
          <td>${i.contact_name ? `<b>${esc(i.contact_name)}</b>${i.contact_job ? `<small>${esc(i.contact_job)}</small>` : ""}` : `<span class="lc-none">—</span>`}${
            i.contact_phone ? `<small class="ob-tel">${esc(obPhone(i.contact_phone))}</small>` : ""}${
            i.contact_id && !obWorking(obPerson(i.contact_id)) && obPerson(i.contact_id) ? `<small class="ob-warn">Has left: pick someone else</small>` : ""}</td>
          <td class="pl-do"><span class="cab-actions">
            <button type="button" class="ghost cab-arrow" data-oba-move="up" aria-label="Move ${esc(i.title)} up"${n === 0 ? " disabled" : ""}>&uarr;</button>
            <button type="button" class="ghost cab-arrow" data-oba-move="down" aria-label="Move ${esc(i.title)} down"${n === items.length - 1 ? " disabled" : ""}>&darr;</button>
            <button type="button" class="pdf" data-oba-edit="${esc(i.id)}" aria-expanded="${obAdmin.item === i.id}">${obAdmin.item === i.id ? "Close" : "Edit"}</button></span></td>
        </tr>
        ${obAdmin.item === i.id ? `<tr class="editor"><td colspan="${columns}">${obItemFormHtml(i)}</td></tr>` : ""}`).join("")}
        ${obAdmin.item === "new" ? `<tr class="editor"><td colspan="${columns}">${obItemFormHtml(null)}</td></tr>` : ""}
      </tbody>
    </table></div>` : `<p class="sx-empty">No items yet.</p>`}
    ${obAdmin.item === "new" ? "" : `<div class="row cab-add"><button type="button" data-oba-act="add-item">Add an item</button></div>`}
  </section>
  <section class="sx-panel" style="${lit("slate")}">
    <header><h3>People on it</h3><span>${on.length}</span></header>
    ${on.length ? `<div class="lc-scroll grows"><table class="lc-table cab-list ob-people">
      <thead><tr><th>Name</th><th>Started</th><th>Progress</th><th></th></tr></thead>
      <tbody>${on.map(x => `<tr class="${obWorking(x.e) ? "" : "off"}" data-oba-person="${esc(x.a.id)}">
          <td><b>${esc(obName(x.e))}</b><small>${esc([x.e && rpJob(x.e), x.e && plPlace(x.e)].filter(Boolean).join(" · "))}${obWorking(x.e) ? "" : " · has left"}</small></td>
          <td><input type="date" class="ob-start" data-oba-start="${esc(x.a.id)}" value="${esc(x.a.start_date)}" aria-label="${esc(obName(x.e))}'s start date"></td>
          <td><span class="ob-progress" style="${lit(obTone(x.s))}">${obBar(x.s)}<small>${x.s.done} of ${x.s.total} · ${esc(obStatus(x.s))}</small></span></td>
          <td class="pl-do"><button type="button" class="ghost danger" data-oba-remove="${esc(x.a.id)}">Take off</button></td>
        </tr>`).join("")}</tbody>
    </table></div>` : `<p class="sx-empty">Nobody on ${esc(t.name)} yet.</p>`}
    ${t.retired_at ? `<p class="sx-sub">Bring the track back to add people to it.</p>` : `<div class="row cab-add ob-add">
      <select id="obaPerson" aria-label="Who to add"><option value="">Add someone from the People list…</option>${choices.map(e =>
        `<option value="${esc(e.id)}">${esc(`${e.last_name || ""}, ${e.first_name || ""}`.replace(/^, |, $/, ""))}${
          rpJob(e) ? ` · ${esc(rpJob(e))}` : ""}${plPlace(e) ? ` · ${esc(plPlace(e))}` : ""}</option>`).join("")}</select>
      <label for="obaStart">Start date</label><input type="date" id="obaStart" value="${esc(todayISO())}">
      <button type="button" data-oba-act="add-person">Add them</button>
      <span class="msg" id="obaPersonMsg" role="status"></span>
    </div>`}
  </section>`;
}

function obItemFormHtml(i) {
  const people = plRows.filter(e => obWorking(e) || (i && e.id === i.contact_id))
    .sort((x, y) => (x.last_name || "").localeCompare(y.last_name || "") || (x.first_name || "").localeCompare(y.first_name || ""));
  return `<div class="ob-item-form" data-oba-form="${esc(i ? i.id : "new")}">
    <div class="fields">
      <div class="wide"><label for="obaTitle">Title</label>
        <input type="text" id="obaTitle" maxlength="120" placeholder="Safety orientation" value="${esc(i ? i.title : "")}"></div>
      <div class="wide"><label for="obaItemDetails">Description (optional)</label>
        <textarea id="obaItemDetails" rows="3" maxlength="2000" placeholder="What to do, where, and what to bring">${esc(i ? i.details : "")}</textarea></div>
      <div><label for="obaDays">Due within (days of starting)</label>
        <input type="number" id="obaDays" min="0" max="365" step="1" value="${i ? i.due_days : 7}">
        <small class="note">0 is their first day.</small></div>
      <div><label for="obaContact">Contact</label>
        <select id="obaContact"><option value="">No contact</option>${people.map(e => `<option value="${esc(e.id)}"${
          i && i.contact_id === e.id ? " selected" : ""}>${esc(plName(e))}${rpJob(e) ? ` · ${esc(rpJob(e))}` : ""}${
          plPlace(e) ? ` · ${esc(plPlace(e))}` : ""}</option>`).join("")}</select></div>
      <div><label for="obaPhone">Contact's phone (optional)</label>
        <input type="tel" id="obaPhone" maxlength="20" placeholder="(208) 555-0100" value="${esc(i ? obPhone(i.contact_phone) : "")}"></div>
    </div>
    <div class="row">
      <button type="button" data-oba-act="save-item">${i ? "Save the item" : "Add the item"}</button>
      <button type="button" class="ghost" data-oba-act="cancel-item">Cancel</button>
      ${i ? `<button type="button" class="ghost danger" data-oba-act="delete-item">Delete it</button>` : ""}
      <span class="msg" id="obaItemMsg" role="status"></span>
    </div>
  </div>`;
}

// ---- what the controls do ------------------------------------------------------------------

// Everything that shows on-boarding, drawn again.
function obRedraw() {
  safely(renderOnboardingAdmin, renderLocationOnboarding, renderLocationOverview);
  if (viewShown === "myonboarding" || viewShown === "hr") showView(viewShown);
}

const obSay = (id, text, bad = true) => { const el = $(id); if (el) { el.textContent = text; el.classList.toggle("error", bad); } };

async function obSaveTrack() {
  const name = $("obaName").value.trim(), details = $("obaDetails").value.trim();
  if (!name) return obSay("obaTrackMsg", "Give the track a name.");
  const making = obAdmin.track === "new";
  const { data, error } = making
    ? await db.from("onboarding_tracks").insert({ name, details }).select("*").single()
    : await db.from("onboarding_tracks").update({ name, details }).eq("id", obAdmin.track).select("*").single();
  if (error) return obSay("obaTrackMsg", /duplicate|unique/i.test(error.message) ? "There's already a track with that name." : error.message);
  obTracks = obTracks.filter(t => t.id !== data.id).concat([data]).sort((x, y) => x.name.localeCompare(y.name));
  obAdmin.track = data.id;
  renderOnboardingAdmin();
  obSay("obaTrackMsg", making ? "Made. Now give it items." : "Saved.", false);
}

async function obSetRetired(on) {
  const t = obTrack(obAdmin.track);
  if (!t) return;
  if (on && !confirm(`Retire ${t.name}? It stops being offered; the ${lxPlural(obPeopleOn(t.id).length, "person", "people")} on it keep their checklists.`)) return;
  const { data, error } = await db.from("onboarding_tracks").update({ retired_at: on ? new Date().toISOString() : null })
    .eq("id", t.id).select("*").single();
  if (error) return obSay("obaTrackMsg", error.message);
  Object.assign(t, data);
  if (on) obAdmin.retired = true;
  renderOnboardingAdmin();
}

async function obDeleteTrack() {
  const t = obTrack(obAdmin.track);
  if (!t || !confirm(`Delete ${t.name} and its ${lxPlural(obItemsOf(t.id).length, "item")}? This can't be undone.`)) return;
  const { error } = await db.from("onboarding_tracks").delete().eq("id", t.id);
  if (error) return obSay("obaTrackMsg", /foreign key|violates/i.test(error.message) ? "Someone is on it: retire it instead." : error.message);
  obTracks = obTracks.filter(x => x.id !== t.id);
  obItems = obItems.filter(i => i.track_id !== t.id);
  obAdmin.track = null;
  renderOnboardingAdmin();
}

async function obSaveItem() {
  const editing = obAdmin.item, t = obTrack(obAdmin.track);
  const title = $("obaTitle").value.trim(), details = $("obaItemDetails").value.trim();
  const days = Number($("obaDays").value), phone = $("obaPhone").value.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (!title) return obSay("obaItemMsg", "Give the item a title.");
  if (!Number.isInteger(days) || days < 0 || days > 365) return obSay("obaItemMsg", "Due within is a whole number of days, 0 to 365.");
  if (phone && phone.length !== 10) return obSay("obaItemMsg", "A phone number is ten digits, area code first.");
  const row = { title, details, due_days: days, contact_id: $("obaContact").value || null, contact_phone: phone };
  const items = obItemsOf(t.id);
  const { data, error } = editing === "new"
    ? await db.from("onboarding_items").insert({ ...row, track_id: t.id,
        sort_order: items.length ? Math.max(...items.map(i => i.sort_order)) + 1 : 1 }).select("*").single()
    : await db.from("onboarding_items").update(row).eq("id", editing).select("*").single();
  if (error) return obSay("obaItemMsg", error.message);
  obItems = obItems.filter(i => i.id !== data.id).concat([data]);
  obAdmin.item = null;
  obRedraw();
}

async function obDeleteItem() {
  const i = obItems.find(x => x.id === obAdmin.item);
  if (!i) return;
  const ticked = obChecks.filter(c => c.item_id === i.id).length;
  if (!confirm(`Delete "${i.title}" from the track?${ticked ? ` It comes off everyone's checklist, with the ${lxPlural(ticked, "tick")} it has.` : ""} This can't be undone.`)) return;
  const { error } = await db.from("onboarding_items").delete().eq("id", i.id);
  if (error) return obSay("obaItemMsg", error.message);
  obItems = obItems.filter(x => x.id !== i.id);
  obChecks = obChecks.filter(c => c.item_id !== i.id);
  obAdmin.item = null;
  obRedraw();
}

// Swaps an item with the one above or below it.
async function obMove(id, way) {
  const i = obItems.find(x => x.id === id);
  if (!i) return;
  const list = obItemsOf(i.track_id), at = list.indexOf(i), other = list[way === "up" ? at - 1 : at + 1];
  if (!other) return;
  // Numbered afresh, so two items with the same number can't stay stuck.
  const order = list.slice();
  order.splice(at, 1);
  order.splice(order.indexOf(other) + (way === "up" ? 0 : 1), 0, i);
  const changed = order.map((x, n) => ({ x, n: n + 1 })).filter(({ x, n }) => x.sort_order !== n);
  for (const { x, n } of changed) {
    const { error } = await db.from("onboarding_items").update({ sort_order: n }).eq("id", x.id);
    if (error) { alert(`Couldn't move it: ${error.message}`); break; }
    x.sort_order = n;
  }
  obRedraw();
}

async function obAddPerson() {
  const t = obTrack(obAdmin.track), who = $("obaPerson").value, start = $("obaStart").value;
  if (!who) return obSay("obaPersonMsg", "Pick someone from the People list.");
  if (!start) return obSay("obaPersonMsg", "Give their start date.");
  const { data, error } = await db.from("onboarding_assignments").insert({ track_id: t.id, employee_id: who, start_date: start })
    .select("*").single();
  if (error) return obSay("obaPersonMsg", /duplicate|unique/i.test(error.message) ? "They're on it already." : error.message);
  obAssigned.push(data);
  renderOnboardingAdmin();
  obSay("obaPersonMsg", `Added ${obName(obPerson(who))}. They're told in the app, if they have it.`, false);
  notify("onboarding_added", data.id);
  safely(renderLocationOnboarding, renderLocationOverview);
}

async function obRemovePerson(id) {
  const a = obAssigned.find(x => x.id === id), e = a && obPerson(a.employee_id), t = a && obTrack(a.track_id);
  if (!a) return;
  const ticked = obChecks.filter(c => c.assignment_id === id).length;
  if (!confirm(`Take ${obName(e)} off ${t ? t.name : "the track"}?${ticked ? ` Their ${lxPlural(ticked, "tick")} go too.` : ""} This can't be undone.`)) return;
  const { error } = await db.from("onboarding_assignments").delete().eq("id", id);
  if (error) return alert(`Couldn't take them off: ${error.message}`);
  obAssigned = obAssigned.filter(x => x.id !== id);
  obChecks = obChecks.filter(c => c.assignment_id !== id);
  obOpen.delete(id);
  obRedraw();
}

async function obSetStart(id, value) {
  const a = obAssigned.find(x => x.id === id);
  if (!a || !value || value === a.start_date) return;
  const { error } = await db.from("onboarding_assignments").update({ start_date: value }).eq("id", id);
  if (error) { alert(`Couldn't change the start date: ${error.message}`); return renderOnboardingAdmin(); }
  a.start_date = value;
  obRedraw();
}

// Ticks or unticks an item, once they've said so.
async function obTick(button) {
  const [aid, iid] = button.dataset.obTick.split("|");
  const a = obAssigned.find(x => x.id === aid), i = obItems.find(x => x.id === iid);
  if (!a || !i) return;
  const e = obPerson(a.employee_id), done = !obCheck(a, i);
  if (!confirm(done ? `Mark "${i.title}" done for ${obName(e)}?`
    : `Untick "${i.title}" for ${obName(e)}? It goes back to not done.`)) return;
  button.disabled = true;
  const { data, error } = await db.rpc("check_onboarding_item", { assignment: aid, item: iid, done });
  if (error) { button.disabled = false; return alert(`That didn't save: ${error.message}`); }
  obChecks = obChecks.filter(c => !(c.assignment_id === aid && c.item_id === iid));
  if (done) obChecks.push({ id: `local-${aid}-${iid}`, assignment_id: aid, item_id: iid, done_at: data || new Date().toISOString(),
    done_by: me.id, done_by_name: (profile && profile.full_name) || me.email || "" });
  obRedraw();
}

document.addEventListener("click", (event) => {
  const tick = event.target.closest("[data-ob-tick]");
  if (tick) return obTick(tick);
  const toggle = event.target.closest("[data-ob-toggle]");
  if (toggle) {
    const id = toggle.dataset.obToggle;
    if (obOpen.has(id)) obOpen.delete(id); else obOpen.add(id);
    return renderLocationOnboarding();
  }
  const go = event.target.closest("[data-ob-go]");
  if (go) {
    obOpen.add(go.dataset.obGo);
    renderLocationOnboarding();
    const tab = document.querySelector('#locationNav [data-tab="locationonboarding"]');
    if (tab) tab.click();
    return;
  }
  const track = event.target.closest("[data-oba-track]");
  if (track) { obAdmin.track = track.dataset.obaTrack; obAdmin.item = null; return renderOnboardingAdmin(); }
  const edit = event.target.closest("[data-oba-edit]");
  if (edit) { obAdmin.item = obAdmin.item === edit.dataset.obaEdit ? null : edit.dataset.obaEdit; return renderOnboardingAdmin(); }
  const move = event.target.closest("[data-oba-move]");
  if (move) return obMove(move.closest("[data-oba-item]").dataset.obaItem, move.dataset.obaMove);
  const remove = event.target.closest("[data-oba-remove]");
  if (remove) return obRemovePerson(remove.dataset.obaRemove);
  const act = event.target.closest("[data-oba-act]");
  if (!act) return;
  const run = {
    "save-track": obSaveTrack, retire: () => obSetRetired(true), unretire: () => obSetRetired(false), "delete-track": obDeleteTrack,
    "add-item": () => { obAdmin.item = "new"; renderOnboardingAdmin(); const f = $("obaTitle"); if (f) f.focus(); },
    "cancel-item": () => { obAdmin.item = null; renderOnboardingAdmin(); },
    "save-item": obSaveItem, "delete-item": obDeleteItem, "add-person": obAddPerson
  }[act.dataset.obaAct];
  if (run) run();
});

document.addEventListener("change", (event) => {
  const t = event.target;
  if (t.matches("[data-oba-retired]")) { obAdmin.retired = t.checked; return renderOnboardingAdmin(); }
  if (t.matches("[data-oba-start]")) return obSetStart(t.dataset.obaStart, t.value);
});
