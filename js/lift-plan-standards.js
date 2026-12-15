// ---- Standard Plans (0187) ---------------------------------------------------
//
// A lift plan for a job that's done again and again. The Safety Manager makes
// one from an approved plan (Make a standard plan, on its page). Anyone
// starting a new lift plan can start from one: the crane, the load, the
// rigging and the hazards filled in, to change if this lift is different, and
// the Job information and the pre-lift inspection left for this lift. It's
// sent and approved like any other plan, saying which standard it came from
// and which of those parts were changed from it.
//
// The database keeps none of a plan's job information, inspection or photos
// in a standard, and only the Safety Manager makes, renames or retires one.
// The app's are in LiftPlanStandard.swift, read the same way.

let lpStandards = [];            // every one, retired too: a plan from a retired one still names it
let lpStandardsReady = false;    // the table is there (0187 has been run)
let lpStdQuery = "";             // the list's search
let lpStdRenaming = null;        // the Safety Manager's: the one whose name and note are open
let lpStdMaking = null;          // the plan whose Make a standard plan box is open
let lpStdNotice = "";            // said once at the top of the list, after a change

function readStandards() {
  return allRows(() => db.from("lift_plan_standards").select("*").order("name").order("id"));
}

// Before 0187 there's no such table: New Lift Plan works as it did.
function lpTakeStandards(result) {
  lpStandardsReady = !result.error;
  lpStandards = !result.error && result.data || [];
}

async function loadStandards() {
  lpTakeStandards(await readStandards());
}

const lpStandard = (id) => id && lpStandards.find(s => s.id === id) || null;
const lpLiveStandards = () => lpStandards.filter(s => !s.retired_at);
const lpStandardMadeFrom = (planId) => lpStandards.find(s => s.source_plan_id === planId && !s.retired_at) || null;
// New Lift Plan asks "new or standard?" once there's a standard to pick, and
// always for the Safety Manager, who looks after them there.
const lpShowsChooser = () => lpStandardsReady && (lpLiveStandards().length > 0 || isSafetyManager());

// The parts of a plan a standard fills in, as a plan from one names what was
// changed (lift_plans.standard_changes). The app's LiftPlanStandard.Part.
const LP_STANDARD_PARTS = { crane: "Crane type & capacity", load: "Load weight", rigging: "Rigging", hazards: "Hazards & lift path" };

// A new plan from a standard: its crane, load, rigging and hazards, and the
// job information, inspection and photos left for this lift.
function lpStandardStart(s) {
  const v = { ...(s.plan || {}) };
  ["id", "status", "lift_date", "location", "job_description", "rigger_in_charge", "signal_person",
    "inspection", "photo_paths", "review_note", "standard_changes"].forEach(k => { delete v[k]; });
  v.standard_id = s.id;
  return v;
}

