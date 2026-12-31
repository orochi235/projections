import test from 'node:test';
import assert from 'node:assert/strict';

import { CATALOG } from '../src/math/catalog.js';
import { RELIEF_SOURCES } from '../src/math/globeView.js';
import { PATCH_SITES } from '../src/math/patch.js';
import { GLOBE_LAYERS } from '../src/render/globe.js';
import { MODES } from '../src/render/modes.js';
import { DEFAULTS } from '../src/state/defaults.js';
import { decodeState, encodeState, readLink } from '../src/state/share.js';

test('the defaults need no hash at all', () => {
  assert.equal(encodeState(DEFAULTS, DEFAULTS), '');
  assert.deepEqual(decodeState(''), {});
});

test('every setting survives the round trip', () => {
  const moved = {
    ...DEFAULTS,
    idA: 'sinusoidal',
    idB: 'winkel3',
    mode: 'morph',
    globeLayer: 'patch',
    reliefSource: 'strain',
    patchSite: 'crushed',
    rotate: -75,
    morphT: 0.35,
    // The slider moves in quarter-stops, and that is the grid stored.
    contrast: 2 ** 1.25,
    tilt: -0.44,
    exaggeration: 0.4,
    wavelength: 0.31,
    patchFolds: 6.5,
    studCount: 2600,
    columns: 108,
    globeColumns: 450,
    shadeStrain: false,
    morphBare: false,
    morphDots: false,
    morphCells: true,
    morphTiles: true,
    morphAnchor: false,
    morphTissot: true,
    morphShore: false,
  };
  const back = { ...DEFAULTS, ...decodeState(encodeState(moved, DEFAULTS)) };
  for (const key of Object.keys(moved)) {
    if (typeof moved[key] === 'number') {
      assert.ok(
        Math.abs(back[key] - moved[key]) < Math.max(1e-9, Math.abs(moved[key]) * 0.01),
        `${key} came back ${back[key]} instead of ${moved[key]}`,
      );
    } else {
      assert.equal(back[key], moved[key], `${key} came back ${back[key]}`);
    }
  }
});

test('every projection in the catalog can be named in a link', () => {
  for (const entry of CATALOG) {
    // Read the way the app reads it: what the token carried, over the defaults.
    // A projection that is already the default writes nothing, which is the
    // compression working rather than the id being lost.
    const token = encodeState({ ...DEFAULTS, idA: entry.id }, DEFAULTS);
    const back = { ...DEFAULTS, ...decodeState(token) };
    assert.equal(back.idA, entry.id, `${entry.id} did not survive`);
  }
});

test('a link stays short enough to paste', () => {
  const token = encodeState({ ...DEFAULTS, mode: 'morph', morphCells: true, idB: 'sinusoidal' }, DEFAULTS);
  assert.ok(token.length <= 12, `${token.length} characters: ${token}`);
});

test('a playing blend links as playing, not as one frame of itself', () => {
  const playing = { ...DEFAULTS, mode: 'morph', morphPlay: true, morphT: 0.37 };
  const back = { ...DEFAULTS, ...decodeState(encodeState(playing, DEFAULTS)) };
  assert.equal(back.morphPlay, true);
  assert.equal(back.morphT, DEFAULTS.morphT, 'the frame it was on came along');

  // Paused, the position is the whole point of the link.
  const paused = { ...playing, morphPlay: false };
  assert.ok(Math.abs({ ...DEFAULTS, ...decodeState(encodeState(paused, DEFAULTS)) }.morphT - 0.37) < 0.01);
});

test('a link to the layer that was removed still opens', () => {
  // Byte 3 is the globe layer and slot 2 was the cloth. Anyone who shared one
  // gets relief rather than a blank globe.
  const token = encodeState({ ...DEFAULTS, globeLayer: 'arcs' }, DEFAULTS);
  assert.equal(decodeState(token).globeLayer, 'arcs', 'the layers after it moved');
  assert.equal(decodeState('AwI').globeLayer, 'relief');
});

test('a mangled hash opens the app rather than breaking it', () => {
  for (const junk of ['!!!!', 'z', '////', 'AAAAAAAAAAAAAAAAAAAA']) {
    assert.doesNotThrow(() => decodeState(junk), `threw on ${junk}`);
  }
});

