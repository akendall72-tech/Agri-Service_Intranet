// The Crane Center's rigging calculators (0188), as the app's
// RiggingCalculator.swift, RiggingCalculatorsView, RiggingCalculatorView and
// RiggingDiagram: the tension in the slings for the common ways of rigging a
// load, the weight on each of two cranes, and a load's weight from its shape
// and what it's made of. A company can switch them off on Admin → Features
// ("rigging_calculators").
//
// Every tension comes from the same two-leg sum (rcTwoLegs): a load hanging
// from two lines meeting at one point, each line's pull along it. Lengths and
// weights can be in any unit, since only their ratios matter; only a load's
// weight converts, through its material's density. A tension or a weight is
// rounded up, never down. Estimates the rigger checks, and the page says so.
//
// RC_CALCS, rcSolve(), rcScene(), RC_SHAPES, RC_MATERIALS and RC_SKETCHES are
// the app's RigCalc, Rigging.solve(), Rigging.scene(), RigShape, RigMaterial
// and RigSketch, with the same numbers. Change both or neither. Nothing is
// saved but the units, on this browser.

const RC_WEIGHTS = {
  lb: { label: "Pounds (lb)", kg: 0.45359237, places: 0, metric: false },
  tons: { label: "US tons (2,000 lb)", kg: 907.18474, places: 2, metric: false },
  kg: { label: "Kilograms (kg)", kg: 1, places: 0, metric: true },
  t: { label: "Metric tons (1,000 kg)", kg: 1000, places: 2, metric: true }
};
const RC_LENGTHS = {
  in: { label: "Inches (in)", m: 0.0254, places: 1 },
  ft: { label: "Feet (ft)", m: 0.3048, places: 2 },
  mm: { label: "Millimeters (mm)", m: 0.001, places: 0 },
  m: { label: "Meters (m)", m: 1, places: 3 }
};
const RC_UNITS_KEY = "agri.rigCalcUnits";
// Below 30° a sling angle needs a qualified person's say (ASME B30.9); below 45° a warning shows.
const RC_TOO_LOW = 30, RC_LOW = 45;

const RC_GROUPS = [["tension", "Sling tension", "amber"], ["cranes", "Two cranes", "slate"], ["weight", "Load weight", "green"]];
const RC_LOAD = { id: "w", letter: "W", label: "Load weight", kind: "weight" };
const rcBox = (id, letter, label, optional = false) => ({ id, letter, label, kind: "length", optional });
const RC_CALCS = [
  { id: "centered", group: "tension", title: "Two Slings, Centered",
    sub: "Two slings the same length, the center of gravity midway between them.",
    inputs: [RC_LOAD, rcBox("s", "S", "Each sling's length"), rcBox("d", "D", "Between the lift points")],
    note: "Measure D straight across between the two lift points, and S from the bearing point on the hook to the lift point.",
    example: { w: 4000, s: 8, d: 8 } },
  { id: "off_center", group: "tension", title: "Two Slings, Off Center",
    sub: "Two slings to one hook, the center of gravity nearer one lift point.",
    inputs: [RC_LOAD, rcBox("s1", "S1", "Sling 1's length"), rcBox("d1", "D1", "Lift point 1 to the center of gravity"),
      rcBox("d2", "D2", "Lift point 2 to the center of gravity"),
      { id: "r", letter: "", label: "Rigging under the hook", kind: "weight", optional: true }],
    note: "Measure D1 and D2 level, straight across, not along a sloping load. Sling 2's length is worked out so the load hangs level, the hook over its center of gravity.",
    example: { w: 4000, s1: 7, d1: 3.5, d2: 6 } },
  { id: "uneven", group: "tension", title: "Uneven Lift Points",
    sub: "Two slings to lift points at different heights.",
    inputs: [RC_LOAD, rcBox("d1", "D1", "Lift point 1 to the center of gravity"), rcBox("h1", "H1", "Hook above lift point 1"),
      rcBox("d2", "D2", "Lift point 2 to the center of gravity"), rcBox("h2", "H2", "Hook above lift point 2")],
    note: "Measure D1 and D2 level, and H1 and H2 straight up from each lift point to the hook. The sling lengths that make it hang that way are worked out.",
    example: { w: 4000, d1: 4, h1: 6, d2: 5, h2: 4 } },
  { id: "bridle", group: "tension", title: "Three or Four Legs",
    sub: "A three- or four-leg bridle, each leg the same length.",
    inputs: [RC_LOAD, rcBox("s", "S", "Each leg's length"), rcBox("r", "R", "Center of the load to each lift point")],
    note: "For a round load, R is half the diameter of the circle the lugs are on; for a rectangle with a leg at each corner, half the diagonal. The center of gravity in the middle.",
    example: { w: 6000, s: 8, r: 4.5 } },
  { id: "spreader", group: "tension", title: "Spreader Bar",
    sub: "Two slings from the hook to a bar, two straight down from it to the load.",
    inputs: [RC_LOAD, rcBox("d1", "D1", "Lift point 1 to the center of gravity"), rcBox("d2", "D2", "Lift point 2 to the center of gravity"),
      rcBox("s3", "S3", "Upper sling 1's length"),
      { id: "r", letter: "", label: "Bar and rigging under the hook", kind: "weight", optional: true },
      rcBox("s1", "S1", "Lower slings' length", true)],
    note: "The bar's ends straight over the lift points, so the lower slings hang straight down. Add the bar's weight with the rigging, if you know it: it's counted at the bar's middle.",
    example: { w: 6000, d1: 4, d2: 6, s3: 8, s1: 3 } },
  { id: "drifting", group: "tension", title: "Drifting",
    sub: "A load moved sideways between two overhead points.",
    inputs: [RC_LOAD, rcBox("d1", "D1", "Overhead point 1 to the load"), rcBox("d2", "D2", "Overhead point 2 to the load"),
      rcBox("h", "H", "Overhead points above the load's eye")],
    note: "Both overhead points at the same height. Measure D1 and D2 level from below each overhead point to the load's eye. Check every hoist and anchor is rated for an angled pull.",
    example: { w: 2000, d1: 4, d2: 7, h: 5 } },
  { id: "share", group: "cranes", title: "Load Share",
    sub: "Two cranes on one load: how much weight is on each.",
    inputs: [RC_LOAD, rcBox("d1", "D1", "Crane 1's lift point to the center of gravity"),
      rcBox("d2", "D2", "Crane 2's lift point to the center of gravity")],
    note: "Measure D1 and D2 level, straight across, even when the load tilts. Add each crane's hook block and rigging to its share when you check its load chart.",
    example: { w: 20000, d1: 8, d2: 12 } },
  { id: "weight", group: "weight", title: "Load Weight",
    sub: "A load's weight from its shape, its size and what it's made of.",
    inputs: [],
    note: "An estimate from typical densities: weigh the load, or use the manufacturer's weight, when you can.",
    example: {} }
];
const rcCalc = (id) => RC_CALCS.find(c => c.id === id) || RC_CALCS[0];
const rcHasAngles = (calc) => calc.id !== "share" && calc.id !== "weight";

