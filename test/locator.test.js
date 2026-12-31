import assert from 'node:assert/strict';
import test from 'node:test';

import { camera, latticeMesh, locator, sphereMesh } from '../src/math/globe.js';

const cam = camera({ yaw: 0.4, pitch: 0.2, scale: 100, cx: 50, cy: 60 });
const window = latticeMesh({ west: 20, north: 60, width: 30, height: 20 }, 12, 8);
const bumpy = (mesh) => Float64Array.from({ length: mesh.count }, (_, n) => 1 + 0.1 * Math.sin(n));

test('a location on a mesh vertex lands on that vertex, whatever the mesh covers', () => {
  for (const mesh of [sphereMesh(36, 18), window]) {
    const radii = bumpy(mesh);
    const locate = locator(mesh, radii, cam);
    const out = [0, 0, 0];
    for (let n = 0; n < mesh.count; n++) {
      cam.view(mesh.ux[n] * radii[n], mesh.uy[n] * radii[n], mesh.uz[n] * radii[n], out);
      const at = locate(mesh.lon[n], mesh.lat[n]);
      assert.ok(Math.abs(at.x - cam.screenX(out[0])) < 1e-9, `x of vertex ${n}`);
      assert.ok(Math.abs(at.y - cam.screenY(out[1])) < 1e-9, `y of vertex ${n}`);
    }
  }
});

test('a window puts what lies outside it behind the horizon', () => {
  const locate = locator(window, bumpy(window), cam);
  assert.ok(locate(35, 50).z > 0);
  for (const [lon, lat] of [[19, 50], [51, 50], [35, 61], [35, 39]]) {
    assert.ok(locate(lon, lat).z < 0, `${lon},${lat}`);
  }
});
