import { axisDerivative } from '../math/distortion.js';
import { percentile } from '../math/stats.js';
import { PALETTE } from './palette.js';
import { studLattice } from './studs.js';

const RADIANS = Math.PI / 180;

// Wide enough that the difference is real against f64, narrow enough that the
// projection has not curved appreciably across it.
const DERIVATIVE_STEP = 0.02;

/**
 * The Tissot indicatrix at a point: what a small circle on the globe becomes.
 *
 * The projection is differenced in screen space rather than read off `raw`,
 * because a blended morph has no entry in the catalog to ask and because the
 * ellipse has to be drawn at an angle on the canvas, which a bearing on the
 * globe is not. Columns of the Jacobian are pixels per unit of ground east and
 * north; its singular values are the semi-axes and the left rotation is the
 * angle to draw them at.
 */
export function indicatrix(projection, lon, lat) {
  const cosLat = Math.cos(lat * RADIANS);
  if (cosLat < 1e-4) return null;
  const east0 = projection([lon - DERIVATIVE_STEP, lat]);
  const east1 = projection([lon + DERIVATIVE_STEP, lat]);
  const north0 = projection([lon, lat - DERIVATIVE_STEP]);
  const north1 = projection([lon, lat + DERIVATIVE_STEP]);
  const centre = projection([lon, lat]);
  if (!east0 || !east1 || !north0 || !north1 || !centre) return null;

  // Null where the map tears, as at the antipode of an azimuthal map: there is
  // no ellipse there, and differencing across the tear draws an enormous one.
  const east = axisDerivative(centre, east0, east1, DERIVATIVE_STEP * RADIANS * cosLat);
  const north = axisDerivative(centre, north0, north1, DERIVATIVE_STEP * RADIANS);
  if (!east || !north) return null;
  const [a, c] = east;
  const [b, d] = north;

  const e = (a + d) / 2;
  const f = (a - d) / 2;
  const g = (c + b) / 2;
  const h = (c - b) / 2;
  const q = Math.hypot(e, h);
  const r = Math.hypot(f, g);
  return {
    x: centre[0],
    y: centre[1],
    major: q + r,
    minor: Math.abs(q - r),
    angle: (Math.atan2(h, e) + Math.atan2(g, f)) / 2,
  };
}

// A Tissot field is read one ellipse at a time, so it wants far fewer marks
// than the studs give it.
const INDICATRICES = 120;

/**
 * Tissot indicatrices on a stride through the stud lattice, so they stay spread
 * by area and follow the same slider as everything else.
 *
 * Sized against the median mark rather than a fixed ground radius: the whole
 * field is one scale factor, so the ellipses stay comparable to each other,
 * and no projection can push them off the map or shrink them to nothing.
 */
export function drawIndicatrices(ctx, projection, studCount, maxLat) {
  const stride = Math.max(1, Math.round(studCount / INDICATRICES));
  const marks = [];
  const sizes = [];
  for (let i = 0; i < studCount; i += stride) {
    const [lon, lat] = studLattice(studCount)[i];
    if (Math.abs(lat) > maxLat) continue;
    const mark = indicatrix(projection, lon, lat);
    if (!mark || !(mark.major > 0)) continue;
    marks.push(mark);
    sizes.push(Math.sqrt(mark.major * mark.minor));
  }
  if (!marks.length) return;

  const scale = 9 / percentile(sizes, 0.5);

  ctx.save();
  ctx.strokeStyle = PALETTE.a;
  ctx.fillStyle = PALETTE.a;
  ctx.lineWidth = 0.8;
  for (const { x, y, major, minor, angle } of marks) {
    ctx.beginPath();
    ctx.ellipse(x, y, major * scale, minor * scale, angle, 0, 2 * Math.PI);
    ctx.globalAlpha = 0.18;
    ctx.fill();
    ctx.globalAlpha = 0.75;
    ctx.stroke();
  }
  ctx.restore();
}
