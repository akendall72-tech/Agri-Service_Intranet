// Who can give a forklift driving test (0191)
//
// The Safety dashboard's Driving Testers tab. With nothing chosen, anyone
// signed in can give one, as it's always been. The Safety Manager narrows it
// with a box for anyone whose own forklift card is good today, people added by
// name, or both; either is enough. For everyone else the driving test isn't in
// the Forklift Center, here or in the app, and the database refuses a test
// from them, owners included.

// What the database says about you: "anyone" (nobody's been chosen), "tester"
// (you're one of them) or "none". Null until it's answered.
let dtAccess = null;
const canGiveTest = () => dtAccess === "anyone" || dtAccess === "tester";

// The choices: one "certified" row for the box, and one "person" row each.
// Only owners read them.
let dtTesters = [], dtTestersError = null, dtTesterQuery = "";

async function loadDrivingTesters() {
  const [access, list] = await Promise.all([
    db.rpc("driving_test_access"),
    isOwner() ? db.from("forklift_testers").select("*").order("person_name").order("id") : { data: [] }
  ]);
  // Before 0191, or with no answer, the test is shown: the database decides
  // when one is saved.
  dtAccess = access.error ? "anyone" : access.data || "anyone";
  dtTestersError = list.error ? list.error.message : null;
  dtTesters = list.error ? [] : list.data || [];
}

// Whether someone's own card is good today, as their My Certification shows it
// and holds_forklift_card() decides it.
function dtHoldsCard(person) {
  const card = certificationOf(person.email, person.full_name || "");
  return !!card && ["b-current", "b-expiring"].includes(certStatusNow(card)[1]);
}

const dtPeople = (n) => `${n} ${n === 1 ? "person" : "people"}`;
const dtPlace = (p) => locations[p.location_id] || "No location set";

// Everyone who can give one while some are chosen: those added by name, then,
// with the box ticked, whoever else holds a good card.
function dtRows() {
  const byId = new Map(people.map(p => [p.id, p]));
  const named = dtTesters.filter(t => t.kind === "person").map(t => {
    const p = byId.get(t.person_id);
    return { t, p, name: (p && (p.full_name || p.email)) || t.person_name || "Someone",
             on: !!p && !p.deactivated_at, card: !!p && dtHoldsCard(p) };
  });
  const ids = new Set(named.map(x => x.t.person_id));
  const byCard = !dtTesters.some(t => t.kind === "certified") ? []
    : people.filter(p => !p.deactivated_at && !ids.has(p.id) && dtHoldsCard(p))
      .map(p => ({ t: null, p, name: p.full_name || p.email, on: true, card: true }));
  const byName = (a, b) => a.name.localeCompare(b.name);
  return [...named.sort(byName), ...byCard.sort(byName)];
}

// What it comes to, at the top: who can give a test right now.
function dtSummary(rows) {
  const line = (tone, symbol, title, text) => `<div class="dt-verdict ${tone}" id="dtSummary">${icon(symbol, 20)}<span><b>${title}</b>${text}</span></div>`;
  if (!dtTesters.length) {
    return line("", "people", "Anyone can give a driving test", "Nothing is chosen below, so everyone who signs in has it in their Forklift Center.");
  }
  const able = rows.filter(x => x.on).length;
  if (!able) {
    return line("fail", "warning", "Nobody can give a driving test right now",
      dtTesters.some(t => t.kind === "certified")
        ? "Nobody with an account holds a forklift card that's good today, so there's nobody to test them. Add someone by name."
        : "The accounts of everyone added are switched off. Add someone, or take them off the list.");
  }
  return line("pass", "checkCircle", `${dtPeople(able)} can give a driving test`,
    `Nobody else has it in their Forklift Center.${able === 1 ? " Nobody can test themselves: add a second person, so the first has someone to renew their own card with." : ""}`);
}