const RC_SHAPES = {
  block: { title: "Block", inputs: [rcBox("l", "L", "Length"), rcBox("w", "W", "Width"), rcBox("h", "H", "Height")] },
  plate: { title: "Plate", inputs: [rcBox("l", "L", "Length"), rcBox("w", "W", "Width"), rcBox("t", "T", "Thickness")] },
  cylinder: { title: "Cylinder", inputs: [rcBox("d", "D", "Diameter"), rcBox("h", "H", "Height or length")] },
  hollow: { title: "Hollow cylinder", problem: "The inside diameter has to be smaller than the outside.",
    inputs: [rcBox("od", "OD", "Outside diameter"), rcBox("id", "ID", "Inside diameter"), rcBox("h", "H", "Height or length")] },
  pipe: { title: "Pipe", problem: "The wall can't be thicker than half the outside diameter.",
    inputs: [rcBox("od", "OD", "Outside diameter"), rcBox("t", "T", "Wall thickness"), rcBox("l", "L", "Length")] },
  triangle: { title: "Triangle", inputs: [rcBox("b", "B", "Base"), rcBox("h", "H", "Height"), rcBox("l", "L", "Length")] },
  cone: { title: "Cone", inputs: [rcBox("d", "D", "Base diameter"), rcBox("h", "H", "Height")] }
};
// Kilograms a cubic meter: typical figures. Something else's is typed in.
const RC_MATERIALS = [
  ["steel", "Steel", 7850], ["stainless", "Stainless steel", 8000], ["cast_iron", "Cast iron", 7200],
  ["aluminum", "Aluminum", 2700], ["copper", "Copper", 8960], ["brass", "Brass", 8500], ["lead", "Lead", 11340],
  ["concrete", "Concrete", 2400], ["water", "Water", 1000], ["diesel", "Diesel fuel", 850], ["wood", "Wood, dry", 640],
  ["other", "Something else", null]
].map(([id, name, density]) => ({ id, name, density }));
const RC_LB_FT3 = 0.0624279606;

// ---------------------------------------------------------------- the sums

// A load hanging from two lines meeting at one point: each line's level
// distance (d) and height (h) from that point to where it's fixed.
function rcTwoLegs(w, d1, h1, d2, h2) {
  const shared = h1 * d2 + h2 * d1;
  if (!(w >= 0 && d1 >= 0 && d2 >= 0 && h1 > 0 && h2 > 0 && shared > 0)) return null;
  const k = w / shared, s1 = Math.hypot(d1, h1), s2 = Math.hypot(d2, h2);
  return { t1: k * d2 * s1, t2: k * d1 * s2, s1, s2, a1: Math.atan2(h1, d1) * 180 / Math.PI,
    a2: Math.atan2(h2, d2) * 180 / Math.PI, pull: k * d1 * d2 };
}

// A weight rounded up to the unit's places: a tension is never rounded down.
// To a thousandth of a place first, so 3,999.9999… is 4,000.
function rcUp(value, places) {
  const scale = 10 ** places;
  return Math.ceil(Math.round(value * scale * 1000) / 1000) / scale;
}

// What's in the boxes, as numbers: an empty box left out, words NaN.
function rcRead(boxes) {
  const out = {};
  Object.entries(boxes || {}).forEach(([key, text]) => {
    const plain = String(text ?? "").trim();
    if (!plain) return;
    const n = lpNumber(plain);
    out[key] = n == null ? NaN : n;
  });
  return out;
}

const rcFig = (id, label, value, kind, note) => ({ id, label, value, kind, note: note || null });
const RC_GEOMETRY = "Those numbers don't make a shape that can be lifted. Check each one.";
const rcPercent = (part, whole) => whole > 0 ? `${Math.round(part / whole * 100)}%` : "0%";
const rcPlain = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

