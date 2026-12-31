import { readingErrors } from './diff.js';
import { unitRadii } from './globe.js';
import { peakAmplitude, reliefRadii, wrinkleRadii } from './relief.js';
import { FLAT_FLOOR, meshRange, patchStrain, spread } from './stats.js';

const RADIANS = Math.PI / 180;

/** What the globe's layer has to draw and the legend has to say about it. */
export function globeViewFor(settings, { pair, mesh, measured, patch, strainCap, areaRange, angleRange }) {
  const { globeLayer, wavelength, exaggeration, rotate, tilt } = settings;
  const shared = {
    mesh,
    field: measured,
    layer: globeLayer,
    yaw: rotate * RADIANS,
    pitch: tilt,
    names: { a: pair.entryA.name, b: pair.entryB.name },
  };

  if (globeLayer === 'patch') {
    if (!patch) return null;
    const [a, b] = patch.sheets;
    return {
      ...shared,
      mesh: patch.mesh,
      site: patch.site,
      sheetA: a.sheet,
      sheetB: b.sheet,
      radiiA: a.radii,
      radiiB: b.radii,
      // Each patch is capped on its own spread: a window at the pole and one
      // on the equator share no useful scale.
      strainScale: Math.max(patchStrain(a.sheet), patchStrain(b.sheet)) / settings.contrast,
      window: { mesh, outline: patch.outline, at: patch.site.at },
    };
  }

  if (globeLayer === 'wrinkle') {
    return {
      ...shared,
      strainScale: settings.shadeStrain ? strainCap / settings.contrast : 0,
      radiiA: wrinkleRadii(mesh, measured, 'a', wavelength),
      radiiB: wrinkleRadii(mesh, measured, 'b', wavelength),
      peak: {
        a: peakAmplitude(mesh, measured, 'a', wavelength),
        b: peakAmplitude(mesh, measured, 'b', wavelength),
      },
    };
  }
  if (globeLayer === 'arcs') {
    return { ...shared, radii: unitRadii(mesh), arcs: readingErrors(pair) };
  }

  const source = settings.reliefSource;
  const values =
    source === 'angle'
      ? measured.angularDelta
      : source === 'strain'
        ? measured.strainDelta
        : measured.arealRatio;
  const range =
    source === 'angle'
      ? angleRange
      : source === 'strain'
        ? meshRange(measured, measured.strainDelta, 0.05) / settings.contrast
        : areaRange;
  return {
    ...shared,
    source,
    values,
    range,
    flat: spread(measured, values) < FLAT_FLOOR[source],
    radii: reliefRadii(mesh, values, { range, amplitude: exaggeration }),
  };
}
