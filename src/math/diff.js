import { geoPath, geoProjection } from 'd3-geo';
import { lookup } from './catalog.js';
import { areaNormalization, distortion, interpolateRaw, scaleRaw } from './distortion.js';

const RADIANS = Math.PI / 180;

// Caches the wrapped projection, not just the scale factor: consumers memoize
// on the identity of `rawA` and `rawB`, and a fresh wrapper per call would
// silently invalidate every one of them on each redraw.
const normalizationCache = new Map();

function normalizedRaw(entry, maxLat) {
  const key = `${entry.id}@${maxLat}`;
  let scaled = normalizationCache.get(key);
  if (!scaled) {
    scaled = scaleRaw(entry.raw, areaNormalization(entry.raw, { maxLat }));
    normalizationCache.set(key, scaled);
  }
  return scaled;
}

/**
 * Resolves the pair of projections being compared into everything downstream
 * needs: area-normalized raws for the distortion math, and d3 projections fitted
 * to a shared box so that a displacement between them is a real difference in
 * shape rather than a difference in framing.
 */
export function buildPair({ idA, idB, width, height, rotate = 0, padding = 24 }) {
  const entryA = lookup(idA);
  const entryB = lookup(idB);
  const maxLat = Math.min(entryA.maxLat ?? 89, entryB.maxLat ?? 89);

  const rawA = normalizedRaw(entryA, maxLat);
  const rawB = normalizedRaw(entryB, maxLat);
  const domain = clippedSphere(maxLat);
  const extent = [
    [padding, padding],
    [width - padding, height - padding],
  ];

  const fit = (raw) =>
    geoProjection(raw).rotate([rotate, 0]).precision(0.2).fitExtent(extent, domain);

  const blend = (t) => geoProjection(interpolateRaw(rawA, rawB, t)).rotate([rotate, 0]).precision(0.2);

  /**
   * One camera for the whole blend, wide enough to hold every step of it.
   *
   * Refitting at each step is what made the morph look like two motions.
   * `fitExtent` takes the smaller of the two ratios that would fit the box, and
   * a blend from a tall map to a wide one crosses from one ratio to the other
   * partway through: the map grows up to that point and shrinks after it,
   * reversing direction in a single frame. Fitting the union of every step
   * instead leaves the camera still, so the only thing moving is the map.
   *
   * Lerping the two fitted framings is the other obvious answer and is wrong:
   * it is smooth but not contained, and Equirectangular into Collignon swells
   * 52px past the panel halfway through.
   */
  let framing = null;
  const envelope = () => {
    if (framing) return framing;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let k = 0; k <= 16; k++) {
      const bounds = geoPath(blend(k / 16).scale(1).translate([0, 0])).bounds(domain);
      x0 = Math.min(x0, bounds[0][0]);
      y0 = Math.min(y0, bounds[0][1]);
      x1 = Math.max(x1, bounds[1][0]);
      y1 = Math.max(y1, bounds[1][1]);
    }
    const scale = Math.min((width - 2 * padding) / (x1 - x0), (height - 2 * padding) / (y1 - y0));
    framing = {
      scale,
      translate: [width / 2 - ((x0 + x1) / 2) * scale, height / 2 - ((y0 + y1) / 2) * scale],
    };
    return framing;
  };

  return {
    entryA,
    entryB,
    rawA,
    rawB,
    maxLat,
    domain,
    projA: fit(rawA),
    projB: fit(rawB),
    morph: (t) => {
      const { scale, translate } = envelope();
      return blend(t).scale(scale).translate(translate);
    },
  };
}

/**
 * GeoJSON polygon covering the world down to +/- maxLat: the band between two
 * circles of latitude, as a ring around the top and a hole around the bottom.
 *
 * Written this way because the obvious single ring — east along the top, west
 * along the bottom, closed — has two edges lying on the 180th meridian, and
 * those are only invisible while the map is cut there. Turn the central
 * meridian and they become a line drawn down the middle of the map, with the
 * fill and the clip following it. Two circles of latitude have no such edge at
 * any rotation, and d3 supplies the cut edges itself wherever it splits the
 * band.
 */
export function clippedSphere(maxLat, step = 2) {
  const circle = (lat, east) => {
    const ring = [];
    for (let k = 0; k <= 360 / step; k++) ring.push([east ? -180 + k * step : 180 - k * step, lat]);
    return ring;
  };
  return { type: 'Polygon', coordinates: [circle(maxLat, true), circle(-maxLat, false)] };
}