// The answer for a tension or share calculator: { waiting }, { wrong } or { answer: { main, more, angles } }.
function rcSolve(calc, v, legs = 4) {
  const bad = calc.inputs.find(input => input.id in v && !(Number.isFinite(v[input.id]) && (input.optional ? v[input.id] >= 0 : v[input.id] > 0)));
  if (bad) return { wrong: `${bad.label} isn't a number${bad.optional ? "" : " above zero"}.` };
  if (calc.inputs.some(input => !input.optional && !(input.id in v))) return { waiting: "Fill in the boxes to see the answer." };
  const n = (key) => v[key] || 0, w = n("w");

  switch (calc.id) {
    case "centered": {
      const half = n("d") / 2, s = n("s");
      if (!(s > half)) return { wrong: "The slings are too short to reach the hook: each has to be longer than half of D." };
      const h = Math.sqrt(s * s - half * half), t = rcTwoLegs(w, half, h, half, h);
      if (!t) return { wrong: RC_GEOMETRY };
      return { answer: { main: [rcFig("t", "Each sling", t.t1, "weight")],
        more: [rcFig("a", "Sling angle, from level", t.a1, "angle"), rcFig("h", "Hook above the lift points (H)", h, "length"),
          rcFig("f", "Load angle factor (S ÷ H)", s / h, "factor", "Each sling carries its half of the load times this.")],
        angles: [t.a1] } };
    }
    case "off_center": {
      const s1 = n("s1"), d1 = n("d1"), d2 = n("d2");
      if (!(s1 > d1)) return { wrong: "Sling 1 is too short to reach a hook over the center of gravity: it has to be longer than D1." };
      const h = Math.sqrt(s1 * s1 - d1 * d1), t = rcTwoLegs(w, d1, h, d2, h);
      if (!t) return { wrong: RC_GEOMETRY };
      return { answer: { main: [rcFig("t1", "Sling 1", t.t1, "weight"), rcFig("t2", "Sling 2", t.t2, "weight")],
        more: [rcFig("a1", "Sling 1's angle, from level", t.a1, "angle"), rcFig("a2", "Sling 2's angle, from level", t.a2, "angle"),
          rcFig("s2", "Sling 2's length (S2)", t.s2, "length", "For the load to hang level."),
          rcFig("h", "Hook above the lift points (H)", h, "length"),
          rcFig("hook", "On the hook", w + n("r"), "weight", "The load and the rigging under the hook.")],
        angles: [t.a1, t.a2] } };
    }
    case "uneven": {
      const t = rcTwoLegs(w, n("d1"), n("h1"), n("d2"), n("h2"));
      if (!t) return { wrong: RC_GEOMETRY };
      return { answer: { main: [rcFig("t1", "Sling 1", t.t1, "weight"), rcFig("t2", "Sling 2", t.t2, "weight")],
        more: [rcFig("a1", "Sling 1's angle, from level", t.a1, "angle"), rcFig("a2", "Sling 2's angle, from level", t.a2, "angle"),
          rcFig("s1", "Sling 1's length (S1)", t.s1, "length"), rcFig("s2", "Sling 2's length (S2)", t.s2, "length")],
        angles: [t.a1, t.a2] } };
    }
    case "bridle": {
      const s = n("s"), r = n("r");
      if (!(s > r)) return { wrong: "The legs are too short to reach the hook: each has to be longer than R." };
      const h = Math.sqrt(s * s - r * r), factor = s / h, angle = Math.atan2(h, r) * 180 / Math.PI;
      const count = legs === 3 ? 3 : 4;
      return { answer: { main: [rcFig("all", `Each leg, all ${count} sharing`, w / count * factor, "weight"),
        rcFig("two", "Each leg, if only two take it", w / 2 * factor, "weight", "A rigid load, or legs not quite equal: rate each leg for this.")],
        more: [rcFig("a", "Leg angle, from level", angle, "angle"), rcFig("h", "Hook above the lift points (H)", h, "length"),
          rcFig("f", "Load angle factor (S ÷ H)", factor, "factor")],
        angles: [angle] } };
    }
    case "spreader": {
      const d1 = n("d1"), d2 = n("d2"), s3 = n("s3"), rig = n("r"), span = d1 + d2;
      const v1 = w * d2 / span, v2 = w * d1 / span, e1 = v1 + rig / 2, e2 = v2 + rig / 2;
      // The hook goes over everything's center of gravity: from end 1 of the bar.
      const x = e1 + e2 > 0 ? e2 * span / (e1 + e2) : span / 2;
      if (!(s3 > x)) return { wrong: `Upper sling 1 is too short to reach a hook over the center of gravity: it has to be longer than ${rcPlain(x)}.` };
      const h = Math.sqrt(s3 * s3 - x * x), t = rcTwoLegs(e1 + e2, x, h, span - x, h);
      if (!t) return { wrong: RC_GEOMETRY };
      const more = [rcFig("a3", "Upper sling 1's angle, from level", t.a1, "angle"), rcFig("a4", "Upper sling 2's angle, from level", t.a2, "angle"),
        rcFig("s4", "Upper sling 2's length (S4)", t.s2, "length", "For the bar to hang level."),
        rcFig("h", "Hook above the bar (H)", h, "length"),
        rcFig("c", "Squeeze on the bar", t.pull, "weight", "The bar must be rated for this."),
        rcFig("hook", "On the hook", w + rig, "weight", "The load, the bar and the rigging.")];
      if (v.s1 > 0) more.push(rcFig("room", "Hook above the lift points", v.s1 + h, "length", "The headroom it needs, not counting the bar's depth."));
      return { answer: { main: [rcFig("t3", "Upper sling 1 (S3)", t.t1, "weight"), rcFig("t4", "Upper sling 2 (S4)", t.t2, "weight"),
        rcFig("t1", "Lower sling 1 (S1)", v1, "weight"), rcFig("t2", "Lower sling 2 (S2)", v2, "weight")],
        more, angles: [t.a1, t.a2] } };
    }
    case "drifting": {
      const t = rcTwoLegs(w, n("d1"), n("h"), n("d2"), n("h"));
      if (!t) return { wrong: RC_GEOMETRY };
      return { answer: { main: [rcFig("t1", "Line 1", t.t1, "weight"), rcFig("t2", "Line 2", t.t2, "weight")],
        more: [rcFig("a1", "Line 1's angle, from level", t.a1, "angle"), rcFig("a2", "Line 2's angle, from level", t.a2, "angle"),
          rcFig("s1", "Line 1's length (S1)", t.s1, "length"), rcFig("s2", "Line 2's length (S2)", t.s2, "length"),
          rcFig("p", "Sideways pull on each overhead point", t.pull, "weight", "Each anchor must be rated for this as well as the line's pull.")],
        angles: [t.a1, t.a2] } };
    }
    case "share": {
      const d1 = n("d1"), d2 = n("d2"), span = d1 + d2, c1 = w * d2 / span, c2 = w * d1 / span;
      return { answer: { main: [rcFig("c1", "Crane 1", c1, "weight", `${rcPercent(c1, w)} of the load`),
        rcFig("c2", "Crane 2", c2, "weight", `${rcPercent(c2, w)} of the load`)], more: [], angles: [] } };
    }
  }
  return { waiting: "" };
}

// In the length unit cubed; null if it isn't a shape.
function rcVolume(shape, v) {
  const n = (key) => v[key] || 0;
  switch (shape) {
    case "block": return n("l") * n("w") * n("h");
    case "plate": return n("l") * n("w") * n("t");
    case "cylinder": return Math.PI / 4 * n("d") * n("d") * n("h");
    case "hollow": return n("id") < n("od") ? Math.PI / 4 * (n("od") * n("od") - n("id") * n("id")) * n("h") : null;
    case "pipe": {
      if (!(2 * n("t") <= n("od"))) return null;
      const inside = n("od") - 2 * n("t");
      return Math.PI / 4 * (n("od") * n("od") - inside * inside) * n("l");
    }
    case "triangle": return n("b") * n("h") / 2 * n("l");
    case "cone": return Math.PI / 12 * n("d") * n("d") * n("h");
  }
  return null;
}

const rcDensityUnit = (weight) => RC_WEIGHTS[weight].metric ? "kg/m³" : "lb/ft³";
const rcShownDensity = (kgM3, weight) => RC_WEIGHTS[weight].metric ? kgM3 : kgM3 * RC_LB_FT3;

