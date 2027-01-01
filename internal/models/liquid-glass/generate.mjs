/**
 * Prints `optics.json` for every executor.
 *
 *   node internal/models/liquid-glass/generate.mjs            # write
 *   node internal/models/liquid-glass/generate.mjs --check    # verify it is current
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import { camel, declarations, printDart, printRust, printTypeScript } from './declarations.ts';
import { optics, ranges } from './optics.mjs';
import { printShaders } from './shaders.ts';

// Only hosts make scheduling decisions. Keep performance policy out of fragment shaders.
const { glsl, wgsl } = printShaders(declarations(optics));
const model = declarations({
  ...optics,
  constants: { ...optics.constants, ...optics.performance },
});

/** `gain * luma + chroma * (channel - luma) + lift` as the 20 values of an SVG colour matrix. */
function matrix(gain, chroma, lift) {
  const weights = [0.2126, 0.7152, 0.0722];
  const rows = weights.map((_, row) => [
    ...weights.map((weight, column) => gain * weight + chroma * ((row === column) - weight)),
    0,
    lift,
  ]);
  return [...rows, [0, 0, 0, 1, 0]].flat().map((value) => Number(value.toFixed(5)));
}
const read = (name) => optics.constants[name][0];
const filter = {
  clear: {
    blur: read('blur-clear'),
    local: matrix(read('clear-gain'), read('clear-gain'), read('clear-lift')),
  },
};
for (const scheme of ['light', 'dark'])
  for (const size of ['a', 'b'])
    filter[camel(`${scheme}-large-${size}`)] = {
      side: read(`large-side-${size}`),
      local: matrix(
        read(`large-luma-${scheme}-${size}`),
        read(`large-chroma-${scheme}-${size}`),
        read(`large-lift-${scheme}-${size}`)
      ),
      wide: matrix(
        read(`large-wide-luma-${scheme}-${size}`),
        read(`large-wide-chroma-${scheme}-${size}`),
        0
      ),
      bend: read(`large-bend-${scheme}-${size}`),
    };

const rounded = Object.fromEntries(
  Object.entries(ranges()).map(([name, range]) => [
    camel(name),
    Object.fromEntries(
      Object.entries(range).map(([part, [low, high]]) => [
        part,
        [Math.floor(low * 1000) / 1000, Math.ceil(high * 1000) / 1000],
      ])
    ),
  ])
);
// The fixed centre-colour estimator samples a separable Gaussian in eighths of sigma.
const web = declarations({
  ...optics,
  constants: { ...optics.constants, ...optics.performance },
  tables: {
    ...optics.tables,
    'centre-weights': {
      what: 'One axis of the centre-colour Gaussian, from zero to three sigma.',
      values: Array.from({ length: 25 }, (_, i) => Math.exp(-(i * i) / 128)),
    },
  },
});
const source = printTypeScript(web, rounded, filter, glsl);
const format = {
  ...(await prettier.resolveConfig(fileURLToPath(import.meta.url))),
  parser: 'typescript',
};
const typescript = await prettier.format(source.optics, format);

const outputs = {
  'generated/optics.glsl': glsl,
  'generated/optics.wgsl': wgsl,
  'generated/optics.ts': typescript,
  // Published packages come without this directory, so they carry their own copies.
  '../../../packages/compiler/support/gpui/src/optics.rs': printRust(model),
  '../../../packages/compiler/support/flutter/proto_optics.dart': printDart(model),
  '../../../packages/compiler/support/flutter/proto_optics.glsl': glsl,
  '../../../packages/adapters/base/src/material/liquid-glass-optics.generated.ts': typescript,
  '../../../packages/adapters/base/src/material/liquid-glass-shader.generated.ts':
    await prettier.format(source.shader, format),
};
let stale = false;
for (const [name, text] of Object.entries(outputs)) {
  const file = new URL(name, import.meta.url);
  if (!process.argv.includes('--check')) writeFileSync(file, text);
  else {
    let current = '';
    try {
      current = readFileSync(file, 'utf8');
    } catch {}
    if (current !== text) {
      stale = true;
      console.error(
        `stale: ${fileURLToPath(file)}; run node internal/models/liquid-glass/generate.mjs`
      );
    }
  }
}
if (stale) process.exit(1);
