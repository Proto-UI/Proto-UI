// @vitest-environment node
import { readdir } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../../../cli/src/services/prototype-style-tokens';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
async function collect() {
  const root = 'packages/prototypes/shadcn/src/slider';
  const tokens = await collectProtoStyleTokensFromFiles(
    (await readdir(root)).filter((file) => file.endsWith('.ts')).map((file) => `${root}/${file}`)
  );
  return tokens.map((token) => {
    if (typeof token !== 'string') throw new TypeError('Collector emitted a non-string token');
    return token;
  });
}
it('collects the actual passive Slider paint and emits its dimensions and ring CSS', async () => {
  const tokens = await collect();
  for (const token of [
    'h-1',
    'w-1',
    'size-3',
    'size-7',
    'bg-white',
    'border-ring',
    'ring-ring/50',
    'ring-3',
    'forced-colors-focus-outline',
  ])
    expect(tokens).toContain(token);
  const css = renderProtoStyleTokenCss(tokens);
  expect(css).toContain(':where([data-pui-style~="h-1"]) {\n    height: 0.25rem;');
  expect(css).toContain(
    ':where([data-pui-style~="size-3"]) {\n    width: 0.75rem;\n    height: 0.75rem;'
  );
  expect(css).toContain(
    ':where([data-pui-style~="size-7"]) {\n    width: 1.75rem;\n    height: 1.75rem;'
  );
  expect(css).toContain('--pui-ring-width: 3px;');
  expect(css).toContain('@media (forced-colors: active)');
  expect(css).toContain('[data-pui-style~="forced-colors-focus-outline"]');
}, 60_000);
it('collects the placement and policy tokens of the Slider parts', async () => {
  const tokens = await collect();
  // The parts hand a State of their own to the skins, so the source names plain tokens. The
  // attribute forms that a Web host makes of them come from the runtime closure of the family.
  const expected = [
    'min-h-40',
    'h-full',
    'w-3',
    'bottom-[calc(var(--pui-display-percentage)*1%)]',
    'right-[calc(var(--pui-display-percentage)*1%)]',
    'opacity-50',
    'pointer-events-none',
  ];
  expect(expected.filter((token) => !tokens.includes(token))).toEqual([]);
  const css = renderProtoStyleTokenCss(tokens);
  for (const token of expected) expect(css).toContain(`[data-pui-style~="${token}"]`);
}, 60_000);
