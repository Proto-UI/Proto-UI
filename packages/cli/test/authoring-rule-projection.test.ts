import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asInputRoot } from '@proto.ui/prototypes-base/input/root/proto';
import { renderProtoShadowSplitStyleArtifact } from '../src/services/proto-style-css';
import { AdaptToWebComponent, setElementProps } from '../../adapters/web-component/src';
import { collectProtoStyleTokensFromFiles } from '../src/services/prototype-style-tokens';
import { readRootStyleEntries } from '@proto.ui/core/internal';
import { compileRule } from '../../modules/rule/src/compile';
import { evaluateRulesToPlan } from '../../modules/rule/src/eval';
import { FeedbackStyleRecorder } from '../../core/src/spec/feedback/recorder';
import { lowerRootStyleTokens } from '@proto.ui/core/internal';

const rootSurface = {
  resolution: { kind: 'host' as const },
  layout: { kind: 'explicit' as const, targets: { 'web-components': 'block' as const } },
};
afterEach(() => document.body.replaceChildren());

it('keeps the full gate authoritative as all positive selectors become true and guards change', async () => {
  const proto = definePrototype({
    rootSurface,
    name: 'authored-positive-projection-gates',
    setup(def) {
      const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
      const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
      const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
      def.expose.state('pressed', pressed);
      def.expose.state('disabled', disabled);
      def.expose.state('hovered', hovered);
      def.expose.action(
        'setFacts',
        def.action<[boolean, boolean, boolean], void>('setFacts', (run, p, d, h) => {
          run.set(pressed, p);
          run.set(disabled, d);
          run.set(hovered, h);
        })
      );
      def.rule({
        when: (read) => read.get(pressed) && !read.get(disabled),
        style: tw('shadow-sm w-full'),
      });
      def.rule({
        when: (read) => read.get(pressed) && !read.get(disabled) && read.get(hovered),
        style: tw('bg-red-500'),
      });
      const opaque = (read: { get(handle: typeof pressed): boolean }) => read.get(pressed);
      def.rule({ when: (read) => opaque(read), style: tw('rounded-xl') });
      def.rule({
        when: (read) => read.get(disabled) || read.get(pressed),
        style: tw('opacity-50'),
      });
      return () => null;
    },
  });
  const C = AdaptToWebComponent(proto);
  const host = new C();
  document.body.append(host);
  await Promise.resolve();
  const tokens = () => (host.getAttribute('data-pui-style') ?? '').split(' ');
  const change = async (p: boolean, d: boolean, h: boolean) => {
    const setFacts = host.getExposes().setFacts;
    if (typeof setFacts !== 'function') throw new Error('Missing setFacts action');
    setFacts(p, d, h);
    await Promise.resolve();
  };
  expect(tokens()).toContain('data-[pressed]:shadow-sm');
  expect(tokens()).toContain('data-[pressed]:w-full');
  await change(true, true, true);
  expect(host.hasAttribute('data-pressed')).toBe(true);
  expect(host.hasAttribute('data-disabled')).toBe(true);
  expect(tokens()).not.toContain('data-[pressed]:shadow-sm');
  expect(tokens()).not.toContain('data-[hovered]:data-[pressed]:bg-red-500');
  expect(tokens()).toContain('opacity-50');
  expect(tokens()).toContain('rounded-xl');
  expect(tokens()).not.toContain('data-[pressed]:rounded-xl');
  expect(tokens().some((t) => t.endsWith(':opacity-50'))).toBe(false);
  await change(true, false, true);
  expect(tokens()).toContain('data-[pressed]:shadow-sm');
  expect(tokens()).toContain('data-[hovered]:data-[pressed]:bg-red-500');
  await change(true, true, true);
  expect(tokens()).not.toContain('data-[pressed]:shadow-sm');
  host.remove();
  await Promise.resolve();
  document.body.append(host);
  await Promise.resolve();
  expect(host.hasAttribute('data-pressed')).toBe(false);
  expect(tokens()).toContain('data-[pressed]:shadow-sm');
});

