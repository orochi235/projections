import { PALETTE } from './palette.js';

/**
 * One cell's ring in screen coordinates, laid out around its own site.
 *
 * A cell straddling the antimeridian projects to two pieces at opposite edges
 * of the map, and joining its vertices in order draws a band across the whole
 * width. Rather than drop those cells — which leaves a column of studs with no
 * tile down each edge — the far vertices are carried back across by one width
 * of map, so the tile stays whole and runs off the edge instead. The width to
 * carry them by is the map's own at that latitude, since a pseudocylindrical
 * map narrows toward the poles and one figure would not do.
 */
function projectRing(projection, ring, site) {
  const anchor = projection(site);
  if (!anchor || !Number.isFinite(anchor[0])) return null;

  // Where the map is cut is a question about the central meridian, not about
  // the 180th: turning it moves the seam to some other longitude, and both the
  // test below and the width below that have to follow it there.
  const spin = projection.rotate ? projection.rotate()[0] : 0;
  const wrap = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
  const onMap = (lon) => wrap(lon + spin);
  const edge = wrap(180 - spin);

  // Whether the seam runs through this cell is a question about longitudes, so
  // it is answered before any projecting: only the few cells that say yes pay
  // for the widths below.
  const carried = ring.some(([lon]) => Math.abs(onMap(lon) - onMap(site[0])) > 180);

  // How far one lap of the world is, at each vertex's own latitude — measured
  // either side of the seam, which is the one place the two edges of the map
  // sit at the same longitude. A pseudocylindrical map narrows toward the
  // poles, so one figure taken at the cell's centre carries its top and bottom
  // by the wrong amount and the copy at the far edge lands askew over its
  // neighbours.
  const lap = (lat) => {
    const west = projection([edge - 1e-6, lat]);
    const east = projection([edge + 1e-6, lat]);
    return west && east ? Math.abs(east[0] - west[0]) : 0;
  };

  const points = [];
  const periods = [];
  for (const [lon, lat] of ring) {
    const at = projection([lon, lat]);
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) return null;
    const period = carried ? lap(lat) : 0;
    let x = at[0];
    // Carried in one step rather than a lap at a time. Stepping is a loop over
    // a number this code does not choose, and a width that comes out at zero
    // makes it an endless one.
    if (period > 0) x -= period * Math.round((x - anchor[0]) / period);
    points.push([x, at[1]]);
    periods.push(period);
  }
  // The site's own lap, not the first vertex's: the tile is laid out around the
  // site, so a copy whose anchor moves by a different width than its outline
  // lands askew over its neighbours.
  return { points, carried, periods, sitePeriod: carried ? lap(site[1]) : 0 };
}

/** Shoelace area and centroid of a screen-space ring. */
function ringMoments(points) {
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const cross = points[j][0] * points[i][1] - points[i][0] * points[j][1];
    twiceArea += cross;
    cx += (points[j][0] + points[i][0]) * cross;
    cy += (points[j][1] + points[i][1]) * cross;
  }
  const area = twiceArea / 2;
  if (Math.abs(area) < 1e-9) return null;
  return { area: Math.abs(area), cx: cx / (6 * area), cy: cy / (6 * area) };
}

/**
 * Every cell scaled about its own centre until they all hold the same amount of
 * the map, so what is left to read is the gap between them.
 *
 * Normalized to the smallest cell rather than to the average: anything larger
 * would have to grow, and a tile that grows overlaps its neighbours and stops
 * being a tile. So the tightest place on the map is drawn gapless and every
 * other place is drawn with the room the projection gave it that it did not
 * need. The tile keeps whatever shape the cell had, so its elongation is the
 * angular distortion at the same time.
 */
export function drawCells(ctx, projection, cells, { maxLat, shrink: shrinking, anchor, shore, studCount }) {
  const rings = [];
  cells.features.forEach((feature, index) => {
    // The cells capping the poles are held to the domain edge, which leaves
    // them as slivers of almost no area — and one of those setting the floor
    // shrinks every tile on the map to a speck.
    if (Math.abs(feature.properties.site[1]) > maxLat) return;
    const laid = projectRing(projection, feature.geometry.coordinates[0], feature.properties.site);
    if (!laid) return;
    const { points, carried, periods, sitePeriod } = laid;
    const moments = ringMoments(points);
    if (!moments) return;
    // A projection does not send a cell's centroid to its generating point, and
    // the gap between them is how hard it is bending that patch. Hanging a tile
    // on the stud puts the dot dead centre and makes the correspondence plain;
    // leaving it on the centroid keeps that gap on show.
    //
    // Only ever a tile, though. A cell at full size belongs where it is: moving
    // it onto its stud slides it off its neighbours and the mosaic stops
    // tiling, worst at the poles where the two are furthest apart.
    const site = anchor && shrinking ? projection(feature.properties.site) : null;
    const tile = {
      points,
      land: shore ? shore[index] : 0,
      area: moments.area,
      cx: moments.cx,
      cy: moments.cy,
      ax: site && Number.isFinite(site[0]) ? site[0] : moments.cx,
      ay: site && Number.isFinite(site[1]) ? site[1] : moments.cy,
    };
    rings.push(tile);

    // A cell the seam runs through belongs at both edges of the map, because
    // the world wraps and those two pieces are the same cell. Drawing it once
    // and letting it hang off one edge would leave a hole at the other. The
    // copies that land outside are dropped by the clip.
    if (carried) {
      for (const direction of [1, -1]) {
        const shifted = tile.points.map(([x, y], index) => [x + direction * periods[index], y]);
        const moments = ringMoments(shifted);
        if (!moments) continue;
        rings.push({
          ...tile,
          points: shifted,
          cx: moments.cx,
          cy: moments.cy,
          ax: tile.ax + direction * sitePeriod,
          ay: tile.ay,
        });
      }
    }
  });
  if (!rings.length) return;

  // A low percentile rather than the outright minimum, for the same reason: the
  // floor should be the tightest part of the map, not its worst single cell.
  const sorted = rings.map((ring) => ring.area).sort((a, b) => a - b);
  const tightest = sorted[Math.floor(sorted.length * 0.05)];

  // Each cell wears the ground it stands on, so the mosaic is a map: the
  // coastline is the boundary between the two fills rather than a line drawn
  // over them, at whatever resolution the stud count buys.
  ctx.save();
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 0.6;
  for (const { points, land, area, cx, cy, ax, ay } of rings) {
    const shrink = shrinking ? Math.min(1, Math.sqrt(tightest / area)) : 1;
    ctx.fillStyle = shore ? (land ? PALETTE.land : PALETTE.water) : PALETTE.ink;
    ctx.beginPath();
    points.forEach(([x, y], index) => {
      const px = ax + (x - cx) * shrink;
      const py = ay + (y - cy) * shrink;
      if (index) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.closePath();
    ctx.globalAlpha = shore ? 0.85 : 0.12;
    ctx.fill();
    ctx.globalAlpha = shore ? 0.35 : 0.45;
    ctx.stroke();
  }
  ctx.restore();
}