function renderDrivingTesters() {
  // The way in from Forklift Certifications, for whoever can give one.
  $("certsGiveTest").classList.toggle("hidden", !canGiveTest());
  const box = $("drivingTesters");
  if (!box) return;
  if (dtTestersError) {
    box.innerHTML = `<h2>Who can give a driving test</h2><p class="error">${/forklift_testers|does not exist|schema cache/i.test(dtTestersError)
      ? "Run migration 0191_forklift_testers.sql in the SQL editor, then reload this page." : esc(dtTestersError)}</p>`;
    return;
  }
  const certified = dtTesters.find(t => t.kind === "certified");
  const rows = dtRows();
  const holders = people.filter(p => !p.deactivated_at && dtHoldsCard(p)).length;
  const on = new Set(dtTesters.map(t => t.person_id).filter(Boolean));
  const words = dtTesterQuery.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? people.filter(p => !p.deactivated_at && !on.has(p.id)
      && words.every(w => `${p.full_name} ${p.email} ${dtPlace(p)}`.toLowerCase().includes(w)))
    .sort((a, b) => (a.full_name || "").localeCompare(b.full_name || "")).slice(0, 12) : [];
  const added = (t) => `${t.added_by_name ? ` by ${esc(t.added_by_name)}` : ""}${t.added_at ? `, ${esc(fmtDate(String(t.added_at).slice(0, 10)))}` : ""}`;

  box.innerHTML = `<h2>Who can give a driving test</h2>
    <p class="note" style="margin:0 0 12px">OSHA asks for someone with the knowledge, training and experience to evaluate a forklift operator
      (1910.178(l)(2)(iii)); who that is, is your company's call. Tick the box, add people by name, or both: either is enough. With nothing
      chosen, anyone can give one.</p>
    ${dtSummary(rows)}
    <div class="reqjobs dt-testers">
      <label class="reqjob${certified ? " on" : ""}">
        <input type="checkbox" id="dtCertified"${certified ? " checked" : ""}>
        <span><b>Anyone who's forklift certified</b>
          <small>${holders === 1 ? "1 person holds a card that's" : `${holders} people hold a card that's`} good today. It follows the cards: someone new counts
            once their card is approved, and someone whose card runs out or is removed stops until they have a good one.</small>
          ${certified ? `<small>Ticked${added(certified)}</small>` : ""}</span>
      </label>
    </div>
    <div class="fkreq-add">
      <label for="dtTesterSearch">Add someone by name</label>
      <div class="reqsearch">${icon("search", 17)}
        <input id="dtTesterSearch" type="search" placeholder="Search everyone with an account by name, email or location" autocomplete="off" value="${esc(dtTesterQuery)}"></div>
      ${words.length ? (matches.length ? `<div class="fkreq-matches">${matches.map(p => `<button type="button" data-dt-tester-add="${esc(p.id)}">
          <b>${esc(p.full_name || p.email)}</b><span>${esc([dtPlace(p), dtHoldsCard(p) ? "Forklift certified" : "No forklift card"].join(" · "))}</span>
          <em>Add</em></button>`).join("")}</div>`
        : `<p class="note">Nobody with an account by that name who isn't added already. Someone who hasn't signed up yet needs an account first.</p>`) : ""}
    </div>
    ${rows.length ? `<div style="overflow-x:auto;margin-top:18px"><table class="sd-missing fkreq-table">
      <thead><tr><th>Name</th><th>Location</th><th>Forklift card</th><th></th></tr></thead>
      <tbody>${rows.map(x => `<tr>
        <td><b>${esc(x.name)}</b>${x.t ? `<div class="note" style="font-size:12px">Added${added(x.t)}</div>` : ""}</td>
        <td>${x.p ? esc(dtPlace(x.p)) : "—"}</td>
        <td><span class="badge ${!x.on ? "b-expired" : x.card ? "b-current" : "b-none"}">${!x.p ? "Account deleted" : !x.on ? "Account switched off"
          : x.card ? "Certified" : "Not certified"}</span></td>
        <td style="text-align:right">${x.t ? `<button type="button" class="ghost" data-dt-tester-remove="${esc(x.t.id)}">Remove</button>`
          : `<span class="reqjob-tag" title="Can give one because their forklift card is good today.">By card</span>`}</td>
      </tr>`).join("")}</tbody></table></div>` : ""}`;
}

// Read again after a change: who can give one, and whether you still can.
async function dtChanged() {
  await loadDrivingTesters();
  renderDrivingTesters();
}

const dtRefused = (message) => /row-level security/i.test(message) ? "Only the Safety Manager chooses who gives driving tests." : message;

$("admin").addEventListener("input", (event) => {
  if (event.target.id !== "dtTesterSearch") return;
  dtTesterQuery = event.target.value;
  const at = event.target.selectionStart;
  renderDrivingTesters();
  const again = $("dtTesterSearch");
  if (again) { again.focus(); again.setSelectionRange(at, at); }
});

$("admin").addEventListener("change", async (event) => {
  if (event.target.id !== "dtCertified") return;
  const box = event.target, on = box.checked;
  const row = dtTesters.find(t => t.kind === "certified"), named = dtRows().filter(x => x.t);
  // Said first where it isn't what someone might expect: nobody left, or everyone again.
  const ask = on ? (!named.some(x => x.on) && !people.some(p => !p.deactivated_at && dtHoldsCard(p))
      ? "Nobody with an account is forklift certified today, so nobody could give a driving test until you add someone by name. Tick it anyway?" : "")
    : named.length ? `Only ${named.length === 1 ? named[0].name : `the ${named.length} people added by name`} will be able to give a driving test. Untick it?`
    : "Nobody is added by name, so anyone who signs in will be able to give a driving test. Untick it?";
  if (ask && !confirm(ask)) { box.checked = !on; return; }
  box.disabled = true;
  const { error } = on ? await db.from("forklift_testers").insert({ kind: "certified" })
    : await db.from("forklift_testers").delete().eq("id", row.id);
  if (error && !(on && /duplicate/i.test(error.message))) {
    box.checked = !on; box.disabled = false;
    return alert(`Not saved: ${dtRefused(error.message)}`);
  }
  await dtChanged();
});

$("admin").addEventListener("click", async (event) => {
  const add = event.target.closest("[data-dt-tester-add]");
  if (add) {
    add.disabled = true;
    const { error } = await db.from("forklift_testers").insert({ kind: "person", person_id: add.dataset.dtTesterAdd });
    if (error && !/duplicate/i.test(error.message)) { add.disabled = false; return alert(`Not added: ${dtRefused(error.message)}`); }
    dtTesterQuery = "";
    await dtChanged();
    return $("dtTesterSearch") && $("dtTesterSearch").focus();
  }
  const remove = event.target.closest("[data-dt-tester-remove]");
  if (!remove) return;
  const x = dtRows().find(r => r.t && r.t.id === remove.dataset.dtTesterRemove);
  if (!x) return;
  const after = dtTesters.length === 1 ? "Nobody else is chosen, so anyone who signs in will be able to give a driving test."
    : dtTesters.some(t => t.kind === "certified") && x.on && x.card ? "They can still give a driving test while their forklift card is good."
    : "They won't be able to give a driving test.";
  if (!confirm(`Take ${x.name} off the list? ${after}`)) return;
  remove.disabled = true;
  const { error } = await db.from("forklift_testers").delete().eq("id", x.t.id);
  if (error) { remove.disabled = false; return alert(`Not removed: ${dtRefused(error.message)}`); }
  await dtChanged();
});