it('carries callback projection provenance through a declared native split surface while disabled stays canonical', async () => {
  const projected = ['data-[disabled]:opacity-50', 'data-[disabled]:p-4', 'data-[disabled]:w-full'];
  const proto = definePrototype({
    name: 'authored-rule-native-split',
    rootSurface: {
      resolution: { kind: 'declared', tag: 'input' },
      layout: { kind: 'explicit', targets: { 'web-components': 'inline-block' } },
    },
    setup(def) {
      const input = asInputRoot();
      const blocked = def.state.define<boolean>('blocked', { initialize: () => false });
      def.expose.state('blocked', blocked);
      def.expose.action(
        'setBlocked',
        def.action<[boolean], void>('setBlocked', (run, value) => run.set(blocked, value))
      );
      def.rule({
        when: (read) => read.get(input.disabled) && !read.get(blocked),
        style: tw('opacity-50 p-4 w-full'),
      });
      return () => null;
    },
  });
  const C = AdaptToWebComponent(proto, {
    shadow: {
      mode: 'open',
      presentation: 'split',
      styleArtifact: renderProtoShadowSplitStyleArtifact(projected, {
        rootTokens: projected,
        templateTokens: [],
      }),
    },
  });
  const host = new C();
  document.body.append(host);
  await Promise.resolve();
  const editor = host.shadowRoot!.querySelector('input')!;
  const styles = () => (host.getAttribute('data-pui-split-root-style') ?? '').split(' ');
  expect(styles()).toEqual(projected);
  setElementProps(host, { disabled: true });
  host.update();
  await Promise.resolve();
  expect(editor.disabled).toBe(true);
  expect(host.hasAttribute('data-disabled')).toBe(true);
  expect(styles()).toEqual(projected);
  expect(editor.getAttribute('data-pui-style')?.split(' ')).toEqual(projected);
  const block = host.getExposes().setBlocked;
  if (typeof block !== 'function') throw new Error('Missing blocked action');
  block(true);
  await Promise.resolve();
  expect(editor.disabled).toBe(true);
  expect(host.hasAttribute('data-disabled')).toBe(true);
  expect(styles()).not.toContain(projected[0]);
  expect(editor.getAttribute('data-pui-style')?.split(' ') ?? []).not.toContain(projected[0]);
  expect(host.shadowRoot!.querySelector('input')).toBe(editor);
});

it('retains trusted Root provenance through evaluator plans without accepting forged lowered author handles', () => {
  const lowered = lowerRootStyleTokens(['w-full', 'shadow-sm'], 'data-[pressed]');
  const rule = {
    id: 0,
    deps: [],
    when: { type: 'true' as const },
    intent: {
      kind: 'ops' as const,
      ops: [{ kind: 'feedback.style.use' as const, handles: [lowered] }],
    },
  };
  const plan = evaluateRulesToPlan([rule], { props: {} });
  expect(
    readRootStyleEntries(plan.rootStyle!, 'rule').map((entry) => [entry.authorToken, entry.role])
  ).toEqual([
    ['w-full', 'placement'],
    ['shadow-sm', 'surface'],
  ]);
  const recorder = new FeedbackStyleRecorder();
  recorder.useRuntime(plan.rootStyle!);
  expect(recorder.export().tokens).toEqual(lowered.tokens);
  expect(() => recorder.useRuntime({ ...lowered })).toThrow(/forbidden character/);
  expect(() =>
    compileRule({
      when: (w) => w.t(),
      intent: (i) => i.feedback.style.use(tw('disabled:opacity-50')),
    })
  ).toThrow();
});

it('collects the same guaranteed-positive projection from an actual authored return passed through a helper', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'authoring-rule-proof-'));
  const hook = path.join(directory, 'facts.ts');
  const entry = path.join(directory, 'entry.proto.ts');
  try {
    await writeFile(
      hook,
      `import { defineAsHook } from '@proto.ui/core/authoring';
export const facts = defineAsHook({ name: 'facts', setup(def) {
  const props = def.props.define({disabled: {type:'boolean', default:false}});
  const pressed = def.state.define('pressed', {initialize: () => false});
  const disabled = def.state.define('disabled', {initialize: read => read.get(props.disabled)});
  const hovered = def.state.define<boolean>('hovered', {initialize: () => false});
  const focused = def.state.define<boolean>('focused', {initialize: () => false});
  const unknown = def.state.define<string>('unknown', {initialize: () => ''});
  for (const [name, state] of Object.entries({pressed,disabled,hovered,focused,unknown})) def.expose.state(name,state);
  return {pressed,disabled,hovered,focused,unknown};
}, projectHandle(captured) { return {...captured, render: () => null}; }});`
    );
    await writeFile(
      entry,
      `import {definePrototype,tw} from '@proto.ui/core/authoring';
import {facts} from './facts';
function paint(def, state) {
  const {pressed,disabled,hovered,focused} = state;
  const disabledPredicate = read => read.get(disabled);
  def.rule({when: disabledPredicate, style: tw('pointer-events-none')});
  def.rule({when: read => !read.get(disabled) && read.get(pressed) && (read.get(hovered) || read.get(focused)), style: tw('shadow-sm')});
  def.rule({when: read => read.get(state.disabled), style: tw('opacity-50')});
  def.rule({when: read => read.get(disabled) || read.get(pressed), style: tw('cursor-wait')});
  def.rule({when: read => !read.get(disabled), style: tw('border-2')});
  def.rule({when: read => read.get(state.unknown) && read.get(pressed), style: tw('rounded-xl')});
}
export default definePrototype({name:'proof-consumer',rootSurface:${JSON.stringify(rootSurface)},setup(def){paint(def,facts());return()=>null;}});`
    );
    const tokens = await collectProtoStyleTokensFromFiles([entry, hook]);
    expect(tokens).toContain('data-[pressed]:shadow-sm');
    expect(tokens).toContain('data-[disabled]:opacity-50');
    expect(tokens).toContain('data-[disabled]:pointer-events-none');
    for (const raw of ['cursor-wait', 'border-2', 'rounded-xl']) {
      expect(tokens).toContain(raw);
      expect(tokens.some((token) => token.endsWith(`:${raw}`))).toBe(false);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
