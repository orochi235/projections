import assert from 'node:assert/strict';
import test from 'node:test';

import { buildPair, sampleField } from '../src/math/diff.js';
import { sphereMesh } from '../src/math/globe.js';
import { globeViewFor, RELIEF_SOURCES } from '../src/math/globeView.js';
import { buildPatch, patchOutline, siteFor } from '../src/math/patch.js';
import { globeField } from '../src/math/relief.js';
import { GLOBE_LAYERS } from '../src/render/globe.js';
import { draw, MODES } from '../src/render/modes.js';
import { DEFAULTS } from '../src/state/defaults.js';

/** Stands in for a 2D context, and refuses the non-finite coordinates a real one drops in silence. */
function countingContext(label) {
  const seen = { marks: 0, depth: 0 };
  const ctx = new Proxy(
    {},
    {
      get: (_, call) => (...args) => {
        for (const arg of args) {
          if (typeof arg === 'number') assert.ok(Number.isFinite(arg), `${label}: ${call}(${args})`);
        }
        if (call === 'fill' || call === 'stroke') seen.marks++;
        if (call === 'save') seen.depth++;
        if (call === 'restore') seen.depth--;
      },
      set: () => true,
    },
  );
  return { ctx, seen };
}

// Clear of the poles: a ring around one is closed through it, where Mercator is infinite.
const land = { type: 'Polygon', coordinates: [[[-20, 80], [60, 80], [60, -89.5], [-20, -89.5], [-20, 80]]] };

function render(settings, label) {
  const size = { width: 900, height: 520 };
  const pair = buildPair({ ...settings, ...size });
  const field = sampleField(pair, { columns: 24, rows: 12 });
  const ranges = { areaRange: 1, angleRange: 30 };
  let globe = null;
  if (settings.mode === 'globe') {
    const mesh = sphereMesh(36, 18);
    const measured = globeField(mesh, pair.rawA, pair.rawB, pair.maxLat);
    const site = siteFor(settings.patchSite);
    const built = buildPatch(site, [pair.rawA, pair.rawB], settings.patchFolds, pair.maxLat);
    const patch = { site, outline: patchOutline(built.mesh), ...built };
    globe = globeViewFor(settings, { pair, mesh, measured, patch, strainCap: 1, ...ranges });
  }
  const { ctx, seen } = countingContext(label);
  draw(ctx, size.width, size.height, { ...settings, ...ranges, pair, field, land, globe });
  assert.ok(seen.marks > 0, `${label} drew nothing`);
  assert.equal(seen.depth, 0, `${label} left the context saved`);
}

// A cylinder that runs to infinity, and a disc with a tear at its rim.
const PAIRS = [
  { idA: 'mercator', idB: 'equalEarth' },
  { idA: 'azimuthalEqualArea', idB: 'collignon', rotate: 180 },
];

test('every mode draws, at finite places', () => {
  const morph = { morphBare: false, morphCells: true, morphTiles: true, morphShore: false, morphTissot: true };
  for (const pair of PAIRS) {
    for (const mode of Object.keys(MODES)) render({ ...DEFAULTS, ...morph, ...pair, mode }, `${mode} on ${pair.idA}`);
  }
});

test('every layer of the globe draws, at finite places', () => {
  for (const pair of PAIRS) {
    for (const globeLayer of Object.keys(GLOBE_LAYERS)) {
      render({ ...DEFAULTS, ...pair, globeLayer }, `${globeLayer} on ${pair.idA}`);
    }
    for (const reliefSource of Object.keys(RELIEF_SOURCES)) {
      render({ ...DEFAULTS, ...pair, reliefSource }, `relief from ${reliefSource} on ${pair.idA}`);
    }
  }
});
