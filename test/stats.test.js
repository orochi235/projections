import assert from 'node:assert/strict';
import test from 'node:test';

import { patchStrain, percentile, robustRange, robustStrain } from '../src/math/stats.js';

test('a percentile reads only what was measured, and leaves its input alone', () => {
  const values = [30, null, 4, NaN, 100, undefined, Infinity, 20];
  assert.equal(percentile(values, 0), 4);
  assert.equal(percentile(values, 0.5), 30);
  assert.equal(percentile(values, 1), 100);
  assert.deepEqual(values.slice(0, 3), [30, null, 4]);
  assert.ok(Number.isNaN(percentile([null, NaN], 0.5)));
});

test('a scale never closes to nothing', () => {
  assert.equal(robustRange([null, NaN], 0.25), 0.25);
  assert.equal(robustRange([1e-9, -1e-9], 0.25), 0.25);
  assert.equal(robustRange([-3, 1, 2], 0.25), 3);

  const nowhere = new Uint8Array(3);
  const excess = Float64Array.of(1, 2, 3);
  assert.equal(patchStrain({ excess, defined: nowhere }), 0.05);
  assert.equal(robustStrain({ excessA: excess, excessB: excess, defined: nowhere }), 0.05);
  // A vertex outside the compared domain has no say.
  assert.equal(patchStrain({ excess, defined: Uint8Array.of(1, 1, 0) }), 2);
});