// A load's weight. `typed` is the density typed for something else, in the
// shown unit; `count` how many alike. Rigging.weight() in the app.
function rcWeight(shapeId, v, materialId, typed, count, weight, length) {
  const shape = RC_SHAPES[shapeId], material = RC_MATERIALS.find(m => m.id === materialId) || RC_MATERIALS[0];
  const unit = RC_WEIGHTS[weight];
  const bad = shape.inputs.find(input => input.id in v && !(Number.isFinite(v[input.id]) && v[input.id] > 0));
  if (bad) return { wrong: `The ${bad.label.toLowerCase()} isn't a number above zero.` };
  if (count != null && !(Number.isFinite(count) && count >= 1 && count === Math.round(count))) {
    return { wrong: "How many has to be a whole number, 1 or more." };
  }
  let kgM3 = material.density;
  if (material.id === "other" && typed != null) {
    if (!(Number.isFinite(typed) && typed > 0)) return { wrong: "The density isn't a number above zero." };
    kgM3 = unit.metric ? typed : typed / RC_LB_FT3;
  }
  const filled = shape.inputs.every(input => input.id in v);
  if (!filled || kgM3 == null) {
    return { waiting: material.id === "other" && typed == null && filled ? "Type the density of what it's made of." : "Fill in the sizes to see the weight." };
  }
  const volume = rcVolume(shapeId, v);
  if (volume == null) return { wrong: shape.problem || "Check the sizes." };
  const cubicMeters = volume * RC_LENGTHS[length].m ** 3;
  const each = cubicMeters * kgM3 / unit.kg, many = count ?? 1;
  const main = [rcFig("total", many > 1 ? `All ${many}` : "Weight", each * many, "weight")];
  if (many > 1) main.push(rcFig("each", "Each", each, "weight"));
  return { answer: { main, angles: [],
    more: [rcFig("v", "Volume, each", unit.metric ? cubicMeters : cubicMeters / 0.3048 ** 3, "volume"),
      rcFig("rho", "Density used", rcShownDensity(kgM3, weight), "density",
        material.id === "other" ? null : `Typical for ${material.name.toLowerCase()}.`)] } };
}

// ---------------------------------------------------------------- the drawing

// The drawing for a calculator: to the numbers typed when they work, else to
// its example. Marks are in the length unit, up being up.
function rcScene(calc, typed, legs = 4) {
  const marks = rcSolve(calc, typed, legs).answer ? rcMarks(calc, typed, legs) : null;
  return marks ? { marks, example: false } : { marks: rcMarks(calc, calc.example, legs) || [], example: true };
}

function rcMarks(calc, v, legs) {
  const n = (key) => v[key] || 0, p = (x, y) => ({ x, y });
  // A box under the lift points: not to scale, since its height isn't typed.
  const box = (left, right, top = 0) => {
    const span = right - left, edge = span * 0.08, depth = span * 0.28;
    return { marks: [{ k: "load", points: [p(left - edge, top - depth), p(left - edge, top), p(right + edge, top), p(right + edge, top - depth)] }],
      bottom: top - depth, middle: top - depth / 2 };
  };
  const sling = (a, b, text, side) => ({ k: "sling", a, b, text, side });
  const dim = (a, b, text, offset) => ({ k: "dim", a, b, text, offset });

  switch (calc.id) {
    case "centered": case "off_center": case "bridle": {
      let left, right, h;
      if (calc.id === "centered") { left = -n("d") / 2; right = n("d") / 2; h = Math.sqrt(n("s") ** 2 - right ** 2); }
      else if (calc.id === "bridle") { left = -n("r"); right = n("r"); h = Math.sqrt(n("s") ** 2 - right ** 2); }
      else { left = -n("d1"); right = n("d2"); h = Math.sqrt(n("s1") ** 2 - left ** 2); }
      if (!(Number.isFinite(h) && h > 0 && right > left)) return null;
      const b = box(left, right), edge = (right - left) * 0.08;
      const hook = p(0, h), one = p(left, 0), two = p(right, 0);
      const out = [...b.marks];
      if (calc.id === "bridle") {
        (legs === 3 ? [p(right * 0.2, 0)] : [p(left * 0.5, 0), p(right * 0.5, 0)]).forEach(a => out.push({ k: "back", a, b: hook }));
      }
      out.push({ k: "plumb", a: hook, b: p(0, b.middle) }, { k: "cog", a: p(0, b.middle) });
      const first = calc.id === "off_center" ? "S1" : "S", second = calc.id === "off_center" ? "S2" : "S";
      out.push(sling(one, hook, first, -1), sling(two, hook, second, 1), { k: "lift", a: one }, { k: "lift", a: two }, { k: "hook", a: hook });
      if (calc.id === "centered") out.push(dim(p(left, b.bottom), p(right, b.bottom), "D", 16));
      else if (calc.id === "bridle") out.push(dim(p(0, b.bottom), p(right, b.bottom), "R", 16));
      else out.push(dim(p(left, b.bottom), p(0, b.bottom), "D1", 16), dim(p(0, b.bottom), p(right, b.bottom), "D2", 16));
      out.push(dim(p(right + edge, 0), p(right + edge, h), "H", 16));
      return out;
    }
    case "uneven": {
      const d1 = n("d1"), d2 = n("d2"), h1 = n("h1"), h2 = n("h2");
      if (!(d1 + d2 > 0)) return null;
      const top = Math.max(h1, h2), one = p(-d1, top - h1), two = p(d2, top - h2), hook = p(0, top);
      const span = d1 + d2, edge = span * 0.08, low = Math.min(one.y, two.y), depth = span * 0.28;
      const bottom = low - depth, step = (d2 - d1) / 2, cog = p(0, bottom + depth / 2);
      return [{ k: "load", points: [p(-d1 - edge, bottom), p(-d1 - edge, one.y), p(step, one.y), p(step, two.y), p(d2 + edge, two.y), p(d2 + edge, bottom)] },
        { k: "plumb", a: hook, b: cog }, { k: "cog", a: cog },
        sling(one, hook, "S1", -1), sling(two, hook, "S2", 1), { k: "lift", a: one }, { k: "lift", a: two }, { k: "hook", a: hook },
        dim(p(-d1, bottom), p(0, bottom), "D1", 16), dim(p(0, bottom), p(d2, bottom), "D2", 16),
        dim(p(-d1 - edge, one.y), p(-d1 - edge, top), "H1", -16), dim(p(d2 + edge, two.y), p(d2 + edge, top), "H2", 16)];
    }
    case "spreader": {
      const d1 = n("d1"), d2 = n("d2"), span = d1 + d2;
      const solved = span > 0 ? rcSolve(calc, v).answer : null;
      const hFig = solved && solved.more.find(f => f.id === "h");
      if (!hFig) return null;
      const h = hFig.value, rig = n("r"), w = n("w");
      const e1 = w * d2 / span + rig / 2, e2 = w * d1 / span + rig / 2;
      const x = e1 + e2 > 0 ? e2 * span / (e1 + e2) : span / 2;
      const lower = (v.s1 || 0) > 0 ? n("s1") : span * 0.3;
      const b = box(-d1, d2), edge = span * 0.08;
      const one = p(-d1, 0), two = p(d2, 0), end1 = p(-d1, lower), end2 = p(d2, lower), hook = p(-d1 + x, lower + h);
      return [...b.marks, { k: "plumb", a: hook, b: p(hook.x, b.middle) }, { k: "cog", a: p(0, b.middle) },
        sling(one, end1, "S1", -1), sling(two, end2, "S2", 1), { k: "bar", a: end1, b: end2 },
        sling(end1, hook, "S3", -1), sling(end2, hook, "S4", 1),
        { k: "lift", a: one }, { k: "lift", a: two }, { k: "hook", a: hook },
        dim(p(-d1, b.bottom), p(0, b.bottom), "D1", 16), dim(p(0, b.bottom), p(d2, b.bottom), "D2", 16),
        dim(p(d2 + edge, lower), p(d2 + edge, lower + h), "H", 16)];
    }
    case "drifting": {
      const d1 = n("d1"), d2 = n("d2"), h = n("h"), span = d1 + d2;
      if (!(span > 0 && h > 0)) return null;
      const edge = span * 0.08, eye = p(0, 0), o1 = p(-d1, h), o2 = p(d2, h);
      const width = span * 0.36, gap = span * 0.05, depth = span * 0.2;
      return [{ k: "beam", a: p(-d1 - edge, h), b: p(d2 + edge, h) },
        { k: "load", points: [p(-width / 2, -gap - depth), p(-width / 2, -gap), p(width / 2, -gap), p(width / 2, -gap - depth)] },
        { k: "plumb", a: eye, b: p(0, -gap) }, { k: "cog", a: p(0, -gap - depth / 2) },
        sling(o1, eye, "S1", -1), sling(o2, eye, "S2", 1), { k: "lift", a: o1 }, { k: "lift", a: o2 }, { k: "lift", a: eye },
        dim(p(-d1, h), p(0, h), "D1", -16), dim(p(0, h), p(d2, h), "D2", -16), dim(p(d2 + edge, 0), p(d2 + edge, h), "H", 16)];
    }
    case "share": {
      const d1 = n("d1"), d2 = n("d2"), span = d1 + d2;
      if (!(span > 0)) return null;
      const b = box(-d1, d2), up = span * 0.4;
      const one = p(-d1, 0), two = p(d2, 0), hook1 = p(-d1, up), hook2 = p(d2, up);
      return [...b.marks, { k: "cog", a: p(0, b.middle) },
        sling(one, hook1, "", -1), sling(two, hook2, "", 1), { k: "lift", a: one }, { k: "lift", a: two },
        { k: "hook", a: hook1 }, { k: "hook", a: hook2 }, { k: "text", a: hook1, text: "Crane 1" }, { k: "text", a: hook2, text: "Crane 2" },
        dim(p(-d1, b.bottom), p(0, b.bottom), "D1", 16), dim(p(0, b.bottom), p(d2, b.bottom), "D2", 16)];
    }
  }
  return null;
}

