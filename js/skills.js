// Skills
//
// Skill Stacks (migration 0175; before it, two lists built in: 0040, 0064,
// 0096). Each company makes its own stacks on the Training dashboard: a name,
// who it's for, and 1 to 6 levels of skills. Location admins add people to a
// stack at the level they're working on, and sign them off skill by skill in
// the Training Center; finishing every skill in a level moves someone up.
//
// The database decides who may see and sign off whom — these screens only
// decide what to show, and never offer a button the database would refuse.

let competencies = [], compSignoffs = [], levelsDone = [], techPeople = [], levelChanges = [];
let skillStacks = [], stackPeople = [];
let skillsError = null;
let skillsState = { personId: null, level: null, stack: null };
const SKILL_LEVELS_MOST = 6;

// A stack's levels, 1 to its number; the stacks still in use; who's on which.
const stackById = (id) => skillStacks.find(s => s.id === id) || null;
const stackLevels = (stack) => Array.from({ length: (stack && stack.levels) || 4 }, (_, i) => i + 1);
const activeStacks = () => skillStacks.filter(s => s.is_active);
const onStack = (personId, stackId) => stackPeople.some(m => m.person_id === personId && m.stack_id === stackId);
const stackSkills = (stackId) => competencies.filter(c => c.is_active && c.stack_id === stackId);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;

async function loadSkills() {
  const [c, p, s, d, h, k, m] = await Promise.all([
    db.from("competencies").select("*").order("sort_order"),
    // Someone who has left drops off the lists; their sign-offs stay.
    allRows(() => db.from("profiles").select("id,full_name,location_id").is("deactivated_at", null).order("id")),
    allRows(() => db.from("competency_signoffs").select("*").order("id")),
    allRows(() => db.from("skill_level_completions").select("*").order("technician_id").order("stack_id").order("level")),
    allRows(() => db.from("skill_level_changes").select("*").order("changed_at", { ascending: false }).order("id")),
    db.from("skill_stacks").select("*").order("sort_order").order("name"),
    allRows(() => db.from("skill_stack_people").select("stack_id,person_id,added_at").order("stack_id").order("person_id"))
  ]);
  const failed = [c, p, s, d, h, k, m].find(r => r.error);
  skillsError = failed ? failed.error.message : null;
  competencies = c.data || [];
  techPeople = p.data || [];
  compSignoffs = s.data || [];
  levelsDone = d.data || [];
  levelChanges = h.data || [];
  skillStacks = k.data || [];
  stackPeople = m.data || [];
}

// Where one person is on one stack: the level they're on and what's signed off.
function techProgress(personId, stackId) {
  const stack = stackById(stackId);
  const levels = stackLevels(stack), top = levels.length;
  const items = stackSkills(stackId);
  const signed = new Map(compSignoffs.filter(x => x.technician_id === personId).map(x => [x.competency_id, x]));
  const done = new Map(levelsDone.filter(x => x.technician_id === personId && x.stack_id === stackId)
    .map(x => [x.level, x]));
  const at = (level) => items.filter(c => c.level === level);
  const current = Math.min(Math.max(0, ...done.keys()) + 1, top);
  return {
    stack, levels, top, items, signed, done, at, current,
    finished: [...done.keys()].some(l => l >= top),
    count: (level) => at(level).filter(c => signed.has(c.id)).length
  };
}

function techSummary(pr) {
  if (pr.finished) return pr.top === 1 ? "Complete" : `All ${pr.top} levels complete`;
  if (!pr.items.length) return "No skills on it yet";
  if (!pr.at(pr.current).length) return `Level ${pr.current} · no skills on it yet`;
  return `Level ${pr.current} · ${pr.count(pr.current)} of ${pr.at(pr.current).length} signed off`;
}

// An owner looks after everyone; an admin, the people at the locations they
// look after (their own, and any they're covering).
const techManages = (person) => isOwner() || adminAt(person.location_id);

const techName = (person) => (person.full_name || "").trim() || "No name yet";

// Redraws the view without jumping to the top.
function refreshTechView() {
  const y = window.scrollY;
  showView("skills");
  window.scrollTo(0, y);
}

