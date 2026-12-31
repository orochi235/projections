import { geoInterpolate } from 'd3-geo';
import { buildFrame, camera, locator, quadCorners, unitRadii } from '../math/globe.js';
import { patchCamera } from '../math/patch.js';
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

/**
 * One globe: painter's-algorithm quads, then coastline and graticule on top.
 * `quadColor` is asked by a quad's north-west and south-east vertices.
 */
function drawGlobe(ctx, { mesh, radii, cam, land, quadColor }) {
  const frame = buildFrame(mesh, radii, cam);
  const { sx, sy, order, shade: lambert } = frame;

  for (let n = 0; n < order.length; n++) {
    const q = order[n];
    const [p0, p1, p2, p3] = quadCorners(frame, q);
    // Fill only. The flat modes stroke each cell in its own colour to close the
    // seams between them, but that costs about four times what the fill does,
    // and here neighbouring quads already share their corner vertices exactly.
    ctx.fillStyle = shadeStep(quadColor(p0, p2), lambert[q]);
    ctx.beginPath();
    ctx.moveTo(sx[p0], sy[p0]);
    ctx.lineTo(sx[p1], sy[p1]);
    ctx.lineTo(sx[p2], sy[p2]);
    ctx.lineTo(sx[p3], sy[p3]);
    ctx.fill();
  }

  const locate = locator(mesh, radii, cam);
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

/** One window on the globe, a sheet to a side, with where it was cut from. */
function renderPatch(ctx, { globe, land, width, height }) {
  const { mesh, yaw, pitch } = globe;
  const size = Math.min(width / 2.5, height - 96);
  for (const [radii, colour, cx, name, sheet] of [
    [globe.radiiA, PALETTE.a, width * 0.27, globe.names.a, globe.sheetA],
    [globe.radiiB, PALETTE.b, width * 0.73, globe.names.b, globe.sheetB],
  ]) {
    const cam = patchCamera(mesh, radii, { size, cx, cy: height / 2 - 12, yaw, pitch });
    drawGlobe(ctx, {
      mesh,
      radii,
      cam,
      land,
      quadColor: (nw, se) =>
        intensityStep(colour, (sheet.excess[nw] + sheet.excess[se]) / 2 / globe.strainScale),
    });
    caption(ctx, name, cx, height / 2 + size / 2 + 26, colour);
  }
  drawWindow(ctx, globe.window, { x: 74, y: height - 74, radius: 58 });
}

/** Each map's sheet on a globe of its own. */
function renderWrinkle(ctx, { globe, land, width, height }) {
  const { mesh, field, yaw, pitch } = globe;
  const scale = Math.min(width / 4.6, height / 2.5);
  for (const [radii, color, cx, name, excess] of [
    [globe.radiiA, PALETTE.a, width * 0.27, globe.names.a, field.excessA],
    [globe.radiiB, PALETTE.b, width * 0.73, globe.names.b, field.excessB],
  ]) {
    const cam = camera({ yaw, pitch, scale, cx, cy: height / 2 });
    drawGlobe(ctx, {
      mesh,
      radii,
      cam,
      land,
      quadColor: globe.strainScale
        ? (nw, se) => intensityStep(color, (excess[nw] + excess[se]) / 2 / globe.strainScale)
        : () => color,
    });
    caption(ctx, name, cx, height / 2 + scale + 26, color);
  }
}

/** One globe filling the panel, for the layers that draw the pair as one. */
function drawCentered(ctx, { globe, land, width, height }, quadColor) {
  const { mesh, radii, yaw, pitch } = globe;
  const scale = Math.min(width, height) * 0.4;
  const cam = camera({ yaw, pitch, scale, cx: width / 2, cy: height / 2 });
  return drawGlobe(ctx, { mesh, radii, cam, land, quadColor });
}

function renderArcs(ctx, state) {
  const locate = drawCentered(ctx, state, () => PALETTE.land);
  drawArcs(ctx, state.globe.arcs, locate);
}

function renderRelief(ctx, state) {
  const { values, range } = state.globe;
  drawCentered(ctx, state, (nw, se) => divergingStep((values[nw] + values[se]) / 2 / range));
}

// Order here is the order of the chips, as with MODES.
export const GLOBE_LAYERS = {
  relief: {
    label: 'Relief',
    hint: 'One measure of the pair as height. Bulges where the first map is the worse of the two.',
    render: renderRelief,
  },
  wrinkle: {
    label: 'Wrinkle',
    hint: 'Each sheet laid back on the globe. Where it is too big to fit, it ruffles.',
    render: renderWrinkle,
  },
  patch: {
    label: 'Patch',
    hint: 'One window on the globe, meshed fine enough to see the individual folds. The inset says where it was cut from.',
    render: renderPatch,
  },
  arcs: {
    label: 'Reading error',
    hint: 'Where the second map really shows the ground the first one puts at each node.',
    render: renderArcs,
  },
};

/** The comparison put back on the sphere. */
export function renderGlobe(ctx, state) {
  if (!state.globe) return;
  GLOBE_LAYERS[state.globe.layer].render(ctx, state);
}
