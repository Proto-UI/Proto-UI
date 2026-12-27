import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

async function observe(declaration: string, token: string, later = '') {
  const directory = await mkdtemp(path.join(tmpdir(), 'lowered-selected-leaf-'));
  try {
    const file = path.join(directory, 'consumer.proto.ts');
    const source = `import { definePrototype, tw } from '@proto.ui/core';
declare const key: string;
declare const external: string;
declare function mutate(value: unknown): void;
export default definePrototype({ name: 'selected-leaf-consumer', rootSurface:{resolution:{kind:'host'},layout:{kind:'explicit',targets:{react:'block',vue3:'block',vue2:'block','web-components':'block',gpui:'box',flutter:'box'}}}, setup(def) {
  const flag = def.state.bool('internalFlag', false);
  def.expose.state('visible', flag);
  ${declaration}
  def.rule({ when: w => w.state(controls.ready).eq(true),
    intent: i => i.feedback.style.use(tw(${token})) });
  ${later}
} });`;
    await writeFile(file, source);
    return {
      tokens: await collectProtoStyleTokensFromFiles([file]),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe('own token leaves beside a State handle', () => {
  const flat = "const controls = { ready: flag, className: 'bg-red' };";
  const nested = "const controls = { ready: flag, palette: { className: 'bg-red' } };";

  it.each([
    ['literal element', flat, "controls['className']"],
    ['dot', flat, 'controls.className'],
    ['nested literal path', nested, "controls.palette['className']"],
  ])('keeps actual collector coverage for the %s', async (_label, declaration, token) => {
    const { tokens } = await observe(declaration, token);
    expect(tokens).toContain('data-[internal-flag]:bg-red');
  });
});