// The marks as an SVG, fitted to the space as the app's RiggingDiagram does,
// in its colours (the .rc-svg styles).
function rcSvg(marks, width = 440, height = 250) {
  const points = [];
  marks.forEach(m => { if (m.points) points.push(...m.points); if (m.a) points.push(m.a); if (m.b) points.push(m.b); });
  if (!points.length) return "";
  const xs = points.map(q => q.x), ys = points.map(q => q.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const left = 40, right = 40, top = 44, bottom = 38;
  const roomW = width - left - right, roomH = height - top - bottom;
  const wide = Math.max(maxX - minX, 1e-6), tall = Math.max(maxY - minY, 1e-6);
  const scale = Math.min(roomW / wide, roomH / tall);
  const dx = left + (roomW - wide * scale) / 2, dy = top + (roomH - tall * scale) / 2;
  const at = (q) => ({ x: dx + (q.x - minX) * scale, y: dy + (maxY - q.y) * scale });
  const f = (n) => Math.round(n * 10) / 10;
  const line = (a, b, cls) => `<line class="${cls}" x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}"/>`;
  const text = (q, s, cls = "rc-t") => `<text class="${cls}" x="${f(q.x)}" y="${f(q.y)}">${esc(s)}</text>`;
  const under = [], middle = [], over = [];
  marks.forEach(m => {
    if (m.k === "load") under.push(`<polygon class="rc-load" points="${m.points.map(at).map(q => `${f(q.x)},${f(q.y)}`).join(" ")}"/>`);
    else if (m.k === "back") under.push(line(at(m.a), at(m.b), "rc-back"));
    else if (m.k === "plumb") under.push(line(at(m.a), at(m.b), "rc-plumb"));
    else if (m.k === "beam") under.push(line(at(m.a), at(m.b), "rc-beam"));
    else if (m.k === "sling") {
      const a = at(m.a), b = at(m.b);
      middle.push(line(a, b, "rc-sling"));
      if (m.text) middle.push(text({ x: (a.x + b.x) / 2 + m.side * 15, y: (a.y + b.y) / 2 }, m.text));
    } else if (m.k === "bar") middle.push(line(at(m.a), at(m.b), "rc-bar"));
    else if (m.k === "lift") { const q = at(m.a); over.push(`<circle class="rc-lift" cx="${f(q.x)}" cy="${f(q.y)}" r="4.5"/>`); }
    else if (m.k === "cog") {
      const q = at(m.a), r = 7;
      over.push(`<g class="rc-cog"><circle cx="${f(q.x)}" cy="${f(q.y)}" r="${r}"/>`
        + `<path d="M${f(q.x)} ${f(q.y)}V${f(q.y - r)}A${r} ${r} 0 0 1 ${f(q.x + r)} ${f(q.y)}Z M${f(q.x)} ${f(q.y)}V${f(q.y + r)}A${r} ${r} 0 0 1 ${f(q.x - r)} ${f(q.y)}Z"/></g>`);
    } else if (m.k === "hook") {
      const q = at(m.a);
      over.push(`<g class="rc-hook">${line({ x: q.x, y: q.y - 6 }, { x: q.x, y: q.y - 26 }, "rc-rope")}`
        + `<rect x="${f(q.x - 6)}" y="${f(q.y - 20)}" width="12" height="11" rx="2.5"/>`
        + `<path class="rc-j" d="M${f(q.x)} ${f(q.y - 9)}V${f(q.y - 3)}A3.5 3.5 0 0 1 ${f(q.x - 6.8)} ${f(q.y - 0.3)}"/></g>`);
    } else if (m.k === "dim") {
      let a = at(m.a), b = at(m.b);
      const level = Math.abs(a.y - b.y) < Math.abs(a.x - b.x);
      a = level ? { x: a.x, y: a.y + m.offset } : { x: a.x + m.offset, y: a.y };
      b = level ? { x: b.x, y: b.y + m.offset } : { x: b.x + m.offset, y: b.y };
      over.push(line(a, b, "rc-dim"));
      [a, b].forEach(e => over.push(level ? line({ x: e.x, y: e.y - 4 }, { x: e.x, y: e.y + 4 }, "rc-dim") : line({ x: e.x - 4, y: e.y }, { x: e.x + 4, y: e.y }, "rc-dim")));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, away = m.offset >= 0 ? 1 : -1;
      over.push(text(level ? { x: mid.x, y: mid.y + away * 10 } : { x: mid.x + away * (8 + m.text.length * 3.5), y: mid.y }, m.text, "rc-t rc-dt"));
    } else if (m.k === "text") { const q = at(m.a); over.push(text({ x: q.x, y: q.y - 35 }, m.text, "rc-t rc-dt rc-name")); }
  });
  return `<svg class="rc-svg" viewBox="0 0 ${width} ${height}" aria-hidden="true">${under.join("")}${middle.join("")}${over.join("")}</svg>`;
}

// Each shape's sketch on a 240 by 160 card, down being down: [kind, …].
// RigSketch.of() in the app, the same numbers.
const RC_SKETCHES = {
  block: [["face", [40, 72, 150, 72, 150, 132, 40, 132], "front"], ["face", [40, 72, 82, 42, 192, 42, 150, 72], "top"],
    ["face", [150, 72, 192, 42, 192, 102, 150, 132], "side"],
    ["line", 40, 144, 150, 144], ["label", 95, 155, "L"], ["line", 160, 140, 202, 110], ["label", 192, 135, "W"],
    ["line", 204, 42, 204, 102], ["label", 216, 72, "H"]],
  plate: [["face", [30, 104, 160, 104, 160, 114, 30, 114], "front"], ["face", [30, 104, 80, 64, 210, 64, 160, 104], "top"],
    ["face", [160, 104, 210, 64, 210, 74, 160, 114], "side"],
    ["line", 30, 126, 160, 126], ["label", 95, 140, "L"], ["line", 170, 120, 220, 80], ["label", 206, 110, "W"],
    ["line", 222, 64, 222, 74], ["label", 232, 66, "T"]],
  cylinder: [["oval", 120, 125, 55, 14, "front"], ["face", [65, 40, 175, 40, 175, 125, 65, 125], "front"], ["oval", 120, 40, 55, 14, "top"],
    ["line", 65, 14, 175, 14], ["label", 120, 6, "D"], ["line", 190, 40, 190, 125], ["label", 202, 83, "H"]],
  hollow: [["oval", 120, 125, 55, 14, "front"], ["face", [65, 40, 175, 40, 175, 125, 65, 125], "front"], ["oval", 120, 40, 55, 14, "top"],
    ["oval", 120, 40, 31, 7.5, "inner"],
    ["line", 65, 14, 175, 14], ["label", 120, 6, "OD"], ["dash", 89, 58, 151, 58], ["label", 120, 70, "ID"],
    ["line", 190, 40, 190, 125], ["label", 202, 83, "H"]],
  pipe: [["oval", 196, 80, 10, 28, "front"], ["face", [62, 52, 196, 52, 196, 108, 62, 108], "front"], ["oval", 62, 80, 10, 28, "top"],
    ["oval", 62, 80, 6, 19, "inner"],
    ["line", 62, 38, 196, 38], ["label", 129, 28, "L"], ["line", 40, 52, 40, 108], ["label", 24, 80, "OD"],
    ["line", 62, 52, 62, 61], ["label", 80, 58, "T"]],
  triangle: [["face", [40, 128, 76, 70, 156, 36, 120, 94], "top"], ["face", [112, 128, 76, 70, 156, 36, 192, 94], "side"],
    ["face", [40, 128, 112, 128, 76, 70], "front"],
    ["dash", 76, 72, 76, 128], ["label", 86, 112, "H"], ["line", 40, 140, 112, 140], ["label", 76, 153, "B"],
    ["line", 120, 136, 200, 102], ["label", 172, 132, "L"]],
  cone: [["oval", 120, 124, 56, 14, "front"], ["face", [64, 124, 120, 24, 176, 124], "front"],
    ["dash", 120, 26, 120, 124], ["label", 130, 82, "H"], ["line", 64, 144, 176, 144], ["label", 120, 154, "D"]]
};

function rcSketchSvg(shape) {
  const parts = (RC_SKETCHES[shape] || []).map(([kind, ...a]) => {
    if (kind === "face") return `<polygon class="rc-${a[1]}" points="${a[0].join(" ")}"/>`;
    if (kind === "oval") return `<ellipse class="rc-${a[4]}" cx="${a[0]}" cy="${a[1]}" rx="${a[2]}" ry="${a[3]}"/>`;
    if (kind === "line" || kind === "dash") return `<line class="${kind === "dash" ? "rc-plumb" : "rc-dim"}" x1="${a[0]}" y1="${a[1]}" x2="${a[2]}" y2="${a[3]}"/>`;
    return `<text class="rc-t rc-big" x="${a[0]}" y="${a[1]}">${esc(a[2])}</text>`;
  });
  return `<svg class="rc-svg rc-sketch" viewBox="0 0 240 160" aria-hidden="true">${parts.join("")}</svg>`;
}

// ---------------------------------------------------------------- the pages

let rcOpen = "centered";
const rcDrafts = {};
let rcLegs = 4, rcShape = "block", rcMaterial = "steel", rcDensity = "", rcCount = "";
// The units picked on this visit, else as last time on this browser, else pounds and inches.
let rcPicked = null;

function rcUnits() {
  if (rcPicked) return rcPicked;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(RC_UNITS_KEY) || "{}") || {}; } catch { /* private window */ }
  return { weight: RC_WEIGHTS[saved.weight] ? saved.weight : "lb", length: RC_LENGTHS[saved.length] ? saved.length : "ft" };
}

