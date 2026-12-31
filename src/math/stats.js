/** How far a measured field reaches, for the color scales and the legend. */

/** The value `p` of the way up the finite entries, 1 being the largest; NaN if there are none. */
export function percentile(values, p) {
  const sorted = Float64Array.from(values.filter((value) => Number.isFinite(value))).sort();
  if (!sorted.length) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

/** A percentile to fit a scale to: never under `floor`, and `floor` where nothing was measured. */
function scaleTop(values, p, floor, empty = floor) {
  const top = percentile(values, p);
  return Number.isNaN(top) ? empty : Math.max(floor, top);
}

const whereDefined = (values, field) => values.filter((_, n) => field.defined[n]);

/** Symmetric range for the diverging ramps, clipped to the 95th percentile so a
 *  couple of polar outliers cannot flatten the rest of the map to nothing. */
export function robustRange(values, floor) {
  return scaleTop(
    values.filter((value) => value !== null).map(Math.abs),
    0.95,
    floor,
  );
}

/** `robustRange` over one of the globe field's per-vertex measures. */
export function meshRange(field, values, floor) {
  return robustRange(whereDefined(values, field), floor);
}

// A pair that agrees exactly still measures a little above zero: the Jacobian is
// a central difference, and two equal-area maps come out about 2e-7 apart in
// log2. These are a few orders above that noise and a few below anything a
// reader could see — 1e-4 in log2 is a hundredth of a percent of area.
export const FLAT_FLOOR = { area: 1e-4, angle: 1e-3, strain: 1e-4 };

/** The largest difference anywhere, to tell "too small to see" from "identically
 *  zero" — two equal-area maps have no area difference at all, and no contrast
 *  setting can conjure one. */
export function spread(field, values) {
  let worst = 0;
  for (let n = 0; n < values.length; n++) {
    if (field.defined[n] && Number.isFinite(values[n])) worst = Math.max(worst, Math.abs(values[n]));
  }
  return worst;
}

/**
 * Full-scale strain for the wrinkle shading. Strain runs away at the poles of a
 * cylindrical map — Mercator's worst vertex is several hundred percent — so a
 * cap taken anywhere near the top of the range leaves the rest of the world
 * white. The upper quartile puts the mid-latitudes on the ramp instead, and the
 * contrast slider moves it from there.
 */
export function robustStrain(field) {
  const worse = field.excessA.map((excess, n) => Math.max(excess, field.excessB[n]));
  return scaleTop(whereDefined(worse, field), 0.75, 0.02, 0.05);
}

/** The 90th percentile of one patch's own excess, so each window is legible alone. */
export function patchStrain(sheet) {
  return scaleTop(whereDefined(sheet.excess, sheet), 0.9, 1e-3, 0.05);
}
