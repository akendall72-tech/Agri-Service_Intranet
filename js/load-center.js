// The Forklift Center's load center calculator, as the app's
// LoadCenterCalculatorView. A forklift's capacity plate rates it at one load
// center (5,000 lb at 24 in, say); a load whose center of gravity sits farther
// out on the forks can't be that heavy. Given the plate's capacity and load
// center, and the load's own load center, this works out the capacity there
// by the load moment method: capacity × load center stays the same. A load
// center no farther out than the plate's never raises the capacity above it.
// An estimate the operator checks, and the page says so.
//
// lcAdjusted() is the app's LoadCenter.adjusted(), and LC_UNITS its
// LoadCenterUnits. Change both or neither. Nothing is saved but the units.

const LC_UNITS = {
  pounds: { label: "lb · in", weight: "lb", length: "in", capacity: "5,000", plate: "24", load: "30",
    pallet: "a 48 in pallet is 24 in" },
  kilograms: { label: "kg · mm", weight: "kg", length: "mm", capacity: "2,500", plate: "500", load: "600",
    pallet: "a 1,200 mm pallet is 600 mm" }
};
const LC_UNITS_KEY = "agri.loadCenterUnits";
let lcDraft = { capacity: "", plate: "", load: "" };
// The units picked on this visit, else as last time on this browser, else pounds.
let lcPicked = null;

function lcUnits() {
  if (lcPicked) return lcPicked;
  let key = "";
  try { key = localStorage.getItem(LC_UNITS_KEY) || ""; } catch { /* private window: pounds */ }
  return LC_UNITS[key] ? key : "pounds";
}

// The capacity at `load`, from the plate's `capacity` at `plate`, in whole
// pounds or kilograms rounded down: a capacity is never rounded up. Never more
// than the plate's. Null unless all three are numbers above nothing.
function lcAdjusted(capacity, plate, load) {
  if (![capacity, plate, load].every(n => Number.isFinite(n) && n > 0)) return null;
  if (load <= plate) return capacity;
  // To a thousandth first, so 3,999.9999… from the arithmetic is 4,000.
  return Math.floor(Math.round(capacity * plate / load * 1000) / 1000);
}

const lcFigure = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });

function loadCenterView() {
  return hero("Load Center Calculator", "The capacity on the plate, worked out for a load whose center sits farther out on the forks.")
    + lcCardHtml();
}

function lcCardHtml() {
  const key = lcUnits(), u = LC_UNITS[key], d = lcDraft;
  const box = (id, field, label, unit, hint) => `<div><label for="${id}">${label}</label>
    <span class="lc-box"><input id="${id}" data-lc="${field}" inputmode="decimal" autocomplete="off" value="${esc(d[field])}"
      placeholder="${esc(hint)}" aria-describedby="${id}Unit"><span id="${id}Unit" aria-label="in ${esc(unit)}">${esc(unit)}</span></span></div>`;
  return `<div class="card lc" id="lcCalc">
      <div class="lc-units" role="radiogroup" aria-label="Units">
        ${Object.entries(LC_UNITS).map(([k, x]) => `<label><input type="radio" name="lcUnits" value="${k}"${k === key ? " checked" : ""}> ${esc(x.label)}</label>`).join("")}
      </div>
      <div class="lc-result" id="lcResult" aria-live="polite">${lcResultHtml()}</div>
      <p class="lc-warn">${icon("warning", 15)}<span>It is the operator's responsibility to verify all calculations and inputs before
        lifting. This is an estimate: the forklift's capacity plate and its manufacturer have the final word.</span></p>
      <h3 class="lc-group">From the capacity plate</h3>
      <div class="fields">
        ${box("lcCapacity", "capacity", "Capacity", u.weight, u.capacity)}
        ${box("lcPlate", "plate", "At load center", u.length, u.plate)}
      </div>
      <p class="note">Both are on the forklift's capacity plate. Use the line for the attachment and mast on the truck.</p>
      <h3 class="lc-group">Your load</h3>
      <div class="fields">${box("lcLoad", "load", "New load center", u.length, u.load)}</div>
      <p class="note">How far the load's center of gravity is from the face of the forks. For an evenly loaded pallet, half its depth:
        ${esc(u.pallet)}.</p>
    </div>`;
}

function lcResultHtml() {
  const u = LC_UNITS[lcUnits()], d = lcDraft;
  const cap = lpNumber(d.capacity), plate = lpNumber(d.plate), load = lpNumber(d.load);
  const adjusted = lcAdjusted(cap, plate, load);
  if (adjusted == null) {
    const wrong = [["The capacity", d.capacity, cap], ["The plate's load center", d.plate, plate], ["The new load center", d.load, load]]
      .find(([, typed, n]) => String(typed).trim() && !(n > 0));
    return `<span class="lc-label">Adjusted capacity</span>
      <p class="lc-prompt">${esc(wrong ? `${wrong[0]} isn't a number above zero.` : "Fill in all three to see the capacity at the new load center.")}</p>`;
  }
  return `<span class="lc-label">Adjusted capacity</span>
    <b class="lc-answer">${esc(lcFigure(adjusted))} ${esc(u.weight)}</b>
    <p class="lc-working">${esc(load <= plate
      ? `A load center no farther out than the plate's doesn't raise the capacity: it stays at the plate's ${lcFigure(cap)} ${u.weight}.`
      : `${lcFigure(cap)} ${u.weight} × ${lcFigure(plate)} ${u.length} ÷ ${lcFigure(load)} ${u.length}, rounded down: ${
        Math.floor(adjusted / cap * 100)}% of the plate's capacity.`)}</p>`;
}

// Typing works it out as it goes; the units draw the page again, figures kept.
document.addEventListener("input", (event) => {
  const field = event.target.closest && event.target.closest("[data-lc]");
  if (!field || !$("lcResult")) return;
  lcDraft[field.dataset.lc] = field.value;
  $("lcResult").innerHTML = lcResultHtml();
});
document.addEventListener("change", (event) => {
  if (event.target.name !== "lcUnits" || !$("lcCalc") || !LC_UNITS[event.target.value]) return;
  lcPicked = event.target.value;
  try { localStorage.setItem(LC_UNITS_KEY, lcPicked); } catch { /* private window: this visit only */ }
  $("lcCalc").outerHTML = lcCardHtml();
  const again = document.querySelector(`input[name="lcUnits"][value="${lcPicked}"]`);
  if (again) again.focus();
});