// Which of a standard's parts a plan changed before it was sent, as the app
// works it out. A weight is the same within a pound (or a tenth of a
// percent), so switching the unit back and forth isn't a change; a bridge
// crane's capacity at this radius and its truck boxes are worked out, not typed.
function lpStandardChanges(body, base) {
  const text = (x) => String(x ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const same = (a, b) => text(a) === text(b);
  const sameWeight = (a, b) => {
    const x = lpNum(a), y = lpNum(b);
    if (x == null || y == null) return x == null && y == null;
    return Math.abs(x - y) <= Math.max(1, 0.001 * Math.max(Math.abs(x), Math.abs(y)));
  };
  // Pounds since form version 3, compared as a number; words from before, as words.
  const sameCapacity = (a, b) => {
    const x = lpPounds(String(a ?? "")), y = lpPounds(String(b ?? ""));
    return x != null && y != null ? sameWeight(x, y) : same(a, b);
  };
  const methods = (list) => (list || []).filter(m => WEIGHT_METHODS[m]).sort().join(",");
  const rows = (list) => (list || []).filter(r => ["item", "type", "size", "wll", "qty", "angle"].some(k => String(r[k] ?? "").trim())
    || lpNum(r.weight) != null);
  const truck = body.crane_type !== "bridge";
  const same_ = {
    crane: () => (body.crane_type || null) === (base.crane_type || null)
      && sameCapacity(body.rated_capacity, base.rated_capacity)
      && (!truck || (same(body.truck_details, base.truck_details) && same(body.working_radius, base.working_radius)
        && sameCapacity(body.capacity_at_config, base.capacity_at_config)))
      && ["center_of_gravity_confirmed", "within_rated_capacity", "load_chart_consulted"].every(k => !!body[k] === !!base[k]),
    load: () => same(body.load_description, base.load_description) && sameWeight(body.load_weight, base.load_weight)
      && methods(body.weight_methods) === methods(base.weight_methods) && same(body.weight_source, base.weight_source),
    rigging: () => {
      const a = rows(body.rigging), b = rows(base.rigging);
      return a.length === b.length
        && a.every((r, i) => ["item", "type", "size", "qty", "angle"].every(k => same(r[k], b[i][k]))
          && sameCapacity(r.wll, b[i].wll) && sameWeight(r.weight, b[i].weight))
        && same(body.below_hook_device, base.below_hook_device) && same(body.hitch_type, base.hitch_type);
    },
    hazards: () => same(body.hazards, base.hazards) && same(body.lift_path, base.lift_path)
  };
  return Object.keys(LP_STANDARD_PARTS).filter(k => !same_[k]());
}

// What a plan sends about its standard, if it has one (lpBody).
function lpStandardFields(d, body) {
  if (!d.standardId) return;
  const s = lpStandard(d.standardId);
  body.standard_id = d.standardId;
  // Unknown if the standard can't be found: the plan still says which it was.
  body.standard_changes = s ? lpStandardChanges(body, s.plan || {}) : null;
}

const lpStdCrane = (p) => p.crane_type === "truck" ? "Truck crane" : p.crane_type === "bridge" ? "Bridge crane" : "";
const lpStdSummary = (s) => [lpStdCrane(s.plan || {}), String((s.plan || {}).load_description || "").trim()].filter(Boolean).join(" · ");

// ---- the form and a plan's page ------------------------------------------------

// At the top of the form: which standard, and what's left to do.
function lpStandardBannerHtml(d) {
  if (!d.standardId) return "";
  const s = lpStandard(d.standardId);
  return `<div class="lp-status lp-std-banner" style="${lit("steel")}"><span class="cab-tag">Standard plan</span>
    <b>${esc(s ? s.name : "A standard plan")}</b>
    ${s && s.notes ? `<p>${esc(s.notes)}</p>` : ""}
    <p class="lp-std-todo">${d.editing ? "Started from this standard plan. Whoever approves it sees which parts were changed from it."
      : "Fill in the Job information and tick the pre-lift inspection for this lift. The crane, load, rigging and hazards are the standard's: check them, and change anything that's different this time."}</p>
  </div>`;
}

// On a plan's page: the standard it came from, and what was changed from it.
function lpFromStandardHtml(plan) {
  if (!plan.standard_id) return "";
  const s = lpStandard(plan.standard_id);
  const changes = Array.isArray(plan.standard_changes) ? plan.standard_changes : null;
  return `<div class="lp-status lp-std-banner" style="${lit("steel")}"><span class="cab-tag">Standard plan${s && s.retired_at ? " · retired" : ""}</span>
    <b>${esc(s ? s.name : "Started from a standard plan")}</b>
    ${!changes ? "" : changes.length
      ? `<p class="lp-std-changed">Changed from the standard before it was sent: ${esc(changes.map(k => LP_STANDARD_PARTS[k] || k).join(", "))}.</p>`
      : `<p>Sent as the standard: only the Job information and the pre-lift inspection were filled in.</p>`}
  </div>`;
}

// The Safety Manager's, on an approved plan: make it a standard plan.
function lpStandardButtonHtml(plan) {
  if (plan.status !== "approved" || !isSafetyManager() || !lpStandardsReady) return "";
  if (lpStandardMadeFrom(plan.id) || lpStdMaking === plan.id) return "";
  return `<button type="button" class="ghost" data-lp-std-make="${esc(plan.id)}">${icon("doc", 15)}Make a standard plan</button>`;
}

function lpStandardBelowHtml(plan) {
  if (plan.status !== "approved" || !isSafetyManager() || !lpStandardsReady) return "";
  const made = lpStandardMadeFrom(plan.id);
  if (made) {
    return `<p class="note lp-std-note">${icon("doc", 15)}<span>This plan is the standard plan “${esc(made.name)}”.
      <button type="button" class="linkish" data-view="liftplanstandards">Rename or retire it</button></span></p>`;
  }
  if (lpStdMaking !== plan.id) return "";
  const name = lpSummary(plan) === "Untitled lift" ? "" : lpSummary(plan);
  return `<section class="lp-sec cab-admin lp-std-make" style="${lit("steel")}">
    <h2>${icon("doc", 17)}Make a standard plan</h2>
    <p class="lp-hint">Anyone starting a new lift plan can pick it, fill in the Job information and tick the pre-lift inspection.
      The crane, load, rigging and hazards come from this plan. Its job information, inspection and pictures don't.</p>
    <div class="fields">
      <div class="lp-field wide"><label for="lpStdName">Name</label>
        <input id="lpStdName" maxlength="120" value="${esc(name)}"></div>
      <div class="lp-field wide"><label for="lpStdNotes">When to use it (optional)</label>
        <input id="lpStdNotes" maxlength="500" placeholder="Bay 2 bridge crane only."></div>
    </div>
    <div class="row">
      <button type="button" data-lp-std-make-save="${esc(plan.id)}">Make standard plan</button>
      <button type="button" class="ghost" data-lp-std-make-cancel>Cancel</button>
      <span class="msg"></span>
    </div>
  </section>`;
}

// ---- New Lift Plan: new or standard? -------------------------------------------

function liftPlanStartView() {
  const live = lpLiveStandards().length;
  return hero("New Lift Plan", "Start a blank plan, or start from a standard plan for a job that's done again and again.")
    + `<div class="lp-start lp-choose">
      <button type="button" class="cab-card lp-new" data-lp-blank style="${lit("green")}">
        <span class="cab-glyph">${icon("plus", 22)}</span>
        <span class="lp-new-main"><b>New plan</b>
          <span>Fill out every part of a crane lift and rigging plan. It saves as a draft as you go.</span></span>
        <span class="cab-chev" aria-hidden="true">&rsaquo;</span>
      </button>
      <button type="button" class="cab-card lp-new" data-view="liftplanstandards" style="${lit("steel")}">
        <span class="cab-glyph">${icon("doc", 22)}</span>
        <span class="lp-new-main"><b>Standard plan</b>
          <span>${live ? `Pick ${live === 1 ? "the standard plan" : `one of ${live} standard plans`}, fill in the Job information and tick the pre-lift inspection. The rest is filled in.`
            : "None yet. Make one from an approved plan's page: Make a standard plan."}</span></span>
        <span class="cab-chev" aria-hidden="true">&rsaquo;</span>
      </button>
    </div>`;
}

// ---- the standard plans, searchable --------------------------------------------

function liftPlanStandardsView() {
  if (!lpStandardsReady) {
    return hero("Standard Plans") + `<div class="sr-empty"><b>Standard plans aren't set up yet.</b>
      <p>They're ready once migration 0187 has been run.</p>
      <p><button type="button" class="ghost" data-view="rigging">Back to the Crane Center</button></p></div>`;
  }
  const notice = lpStdNotice;
  lpStdNotice = "";
  return hero("Standard Plans", "Pick one to start a plan with its crane, load, rigging and hazards filled in. "
      + "Fill in the Job information and tick the pre-lift inspection for this lift, change anything that's different, and send it for approval as usual.")
    + `<div class="lp-std">
      ${notice ? `<p class="lp-notice">${icon("checkCircle", 18)}<span>${esc(notice)}</span></p>` : ""}
      <input type="search" id="lpStdSearch" class="search lp-std-search" placeholder="Search standard plans" aria-label="Search standard plans"
        value="${esc(lpStdQuery)}" autocomplete="off">
      <div id="lpStdList">${lpStdListHtml()}</div>
    </div>`;
}

function lpStdListHtml() {
  const words = lpStdQuery.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (s) => {
    const text = [s.name, s.notes, lpStdSummary(s), s.location_id ? shopName(s.location_id) : ""].join(" ").toLowerCase();
    return words.every(w => text.includes(w));
  };
  const home = me && me.location_id;
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  const all = lpLiveStandards();
  const live = all.filter(hit).sort((a, b) => (b.location_id === home) - (a.location_id === home) || byName(a, b));
  const manager = isSafetyManager();
  const retired = manager ? lpStandards.filter(s => s.retired_at).filter(hit).sort(byName) : [];
  const empty = !all.length
    ? (manager ? "None yet. Open an approved lift plan and choose Make a standard plan." : "None yet. The Safety Manager makes them from approved plans.")
    : `Nothing matches “${lpStdQuery.trim()}”.`;
  return `<div class="group-title">${words.length ? "Matching" : "Standard plans"}${all.length
      ? ` <span class="lp-std-count">${live.length} of ${all.length}</span>` : ""}</div>
    ${live.length ? `<div class="lp-std-list">${live.map(s => lpStdRowHtml(s, false)).join("")}</div>` : `<p class="crane-empty">${esc(empty)}</p>`}
    ${retired.length ? `<div class="group-title">Retired <span class="lp-std-count">Only you see these</span></div>
      <div class="lp-std-list">${retired.map(s => lpStdRowHtml(s, true)).join("")}</div>` : ""}`;
}

function lpStdRowHtml(s, retired) {
  const manager = isSafetyManager();
  const home = me && me.location_id;
  const summary = lpStdSummary(s);
  if (manager && lpStdRenaming === s.id) {
    return `<div class="lp-std-row cab-admin" style="${lit("steel")}" data-lp-std-row="${esc(s.id)}">
      <div class="fields">
        <div class="lp-field wide"><label for="lpStdRenameName">Name</label>
          <input id="lpStdRenameName" maxlength="120" value="${esc(s.name)}"></div>
        <div class="lp-field wide"><label for="lpStdRenameNotes">When to use it (optional)</label>
          <input id="lpStdRenameNotes" maxlength="500" value="${esc(s.notes || "")}"></div>
      </div>
      <div class="row">
        <button type="button" data-lp-std-rename-save="${esc(s.id)}">Save</button>
        <button type="button" class="ghost" data-lp-std-rename-cancel>Cancel</button>
        <span class="msg"></span>
      </div>
    </div>`;
  }
  const tags = (s.location_id ? `<span class="cab-tag${s.location_id === home ? " home" : ""}">${esc(shopName(s.location_id))}</span>` : "")
    + (retired ? `<span class="cab-tag">Retired</span>` : "");
  const main = `${tags ? `<span class="lp-std-tags">${tags}</span>` : ""}
      <b>${esc(s.name)}</b>
      ${summary ? `<span class="lp-std-sum">${esc(summary)}</span>` : ""}
      ${s.notes ? `<span class="lp-std-notes">${esc(s.notes)}</span>` : ""}`;
  return `<div class="lp-std-row cab-admin${retired ? " retired" : ""}" style="${lit(retired ? "slate" : "steel")}" data-lp-std-row="${esc(s.id)}">
    ${retired ? `<div class="lp-std-main">${main}</div>`
      : `<button type="button" class="lp-std-main" data-lp-std-use="${esc(s.id)}" aria-label="Start a plan from ${esc(s.name)}">${main}
        <span class="cab-chev" aria-hidden="true">&rsaquo;</span></button>`}
    ${manager ? `<div class="row lp-std-acts">
      <button type="button" class="ghost" data-lp-std-rename="${esc(s.id)}">Rename</button>
      ${retired ? `<button type="button" class="ghost" data-lp-std-back="${esc(s.id)}">Bring back</button>`
        : `<button type="button" class="ghost danger" data-lp-std-retire="${esc(s.id)}">Retire</button>`}
      <span class="msg"></span>
    </div>` : ""}
  </div>`;
}

const lpStdRedrawList = () => { if ($("lpStdList")) $("lpStdList").innerHTML = lpStdListHtml(); };

function lpStdRefusal(error) {
  const text = String((error && error.message) || error || "");
  if (/Only the Safety Manager|Only an approved plan|already a standard plan|Give the standard plan a name|Another standard plan|isn't on the record/.test(text)) {
    return text;
  }
  return lpRefusal(error);
}

// The Safety Manager's: rename, retire, bring back. Nil when it worked.
async function lpStdChange(s, name, notes, retired, msg) {
  if (msg) msg.textContent = "Saving…";
  const { error } = await db.rpc("change_standard_lift_plan", {
    standard: s.id, standard_name: name, standard_notes: notes, retired });
  if (error) {
    if (msg) msg.textContent = lpStdRefusal(error);
    return false;
  }
  await loadStandards();
  return true;
}

document.addEventListener("input", (event) => {
  if (event.target.id !== "lpStdSearch") return;
  lpStdQuery = event.target.value;
  lpStdRedrawList();
});

document.addEventListener("click", async (event) => {
  // New Lift Plan's two ways in.
  if (event.target.closest("[data-lp-blank]")) {
    if (lpDraft && !(await lpLetGo())) return;
    lpStartDraft();
    return showView("liftplanform");
  }
  const use = event.target.closest("[data-lp-std-use]");
  if (use) {
    const s = lpStandard(use.dataset.lpStdUse);
    if (!s) return;
    if (lpDraft && !(await lpLetGo())) return;
    // As a draft not saved yet: it saves itself once something's put in.
    lpStartDraft(null, { id: crypto.randomUUID(), plan: lpStandardStart(s), updated_at: null });
    return showView("liftplanform");
  }

  // Making one, on an approved plan's page.
  const make = event.target.closest("[data-lp-std-make]");
  if (make) {
    lpStdMaking = make.dataset.lpStdMake;
    const y = window.scrollY;
    showView("liftplan");
    window.scrollTo(0, y);
    const box = $("lpStdName");
    if (box) { box.focus({ preventScroll: true }); box.select(); }
    return;
  }
  if (event.target.closest("[data-lp-std-make-cancel]")) {
    lpStdMaking = null;
    const y = window.scrollY;
    showView("liftplan");
    window.scrollTo(0, y);
    return;
  }
  const makeSave = event.target.closest("[data-lp-std-make-save]");
  if (makeSave) {
    const name = ($("lpStdName").value || "").trim(), notes = ($("lpStdNotes").value || "").trim();
    const msg = makeSave.parentElement.querySelector(".msg");
    if (!name) { msg.textContent = "Give the standard plan a name."; $("lpStdName").focus(); return; }
    makeSave.disabled = true;
    msg.textContent = "Saving…";
    const { error } = await db.rpc("make_standard_lift_plan", {
      plan_id: makeSave.dataset.lpStdMakeSave, standard_name: name, standard_notes: notes });
    if (error) { makeSave.disabled = false; msg.textContent = lpStdRefusal(error); return; }
    await loadStandards();
    lpStdMaking = null;
    lpNotice = `It's the standard plan “${name}” now. Anyone starting a new lift plan can pick it.`;
    return showView("liftplan");
  }

  // Looking after them, on the list.
  const rename = event.target.closest("[data-lp-std-rename]");
  if (rename) {
    lpStdRenaming = rename.dataset.lpStdRename;
    lpStdRedrawList();
    const box = $("lpStdRenameName");
    if (box) { box.focus(); box.select(); }
    return;
  }
  if (event.target.closest("[data-lp-std-rename-cancel]")) {
    lpStdRenaming = null;
    return lpStdRedrawList();
  }
  const renameSave = event.target.closest("[data-lp-std-rename-save]");
  if (renameSave) {
    const s = lpStandard(renameSave.dataset.lpStdRenameSave);
    const name = ($("lpStdRenameName").value || "").trim(), notes = ($("lpStdRenameNotes").value || "").trim();
    const msg = renameSave.parentElement.querySelector(".msg");
    if (!s) return;
    if (!name) { msg.textContent = "Give the standard plan a name."; return; }
    renameSave.disabled = true;
    if (await lpStdChange(s, name, notes, !!s.retired_at, msg)) {
      lpStdRenaming = null;
      lpStdRedrawList();
    } else renameSave.disabled = false;
    return;
  }
  const retire = event.target.closest("[data-lp-std-retire]");
  if (retire) {
    const s = lpStandard(retire.dataset.lpStdRetire);
    if (!s || !confirm(`Retire the standard plan “${s.name}”? Nobody can start a plan from it after this. `
      + "Plans already made from it keep saying so, and you can bring it back from the bottom of this list.")) return;
    retire.disabled = true;
    if (await lpStdChange(s, s.name, s.notes || "", true, retire.parentElement.querySelector(".msg"))) {
      lpStdNotice = `“${s.name}” is retired.`;
      showView("liftplanstandards");
    } else retire.disabled = false;
    return;
  }
  const back = event.target.closest("[data-lp-std-back]");
  if (back) {
    const s = lpStandard(back.dataset.lpStdBack);
    if (!s) return;
    back.disabled = true;
    if (await lpStdChange(s, s.name, s.notes || "", false, back.parentElement.querySelector(".msg"))) {
      lpStdNotice = `“${s.name}” is back on the list.`;
      showView("liftplanstandards");
    } else back.disabled = false;
  }
});
