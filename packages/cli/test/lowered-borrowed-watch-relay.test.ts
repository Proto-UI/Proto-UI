import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const facts = `import { defineAsHook } from '@proto.ui/core';
  export const asFacts = defineAsHook({name:'relay-facts',setup(def){
    const disabled = def.state.bool('disabled',false);
    def.expose.state('disabled',disabled);
  }});`;
const watch = `if(disabled && 'watch' in disabled) disabled.watch((_run,event)=>{
  if(event.type === 'next' && event.next) clear();
});`;
const helper = `export function paint(def,disabled) {
  const hovered = def.state.bool('privateHover',false);
  const clear = () => hovered.set(false,'clear');
  def.event.on('pointer.enter',()=>{if(!disabled?.get())hovered.set(true,'enter');});
  def.event.on('pointer.leave',clear);
  def.lifecycle.onUnmounted(clear);
  ${watch}
  return hovered;
}`;
const entry = (
  prefix = '',
  suffix = '',
  argument = 'facts.stateHandles.disabled',
  positiveStandalone = false
) => `
  import { definePrototype, tw } from '@proto.ui/core';
  import { asFacts } from './facts';
  import { paint } from './paint';
  export default definePrototype({${positiveStandalone ? "rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block' } } }," : ''}name:'borrowed-relay',setup(def){
    const facts = asFacts();
    ${prefix}
    const hovered = paint(def,${argument});
    def.rule({when:w=>w.state(hovered).eq(true),intent:i=>i.feedback.style.use(tw('bg-primary'))});
    ${suffix}
  }});`;

describe('source borrowed State with a closed zero-argument callback relay', () => {
  let directory = '';
  beforeEach(async () => {
    directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-borrowed-relay-')));
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  const scan = async (changes: Record<string, string> = {}) => {
    const files = [];
    for (const [name, text] of Object.entries({
      'facts.ts': facts,
      'paint.ts': helper,
      'entry.proto.ts': entry(),
      ...changes,
    })) {
      const file = path.join(directory, name);
      await writeFile(file, text);
      files.push(file);
    }
    return { files };
  };
  it('retains the actual Rule and raw token while keeping the returned handle private', async () => {
    const { files } = await scan({ 'entry.proto.ts': entry('', '', undefined, true) });
    expect(await collectProtoStyleTokensFromFiles(files)).toEqual(['bg-primary']);
  });
  it.each([
    ['direct method write', 'facts.stateHandles.disabled.watch = foreign;'],
    ['aliased method write', 'const alias = facts.stateHandles.disabled; alias.watch = foreign;'],
    ['Object.assign method write', 'Object.assign(facts.stateHandles.disabled,{watch:foreign});'],
    ['source receiver escapes', 'opaque(facts.stateHandles.disabled);'],
    [
      'repeated capture mutation',
      'const again=asFacts(); again.stateHandles.disabled.watch=foreign;',
    ],
  ])(
    'proves private relay identity only after %s, without certifying the borrowed method',
    async (_name, prefix) => {
      const { files } = await scan({
        'entry.proto.ts': entry(prefix),
      });
      expect(await collectProtoStyleTokensFromFiles(files)).toEqual(['bg-primary']);
    }
  );
});