// The Crane Center's card, beside the Rigging Guide's.
function rcCenterCard() {
  return `<button type="button" class="cab-card lp-new" data-view="rigcalcs" style="${lit("teal")}">
    <span class="cab-glyph">${icon("calculator", 22)}</span>
    <span class="lp-new-main"><b>Rigging Calculators</b><span>Sling tension, the weight on each of two cranes, and a load's weight from its size.</span></span>
    <span class="cab-chev" aria-hidden="true">&rsaquo;</span></button>`;
}

const RC_WARNING = "It is the operator's responsibility to verify all calculations and inputs before lifting. These are estimates: the ratings of the slings, hardware and crane, and a qualified person, have the final word.";

function rigCalcsView() {
  return hero("Rigging Calculators", "Pick the one that matches how the load is rigged. Each one draws it to your numbers as you type.")
    + RC_GROUPS.map(([group, title, tint]) => `<h2 class="group-title">${esc(title)}</h2><div class="link-grid">${
      RC_CALCS.filter(c => c.group === group).map(c => `<button type="button" class="link-card" data-rc-open="${c.id}"
          style="width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;${lit(tint)}">
        <span class="well">${icon(c.id === "weight" ? "box" : "calculator")}</span>
        <span><b>${esc(c.title)}</b><span>${esc(c.sub)}</span><span class="go">Open &rarr;</span></span></button>`).join("")}</div>`).join("")
    + `<p class="lc-warn rc-list-warn">${icon("warning", 15)}<span>${esc(RC_WARNING)}</span></p>`;
}