function techPersonCard(person, label, stackId, sub = "") {
  const pr = techProgress(person.id, stackId);
  const total = pr.at(pr.current).length;
  const pct = pr.finished ? 100 : (total ? Math.round(pr.count(pr.current) / total * 100) : 0);
  return `<button type="button" class="skill-person skill-level-${pr.finished ? pr.top : pr.current}" data-skill-open="${esc(person.id)}" data-skill-stack="${esc(stackId)}">
    <span class="skill-ring" style="--p:${pct}"><span>${pr.finished ? "✓" : pr.current}</span></span>
    <span style="flex:1;min-width:0"><b>${esc(label || techName(person))}</b>
      <span class="note" style="display:block">${esc(techSummary(pr))}${sub ? " · " + esc(sub) : ""}</span></span>
    <span class="note">&rsaquo;</span>
  </button>`;
}

function skillsView() {
  if (skillsError) {
    return hero("Skills", "") + `<div class="card"><p class="note">${
      /does not exist|schema cache/i.test(skillsError)
        ? "Skills isn't switched on yet — the training department is setting it up."
        : "Skills couldn't be loaded. " + esc(skillsError)}</p></div>`;
  }

  const open = skillsState.personId && techPeople.find(p => p.id === skillsState.personId);
  if (open && stackById(skillsState.stack)) return techChecklist(open, skillsState.stack);

  const stacks = activeStacks();
  const mine = stacks.filter(s => onStack(me.id, s.id));
  let html = hero("Skills",
    "Your company's Skill Stacks: levels of skills, each signed off by your location admin once they've seen you do it. Finish every skill in a level to move up to the next.");

  if (!stacks.length) {
    return html + `<div class="card"><b>No Skill Stacks yet.</b>
      <p class="note" style="margin:6px 0 0">${isOwner()
        ? "Make your company's first on the Training dashboard → Skills: a name, who it's for, its levels and their skills. Then location admins can add people to it."
        : "Your company hasn't set up any Skill Stacks yet."}</p></div>`;
  }

  if (mine.length) {
    html += `<div class="section-title">Your progress</div>
      <div class="skill-people" style="margin-bottom:22px">${mine.map(s => techPersonCard(me, s.name, s.id)).join("")}</div>`;
  }

  if (isAdmin()) {
    stacks.forEach(s => {
      const levels = stackLevels(s);
      const onIt = techPeople.filter(p => onStack(p.id, s.id) && techManages(p))
        .sort((a, b) => (locations[a.location_id] || "").localeCompare(locations[b.location_id] || "")
          || techName(a).localeCompare(techName(b)));
      const candidates = techPeople.filter(p => !onStack(p.id, s.id) && p.location_id && p.id !== me.id && techManages(p))
        .sort((a, b) => techName(a).localeCompare(techName(b)));
      html += `<div class="section-title" style="margin-top:8px">${esc(s.name)}${isOwner() ? "" : " at your location"}</div>
        ${s.about ? `<p class="note" style="margin:-4px 0 10px">${esc(s.about)}</p>` : ""}
        ${onIt.length ? `<div class="skill-people">${onIt.map(p => techPersonCard(p, "", s.id,
            isOwner() ? locations[p.location_id] || "No location" : "")).join("")}</div>`
          : `<p class="note">Nobody's on ${esc(s.name)} yet. Add people at your location below.</p>`}
        ${candidates.length ? `<div class="card" data-enroll-box="${esc(s.id)}" style="margin:18px 0 24px">
          <h2>Add someone to ${esc(s.name)}</h2>
          <div class="row" style="align-items:flex-end">
            <div style="flex:1;min-width:200px"><label>Person</label>
              <select data-enroll="person">${candidates.map(p =>
                `<option value="${esc(p.id)}">${esc(techName(p))}${isOwner() ? " — " + esc(locations[p.location_id] || "") : ""}</option>`).join("")}</select></div>
            ${levels.length > 1 ? `<div><label>Working on</label>
              <select data-enroll="level">${levels.map(l => `<option value="${l}">Level ${l}</option>`).join("")}</select></div>` : ""}
            <button data-skill-enroll="${esc(s.id)}">Add</button>
          </div>
          ${levels.length > 1 ? `<p class="note" style="margin:8px 0 0">Anyone already working above Level 1: pick their level, and the
            levels below are recorded as placed rather than signed off.</p>` : ""}
          <span class="msg"></span>
        </div>` : ""}`;
    });
  }

  if (!mine.length && !isAdmin()) {
    html += `<div class="card"><b>You're not on a Skill Stack yet.</b>
      <p class="note" style="margin:6px 0 0">Your location admin adds you to the one for your job. Your company's:</p>
      <ul class="skill-stack-list">${stacks.map(s => `<li><b>${esc(s.name)}</b>${s.about ? ` — ${esc(s.about)}` : ""}</li>`).join("")}</ul></div>`;
  }
  return html;
}

function techChecklist(person, stackId) {
  const pr = techProgress(person.id, stackId);
  const stack = pr.stack;
  const level = pr.levels.includes(skillsState.level) ? skillsState.level : pr.current;
  const canSign = techManages(person) && person.id !== me.id;
  const own = person.id === me.id;
  const onIt = onStack(person.id, stackId);
  const total = pr.at(pr.current).length, doneCount = pr.count(pr.current);
  const finishedThis = pr.done.get(level);
  const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
  const fromWords = (from) => from > pr.top ? (pr.top === 1 ? "finished" : `all ${pr.top} finished`) : "Level " + from;

  // Categories in list order.
  const groups = [];
  pr.at(level).forEach(c => {
    let g = groups.find(x => x.category === c.category);
    if (!g) groups.push(g = { category: c.category, items: [] });
    g.items.push(c);
  });

  return `
  ${isAdmin() ? `<button type="button" class="ghost" data-skill-back style="margin-bottom:12px">&larr; Everyone in Skills</button>` : ""}
  <div class="card skill-level-${pr.finished ? pr.top : pr.current}">
    <div class="note" style="text-transform:uppercase;letter-spacing:.08em;font-weight:600">${esc(own ? "Your progress" : techName(person))} · ${esc(stack.name)}</div>
    <h2 style="font-size:24px;margin:4px 0 10px">${pr.finished ? (pr.top === 1 ? `${esc(stack.name)} complete` : `All ${pr.top} levels complete`)
      : `Level ${pr.current}${pr.top > 1 ? ` of ${pr.top}` : ""}`}</h2>
    ${!onIt ? `<p class="note" style="margin:0 0 8px;color:#8a5e00">Not on ${esc(stack.name)} now. Their record is kept, and comes back if they're added again.</p>` : ""}
    ${pr.finished ? "" : total ? `<div class="skill-bar"><i style="width:${doneCount / total * 100}%"></i></div>
      <p class="note" style="margin:6px 0 0">${doneCount} of ${plural(total, `Level ${pr.current} skill`)} signed off · ${total - doneCount} to go</p>`
      : `<p class="note" style="margin:0">Level ${pr.current} has no skills on it yet, so it can't be finished until an owner adds some.</p>`}
    <div class="skill-chips">${pr.levels.map(l => `<span class="skill-chip skill-level-${l}${
      pr.done.has(l) || l === pr.current ? " on" : ""}">${pr.done.has(l) ? "✓ " : ""}L${l}</span>`).join("")}</div>
    ${isOwner() && !own && onIt ? `<details class="skill-change" id="skillChange" style="margin-top:14px">
      <summary>Change level</summary>
      <div class="row" style="align-items:flex-end;margin-top:10px">
        <div><label>Move to</label>
          <select data-skill-change="level">${pr.levels.map(l => `<option value="${l}"${
            l === Math.max(1, pr.current - (pr.finished ? 0 : 1)) ? " selected" : ""}>Level ${l}</option>`).join("")}</select></div>
        <div style="flex:1;min-width:220px"><label>Why — needed to move someone down</label>
          <input type="text" data-skill-change="reason" maxlength="500" placeholder="e.g. Placed too high; needs more time on hydraulics"></div>
        <button data-skill-setlevel>Change level</button>
      </div>
      <p class="note" style="margin:8px 0 0">Moving down takes the finished levels off their record; sign-offs stay.
        If the level you move them to is still fully signed off, undo the sign-offs that shouldn't count first —
        otherwise it would finish again at the next sign-off. Logged with your name, the date and the reason.</p>
      <span class="msg"></span>
    </details>` : ""}
    ${canSign && onIt ? `<div class="row" style="margin-top:14px"><button type="button" class="ghost" data-skill-takeoff>Take off ${esc(stack.name)}</button><span class="msg"></span></div>` : ""}
  </div>

  ${levelChanges.filter(x => x.technician_id === person.id && x.stack_id === stackId).slice(0, 3).map(x => `
    <div class="card skill-level-${x.to_level}" style="padding:12px 16px">
      <b style="color:var(--tl)">${x.to_level < x.from_level ? "↓ Moved down" : "↑ Moved up"} from ${
        fromWords(x.from_level)} to Level ${x.to_level}</b>
      <div class="note">${x.changed_by_name ? "by " + esc(x.changed_by_name) + " · " : ""}${day(x.changed_at)}</div>
      ${x.reason ? `<div class="note"><i>“${esc(x.reason)}”</i></div>` : ""}
    </div>`).join("")}

  ${pr.top > 1 ? `<div class="skill-tabs" style="grid-template-columns:repeat(${pr.top},1fr)">${pr.levels.map(l => `<button type="button" class="skill-tab skill-level-${l}${l === level ? " on" : ""}"
    data-skill-level="${l}">Level ${l}<small>${pr.count(l)}/${pr.at(l).length}</small></button>`).join("")}</div>` : ""}

  ${finishedThis ? `<p class="skill-level-${level}" style="color:var(--tl);margin:0 0 6px">✓ ${
      finishedThis.placed ? `Placed past Level ${level} when added` : `Level ${level} finished`}${
      finishedThis.completed_at ? " on " + day(finishedThis.completed_at) : ""}.</p>`
    : level > pr.current ? `<p class="note" style="margin:0 0 6px">Skills here can be signed off early. They count once
      Level ${pr.current} is finished.</p>` : ""}

  ${groups.length ? "" : `<p class="note">No skills on Level ${level} yet.</p>`}
  ${groups.map(g => `
    <div class="skill-cat">${esc(g.category)}</div>
    <div class="skill-list skill-level-${level}">${g.items.map(c => {
      const s = pr.signed.get(c.id);
      return `<div class="skill-item${s ? " done" : ""}">
        <span class="skill-check"></span>
        <span class="skill-name">${esc(c.name)}
          ${s ? `<span class="note">Signed off by ${esc(s.signed_by_name || "an admin")} · ${day(s.signed_at)}</span>
                 ${s.note ? `<span class="note"><i>“${esc(s.note)}”</i></span>` : ""}`
              : finishedThis ? `<span class="note" style="color:#8a5e00">Added after this level was finished — doesn't affect the level</span>` : ""}
        </span>
        ${canSign && onIt && !s ? `<button type="button" class="pdf" data-skill-signoff="${esc(c.id)}">Sign off</button>` : ""}
        ${canSign && s ? `<button type="button" class="ghost" data-skill-remove="${esc(s.id)}" title="Remove this sign-off">Undo</button>` : ""}
      </div>`;
    }).join("")}</div>`).join("")}`;
}

document.addEventListener("click", async (event) => {
  const openBtn = event.target.closest("[data-skill-open]");
  if (openBtn) {
    skillsState = { personId: openBtn.dataset.skillOpen, level: null, stack: openBtn.dataset.skillStack };
    return showView("skills");
  }
  if (event.target.closest("[data-skill-back]")) {
    skillsState = { personId: null, level: null, stack: null };
    return showView("skills");
  }
  const levelBtn = event.target.closest("[data-skill-level]");
  if (levelBtn) {
    skillsState.level = Number(levelBtn.dataset.skillLevel);
    return refreshTechView();
  }

  const signBtn = event.target.closest("[data-skill-signoff]");
  if (signBtn) {
    const person = techPeople.find(p => p.id === skillsState.personId);
    const item = competencies.find(c => c.id === signBtn.dataset.skillSignoff);
    if (!person || !item) return;
    const note = window.prompt(`Sign off for ${techName(person)}:\n\n${item.name}\n\n` +
      `You're confirming you've seen them do this. Add a note if you like (the machine, the job):`, "");
    if (note === null) return;
    signBtn.disabled = true;
    const { error } = await db.from("competency_signoffs")
      .insert({ technician_id: person.id, competency_id: item.id, note: note.trim() || null });
    if (error) { signBtn.disabled = false; return alert(error.message); }
    // If that finished a level, they (and the owners) get a notification.
    // The server checks, and announces each finished level once.
    notify("skill_level", person.id);
    await loadSkills();
    return refreshTechView();
  }

  const undoBtn = event.target.closest("[data-skill-remove]");
  if (undoBtn) {
    if (!confirm("Remove this sign-off? Use this for one signed off by mistake. A level already finished stays finished.")) return;
    const { data, error } = await db.from("competency_signoffs").delete().eq("id", undoBtn.dataset.skillRemove).select();
    if (error) return alert(error.message);
    if (!data || !data.length) return alert("That sign-off wasn't removed — it isn't yours to change.");
    await loadSkills();
    return refreshTechView();
  }

  const setBtn = event.target.closest("[data-skill-setlevel]");
  if (setBtn) {
    const box = $("skillChange");
    const person = techPeople.find(p => p.id === skillsState.personId);
    const level = Number(box.querySelector('[data-skill-change="level"]').value);
    const reason = box.querySelector('[data-skill-change="reason"]').value.trim();
    setBtn.disabled = true;
    const { error } = await db.rpc("set_stack_level", { target: person.id, stack: skillsState.stack,
      new_level: level, reason: reason || null });
    setBtn.disabled = false;
    // The database says exactly why a change isn't allowed; show that.
    if (error) return speak(box, error.message, true);
    skillsState.level = null;
    await loadSkills();
    return refreshTechView();
  }

  const offBtn = event.target.closest("[data-skill-takeoff]");
  if (offBtn) {
    const person = techPeople.find(p => p.id === skillsState.personId);
    const stack = stackById(skillsState.stack);
    if (!person || !stack) return;
    if (!confirm(`Take ${techName(person)} off ${stack.name}?\n\nTheir sign-offs and finished levels are kept, and come back if they're added again.`)) return;
    offBtn.disabled = true;
    const { error } = await db.rpc("set_skill_stack", { target: person.id, stack: stack.id, enrolled: false, starting_level: 1 });
    offBtn.disabled = false;
    if (error) return speak(offBtn.parentElement, error.message, true);
    await loadSkills();
    skillsState = { personId: null, level: null, stack: null };
    return showView("skills");
  }

  const enrollBtn = event.target.closest("[data-skill-enroll]");
  if (enrollBtn) {
    const box = enrollBtn.closest("[data-enroll-box]");
    const target = box.querySelector('[data-enroll="person"]').value;
    const levelBox = box.querySelector('[data-enroll="level"]');
    enrollBtn.disabled = true;
    const { error } = await db.rpc("set_skill_stack", { target, stack: enrollBtn.dataset.skillEnroll,
      enrolled: true, starting_level: levelBox ? Number(levelBox.value) : 1 });
    enrollBtn.disabled = false;
    if (error) return speak(box, error.message, true);
    await loadSkills();
    return refreshTechView();
  }
});

// For the Training dashboard: how many are on each stack.
function skillsPanelHtml() {
  if (skillsError) return `<p class="sx-empty">${esc(skillsError)}</p>`;
  const stacks = activeStacks();
  if (!stacks.length) return `<p class="sx-empty">No Skill Stacks yet. Make your company's first here.</p>`;
  return sxRankHtml(stacks.map(s => [`${s.name} · ${plural(stackSkills(s.id).length, "skill")}`,
    stackPeople.filter(m => m.stack_id === s.id && techPeople.some(p => p.id === m.person_id)).length]), "")
    + `<p class="sx-sub">People on each Skill Stack. Sign-offs are in the Training Center; the stacks and their skills are kept here.</p>`;
}

// ---- admin: the stacks and their skills (owners) ----------------------------------

let skillsAdminStack = null;

function renderSkillsAdmin() {
  const box = $("skillsAdminList");
  if (!box) return;
  if (skillsError) {
    $("skillsAdminStacks").innerHTML = "";
    $("skillsStackBox").innerHTML = "";
    $("techAdd").hidden = true;
    box.innerHTML = `<p class="error">${/does not exist|schema cache/i.test(skillsError)
      ? "Run migration 0175 in the SQL editor, then reload this page."
      : esc(skillsError)}</p>`;
    return;
  }
  if (skillsAdminStack !== "new" && !stackById(skillsAdminStack)) {
    skillsAdminStack = (activeStacks()[0] || skillStacks[0] || { id: "new" }).id;
  }
  const stack = stackById(skillsAdminStack);
  const ordered = [...activeStacks(), ...skillStacks.filter(s => !s.is_active)];
  $("skillsAdminStacks").innerHTML = ordered.map(s => `<button type="button" class="chip${
    s.id === skillsAdminStack ? " on" : ""}${s.is_active ? "" : " retired"}" data-skills-stack="${esc(s.id)}">${esc(s.name)} · ${
    s.is_active ? plural(stackSkills(s.id).length, "skill") : "retired"}</button>`).join("")
    + `<button type="button" class="chip${skillsAdminStack === "new" ? " on" : ""}" data-skills-stack="new">+ New Skill Stack</button>`;
  $("skillsStackBox").innerHTML = skillsStackForm(stack);

  $("techAdd").hidden = !stack;
  if (!stack) { box.innerHTML = ""; box.closest(".card").hidden = true; return; }
  box.closest(".card").hidden = false;

  const levels = stackLevels(stack);
  const list = competencies.filter(c => c.stack_id === stack.id);
  const active = list.filter(c => c.is_active);
  $("skillsAdminTitle").textContent = `${stack.name}: its skills`;
  $("skillsAdminStats").innerHTML = levels.map(l =>
    `<span class="stat"><b>${active.filter(c => c.level === l).length}</b>Level ${l}</span>`).join("")
    + `<span class="stat"><b>${list.length - active.length}</b>retired</span>`;
  $("skillCategories").innerHTML = [...new Set(list.map(c => c.category))]
    .map(c => `<option value="${esc(c)}">`).join("");
  const addLevel = $("techAdd").querySelector('[data-ca="level"]');
  const was = Number(addLevel.value) || 1;
  addLevel.innerHTML = levels.map(l => `<option value="${l}"${l === Math.min(was, levels.length) ? " selected" : ""}>${l}</option>`).join("");
  addLevel.closest("div").hidden = levels.length === 1;

  if (!list.length) {
    box.innerHTML = `<p class="note" style="margin:0">No skills on ${esc(stack.name)} yet. Add the first above${
      levels.length > 1 ? `; they're sorted into Levels 1 to ${levels.length} as you go` : ""}.</p>`;
    return;
  }
  box.innerHTML = levels.map(level => {
    const rows = list.filter(c => c.level === level);
    return `<div class="section-title skill-level-${level}" style="margin-top:22px;color:var(--tl)">Level ${level}
      · ${plural(rows.filter(c => c.is_active).length, "skill")}</div>
    ${rows.map(c => `<div class="skill-row${c.is_active ? "" : " retired"}" data-comp="${esc(c.id)}">
      <input type="text" data-cf="name" value="${esc(c.name)}" aria-label="Skill">
      <div class="skill-row-meta">
        <input type="text" data-cf="category" list="skillCategories" value="${esc(c.category)}" aria-label="Category">
        <select data-cf="level" aria-label="Level"${levels.length === 1 ? " hidden" : ""}>${levels.map(l =>
          `<option value="${l}"${l === c.level ? " selected" : ""}>Level ${l}</option>`).join("")}</select>
        <input type="text" data-cf="sort_order" value="${esc(c.sort_order)}" aria-label="Order" title="Order in the list">
        <button class="pdf" data-comp-act="save">Save</button>
        <button class="ghost" data-comp-act="${c.is_active ? "retire" : "restore"}">${c.is_active ? "Retire" : "Restore"}</button>
        ${c.is_active ? "" : `<span class="badge b-none">Retired</span>`}
      </div>
    </div>`).join("")}`;
  }).join("");
}

// A stack's name, who it's for and its levels, or a new one's.
function skillsStackForm(stack) {
  const levelsUsed = stack ? Math.max(0,
    ...competencies.filter(c => c.stack_id === stack.id).map(c => c.level),
    ...levelsDone.filter(x => x.stack_id === stack.id).map(x => x.level)) : 0;
  const people = stack ? stackPeople.filter(m => m.stack_id === stack.id).length : 0;
  const anything = stack && (people || competencies.some(c => c.stack_id === stack.id)
    || levelsDone.some(x => x.stack_id === stack.id) || levelChanges.some(x => x.stack_id === stack.id));
  const levels = stack ? stack.levels : 4;
  return `<div class="skill-stack-form" data-stack-form="${stack ? esc(stack.id) : "new"}">
    ${stack ? `<p class="note" style="margin:0 0 10px">${plural(people, "person", "people")} on it${
      stack.is_active ? "" : " · retired: off everyone's Skills screen, its record kept"}.</p>`
      : `<p class="note" style="margin:0 0 10px">A path for growing in a job: its name, who it's for, and how many levels it has.
        Add its skills next, then location admins can add people to it.</p>`}
    <div class="fields">
      <div><label for="stackName">Name</label>
        <input type="text" id="stackName" data-sf="name" maxlength="60" value="${esc(stack ? stack.name : "")}" placeholder="e.g. Service Technicians"></div>
      <div class="wide"><label for="stackAbout">Who it's for</label>
        <input type="text" id="stackAbout" data-sf="about" maxlength="300" value="${esc(stack ? stack.about || "" : "")}"
          placeholder="e.g. Technicians in the shop and the field, from their first day to diagnostics"></div>
      <div><label for="stackLevels">Levels</label>
        <select id="stackLevels" data-sf="levels">${Array.from({ length: SKILL_LEVELS_MOST }, (_, i) => i + 1).map(n =>
          `<option value="${n}"${n === levels ? " selected" : ""}${n < levelsUsed ? " disabled" : ""}>${n}</option>`).join("")}</select></div>
    </div>
    ${levelsUsed > 1 ? `<p class="note" style="margin:0 0 10px">It keeps at least ${levelsUsed} levels while it has skills or finished levels on Level ${levelsUsed}.</p>` : ""}
    <div class="row">
      ${stack ? `<button data-stack-act="save">Save</button>
        <button class="ghost" data-stack-act="${stack.is_active ? "retire" : "restore"}">${stack.is_active ? "Retire" : "Restore"}</button>
        ${anything ? "" : `<button class="ghost" data-stack-act="delete">Delete</button>`}`
        : `<button data-stack-act="create">Make the Skill Stack</button>`}
      <span class="msg" id="skillsStackMsg"></span>
    </div>
  </div>`;
}

$("admin").addEventListener("click", async (event) => {
  const stackBtn = event.target.closest("[data-skills-stack]");
  if (stackBtn) { skillsAdminStack = stackBtn.dataset.skillsStack; $("skillsAdminMsg").textContent = ""; return renderSkillsAdmin(); }

  const stackAct = event.target.closest("[data-stack-act]");
  if (stackAct) {
    const form = stackAct.closest("[data-stack-form]");
    const say = (text, bad) => { const m = $("skillsStackMsg"); m.textContent = text; m.className = "msg " + (bad ? "error" : "ok"); };
    const get = (f) => form.querySelector(`[data-sf="${f}"]`).value.trim();
    const act = stackAct.dataset.stackAct;
    const stack = stackById(form.dataset.stackForm);
    const fields = { name: get("name"), about: get("about") || null, levels: Number(get("levels")) };
    if ((act === "create" || act === "save") && !fields.name) return say("A Skill Stack needs a name.", true);
    if (act === "delete" && !confirm(`Delete ${stack.name}? There's nothing on it yet, so nothing else goes with it.`)) return;
    if (act === "retire" && !confirm(`Retire ${stack.name}?\n\nIt comes off everyone's Skills screen and nobody new can be added. Its people, skills and sign-offs are kept, and Restore brings it all back.`)) return;
    stackAct.disabled = true;
    const result = act === "create"
      ? await db.from("skill_stacks").insert({ ...fields, is_active: true,
          sort_order: skillStacks.reduce((m, s) => Math.max(m, s.sort_order || 0), 0) + 10 }).select()
      : act === "delete" ? await db.from("skill_stacks").delete().eq("id", stack.id).select()
      : await db.from("skill_stacks").update(act === "save" ? fields : { is_active: act === "restore" }).eq("id", stack.id).select();
    stackAct.disabled = false;
    if (result.error) {
      return say(/skill_stacks_name_once|duplicate key/.test(result.error.message)
        ? "There's already a Skill Stack with that name." : result.error.message, true);
    }
    if (!result.data || !result.data.length) return say("Nothing changed — only an owner keeps the Skill Stacks.", true);
    await loadSkills();
    skillsAdminStack = act === "create" ? result.data[0].id : act === "delete" ? null : stack.id;
    renderSkillsAdmin();
    return say(act === "create" ? "Made. Add its skills below." : act === "delete" ? "Deleted."
      : act === "retire" ? "Retired. Restore brings it back." : act === "restore" ? "Restored." : "Saved.", false);
  }

  const btn = event.target.closest("[data-comp-act], [data-comp-add]");
  if (!btn) return;
  const say = (text, bad) => { $("skillsAdminMsg").textContent = text; $("skillsAdminMsg").className = "msg " + (bad ? "error" : "ok"); };
  const stack = stackById(skillsAdminStack);
  if (!stack) return;

  if (btn.matches("[data-comp-add]")) {
    const form = $("techAdd");
    const get = (f) => form.querySelector(`[data-ca="${f}"]`).value.trim();
    if (!get("name") || !get("category")) return say("A skill needs a name and a category.", true);
    const level = Number(get("level")) || 1;
    const order = competencies.filter(c => c.level === level && c.stack_id === stack.id)
      .reduce((m, c) => Math.max(m, c.sort_order), 0) + 5;
    const { data, error } = await db.from("competencies")
      .insert({ name: get("name"), category: get("category"), level, sort_order: order, stack_id: stack.id, is_active: true }).select();
    if (error) return say(error.message, true);
    if (!data || !data.length) return say("Nothing added — only an owner can change the skills.", true);
    form.querySelector('[data-ca="name"]').value = "";
    await loadSkills(); renderSkillsAdmin();
    return say(`Added to ${stack.levels > 1 ? `Level ${level} of ` : ""}${stack.name}. Anyone who already finished it keeps it.`, false);
  }

  const row = btn.closest("[data-comp]");
  const id = row.dataset.comp;
  const act = btn.dataset.compAct;
  const patch = act === "save" ? {
    name: row.querySelector('[data-cf="name"]').value.trim(),
    category: row.querySelector('[data-cf="category"]').value.trim(),
    level: Number(row.querySelector('[data-cf="level"]').value),
    sort_order: parseInt(row.querySelector('[data-cf="sort_order"]').value, 10) || 0
  } : { is_active: act === "restore" };
  if (act === "save" && (!patch.name || !patch.category)) return say("A skill needs a name and a category.", true);

  const { data, error } = await db.from("competencies").update(patch).eq("id", id).select();
  if (error) return say(error.message, true);
  if (!data || !data.length) return say("Nothing changed — only an owner can change the skills.", true);
  await loadSkills(); renderSkillsAdmin();
  say(act === "retire" ? "Retired. It's off everyone's list; past sign-offs for it are kept."
    : act === "restore" ? "Restored." : "Saved.", false);
});
