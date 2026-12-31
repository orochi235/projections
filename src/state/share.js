/**
 * The whole view as a URL hash, short enough to paste into a sentence.
 *
 * Two things keep it short. Only settings that differ from the defaults are
 * written, so the common link carries three or four of them. And each one is a
 * pair of bytes — a code and a quantized value — rather than text, because
 * base64 costs a third on top of whatever it is given and a readable token
 * would arrive longer than an opaque one.
 *
 * Every quantization here is at or below the step of the control that sets it,
 * so a decoded view is the view that was linked, not a near miss. Pure: no DOM.
 */

// The lists below are append-only: an entry's place is its byte in links people
// already have. A test holds each one to what the app offers.
const MODES = ['outlines', 'displacement', 'area', 'angle', 'morph', 'globe'];
// Slot 2 held the cloth layer. Its name is gone but its place is not: the
// index is the byte, so removing it would renumber patch and arcs and break
// every link already shared. Old cloth links now open on relief.
const LAYERS = ['relief', 'wrinkle', 'relief', 'patch', 'arcs'];
const SOURCES = ['area', 'angle', 'strain'];
// A projection's or a site's byte is its place here, not in CATALOG or
// PATCH_SITES, which are ordered for the picker. A new id is appended here.
const PROJECTIONS = [
  'equirectangular', 'mercator', 'transverseMercator', 'miller', 'gallPeters',
  'lambertCylindrical', 'behrmann', 'robinson', 'naturalEarth1', 'equalEarth',
  'mollweide', 'sinusoidal', 'eckert4', 'eckert6', 'boggs', 'bromley', 'wagner6',
  'times', 'collignon', 'winkel3', 'aitoff', 'hammer', 'vanDerGrinten', 'polyconic',
  'azimuthalEqualArea', 'azimuthalEquidistant',
];
const SITES = ['isocol', 'standard', 'crushed', 'handover'];

const clampByte = (value) => Math.max(0, Math.min(255, Math.round(value)));

/** A setting stored as one byte: a scale to store it on and the way back. */
const scaled = (factor, offset = 0) => ({
  put: (value) => clampByte(value * factor + offset),
  get: (byte) => (byte - offset) / factor,
});

/**
 * A setting stored as its position in a fixed list. An id with no place in it
 * has no link, and writing one anyway would open some other view.
 */
const chosen = (list) => ({
  put: (value) => {
    const byte = list.indexOf(value);
    if (byte < 0) throw new Error(`share: "${value}" has no link code; append it to its list`);
    return byte;
  },
  get: (byte) => list[byte] ?? list[0],
  has: (byte) => byte < list.length,
});

// The order fixes each field's code, so entries are appended, never reordered:
// a link is only readable by a build that agrees with the one that wrote it.
const FIELDS = [
  ['idA', chosen(PROJECTIONS)],
  ['idB', chosen(PROJECTIONS)],
  ['mode', chosen(MODES)],
  ['globeLayer', chosen(LAYERS)],
  ['reliefSource', chosen(SOURCES)],
  ['patchSite', chosen(SITES)],
  ['rotate', scaled(1 / 5, 36)],
  ['morphT', scaled(200)],
  ['contrast', { put: (v) => clampByte(Math.log2(v) * 4), get: (b) => 2 ** (b / 4) }],
  ['tilt', scaled(100, 100)],
  ['exaggeration', scaled(200)],
  ['foldScale', scaled(100)], // reserved: the cloth layer's, kept so the codes after it do not move
  ['wavelength', scaled(200)],
  ['patchFolds', scaled(10)],
  ['studCount', scaled(1 / 200)],
  ['columns', scaled(1 / 12)],
  ['globeColumns', scaled(1 / 90)],
];

// The switches ride together in one byte rather than costing two each. Bit
// order is what each one means, so entries are appended, never reordered.
const FLAGS = [
  'shadeStrain',
  'morphBare',
  'morphDots',
  'morphCells',
  'morphTiles',
  'morphTissot',
  'morphAnchor',
  'morphPlay',
  'morphShore',
];

// Past eight switches they no longer fit one byte, so they are written in
// groups of eight, each with its own code. A group costs nothing until one of
// its switches is off its default.
//
// The groups own codes 17 to 31 whatever FIELDS holds: 17 is where they sat
// when it held 17 fields, and links already shared carry it. A field appended
// past those 17 is written from 32 up.
const FLAG_BASE = 17;
const FLAG_CODES = 15;
const FLAG_GROUPS = Math.ceil(FLAGS.length / 8);
if (FLAG_GROUPS > FLAG_CODES) throw new Error('share: more switch groups than reserved codes');

const fieldCode = (index) => (index < FLAG_BASE ? index : index + FLAG_CODES);
const fieldAt = (code) =>
  FIELDS[code < FLAG_BASE ? code : code >= FLAG_BASE + FLAG_CODES ? code - FLAG_CODES : -1];

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** The view as a hash token, or '' when nothing has moved off the defaults. */
export function encodeState(settings, defaults) {
  const bytes = [];
  FIELDS.forEach(([key, codec], index) => {
    if (settings[key] === undefined || settings[key] === defaults[key]) return;
    // A running blend has no one position, so the frame it happened to be on
    // when the link was copied is noise. The link says it is running; where it
    // picks up from is not something to pin.
    if (key === 'morphT' && settings.morphPlay) return;
    bytes.push(fieldCode(index), codec.put(settings[key]));
  });

  for (let group = 0; group < FLAG_GROUPS; group++) {
    const keys = FLAGS.slice(group * 8, group * 8 + 8);
    if (!keys.some((key) => Boolean(settings[key]) !== Boolean(defaults[key]))) continue;
    let mask = 0;
    keys.forEach((key, bit) => {
      if (settings[key]) mask |= 1 << bit;
    });
    bytes.push(FLAG_BASE + group, mask);
  }
  return bytes.length ? toBase64Url(bytes) : '';
}

/**
 * A hash token back into the settings it names. Returns only what the token
 * carried, for the caller to lay over its defaults; anything unreadable is left
 * out rather than thrown, because a mangled link should open the app rather
 * than break it. `unread` says how much that was, `'some'` or `'all'` of the
 * token, or null when every byte of it was understood.
 */
export function readLink(token) {
  if (!token) return { settings: {}, unread: null };
  let bytes;
  try {
    bytes = fromBase64Url(token);
  } catch {
    return { settings: {}, unread: 'all' };
  }
  const settings = {};
  let lost = bytes.length % 2;
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = bytes[i];
    const value = bytes[i + 1];
    if (code >= FLAG_BASE && code < FLAG_BASE + FLAG_GROUPS) {
      const group = code - FLAG_BASE;
      const keys = FLAGS.slice(group * 8, group * 8 + 8);
      keys.forEach((key, bit) => {
        settings[key] = Boolean(value & (1 << bit));
      });
      if (value >> keys.length) lost++;
      continue;
    }
    const field = fieldAt(code);
    if (field) settings[field[0]] = field[1].get(value);
    if (!field || field[1].has?.(value) === false) lost++;
  }
  const read = Object.keys(settings).length > 0;
  return { settings, unread: lost === 0 && read ? null : read ? 'some' : 'all' };
}

/** What a hash token carried, whatever of it could not be read. */
export const decodeState = (token) => readLink(token).settings;