function rigCalcView() {
  const calc = rcCalc(rcOpen);
  return hero(calc.title, calc.sub) + `<div class="card rc" id="rcCalc">${rcCardHtml()}</div>`;
}

function rcInputs(calc) { return calc.id === "weight" ? RC_SHAPES[rcShape].inputs : calc.inputs; }

function rcOutcome() {
  const calc = rcCalc(rcOpen), u = rcUnits(), boxes = rcDrafts[calc.id] || {};
  const ids = rcInputs(calc).map(i => i.id);
  const typed = rcRead(Object.fromEntries(Object.entries(boxes).filter(([k]) => ids.includes(k))));
  if (calc.id !== "weight") return rcSolve(calc, typed, rcLegs);
  const read = (text) => { const plain = String(text || "").trim(); return plain ? (lpNumber(plain) ?? NaN) : null; };
  return rcWeight(rcShape, typed, rcMaterial, read(rcDensity), read(rcCount), u.weight, u.length);
}

function rcCardHtml() {
  const calc = rcCalc(rcOpen), u = rcUnits(), boxes = rcDrafts[calc.id] || {};
  const unitOf = (input) => input.kind === "weight" ? u.weight : u.length;
  const box = (input) => `<div class="rc-row"><label for="rc-${input.id}">${input.letter ? `<i>${esc(input.letter)}</i>` : ""}${esc(input.label)}</label>
      <span class="lc-box"><input id="rc-${input.id}" data-rc="${input.id}" inputmode="decimal" autocomplete="off" value="${esc(boxes[input.id] || "")}"
        placeholder="${input.optional ? "Optional" : ""}" aria-describedby="rc-${input.id}-u"><span id="rc-${input.id}-u">${esc(unitOf(input))}</span></span></div>`;
  const select = (id, label, options, value) => `<div class="rc-row"><label for="${id}">${label}</label>
      <select id="${id}">${options.map(([k, text]) => `<option value="${esc(k)}"${k === value ? " selected" : ""}>${esc(text)}</option>`).join("")}</select></div>`;
  const materials = RC_MATERIALS.map(m => [m.id, m.density == null ? m.name
    : `${m.name}, ${Math.round(rcShownDensity(m.density, u.weight)).toLocaleString("en-US")} ${rcDensityUnit(u.weight)}`]);
  return `<div class="rc-grid">
      <div class="rc-show">
        <div id="rcFigure">${rcFigureHtml()}</div>
        <div class="lc-result rc-result" id="rcResult" aria-live="polite">${rcResultHtml()}</div>
        <p class="lc-warn">${icon("warning", 15)}<span>${esc(calc.id === "weight"
          ? "It is the operator's responsibility to verify all calculations and inputs before lifting. This is an estimate from typical densities: the load's real weight has the final word."
          : RC_WARNING)}</span></p>
      </div>
      <div class="rc-boxes">
        <h3 class="lc-group">Units</h3>
        ${select("rcWeightUnit", "Weights", Object.entries(RC_WEIGHTS).map(([k, x]) => [k, x.label]), u.weight)}
        ${select("rcLengthUnit", "Lengths", Object.entries(RC_LENGTHS).map(([k, x]) => [k, x.label]), u.length)}
        <h3 class="lc-group">${calc.id === "weight" ? "Sizes" : "Measurements"}</h3>
        ${calc.id === "bridle" ? `<div class="lc-units rc-legs" role="radiogroup" aria-label="Legs">${[3, 4].map(k =>
          `<label><input type="radio" name="rcLegs" value="${k}"${k === rcLegs ? " checked" : ""}> ${k} legs</label>`).join("")}</div>` : ""}
        ${rcInputs(calc).map(box).join("")}
        ${calc.id === "weight" ? `${select("rcMaterial", "Made of", materials, rcMaterial)}
          ${rcMaterial === "other" ? `<div class="rc-row"><label for="rcDensity">Its density</label><span class="lc-box"><input id="rcDensity" data-rc-extra="density"
            inputmode="decimal" autocomplete="off" value="${esc(rcDensity)}"><span>${esc(rcDensityUnit(u.weight))}</span></span></div>` : ""}
          <div class="rc-row"><label for="rcCount">How many</label><span class="lc-box"><input id="rcCount" data-rc-extra="count"
            inputmode="numeric" autocomplete="off" value="${esc(rcCount)}" placeholder="1"><span></span></span></div>` : ""}
        <p class="note">${esc(calc.note)}</p>
        <button type="button" class="ghost" data-rc-clear>Clear</button>
      </div>
    </div>`;
}

