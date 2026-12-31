import { geoPath } from 'd3-geo';
import { drawCells } from './cells.js';
import { drawBase, strokeGeometry, withinDomain } from './geometry.js';
import { PALETTE } from './palette.js';
import { studCells, studLattice, studRadius, studShore } from './studs.js';
import { drawIndicatrices } from './tissot.js';

/** One projection bent into the other. Motion makes small differences obvious. */
export function renderMorph(ctx, state) {
  const { pair, land, morphT, morphBare, studCount, morphCells, morphDots, morphTiles, morphTissot, morphAnchor, morphShore } = state;
  const projection = pair.morph(morphT);
  if (morphBare) {
    strokeGeometry(ctx, projection, pair.domain, { color: PALETTE.hairline, width: 1, alpha: 0.5 });
  } else {
    drawBase(ctx, projection, land, pair.domain, { landAlpha: 0.75 });
    if (land) strokeGeometry(ctx, projection, land, { color: PALETTE.ink, width: 0.8, alpha: 0.5 });
  }

  if (morphCells) {
    const cells = withinDomain(studCells(studCount), pair.maxLat);
    // Clipped to the map's own boundary. Holding the cells to +/-maxLat bounds
    // their coordinates, but the polar ones then have their clamped corners
    // rejoined along great circles, which bow well outside the frame.
    ctx.save();
    ctx.beginPath();
    geoPath(projection, ctx)(pair.domain);
    ctx.clip();
    drawCells(ctx, projection, cells, {
      maxLat: pair.maxLat,
      shrink: morphTiles,
      // A tile cannot centre on a dot that is not being drawn: the offset is
      // real but invisible, so it reads as the poles quietly misaligning.
      anchor: morphAnchor && morphDots,
      shore: morphShore ? studShore(land, studCount) : null,
      studCount,
    });
    ctx.restore();
  }

  if (morphTissot) drawIndicatrices(ctx, projection, studCount, pair.maxLat);

  if (!morphDots) return;

  ctx.save();
  ctx.fillStyle = PALETTE.ink;
  ctx.globalAlpha = 0.55;
  const radius = studRadius(studCount);
  for (const [lon, lat] of studLattice(studCount)) {
    if (Math.abs(lat) > pair.maxLat) continue;
    const at = projection([lon, lat]);
    if (!at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue;
    ctx.beginPath();
    ctx.arc(at[0], at[1], radius, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}