test('a link says how much of it could not be read', () => {
  const token = (...bytes) => Buffer.from(bytes).toString('base64url');
  const full = encodeState({ ...DEFAULTS, mode: 'morph', shadeStrain: false }, DEFAULTS);
  assert.equal(readLink('').unread, null);
  assert.equal(readLink(full).unread, null);
  // The layer that was removed kept its place, so its links are read whole.
  assert.equal(readLink('AwI').unread, null);

  for (const junk of ['!!!!', 'z', 'AA', token(200, 1)]) {
    assert.deepEqual(readLink(junk), { settings: {}, unread: 'all' }, junk);
  }
  // Mode 4 is morph. Beside it: a code, a mode, and a switch from some later build, and half a pair.
  assert.deepEqual(readLink(token(2, 4, 200, 1)), { settings: { mode: 'morph' }, unread: 'some' });
  assert.equal(readLink(token(2, 99)).unread, 'some');
  assert.equal(readLink(token(18, 0b11)).unread, 'some');
  assert.equal(readLink(token(2, 4, 7)).unread, 'some');
});

test('switch groups keep the codes links were written with', () => {
  // [17, 70]: group 0 with shadeStrain off and the rest at their defaults, as
  // every build since the switches were grouped has written it.
  assert.equal(encodeState({ ...DEFAULTS, shadeStrain: false }, DEFAULTS), 'EUY');
  assert.equal(decodeState('EUY').shadeStrain, false);
  assert.equal(decodeState('EUY').morphAnchor, true);
});

test('everything the app offers has a link code of its own', () => {
  const offered = {
    idA: CATALOG.map(({ id }) => id),
    idB: CATALOG.map(({ id }) => id),
    mode: Object.keys(MODES),
    globeLayer: Object.keys(GLOBE_LAYERS),
    reliefSource: Object.keys(RELIEF_SOURCES),
    patchSite: PATCH_SITES.map(({ id }) => id),
  };
  for (const [key, ids] of Object.entries(offered)) {
    for (const id of ids) {
      const back = { ...DEFAULTS, ...decodeState(encodeState({ ...DEFAULTS, [key]: id }, DEFAULTS)) };
      assert.equal(back[key], id, `${key}: ${id}`);
    }
  }
});

test('an id with no link code throws rather than linking to something else', () => {
  for (const key of ['idA', 'idB', 'mode', 'globeLayer', 'reliefSource', 'patchSite']) {
    assert.throws(() => encodeState({ ...DEFAULTS, [key]: 'unheard-of' }, DEFAULTS), /unheard-of/, key);
  }
});

test('the codes in links already shared mean what they did', () => {
  const read = (code, byte) => Object.values(decodeState(Buffer.from([code, byte]).toString('base64url')))[0];
  const all = (code, count) => Array.from({ length: count }, (_, byte) => read(code, byte));
  assert.deepEqual(all(2, 6), ['outlines', 'displacement', 'area', 'angle', 'morph', 'globe']);
  assert.deepEqual(all(3, 5), ['relief', 'wrinkle', 'relief', 'patch', 'arcs']);
  assert.deepEqual(all(4, 3), ['area', 'angle', 'strain']);
  assert.deepEqual(all(5, 4), ['isocol', 'standard', 'crushed', 'handover']);
  // Mollweide was written as byte 10 before the codes left CATALOG's order.
  assert.equal(read(0, 10), 'mollweide');

  // Written by an earlier build, with every setting moved.
  assert.deepEqual(readLink('AAsBEwIEAwMEAgUCBhUHRggICTgKUAw-DUEODQ8JEAUROBIA'), {
    unread: null,
    settings: {
      idA: 'sinusoidal',
      idB: 'winkel3',
      mode: 'morph',
      globeLayer: 'patch',
      reliefSource: 'strain',
      patchSite: 'crushed',
      rotate: -75,
      morphT: 0.35,
      contrast: 4,
      tilt: -0.44,
      exaggeration: 0.4,
      wavelength: 0.31,
      patchFolds: 6.5,
      studCount: 2600,
      columns: 108,
      globeColumns: 450,
      shadeStrain: false,
      morphBare: false,
      morphDots: false,
      morphCells: true,
      morphTiles: true,
      morphTissot: true,
      morphAnchor: false,
      morphPlay: false,
      morphShore: false,
    },
  });
});
