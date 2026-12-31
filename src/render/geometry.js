/** GeoJSON drawn through a map projection, and held to the domain being compared. */

import { geoGraticule10, geoPath } from 'd3-geo';
import { PALETTE } from './palette.js';

export const GRATICULE = geoGraticule10();

export function strokeGeometry(ctx, projection, geometry, { color, width = 1, alpha = 1 }) {
  const path = geoPath(projection, ctx);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  path(geometry);
  ctx.stroke();
  ctx.restore();
}

export function fillGeometry(ctx, projection, geometry, { color, alpha = 1 }) {
  const path = geoPath(projection, ctx);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  path(geometry);
  ctx.fill();
  ctx.restore();
}

// Keyed by the geometry as well as the latitude: land and the Voronoi cells
// both come through here, and one cache slot per limit would hand back the
// wrong shape.
const clampCache = new WeakMap();

/**
 * Land held inside the compared domain.
 *
 * The domain stops at +/-maxLat and the projection is fitted to it, but the
 * coastline is drawn straight through and Antarctica runs to the pole — which
 * Mercator sends to infinity, so it spills past the frame in a shape that
 * changes wildly as the central meridian moves and the antimeridian cut falls
 * somewhere else through the ring. Clamping the latitudes lays the part below
 * the domain along its edge, which is where a map clipped at 84 degrees puts it
 * anyway. It is not a true polygon clip, and does not need to be: no coastline
 * crosses that parallel and comes back.
 */
export function withinDomain(land, maxLat) {
  let byLimit = clampCache.get(land);
  if (!byLimit) {
    byLimit = new Map();
    clampCache.set(land, byLimit);
  }
  let held = byLimit.get(maxLat);
  if (held) return held;

  const hold = (position) => [position[0], Math.max(-maxLat, Math.min(maxLat, position[1]))];
  const walk = (input) => {
    if (Array.isArray(input)) return input.length && Array.isArray(input[0]) ? input.map(walk) : hold(input);
    if (input.type === 'FeatureCollection') return { ...input, features: input.features.map(walk) };
    if (input.type === 'Feature') return { ...input, geometry: walk(input.geometry) };
    if (input.type === 'GeometryCollection') return { ...input, geometries: input.geometries.map(walk) };
    return { ...input, coordinates: walk(input.coordinates) };
  };

  held = walk(land);
  byLimit.set(maxLat, held);
  return held;
}

/** Faint land and graticule, used as the substrate under the quantitative modes. */
export function drawBase(ctx, projection, land, domain, { landAlpha = 0.5 } = {}) {
  if (land) fillGeometry(ctx, projection, land, { color: PALETTE.land, alpha: landAlpha });
  strokeGeometry(ctx, projection, GRATICULE, { color: PALETTE.hairline, width: 0.5, alpha: 0.7 });
  strokeGeometry(ctx, projection, domain, { color: PALETTE.inkSoft, width: 1, alpha: 0.55 });
}
