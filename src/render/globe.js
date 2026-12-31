import { geoInterpolate } from 'd3-geo';
import { buildFrame, camera, locator, unitRadii } from '../math/globe.js';
import { patchCamera, patchLocator } from '../math/patch.js';
import { GRATICULE } from './geometry.js';
import { divergingStep, intensityStep, PALETTE, shadeStep } from './palette.js';

/**
 * Every ring of a GeoJSON object, as arrays of [lon, lat]. topojson's `feature`
 * hands back a FeatureCollection even for a single named object, which geoPath
 * absorbs silently and a hand-written walker does not.
 */
function* rings(input) {
  if (input.type === 'FeatureCollection') {
    for (const child of input.features) yield* rings(child);
    return;
  }
  if (input.type === 'GeometryCollection') {
    for (const child of input.geometries) yield* rings(child);
    return;
  }
  const geometry = input.type === 'Feature' ? input.geometry : input;
  if (!geometry) return;
  const { type, coordinates } = geometry;
  if (type === 'MultiPolygon') for (const polygon of coordinates) yield* polygon;
  else if (type === 'Polygon' || type === 'MultiLineString') yield* coordinates;
  else if (type === 'LineString') yield coordinates;
}

/** Draws a geometry onto the displaced surface, dropping what is over the horizon. */
function strokeOnSphere(ctx, geometry, locate, { color, width, alpha }) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const ring of rings(geometry)) {
    let drawing = false;
    for (const [lon, lat] of ring) {
      const point = locate(lon, lat);
      if (point.z <= 0) {
        drawing = false;
        continue;
      }
      if (drawing) ctx.lineTo(point.x, point.y);
      else {
        ctx.moveTo(point.x, point.y);
        drawing = true;
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** One globe: painter's-algorithm quads, then coastline and graticule on top. */
function drawGlobe(ctx, { mesh, radii, cam, land, quadColor, locate: given }) {
  const frame = buildFrame(mesh, radii, cam);
  const { sx, sy, order, shade: lambert, columns } = frame;
  const stride = columns + 1;

  for (let n = 0; n < order.length; n++) {
    const q = order[n];
    const i = q % columns;
    const p0 = ((q - i) / columns) * stride + i;
    const p3 = p0 + stride;
    // Fill only. The flat modes stroke each cell in its own colour to close the
    // seams between them, but that costs about four times what the fill does,
    // and here neighbouring quads already share their corner vertices exactly.
    ctx.fillStyle = shadeStep(quadColor(q, p0), lambert[q]);
    ctx.beginPath();
    ctx.moveTo(sx[p0], sy[p0]);
    ctx.lineTo(sx[p0 + 1], sy[p0 + 1]);
    ctx.lineTo(sx[p3 + 1], sy[p3 + 1]);
    ctx.lineTo(sx[p3], sy[p3]);
    ctx.fill();
  }

  const locate = given ?? locator(mesh, radii, cam);
  strokeOnSphere(ctx, GRATICULE, locate, { color: PALETTE.ink, width: 0.4, alpha: 0.14 });
  if (land) strokeOnSphere(ctx, land, locate, { color: PALETTE.ink, width: 0.75, alpha: 0.5 });
  return locate;
}

function caption(ctx, text, x, y, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = '600 13px "IBM Plex Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Great-circle stalks. Each runs from a graticule node to the place map B
 * actually shows at the point where map A shows that node, so the arc is the
 * reading error you make by taking one map for the other.
 */
function drawArcs(ctx, arcs, locate) {
  ctx.save();
  ctx.lineCap = 'round';
  for (const [fromLon, fromLat, toLon, toLat] of arcs) {
    const along = geoInterpolate([fromLon, fromLat], [toLon, toLat]);
    const points = [];
    for (let k = 0; k <= 8; k++) {
      const [lon, lat] = along(k / 8);
      const point = locate(lon, lat);
      if (point.z <= 0) {
        points.length = 0;
        break;
      }
      points.push(point);
    }
    if (points.length < 2) continue;

    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.stroke();

    ctx.globalAlpha = 0.95;
    for (const [point, color] of [
      [points[0], PALETTE.a],
      [points[points.length - 1], PALETTE.b],
    ]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 1.7, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * The whole globe at thumbnail size with the patch's window picked out on it,
 * so a close-up says where it was cut from. Drawn small and last, over the
 * corner of the panel.
 */
function drawWindow(ctx, { mesh, outline, at }, { x, y, radius }) {
  // Face-on to the window rather than following the drag: this is the locator,
  // and a locator that can turn its own subject out of sight is not one.
  const cam = camera({
    yaw: -at[0] * (Math.PI / 180),
    pitch: at[1] * (Math.PI / 180),
    scale: radius,
    cx: x,
    cy: y,
  });
  const radii = unitRadii(mesh);
  const locate = locator(mesh, radii, cam);

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
  ctx.fillStyle = PALETTE.sheetDeep;
  ctx.fill();
  ctx.restore();

  strokeOnSphere(ctx, GRATICULE, locate, { color: PALETTE.ink, width: 0.4, alpha: 0.2 });

  // The window is a ring on the globe, so half of it can be over the horizon.
  // Filling only the runs that face the camera keeps it from closing across the
  // back of the sphere.
  const ring = outline.map(([lon, lat]) => locate(lon, lat));
  ctx.save();
  ctx.beginPath();
  let drawing = false;
  for (const point of ring) {
    if (point.z <= 0) {
      drawing = false;
      continue;
    }
    if (drawing) ctx.lineTo(point.x, point.y);
    else {
      ctx.moveTo(point.x, point.y);
      drawing = true;
    }
  }
  ctx.closePath();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = PALETTE.a;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/** The comparison put back on the sphere. */
export function renderGlobe(ctx, state) {
  const { globe, land, width, height } = state;
  if (!globe) return;
  const { mesh, field, layer, yaw, pitch } = globe;
  const view = { yaw, pitch };
  const stride = mesh.columns + 1;

  if (layer === 'patch') {
    const size = Math.min(width / 2.5, height - 96);
    for (const [radii, colour, cx, name, sheet] of [
      [globe.radiiA, PALETTE.a, width * 0.27, globe.names.a, globe.sheetA],
      [globe.radiiB, PALETTE.b, width * 0.73, globe.names.b, globe.sheetB],
    ]) {
      const cam = patchCamera(mesh, radii, { size, cx, cy: height / 2 - 12, ...view });
      drawGlobe(ctx, {
        mesh,
        radii,
        cam,
        land,
        locate: patchLocator(mesh, radii, cam),
        quadColor: (q, p0) =>
          intensityStep(colour, (sheet.excess[p0] + sheet.excess[p0 + stride + 1]) / 2 / globe.strainScale),
      });
      caption(ctx, name, cx, height / 2 + size / 2 + 26, colour);
    }
    drawWindow(ctx, globe.window, { x: 74, y: height - 74, radius: 58 });
    return;
  }

  if (layer === 'wrinkle') {
    const scale = Math.min(width / 4.6, height / 2.5);
    for (const [radii, color, cx, name, excess] of [
      [globe.radiiA, PALETTE.a, width * 0.27, globe.names.a, field.excessA],
      [globe.radiiB, PALETTE.b, width * 0.73, globe.names.b, field.excessB],
    ]) {
      const cam = camera({ ...view, scale, cx, cy: height / 2 });
      drawGlobe(ctx, {
        mesh,
        radii,
        cam,
        land,
        quadColor: globe.strainScale
          ? (q, p0) =>
              intensityStep(color, (excess[p0] + excess[p0 + stride + 1]) / 2 / globe.strainScale)
          : () => color,
      });
      caption(ctx, name, cx, height / 2 + scale + 26, color);
    }
    return;
  }

  const scale = Math.min(width, height) * 0.4;
  const cam = camera({ ...view, scale, cx: width / 2, cy: height / 2 });

  if (layer === 'arcs') {
    const locate = drawGlobe(ctx, {
      mesh,
      radii: globe.radii,
      cam,
      land,
      quadColor: () => PALETTE.land,
    });
    drawArcs(ctx, globe.arcs, locate);
    return;
  }

  drawGlobe(ctx, {
    mesh,
    radii: globe.radii,
    cam,
    land,
    quadColor: (q, p0) => {
      const value = (globe.values[p0] + globe.values[p0 + stride + 1]) / 2;
      return divergingStep(value / globe.range);
    },
  });
}