/**
 * Samples both projections on a lon/lat lattice and records, per node, where the
 * point lands on each map and how each one deforms the ground around it.
 *
 * `cells` are quads in projection A's plane, so the heat maps read as "here is
 * where, on map A, the two disagree".
 */
export function sampleField(pair, { columns = 72, rows = 36 } = {}) {
  const { rawA, rawB, projA, projB, maxLat, entryA, entryB } = pair;
  const nodes = [];

  for (let j = 0; j <= rows; j++) {
    const lat = maxLat - (2 * maxLat * j) / rows;
    for (let i = 0; i <= columns; i++) {
      const lon = -180 + (360 * i) / columns;
      const lambda = lon * RADIANS;
      const phi = lat * RADIANS;

      const localA = distortion(rawA, lambda, phi);
      const localB = distortion(rawB, lambda, phi);
      const pointA = projA([lon, lat]);
      const pointB = projB([lon, lat]);

      nodes.push({
        lon,
        lat,
        localA,
        localB,
        ax: pointA?.[0],
        ay: pointA?.[1],
        bx: pointB?.[0],
        by: pointB?.[1],
        displacement:
          pointA && pointB ? Math.hypot(pointB[0] - pointA[0], pointB[1] - pointA[1]) : null,
        arealRatio: localA && localB ? Math.log2(localA.areal / localB.areal) : null,
        angularDelta: localA && localB ? localA.angular - localB.angular : null,
      });
    }
  }

  const cells = [];
  const at = (i, j) => nodes[j * (columns + 1) + i];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const corners = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      if (corners.some((node) => node.ax === undefined || !Number.isFinite(node.ax))) continue;
      const middle = [corners[0], corners[2]];
      cells.push({
        polygon: corners.map((node) => [node.ax, node.ay]),
        arealRatio: mean(middle.map((n) => n.arealRatio)),
        angularDelta: mean(middle.map((n) => n.angularDelta)),
        displacement: mean(middle.map((n) => n.displacement)),
      });
    }
  }

  return { nodes, cells, columns, rows, summary: summarize(nodes, entryA, entryB) };
}

function mean(values) {
  const usable = values.filter((value) => value !== null && Number.isFinite(value));
  if (!usable.length) return null;
  return usable.reduce((total, value) => total + value, 0) / usable.length;
}

/**
 * Area-weighted global scores. Areal error is the RMS of ln(area factor), so a
 * projection that doubles some regions and halves others scores the same either
 * way; angular error is the RMS of the maximum angular deformation.
 */
function summarize(nodes, entryA, entryB) {
  const side = (key) => {
    let weight = 0;
    let areal = 0;
    let angular = 0;
    for (const node of nodes) {
      const local = node[key];
      if (!local) continue;
      const w = Math.cos(node.lat * RADIANS);
      weight += w;
      areal += w * Math.log(local.areal) ** 2;
      angular += w * local.angular ** 2;
    }
    if (!weight) return { areal: NaN, angular: NaN };
    return { areal: Math.sqrt(areal / weight), angular: Math.sqrt(angular / weight) };
  };

  const displacements = nodes.map((node) => node.displacement).filter(Number.isFinite);
  displacements.sort((x, y) => x - y);

  return {
    a: { name: entryA.name, ...side('localA') },
    b: { name: entryB.name, ...side('localB') },
    displacement: {
      median: displacements[Math.floor(displacements.length / 2)] ?? NaN,
      p95: displacements[Math.floor(displacements.length * 0.95)] ?? NaN,
      max: displacements[displacements.length - 1] ?? NaN,
    },
  };
}

/**
 * Where map B actually shows the ground that map A puts at each graticule node.
 * Reading one map as though it were the other lands you at the far end of the
 * arc.
 */
export function readingErrors(pair, step = 15) {
  const arcs = [];
  if (!pair.projB.invert) return arcs;
  for (let lat = pair.maxLat - step; lat > -pair.maxLat; lat -= step) {
    for (let lon = -180; lon < 180; lon += step) {
      const plane = pair.projA([lon, lat]);
      if (!plane || !Number.isFinite(plane[0])) continue;
      const back = pair.projB.invert(plane);
      if (!back || !Number.isFinite(back[0]) || Math.abs(back[1]) > pair.maxLat) continue;
      arcs.push([lon, lat, back[0], back[1]]);
    }
  }
  return arcs;
}