function rcFigureHtml() {
  const calc = rcCalc(rcOpen);
  if (calc.id === "weight") {
    return `<div class="rc-shapes" role="radiogroup" aria-label="Shape">${Object.entries(RC_SHAPES).map(([k, s]) =>
      `<button type="button" role="radio" aria-checked="${k === rcShape}" data-rc-shape="${k}"${k === rcShape ? ' class="on"' : ""}>${esc(s.title)}</button>`).join("")}</div>
      <figure class="rc-figure">${rcSketchSvg(rcShape)}</figure>`;
  }
  const ids = calc.inputs.map(i => i.id), boxes = rcDrafts[calc.id] || {};
  const scene = rcScene(calc, rcRead(Object.fromEntries(Object.entries(boxes).filter(([k]) => ids.includes(k)))), rcLegs);
  return `<figure class="rc-figure">${rcSvg(scene.marks)}</figure>
    <p class="rc-caption">${scene.example ? "An example. Fill in the boxes and it's drawn to your numbers." : "Drawn to your numbers."}</p>`;
}

function rcShown(figure) {
  const u = rcUnits(), w = RC_WEIGHTS[u.weight], l = RC_LENGTHS[u.length];
  const fixed = (n, places) => n.toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
  switch (figure.kind) {
    case "weight": return `${fixed(rcUp(figure.value, w.places), w.places)} ${u.weight}`;
    case "length": return `${fixed(figure.value, l.places)} ${u.length}`;
    case "angle": return `${fixed(figure.value, 1)}°`;
    case "factor": return fixed(figure.value, 2);
    case "volume": return `${fixed(figure.value, w.metric ? 3 : 2)} ${w.metric ? "m³" : "ft³"}`;
    case "density": return `${fixed(Math.round(figure.value), 0)} ${rcDensityUnit(u.weight)}`;
  }
  return String(figure.value);
}

function rcResultHtml() {
  const calc = rcCalc(rcOpen), out = rcOutcome();
  const label = calc.id === "weight" ? "Weight" : calc.id === "share" ? "On each crane" : "Tension";
  if (out.waiting != null) return `<span class="lc-label">${label}</span><p class="lc-prompt">${esc(out.waiting)}</p>`;
  if (out.wrong) return `<span class="lc-label">${label}</span><p class="lc-prompt rc-wrong">${icon("warning", 15)}<span>${esc(out.wrong)}</span></p>`;
  const a = out.answer, lowest = a.angles.length ? Math.min(...a.angles) : null;
  const warn = rcHasAngles(calc) && lowest != null && lowest < RC_LOW
    ? `<p class="rc-angle${lowest < RC_TOO_LOW ? " bad" : ""}">${icon("warning", 15)}<span>${esc(lowest < RC_TOO_LOW
      ? `A sling is at ${lowest.toFixed(1)}°, under 30° from level. Don't lift at this angle without a qualified person's approval: the tension climbs fast as the angle drops.`
      : `A sling is at ${lowest.toFixed(1)}°, under 45° from level. Check each sling and its hardware are rated for this angle.`)}</span></p>` : "";
  return `<div class="rc-main${a.main.length === 1 ? " one" : ""}">${a.main.map(fig => `<div>
      <span class="lc-label">${esc(fig.label)}</span><b class="lc-answer">${esc(rcShown(fig))}</b>
      ${fig.note ? `<small>${esc(fig.note)}</small>` : ""}</div>`).join("")}</div>
    ${warn}
    ${a.more.length ? `<dl class="rc-more">${a.more.map(fig => `<div><dt>${esc(fig.label)}${fig.note ? `<small>${esc(fig.note)}</small>` : ""}</dt>
      <dd>${esc(rcShown(fig))}</dd></div>`).join("")}</dl>` : ""}`;
}

function rcRedraw(all) {
  if (!$("rcCalc")) return;
  if (all) { $("rcCalc").innerHTML = rcCardHtml(); return; }
  $("rcResult").innerHTML = rcResultHtml();
  $("rcFigure").innerHTML = rcFigureHtml();
}

function rcSaveUnits(next) {
  rcPicked = next;
  try { localStorage.setItem(RC_UNITS_KEY, JSON.stringify(next)); } catch { /* private window: this visit only */ }
}

// Typing works it out as it goes; a choice draws the card again, figures kept.
document.addEventListener("input", (event) => {
  const field = event.target.closest && event.target.closest("[data-rc], [data-rc-extra]");
  if (!field || !$("rcCalc")) return;
  if (field.dataset.rc) {
    const id = rcCalc(rcOpen).id;
    rcDrafts[id] = { ...(rcDrafts[id] || {}), [field.dataset.rc]: field.value };
  } else if (field.dataset.rcExtra === "density") rcDensity = field.value;
  else rcCount = field.value;
  rcRedraw(false);
});
document.addEventListener("change", (event) => {
  if (!$("rcCalc")) return;
  const t = event.target, keep = t.id;
  if (t.id === "rcWeightUnit" && RC_WEIGHTS[t.value]) rcSaveUnits({ ...rcUnits(), weight: t.value });
  else if (t.id === "rcLengthUnit" && RC_LENGTHS[t.value]) rcSaveUnits({ ...rcUnits(), length: t.value });
  else if (t.id === "rcMaterial") rcMaterial = t.value;
  else if (t.name === "rcLegs") rcLegs = Number(t.value) === 3 ? 3 : 4;
  else return;
  rcRedraw(true);
  const again = t.name === "rcLegs" ? document.querySelector(`input[name="rcLegs"][value="${rcLegs}"]`) : $(keep);
  if (again) again.focus();
});
document.addEventListener("click", (event) => {
  const open = event.target.closest("[data-rc-open]");
  if (open) { rcOpen = rcCalc(open.dataset.rcOpen).id; return showView("rigcalc"); }
  const shape = event.target.closest("[data-rc-shape]");
  if (shape && RC_SHAPES[shape.dataset.rcShape]) {
    rcShape = shape.dataset.rcShape;
    rcRedraw(true);
    const again = document.querySelector(`[data-rc-shape="${rcShape}"]`);
    if (again) again.focus();
    return;
  }
  if (event.target.closest("[data-rc-clear]")) {
    rcDrafts[rcCalc(rcOpen).id] = {};
    if (rcOpen === "weight") { rcDensity = ""; rcCount = ""; }
    rcRedraw(true);
  }
});
