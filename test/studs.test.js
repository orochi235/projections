import assert from 'node:assert/strict';
import test from 'node:test';

import { studLattice, studShore } from '../src/render/studs.js';

/** Fills everything south of the northernmost point it was given, which is all a polar cap needs. */
class CapCanvas {
  constructor(width, height) {
    let top = height;
    const at = (x, y) => (top = Math.min(top, y));
    this.context = {
      beginPath() {},
      closePath() {},
      fill() {},
      moveTo: at,
      lineTo: at,
      getImageData: () => ({
        data: Uint8Array.from({ length: width * height * 4 }, (_, i) => (i >= top * width * 4 ? 255 : 0)),
      }),
    };
  }
  getContext() {
    return this.context;
  }
}

const capFrom = (lat) => {
  const ring = Array.from({ length: 37 }, (_, i) => [i * 10 - 180, lat]);
  return { type: 'Polygon', coordinates: [ring] };
};

test('studs stand on the land they are asked about, not the first land seen', () => {
  globalThis.OffscreenCanvas = CapCanvas;
  try {
    const studs = studLattice(400);
    for (const lat of [-60, -30, -60]) {
      const shore = studShore(capFrom(lat), 400);
      studs.forEach(([lon, at], n) => {
        if (Math.abs(at - lat) > 1) assert.equal(shore[n], at < lat ? 1 : 0, `${lon},${at} against ${lat}`);
      });
    }
  } finally {
    delete globalThis.OffscreenCanvas;
  }
});
