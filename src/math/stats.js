/** How far a measured field reaches, for the color scales and the legend. */

/** Symmetric range for the diverging ramps, clipped to the 95th percentile so a
 *  couple of polar outliers cannot flatten the rest of the map to nothing. */
export function robustRange(values, floor) {
  const magnitudes = values
    .filter((value) => value !== null && Number.isFinite(value))
    .map(Math.abs)
    .sort((x, y) => x - y);
  if (!magnitudes.length) return floor;
  return Math.max(floor, magnitudes[Math.floor(magnitudes.length * 0.95)]);
}

/** `robustRange` over one of the globe field's per-vertex measures. */
export function meshRange(field, values, count, floor) {
  const magnitudes = [];
  for (let n = 0; n < count; n++) {
    if (field.defined[n] && Number.isFinite(values[n])) magnitudes.push(Math.abs(values[n]));
  }
  if (!magnitudes.length) return floor;
  magnitudes.sort((x, y) => x - y);
  return Math.max(floor, magnitudes[Math.floor(magnitudes.length * 0.95)]);
}

// A pair that agrees exactly still measures a little above zero: the Jacobian is
// a central difference, and two equal-area maps come out about 2e-7 apart in
// log2. These are a few orders above that noise and a few below anything a
// reader could see — 1e-4 in log2 is a hundredth of a percent of area.
export const FLAT_FLOOR = { area: 1e-4, angle: 1e-3, strain: 1e-4 };

/** The largest difference anywhere, to tell "too small to see" from "identically
 *  zero" — two equal-area maps have no area difference at all, and no contrast
 *  setting can conjure one. */
export function spread(field, values, count) {
  let worst = 0;
  for (let n = 0; n < count; n++) {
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
export function robustStrain(field, count) {
  const values = [];
  for (let n = 0; n < count; n++) {
    if (field.defined[n]) values.push(Math.max(field.excessA[n], field.excessB[n]));
  }
  if (!values.length) return 0.05;
  values.sort((x, y) => x - y);
  return Math.max(0.02, values[Math.floor(values.length * 0.75)]);
}

/** The 90th percentile of one patch's own excess, so each window is legible alone. */
export function patchStrain(sheet, count) {
  const values = [];
  for (let n = 0; n < count; n++) if (sheet.defined[n]) values.push(sheet.excess[n]);
  if (!values.length) return 0.05;
  values.sort((x, y) => x - y);
  return Math.max(1e-3, values[Math.floor(values.length * 0.9)]);
}
