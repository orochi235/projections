import { renderDisplacement, renderOutlines, renderScalar } from './flat.js';
import { withinDomain } from './geometry.js';
import { renderGlobe } from './globe.js';
import { renderMorph } from './morph.js';

function clear(ctx, width, height) {
  ctx.clearRect(0, 0, width, height);
}

// Order here is the order of the chips. It is deliberately not the order in
// share.js, which fixes the byte a mode is stored as and so can never move.
export const MODES = {
  morph: {
    label: 'Morph',
    hint: 'Bend the first map into the second.',
    render: renderMorph,
  },
  globe: {
    label: 'Globe',
    hint: 'The same comparison, put back on the sphere.',
    render: renderGlobe,
  },
  outlines: {
    label: 'Outlines',
    hint: 'Both maps drawn on top of each other.',
    render: renderOutlines,
  },
  displacement: {
    label: 'Displacement',
    hint: 'How far each point of the graticule travels between the two.',
    render: renderDisplacement,
  },
  area: {
    label: 'Area',
    hint: 'Which map inflates the ground more, as a ratio.',
    render: (ctx, state) =>
      renderScalar(ctx, state, { value: (cell) => cell.arealRatio, range: state.areaRange }),
  },
  angle: {
    label: 'Angle',
    hint: 'Which map bends local shapes more, in degrees.',
    render: (ctx, state) =>
      renderScalar(ctx, state, { value: (cell) => cell.angularDelta, range: state.angleRange }),
  },
};

export function draw(ctx, width, height, state) {
  clear(ctx, width, height);
  const mode = MODES[state.mode] ?? MODES.outlines;
  const land = state.land && state.pair ? withinDomain(state.land, state.pair.maxLat) : state.land;
  mode.render(ctx, { ...state, land, width, height });
}
