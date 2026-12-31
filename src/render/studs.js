/** The stud lattice, and what each stud stands for: its area, its ground, and its territory. */

import { geoEquirectangular, geoPath } from 'd3-geo';
import { geoVoronoi } from 'd3-geo-voronoi';

// Earth's surface, for saying how much of it one stud stands for. Ocean
// included: these are areas of sphere, not of land.
const EARTH_KM2 = 510_072_000;
const EARTH_MI2 = 196_940_000;

const studCache = new Map();

/**
 * Studs, spread evenly by area over the globe rather than by longitude and
 * latitude. Equal surface per dot is the whole point: wherever a map inflates
 * the world the dots thin out and wherever it shrinks it they crowd together,
 * and the morph is that crowding rearranging itself. A lattice would give the
 * same count and add its own moiré; the golden angle spaces them without one.
 */
export function studLattice(count) {
  let points = studCache.get(count);
  if (points) return points;

  const golden = Math.PI * (3 - Math.sqrt(5));
  points = [];
  for (let i = 0; i < count; i++) {
    const lat = Math.asin(1 - (2 * (i + 0.5)) / count) * (180 / Math.PI);
    const lon = (((i * golden * (180 / Math.PI)) % 360) + 540) % 360 - 180;
    points.push([lon, lat]);
  }
  studCache.set(count, points);
  return points;
}

/**
 * The surface one stud stands for. Derived from the count rather than written
 * down beside it, so the legend cannot go stale when the count moves. The
 * lattice divides the whole sphere evenly, so this holds for every stud
 * including the ones a clipped map never draws.
 */
export function studArea(count) {
  return { km2: EARTH_KM2 / count, mi2: EARTH_MI2 / count };
}

/** Dot size tracks the surface behind it, so total ink stays put as count moves. */
export function studRadius(count) {
  return Math.max(0.7, Math.min(3.5, 1.5 * Math.sqrt(1400 / count)));
}

// Land as a bitmap in plate carree, so a stud can be asked whether it is on
// land in constant time. geoContains answers the same question exactly and
// takes 730ms over 1400 studs, which is a visible stall on a slider drag; a
// raster this size is finer than the 110m coastline it is drawn from.
const MASK_WIDTH = 2048;
const MASK_HEIGHT = 1024;
// By the land itself: it is held to the compared domain, so a pair with a
// different limit brings different ground near the poles.
const maskCache = new WeakMap();

function maskOf(land) {
  let mask = maskCache.get(land);
  if (mask) return mask;
  const canvas =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(MASK_WIDTH, MASK_HEIGHT)
      : Object.assign(document.createElement('canvas'), { width: MASK_WIDTH, height: MASK_HEIGHT });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const plate = geoEquirectangular()
    .translate([MASK_WIDTH / 2, MASK_HEIGHT / 2])
    .scale(MASK_WIDTH / (2 * Math.PI));
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  geoPath(plate, ctx)(land);
  ctx.fill();
  const { data } = ctx.getImageData(0, 0, MASK_WIDTH, MASK_HEIGHT);
  mask = new Uint8Array(MASK_WIDTH * MASK_HEIGHT);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4] > 127 ? 1 : 0;
  maskCache.set(land, mask);
  return mask;
}

const shoreCache = new WeakMap();

/** Which studs stand on land. Fixed for a coastline and a count, so it is asked for once. */
export function studShore(land, count) {
  let byCount = shoreCache.get(land);
  if (!byCount) {
    byCount = new Map();
    shoreCache.set(land, byCount);
  }
  let shore = byCount.get(count);
  if (shore) return shore;
  const mask = maskOf(land);
  shore = new Uint8Array(count);
  studLattice(count).forEach(([lon, lat], index) => {
    const x = Math.min(MASK_WIDTH - 1, Math.max(0, Math.floor(((lon + 180) / 360) * MASK_WIDTH)));
    const y = Math.min(MASK_HEIGHT - 1, Math.max(0, Math.floor(((90 - lat) / 180) * MASK_HEIGHT)));
    shore[index] = mask[y * MASK_WIDTH + x];
  });
  byCount.set(count, shore);
  return shore;
}

const cellCache = new Map();

/**
 * Each stud's territory: the Voronoi cells of the lattice, on the sphere.
 *
 * Built on the sphere and then projected, not computed from the projected
 * points. The lattice never moves, so this is paid once per count rather than
 * per frame — and a planar Voronoi of the projected studs would bridge across
 * the antimeridian and leave the cells at the edge unbounded.
 *
 * They come out very close to equal: sampling the sphere against the 1400-stud
 * lattice puts the spread in cell area at 0.6% overall and inside 1% everywhere
 * below 60 degrees, with the drift in the handful of cells capping each pole,
 * where the spiral has no neighbours to interleave with. So a cell that does
 * not look like its neighbours is the map talking, not the lattice.
 */
export function studCells(count) {
  let cells = cellCache.get(count);
  if (cells) return cells;
  cells = geoVoronoi(studLattice(count)).polygons();
  cellCache.set(count, cells);
  return cells;
}
