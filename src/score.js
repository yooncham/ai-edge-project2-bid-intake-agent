// Reference scorer for the artifact. Runs the exported model in plain JavaScript (browser or Node).
// Usage in a page:  const result = scoreBid(MODEL, input);   (MODEL = contents of model_for_artifact.json)
// input = {ACQ_TYPE, SECTOR, GFA, FL_ABV, FL_BLW, SITE_AREA, PLAN_DUR_MO, USE_GROUP, STRUCT_MAIN, REGION}

function stdDuration(M, x) {
  const s = M.std_duration, blw = Number(x.FL_BLW || 0);
  const z = s.const + s.lnGFA * Math.log(x.GFA) + s.FL_ABV * x.FL_ABV + s.BASEMENT * (blw > 0 ? 1 : 0)
          + s.FL_BLW * blw + (s.STRUCT[x.STRUCT_MAIN] || 0) + (s.USE[x.USE_GROUP] || 0);
  return Math.exp(z) * s.smear;
}

function features(M, x) {
  const std = stdDuration(M, x);
  const v = { lnGFA: Math.log(x.GFA), FL_ABV: x.FL_ABV, lnSITE: Math.log(x.SITE_AREA), PLAN_DUR_MO: x.PLAN_DUR_MO,
              STD_DUR_MO: std, SCHED_RATIO: x.PLAN_DUR_MO / std, lnPACE: Math.log(x.GFA / x.PLAN_DUR_MO) };
  const cat = { ACQ: x.ACQ_TYPE, SECTOR: x.SECTOR, USE: x.USE_GROUP, STRUCT: x.STRUCT_MAIN, REGION: x.REGION };
  const named = {};
  for (const c of M.feature_columns) {
    if (c in v) named[c] = v[c];
    else { const [k, val] = c.split("="); named[c] = cat[k] === val ? 1 : 0; }
  }
  return { named, vec: M.feature_columns.map(c => named[c]), std };
}

const sig = z => 1 / (1 + Math.exp(-z));
const logit = p => { p = Math.min(Math.max(p, 1e-4), 1 - 1e-4); return Math.log(p / (1 - p)); };

function treeProb(t, vec) {
  let n = 0;
  while (t.l[n] !== -1) n = vec[t.f[n]] <= t.t[n] ? t.l[n] : t.r[n];
  return t.p[n];
}

function riskChance(R, f) {
  const L = R.logistic;
  let z = L.intercept;
  L.columns.forEach((c, i) => { z += L.coef[i] * (f.named[c] - L.mean[i]) / L.scale[i]; });
  const pForest = R.forest.reduce((s, t) => s + treeProb(t, f.vec), 0) / R.forest.length;
  const raw = (sig(z) + pForest) / 2;
  return sig(R.calibration.a * logit(raw) + R.calibration.b);
}

function scoreBid(M, x) {
  const f = features(M, x);
  const p = {};
  for (const r of ["loss", "below5", "below_target"]) p[r] = riskChance(M.risks[r], f);
  p.below5 = Math.max(p.below5, p.loss);                 // keep nesting: loss <= below 5% <= below target
  p.below_target = Math.max(p.below_target, p.below5);
  const score = p.loss + p.below5 + p.below_target, c = M.cuts;
  const grade = score >= c.A ? "A" : score >= c.B ? "B" : score >= c.C ? "C" : "D";
  const large = x.GFA >= M.large_project_m2;
  // plain-language reasons (descriptive, from learning-year patterns)
  const R = M.reasons, why = [];
  const rate = R.way_of_winning_loss_rate[x.ACQ_TYPE];
  if (x.ACQ_TYPE === "Bid") why.push(`Open bid: the riskiest way of winning (past loss rate ${(rate * 100).toFixed(1)}%)`);
  if (f.std > R.std_dur_p75) why.push(`Large / long job (standard duration ${f.std.toFixed(1)} months, top 25%)`);
  if (x.PLAN_DUR_MO > R.plan_dur_p75) why.push(`Long planned duration (${x.PLAN_DUR_MO} months): more exposed to cost rises`);
  if (x.FL_ABV > R.floors_p75) why.push(`Tall building (${x.FL_ABV} floors)`);
  if (x.PLAN_DUR_MO / f.std < R.sched_ratio_p25) why.push(`Tight schedule (${(x.PLAN_DUR_MO / f.std).toFixed(2)} x standard)`);
  if (x.ACQ_TYPE === "Design-Build Negotiated") why.push("Design-build negotiated: the safest way of winning");
  return { chances: p, score, grade, review: grade === "A" || grade === "B" || large, largeProject: large,
           stdDuration: f.std, reasons: why };
}

if (typeof module !== "undefined") module.exports = { scoreBid, stdDuration };
