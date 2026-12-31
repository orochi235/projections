import { readingErrors } from './diff.js';
import { unitRadii } from './globe.js';
import { peakAmplitude, reliefRadii, wrinkleRadii } from './relief.js';
import { meshRange, patchStrain, spread } from './stats.js';

const RADIANS = Math.PI / 180;

// The measures the relief can stand on, in the order of the chips.
//
// `floor` is where a difference stops counting as one. A pair that agrees
// exactly still measures a little above zero: the Jacobian is a central
// difference, and two equal-area maps come out about 2e-7 apart in log2. These
// are a few orders above that noise and a few below anything a reader could see
// — 1e-4 in log2 is a hundredth of a percent of area.
export const RELIEF_SOURCES = {
  area: {
    label: 'Area',
    hint: 'the ground each map inflates',
    height: 'Height is the same ratio the flat Area map colours.',
    flat: 'Both of these are equal-area maps, so they put the same surface area in the same amount of ink everywhere and their ratio is exactly 1.',
    floor: 1e-4,
    values: (measured) => measured.arealRatio,
    range: (_, { areaRange }) => areaRange,
  },
  angle: {
    label: 'Angle',
    hint: 'how much each map bends local shapes',
    height: 'Height is the difference in how far each map bends local shapes.',
    flat: 'Both of these are conformal maps, so neither bends local shapes at all.',
    floor: 1e-3,
    values: (measured) => measured.angularDelta,
    range: (_, { angleRange }) => angleRange,
  },
  strain: {
    label: 'Wrinkling',
    hint: 'how far each sheet has to stretch — the two wrinkle globes subtracted',
    height: 'Height is the two wrinkle globes subtracted: how much further one sheet has to stretch to lie on the sphere than the other.',
    flat: 'These two sheets stretch by exactly the same amount everywhere.',
    floor: 1e-4,
    values: (measured) => measured.strainDelta,
    range: ({ contrast }, { measured }) => meshRange(measured, measured.strainDelta, 0.05) / contrast,
  },
};

const LAYER_VIEWS = {
  relief: (settings, parts) => {
    const { mesh, measured } = parts;
    const source = RELIEF_SOURCES[settings.reliefSource];
    const values = source.values(measured);
    const range = source.range(settings, parts);
    return {
      source: settings.reliefSource,
      values,
      range,
      flat: spread(measured, values) < source.floor,
      radii: reliefRadii(mesh, values, { range, amplitude: settings.exaggeration }),
    };
  },

  wrinkle: ({ wavelength, shadeStrain, contrast }, { mesh, measured, strainCap }) => ({
    strainScale: shadeStrain ? strainCap / contrast : 0,
    radiiA: wrinkleRadii(mesh, measured, 'a', wavelength),
    radiiB: wrinkleRadii(mesh, measured, 'b', wavelength),
    peak: {
      a: peakAmplitude(mesh, measured, 'a', wavelength),
      b: peakAmplitude(mesh, measured, 'b', wavelength),
    },
  }),

  patch: ({ contrast }, { mesh, patch }) => {
    const [a, b] = patch.sheets;
    return {
      mesh: patch.mesh,
      site: patch.site,
      sheetA: a.sheet,
      sheetB: b.sheet,
      radiiA: a.radii,
      radiiB: b.radii,
      // Each patch is capped on its own spread: a window at the pole and one
      // on the equator share no useful scale.
      strainScale: Math.max(patchStrain(a.sheet), patchStrain(b.sheet)) / contrast,
      window: { mesh, outline: patch.outline, at: patch.site.at },
    };
  },

  arcs: (_, { mesh, pair }) => ({ radii: unitRadii(mesh), arcs: readingErrors(pair) }),
};

/** What the globe's layer has to draw and the legend has to say about it. */
export function globeViewFor(settings, parts) {
  const { pair, mesh, measured } = parts;
  return {
    mesh,
    field: measured,
    layer: settings.globeLayer,
    yaw: settings.rotate * RADIANS,
    pitch: settings.tilt,
    names: { a: pair.entryA.name, b: pair.entryB.name },
    ...LAYER_VIEWS[settings.globeLayer](settings, parts),
  };
}
