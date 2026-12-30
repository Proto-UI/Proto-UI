import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createExposeStateWebNameMap } from '../../modules/expose-state-web/src/utils';
import {
  collectProtoStyleTokens,
  collectProtoStyleTokensFromFiles,
  collectSourceFiles,
  loweredHookStates,
} from '../src/services/prototype-style-tokens';
import { withTempDir } from './utils/temp-dir';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** A real intent: the variant is a prefix on tokens, so a stub yields nothing. */
const rule = (condition: string) =>
  `def.rule({ when: (w) => ${condition}, intent: (i) => i.feedback.style.use(tw('bg-primary')) });`;

/**
 * What the normalized attribute has to satisfy: `data-<attribute>` is writable
 * and `[data-<attribute>]` selects it. A leading digit satisfies both, so an
 * identifier rule here would add a naming restriction no contract states.
 */
const SELECTABLE_ATTRIBUTE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe('hook states in collected style tokens', () => {
  describe('hook source provenance', () => {
    it('按公开名称采集派生状态的组合变体，排除未公开、重赋值和外部句柄', async () => {
      await withTempDir('derived-hook-states-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core/authoring';",
            "export const asChoice = defineAsHook({ name: 'choice', setup(d) {",
            "  const enabled = d.state.define('enabled', { initialize: () => true });",
            "  const value = d.derive('internal', () => false);",
            "  const pending = d.derive('pending', () => false);",
            "  const hidden = d.derive('hidden', () => false);",
            "  let edited = d.derive('edited', () => false);",
            '  edited = replace(edited);',
            "  const other = foreign.derive('other', () => false);",
            "  d.expose.state('selected', value);",
            "  d.expose.state('pending', pending);",
            "  d.expose.state('edited', edited);",
            "  d.expose.state('other', other);",
            '}, projectHandle(captured) { return captured; } });',
          ].join('\n')
        );
        const file = path.join(dir, 'consumer.proto.ts');
        await writeFile(
          file,
          [
            "import { asChoice } from './producer';",
            'const choice = asChoice();',
            'const bag = choice.stateHandles;',
            rule('w.state(choice.selected).eq(true)'),
            rule(
              "w.all(w.meta('colorScheme').eq('dark'), w.state(bag.selected).eq(false), w.state(bag.pending).eq(false))"
            ),
            ...['internal', 'hidden', 'edited', 'other'].map((key) =>
              rule(`w.state(bag.${key}).eq(true)`)
            ),
          ].join('\n')
        );
        const tokens = await collectProtoStyleTokensFromFiles([file]);
        expect(tokens).toEqual(
          expect.arrayContaining(['dark:not-[data-pending]:not-[data-selected]:bg-primary'])
        );
        for (const key of ['selected', 'internal', 'hidden', 'edited', 'other'])
          expect(tokens).not.toContain(`data-[${key}]:bg-primary`);
      });
    });

    it('仅追踪父级明确公开且绑定稳定的子 hook 捕获状态', async () => {
      await withTempDir('lowered-hook-child-exposure-', async (dir) => {
        await writeFile(
          path.join(dir, 'child.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core/authoring';",
            "export const asChild = defineAsHook({ name: 'child', setup(d) {",
            "  const visible = d.state.define('visible', { initialize: () => false });",
            "  const hidden = d.state.define('hidden', { initialize: () => false });",
            "  const changed = d.state.define('changed', { initialize: () => false });",
            '  return { visible, hidden, changed };',
            '} });',
          ].join('\n')
        );
        await writeFile(
          path.join(dir, 'parent.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "import { asChild } from './child';",
            'function install(d) {',
            '  const { visible: ready, hidden } = asChild().stateHandles!;',
            '  let { changed } = asChild().stateHandles!;',
            '  changed = replace(changed);',
            "  d.expose.state('visible', ready);",
            "  d.expose.state('changed', changed);",
            '}',
            "export const asParent = defineAsHook({ name: 'parent', setup(d) { install(d); } });",
          ].join('\n')
        );
        const file = path.join(dir, 'consumer.proto.ts');
        await writeFile(
          file,
          [
            "import { asParent } from './parent';",
            'const bag = asParent().stateHandles;',
            rule('w.state(bag.visible).eq(true)'),
            rule('w.state(bag.hidden).eq(true)'),
            rule('w.state(bag.changed).eq(true)'),
          ].join('\n')
        );
        const tokens = await collectProtoStyleTokensFromFiles([file]);
        expect(tokens).toContain('data-[visible]:bg-primary');
        expect(tokens).not.toContain('data-[hidden]:bg-primary');
        expect(tokens).not.toContain('data-[changed]:bg-primary');
      });
    });

    it('tracks identifier logical writes without executing skipped right sides', async () => {
      await withTempDir('lowered-hook-identifier-logical-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({name:'a', setup(d){d.state.bool('alpha',false)}, projectHandle:r=>({ready:r.stateHandles.alpha})});",
            "export const asB = defineAsHook({name:'b', setup(d){d.state.bool('beta',false)}, projectHandle:r=>({ready:r.stateHandles.beta})});",
          ].join('\n')
        );
        for (const operator of ['&&=', '||=', '??=']) {
          const file = path.join(dir, 'consumer.proto.ts');
          const source = [
            "import{asA,asB}from'./producer';",
            'let ready=asA().ready;',
            `ready ${operator} asB().ready;`,
            rule('w.state(ready).eq(true)'),
          ].join('\n');
          const expected = operator === '&&=' ? 'beta' : 'alpha';
          await writeFile(file, source);
          const tokens = await collectProtoStyleTokensFromFiles([file]);
          expect(tokens).toContain(`data-[${expected}]:bg-primary`);
          expect(tokens).not.toContain(
            `data-[${expected === 'alpha' ? 'beta' : 'alpha'}]:bg-primary`
          );
        }
      });
    });

    it('tracks a mutating call on a source-backed container and keeps independent handles', async () => {
      await withTempDir('lowered-hook-call-mutation-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
            "export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); }, projectHandle(r) { return { ready: r.stateHandles.gamma }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        const consumer = [
          "import { asA, asB, asC } from './producer';",
          'const bag = asA();',
          'const alias = bag;',
          'const independent = asC();',
          'Object.assign(bag, asB());',
          rule('w.state(bag.ready).eq(true)'),
          "def.rule({ when: w => w.state(alias.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
          "def.rule({ when: w => w.state(independent.ready).eq(true), intent: i => i.feedback.style.use(tw('ring-2')) });",
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[beta]:bg-primary');
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).toContain('data-[beta]:underline');
        expect(tokens).toContain('data-[gamma]:ring-2');
        expect(tokens).not.toContain('data-[gamma]:underline');
      });
    });

    it('withholds a container proof after an unknown call receives it', async () => {
      await withTempDir('lowered-hook-call-escape-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        const consumer = [
          "import { asA } from './producer';",
          'const bag = asA();',
          'const alias = bag;',
          'mutate(bag);',
          rule('w.state(bag.ready).eq(true)'),
          "def.rule({ when: w => w.state(alias.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).not.toContain('data-[alpha]:underline');
      });
    });

    it('reads a call argument as the object it was when the argument was evaluated', async () => {
      await withTempDir('lowered-hook-call-argument-identity-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The call receives the object the first argument denoted while that
        // argument was evaluated, so the later argument that rebinds the name
        // does not move the mutation onto the container the name holds later.
        const consumer = [
          "import { asA, asB } from './producer';",
          'let bag = asA();',
          'const alias = bag;',
          'mutate(bag, (bag = asB()));',
          rule('w.state(alias.ready).eq(true)'),
          "def.rule({ when: w => w.state(bag.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).not.toContain('data-[alpha]:underline');
        expect(tokens).not.toContain('data-[beta]:underline');
      });
    });

    it('withholds a copy whose source has an unproved alternative', async () => {
      await withTempDir('lowered-hook-call-copy-alternative-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The empty branch copies nothing, so the copy is only proven when
        // every alternative copies the same members.
        const consumer = [
          "import { asA, asB } from './producer';",
          'const bag = asA();',
          'const alias = bag;',
          'Object.assign(bag, flag ? asB() : {});',
          rule('w.state(alias.ready).eq(true)'),
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).not.toContain('data-[beta]:bg-primary');
      });
    });

    it('keeps the original graph of a copy target the call may not have reached', async () => {
      await withTempDir('lowered-hook-call-ambiguous-target-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
            "export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); }, projectHandle(r) { return { ready: r.stateHandles.gamma }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // Only one of the two targets is written, so the other keeps the
        // members it held.
        const consumer = [
          "import { asA, asB, asC } from './producer';",
          'const a = asA();',
          'const b = asB();',
          'Object.assign(flag ? a : b, asC());',
          rule('w.state(a.ready).eq(true)'),
          "def.rule({ when: w => w.state(b.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[gamma]:bg-primary');
        expect(tokens).toContain('data-[alpha]:bg-primary');
        expect(tokens).toContain('data-[gamma]:underline');
        expect(tokens).toContain('data-[beta]:underline');
      });
    });

    it('keeps the producer a copied state came from through a chained copy', async () => {
      await withTempDir('lowered-hook-call-chained-copy-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
            "export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); }, projectHandle(r) { return { ready: r.stateHandles.gamma }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The second copy moves B's state again, so the producer of that state
        // stays B rather than becoming the producer of the container it was
        // copied through.
        const consumer = [
          "import { asA, asB, asC } from './producer';",
          'const a = asA();',
          'const b = asB();',
          'const c = asC();',
          'Object.assign(a, b);',
          'Object.assign(c, a);',
          rule('w.state(b.ready).eq(true)'),
          "def.rule({ when: w => w.state(c.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[beta]:bg-primary');
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).toContain('data-[beta]:underline');
      });
    });

    it('copies into the container an argument still denotes after an argument wrote to it', async () => {
      await withTempDir('lowered-hook-call-stale-target-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The member write replaces the container's graph before the call runs,
        // so the copy lands on the container the argument still denotes.
        const consumer = [
          "import { asA, asB } from './producer';",
          'const bag = asA();',
          'Object.assign(bag, (bag.extra = asB()));',
          rule('w.state(bag.ready).eq(true)'),
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[beta]:bg-primary');
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
      });
    });

    it('keeps the outer proof when only a deferred copy could have reached it', async () => {
      await withTempDir('lowered-hook-call-deferred-copy-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The copy sits in a function that never runs, so the outer container
        // keeps the members it held and the copy stays a candidate.
        const consumer = [
          "import { asA, asB } from './producer';",
          'const bag = asA();',
          'function updateLater() { const alias = bag; Object.assign(alias, asB()); }',
          rule('w.state(bag.ready).eq(true)'),
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[beta]:bg-primary');
        expect(tokens).toContain('data-[alpha]:bg-primary');
      });
    });

    it('withholds a copy whose members come from more than one producer', async () => {
      await withTempDir('lowered-hook-call-mixed-copy-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
            "export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); }, projectHandle(r) { return { ready: r.stateHandles.gamma }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The copied members belong to two producers, so no single label names
        // them and the copy is not proven.
        const consumer = [
          "import { asA, asB, asC } from './producer';",
          'const a = asA();',
          'const b = asB();',
          'const c = asC();',
          'const mixed = { first: b.ready, second: c.ready };',
          'Object.assign(a, { first: b.ready, second: c.ready });',
          'Object.assign(a, mixed);',
          rule('w.state(b.ready).eq(true)'),
          "def.rule({ when: w => w.state(c.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
          "def.rule({ when: w => w.state(a.first).eq(true), intent: i => i.feedback.style.use(tw('ring-2')) });",
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[beta]:bg-primary');
        expect(tokens).toContain('data-[gamma]:underline');
        expect(tokens).not.toContain('data-[beta]:underline');
        expect(tokens).not.toContain('data-[ring-2]');
      });
    });

    it('gives every candidate target of a copy its own latest container', async () => {
      await withTempDir('lowered-hook-call-target-identity-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
            "export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); }, projectHandle(r) { return { ready: r.stateHandles.gamma }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The copy reaches one of the two containers, so each keeps the
        // members it held as an alternative.
        const consumer = [
          "import { asA, asB, asC } from './producer';",
          'const a = asA();',
          'const b = asB();',
          'const chosen = flag ? a : b;',
          'Object.assign(chosen, asC());',
          rule('w.state(a.ready).eq(true)'),
          "def.rule({ when: w => w.state(b.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[gamma]:bg-primary');
        expect(tokens).toContain('data-[alpha]:bg-primary');
        expect(tokens).toContain('data-[gamma]:underline');
        expect(tokens).toContain('data-[beta]:underline');
      });
    });

    it('reads a copy source as it is when the call runs, not as it was captured', async () => {
      await withTempDir('lowered-hook-call-source-identity-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
            "export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); }, projectHandle(r) { return { extra: r.stateHandles.gamma }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // The third argument writes C's container into the source before the
        // call runs, so the copy reads that object and not the old state, and
        // C contributes only its own member.
        const consumer = [
          "import { asA, asB, asC } from './producer';",
          'const a = asA();',
          'const b = asB();',
          'Object.assign(a, b, (b.ready = asC()));',
          rule('w.state(a.ready).eq(true)'),
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).not.toContain('data-[beta]:bg-primary');
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).not.toContain('data-[gamma]:bg-primary');
      });
    });

    it('reads a later handle of the same producer as the container the copy wrote to', async () => {
      await withTempDir('lowered-hook-shared-handle-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        // A producer hands the same container to every call, so the second
        // handle is the container the copy wrote to, and the call that may
        // write to it withdraws it.
        const consumer = [
          "import { asA, asB } from './producer';",
          'const bag = asA();',
          'Object.assign(bag, asB());',
          'const escaped = asA();',
          'mutate(escaped);',
          rule('w.state(escaped.ready).eq(true)'),
        ].join('\n');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).not.toContain('data-[beta]:bg-primary');
      });
    });

    it("keeps one owner's copy out of another owner that reads the same producer", async () => {
      await withTempDir('lowered-hook-owner-isolation-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
          ].join('\n')
        );
        const ownerA = path.join(dir, 'owner-a.proto.ts');
        const ownerB = path.join(dir, 'owner-b.proto.ts');
        await writeFile(
          ownerA,
          [
            "import { asA, asB } from './producer';",
            'const bag = asA();',
            'Object.assign(bag, asB());',
            "def.rule({ when: w => w.state(bag.ready).eq(true), intent: i => i.feedback.style.use(tw('bg-primary')) });",
          ].join('\n')
        );
        await writeFile(
          ownerB,
          [
            "import { asA } from './producer';",
            'const own = asA();',
            "def.rule({ when: w => w.state(own.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
          ].join('\n')
        );
        // Each owner runs its own setup, so the copy owner A made is not what
        // owner B reads from the same producer declaration.
        const tokens = await collectProtoStyleTokensFromFiles([ownerA, ownerB]);
        expect(tokens).toContain('data-[beta]:bg-primary');
        expect(tokens).toContain('data-[alpha]:underline');
        expect(tokens).not.toContain('data-[beta]:underline');
      });
    });

    it.each([
      ['direct', "import { definePrototype } from '@proto.ui/core';", 'definePrototype'],
      ['aliased', "import { definePrototype as define } from '@proto.ui/core';", 'define'],
      ['namespace', "import * as core from '@proto.ui/core';", 'core.definePrototype'],
      ['referenced', "import { definePrototype } from '@proto.ui/core';", 'definePrototype', true],
      ['re-exported', "import { make } from './factory';", 'make'],
      ['star re-exported', "import { definePrototype } from './factory';", 'definePrototype'],
      [
        'namespace re-exported',
        "import * as factory from './factory';",
        'factory.core.definePrototype',
      ],
    ])(
      "keeps one setup owner's copy out of another setup owner through a %s factory",
      async (_kind, factoryImport, factory, referenced = false) => {
        await withTempDir('lowered-hook-owner-same-file-', async (dir) => {
          await writeFile(
            path.join(dir, 'factory.ts'),
            [
              "export { definePrototype as make } from '@proto.ui/core';",
              "export * from '@proto.ui/core';",
              "export * as core from '@proto.ui/core';",
            ].join('\n')
          );
          await writeFile(
            path.join(dir, 'producer.ts'),
            [
              "import { defineAsHook } from '@proto.ui/core';",
              "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
              "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); }, projectHandle(r) { return { ready: r.stateHandles.beta }; } });",
            ].join('\n')
          );
          const consumerFile = path.join(dir, 'consumer.proto.ts');
          // Two authored setups in one file are two owners: each runs its own
          // setup and therefore holds its own handle of the same producer.
          const consumer = [
            factoryImport,
            "import { asA, asB } from './producer';",
            referenced ? 'function setupA(def) {' : `${factory}({ name: 'owner-a', setup(def) {`,
            '  const bag = asA();',
            '  Object.assign(bag, asB());',
            "  def.rule({ when: w => w.state(bag.ready).eq(true), intent: i => i.feedback.style.use(tw('bg-primary')) });",
            referenced ? '}' : '} });',
            referenced ? 'function setupB(def) {' : `${factory}({ name: 'owner-b', setup(def) {`,
            '  const own = asA();',
            "  def.rule({ when: w => w.state(own.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
            referenced ? '}' : '} });',
            ...(referenced
              ? [
                  `${factory}({ name: 'owner-a', setup: setupA });`,
                  `${factory}({ name: 'owner-b', setup: setupB });`,
                ]
              : []),
          ].join('\n');
          await writeFile(consumerFile, consumer);
          const tokens = await collectProtoStyleTokensFromFiles([consumerFile]);
          expect(tokens).toContain('data-[beta]:bg-primary');
          expect(tokens).toContain('data-[alpha]:underline');
          expect(tokens).not.toContain('data-[beta]:underline');
        });
      }
    );

    it('does not exempt legacy hook argument writes through a Core star re-export', async () => {
      await withTempDir('lowered-hook-legacy-factory-', async (dir) => {
        await writeFile(path.join(dir, 'factory.ts'), "export * from '@proto.ui/core';");
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "import { defineHook } from './factory';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { ready: r.stateHandles.alpha }; } });",
            "export const legacy = defineHook({ name: 'legacy', setup(d, options) { options.ready = null; } });",
          ].join('\n')
        );
        const file = path.join(dir, 'consumer.proto.ts');
        const source = [
          "import { asA, legacy } from './producer';",
          'const bag = asA();',
          'legacy(bag);',
          rule('w.state(bag.ready).eq(true)'),
        ].join('\n');
        await writeFile(file, source);
        expect(await collectProtoStyleTokensFromFiles([file])).not.toContain(
          'data-[alpha]:bg-primary'
        );
      });
    });

    it('withholds stale member proofs after recursive destructuring assignment targets', async () => {
      await withTempDir('lowered-hook-destructured-write-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import{defineAsHook}from'@proto.ui/core';",
            "export const asA=defineAsHook({name:'a',setup(d){d.state.bool('alpha',false)},projectHandle:r=>({ready:r.stateHandles.alpha})});",
            "export const asB=defineAsHook({name:'b',setup(d){d.state.bool('beta',false)},projectHandle:r=>({ready:r.stateHandles.beta})});",
          ].join('\n')
        );
        for (const write of [
          '({ready:bag.ready}=asB());',
          '[bag.ready]=[asB().ready];',
          '({nested:{ready:bag.ready}}={nested:asB()});',
        ]) {
          const file = path.join(dir, 'consumer.proto.ts');
          const source = [
            "import{asA,asB}from'./producer';",
            'const bag=asA();const alias=bag;',
            write,
            rule('w.state(bag.ready).eq(true)'),
            rule('w.state(alias.ready).eq(true)'),
          ].join('\n');
          await writeFile(file, source);
          const tokens = await collectProtoStyleTokensFromFiles([file]);
          expect(tokens).not.toContain('data-[alpha]:bg-primary');
          expect(tokens).not.toContain('data-[beta]:bg-primary');
        }
      });
    });

    it('captures child producers through immutable local aliases without accepting mutable or shadowed bindings', async () => {
      const cases = [
        {
          name: 'immutable-local',
          setup: 'const localChild = asChild; localChild();',
          accepted: true,
        },
        {
          name: 'immutable-chain',
          setup: 'const first = asChild; const localChild = first; localChild();',
          accepted: true,
        },
        {
          name: 'unrelated-block-shadow',
          setup:
            'const localChild = asChild; { const localChild = () => {}; localChild(); } localChild();',
          accepted: true,
        },
        {
          name: 'wrong-producer',
          setup: 'const localChild = asOther; localChild();',
          accepted: false,
        },
        {
          name: 'mutable-local',
          setup: 'let localChild = asChild; localChild();',
          accepted: false,
        },
        {
          name: 'reassigned-local',
          setup: 'let localChild = asChild; localChild = asOther; localChild();',
          accepted: false,
        },
        {
          name: 'mutable-source-alias',
          setup: 'let source = asChild; const localChild = source; localChild();',
          accepted: false,
        },
        {
          name: 'shadowed-child',
          setup: 'const asChild = () => {}; const localChild = asChild; localChild();',
          accepted: false,
        },
        {
          name: 'shadowed-local',
          setup: 'const localChild = asChild; { const localChild = () => {}; localChild(); }',
          accepted: false,
        },
      ];
      for (const fixture of cases) {
        await withTempDir(`lowered-hook-child-alias-${fixture.name}-`, async (dir) => {
          const producerFile = path.join(dir, 'producer.ts');
          await writeFile(
            producerFile,
            [
              "import { defineAsHook } from '@proto.ui/core';",
              "export const asChild = defineAsHook({ name: 'child', setup(def) { def.state.bool('ready', false); } });",
              "export const asOther = defineAsHook({ name: 'other', setup(def) { def.state.bool('wrong', false); } });",
              `export const asParent = defineAsHook({ name: 'parent', setup(def) { ${fixture.setup} } });`,
            ].join('\n')
          );
          const expression = "parent.getAsHookHandle('child').stateHandles.ready";
          const consumer = [
            "import { asParent } from './producer';",
            'const parent = asParent();',
            rule(`w.state(${expression}).eq(true)`),
          ].join('\n');
          const consumerFile = path.join(dir, 'consumer.proto.ts');
          if (fixture.accepted) {
          } else {
          }
          await writeFile(consumerFile, consumer);
          const tokens = await collectProtoStyleTokens(dir);
          if (fixture.accepted) expect(tokens).toContain('data-[ready]:bg-primary');
          else expect(tokens).not.toContain('data-[ready]:bg-primary');
          expect(tokens).not.toContain('data-[wrong]:bg-primary');
        });
      }
    });

    it('updates source-backed nested receivers and their existing aliases', async () => {
      await withTempDir('lowered-hook-nested-receiver-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asA = defineAsHook({ name: 'a', setup(d) { d.state.bool('alpha', false); }, projectHandle(r) { return { nested: { ready: r.stateHandles.alpha, stable: r.stateHandles.alpha } }; } });",
            "export const asB = defineAsHook({ name: 'b', setup(d) { d.state.bool('beta', false); } });",
            "export const asC = defineAsHook({ name: 'c', setup(d) { d.state.bool('gamma', false); }, projectHandle(r) { return { ready: r.stateHandles.gamma }; } });",
          ].join('\n')
        );
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        const cases = [
          { write: 'bag.nested.ready = asB().stateHandles.beta;', states: ['beta', 'beta'] },
          { write: 'bag.nested["ready"] = asB().stateHandles.beta;', states: ['beta', 'beta'] },
          {
            write: 'function later() { bag.nested.ready = asB().stateHandles.beta; }',
            states: ['beta', 'alpha', 'beta', 'alpha'],
          },
          {
            write:
              'function later() { const inner = bag.nested; inner.ready = asB().stateHandles.beta; }',
            states: ['beta', 'alpha', 'beta', 'alpha'],
          },
          {
            write: 'bag.nested.ready = asB(bag.nested = asC()).stateHandles.beta;',
            states: ['gamma', 'beta'],
          },
          {
            write: 'bag.nested[unknownKey] = asB().stateHandles.beta;',
            states: ['beta', 'alpha', 'beta', 'alpha'],
          },
          { write: 'bag.nested[unknownKey] = unknownHandle;', states: null },
          {
            write: '(enabled ? bag.nested : asC()).ready = asB().stateHandles.beta;',
            states: ['beta', 'alpha', 'beta', 'alpha'],
          },
        ];
        for (const { write, states } of cases) {
          const consumer = [
            "import { asA, asB, asC } from './producer';",
            'const bag = asA();',
            'const alias = bag.nested;',
            write,
            rule('w.state(bag.nested.ready).eq(true)'),
            "def.rule({ when: w => w.state(alias.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
          ].join('\n');
          if (states) {
          } else {
          }
          await writeFile(consumerFile, consumer);
          const tokens = await collectProtoStyleTokens(dir);
          for (const [index, utility] of ['bg-primary', 'underline'].entries()) {
            const expected = states?.slice(
              (index * states.length) / 2,
              ((index + 1) * states.length) / 2
            );
            for (const state of ['alpha', 'beta', 'gamma']) {
              if (expected?.includes(state)) expect(tokens).toContain(`data-[${state}]:${utility}`);
              else expect(tokens).not.toContain(`data-[${state}]:${utility}`);
            }
          }
        }
        const localConsumer = [
          "import { asA, asB } from './producer';",
          'const bag = asA(); const alias = bag.nested;',
          "const local = def.state.bool('localFlag', false); def.expose.state('local', local);",
          'alias.ready = local; bag.nested.stable = asB().stateHandles.beta;',
          rule('w.state(bag.nested.ready).eq(true)'),
          "def.rule({ when: w => w.state(alias.ready).eq(true), intent: i => i.feedback.style.use(tw('underline')) });",
        ].join('\n');
        await writeFile(consumerFile, localConsumer);
        const localTokens = await collectProtoStyleTokens(dir);
        for (const utility of ['bg-primary', 'underline']) {
          expect(localTokens).toContain(`data-[local-flag]:${utility}`);
          expect(localTokens).not.toContain(`data-[alpha]:${utility}`);
          expect(localTokens).not.toContain(`data-[beta]:${utility}`);
        }
      });
    });

    it('withholds projector proof across effects in either return form', async () => {
      await withTempDir('lowered-hook-return-effect-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "function setup(d) { d.state.bool('alpha', false); d.state.bool('beta', false); }",
            "export const asBlock = defineAsHook({ name: 'block', setup, projectHandle(r) { let ready = r.stateHandles.alpha; return { ignored: (ready = r.stateHandles.beta), ready }; } });",
            "export const asExpression = defineAsHook({ name: 'expression', setup, projectHandle: r => ({ ignored: (r.stateHandles.alpha = r.stateHandles.beta), ready: r.stateHandles.alpha }) });",
            "export const asPure = defineAsHook({ name: 'pure', setup, projectHandle: r => ({ ready: r.getState('alpha'), later: () => unknownEffect() }) });",
            "export const asDetached = defineAsHook({ name: 'detached', setup, projectHandle(r) { const get = r.getState; return { ready: get('alpha') }; } });",
            "export const asTrue = defineAsHook({ name: 'true', setup, projectHandle: r => true ? { ready: r.getState('alpha') } : { ignored: Date.now() } });",
            "export const asFalse = defineAsHook({ name: 'false', setup, projectHandle: r => false ? { ignored: Date.now() } : { ready: r.getState('alpha') } });",
          ].join('\n')
        );
        const consumer = [
          "import { asBlock, asExpression, asPure, asDetached, asTrue, asFalse } from './producer';",
          'const block = asBlock();',
          'const expression = asExpression();',
          'const pure = asPure();',
          rule('w.state(block.ready).eq(true)'),
          rule('w.state(expression.ready).eq(true)'),
          "def.rule({ when: w => w.state(pure.ready).eq(true), intent: i => i.feedback.style.use(tw('italic')) });",
          "def.rule({ when: w => w.state(asDetached().ready).eq(true), intent: i => i.feedback.style.use(tw('italic')) });",
          "def.rule({ when: w => w.state(asTrue().ready).eq(true), intent: i => i.feedback.style.use(tw('italic')) });",
          "def.rule({ when: w => w.state(asFalse().ready).eq(true), intent: i => i.feedback.style.use(tw('italic')) });",
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[alpha]:italic');
        expect(tokens).not.toContain('data-[alpha]:bg-primary');
        expect(tokens).not.toContain('data-[beta]:bg-primary');
      });
    });

    it('follows ordered applicable package conditions for NodeNext consumers', async () => {
      await withTempDir('lowered-hook-export-conditions-', async (dir) => {
        await writeFile(path.join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
        await writeFile(
          path.join(dir, 'tsconfig.json'),
          JSON.stringify({ compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext' } })
        );
        const packageDir = path.join(dir, 'node_modules', 'ordered-hook');
        await mkdir(packageDir, { recursive: true });
        await writeFile(
          path.join(packageDir, 'index.d.ts'),
          'export declare const asPackage: any;'
        );
        for (const branch of ['node', 'import', 'browser', 'require', 'default']) {
          await writeFile(
            path.join(packageDir, `${branch}.js`),
            `import { defineAsHook } from '@proto.ui/core';\nexport const asPackage = defineAsHook({ name: '${branch}', setup(d) { d.state.bool('${branch}Ready', false); } });`
          );
        }
        const cases: {
          conditions: Record<string, string>;
          branch: string;
          commonJS?: boolean;
          customConditions?: string[];
        }[] = [
          { conditions: { node: './node.js', import: './import.js' }, branch: 'node' },
          { conditions: { import: './import.js', node: './node.js' }, branch: 'import' },
          {
            conditions: {
              browser: './browser.js',
              require: './require.js',
              default: './default.js',
              node: './node.js',
              import: './import.js',
            },
            branch: 'default',
          },
          {
            conditions: { import: './import.js', require: './require.js', node: './node.js' },
            branch: 'require',
            commonJS: true,
          },
          {
            conditions: { browser: './browser.js', node: './node.js', import: './import.js' },
            branch: 'browser',
            customConditions: ['browser'],
          },
        ];
        for (const { conditions, branch, commonJS = false, customConditions = [] } of cases) {
          await writeFile(
            path.join(dir, 'tsconfig.json'),
            JSON.stringify({
              compilerOptions: {
                module: 'NodeNext',
                moduleResolution: 'NodeNext',
                customConditions,
              },
            })
          );
          await writeFile(
            path.join(packageDir, 'package.json'),
            JSON.stringify({
              name: 'ordered-hook',
              type: 'module',
              exports: { '.': { types: './index.d.ts', ...conditions } },
            })
          );
          // Resolve the URL only. Never execute the authored hook or projector.
          const nativeResolution = execFileSync(
            process.execPath,
            commonJS
              ? ['--input-type=commonjs', '--eval', "console.log(require.resolve('ordered-hook'))"]
              : [
                  ...customConditions.map((condition) => `--conditions=${condition}`),
                  '--input-type=module',
                  '--eval',
                  "console.log(import.meta.resolve('ordered-hook'))",
                ],
            { cwd: dir, encoding: 'utf8' }
          ).trim();
          const nativeFile = commonJS ? nativeResolution : fileURLToPath(nativeResolution);
          expect(nativeFile).toBe(path.join(packageDir, `${branch}.js`));
          const consumer = [
            "import { asPackage } from 'ordered-hook';",
            'const result = asPackage();',
            rule(`w.state(result.stateHandles.${branch}Ready).eq(true)`),
          ].join('\n');
          const consumerFile = path.join(dir, `consumer.proto.${commonJS ? 'cts' : 'mts'}`);
          await rm(path.join(dir, 'consumer.proto.mts'), { force: true });
          await rm(path.join(dir, 'consumer.proto.cts'), { force: true });
          await writeFile(consumerFile, consumer);
          const tokens = await collectProtoStyleTokens(dir);
          expect(tokens).toContain(`data-[${branch.toLowerCase()}-ready]:bg-primary`);
          for (const other of ['node', 'import', 'browser', 'require', 'default']) {
            if (other !== branch) expect(tokens).not.toContain(`data-[${other}-ready]:bg-primary`);
          }
        }
      });
    });

    it('preserves shadowed lexical string constants in hook setup', async () => {
      await withTempDir('lowered-hook-shadowed-string-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asFacts = defineAsHook({ name: 'facts', setup(def) {",
            "  const key = 'ready';",
            '  {',
            "    const key = 'other';",
            '    def.state.bool(key, false);',
            '  }',
            '  def.state.bool(key, false);',
            '} });',
          ].join('\n')
        );
        const consumer = [
          "import { asFacts } from './producer';",
          'const facts = asFacts().stateHandles;',
          rule('w.state(facts.ready).eq(true)'),
          rule('w.state(facts.other).eq(true)'),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[ready]:bg-primary');
        expect(tokens).toContain('data-[other]:bg-primary');
      });
    });

    it('resolves a shorthand-named child hook through its parent handle', async () => {
      await withTempDir('lowered-hook-shorthand-child-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "const name = 'facts';",
            "function setup(def) { def.state.bool('ready', false); }",
            'export const asFacts = defineAsHook({ name, setup });',
            "export const asParent = defineAsHook({ name: 'parent', setup(def) { asFacts(); } });",
          ].join('\n')
        );
        const consumer = [
          "import { asParent } from './producer';",
          'const parent = asParent();',
          rule("w.state(parent.getAsHookHandle('facts').stateHandles.ready).eq(true)"),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        expect(await collectProtoStyleTokens(dir)).toContain('data-[ready]:bg-primary');
      });
    });

    it('unwraps satisfies when recognizing an imported hook producer', async () => {
      await withTempDir('lowered-hook-satisfies-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asFacts = defineAsHook({ name: 'facts', setup(def) { def.state.bool('ready', false); } } satisfies unknown);",
          ].join('\n')
        );
        const consumer = [
          "import { asFacts } from './producer';",
          'const facts = asFacts().stateHandles;',
          rule('w.state(facts.ready).eq(true)'),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        expect(await collectProtoStyleTokens(dir)).toContain('data-[ready]:bg-primary');
      });
    });

    it('binds recursively destructured projector parameters', async () => {
      await withTempDir('lowered-hook-projector-pattern-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asFacts = defineAsHook({ name: 'facts', setup(def) { def.state.bool('ready', false); }, projectHandle({ stateHandles: { ready } }) { return { ready }; } });",
          ].join('\n')
        );
        const consumer = [
          "import { asFacts } from './producer';",
          'const facts = asFacts();',
          rule('w.state(facts.ready).eq(true)'),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        expect(await collectProtoStyleTokens(dir)).toContain('data-[ready]:bg-primary');
      });
    });

    it('reads numeric and string tuple keys while retaining index invalidation', async () => {
      await withTempDir('lowered-hook-numeric-tuple-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asFacts = defineAsHook({ name: 'facts', setup(def) { def.state.bool('ready', false); def.state.bool('other', false); }, projectHandle(result) { return [result.stateHandles.ready, result.stateHandles.other]; } });",
          ].join('\n')
        );
        const consumer = [
          "import { asFacts } from './producer';",
          'const stable = asFacts();',
          rule('w.state(stable[0]).eq(true)'),
          "def.rule({ when: (w) => w.state(stable['1']).eq(true), intent: (i) => i.feedback.style.use(tw('bg-secondary')) });",
          'const overwritten = asFacts();',
          'overwritten[0] = null;',
          "def.rule({ when: (w) => w.state(overwritten[0]).eq(true), intent: (i) => i.feedback.style.use(tw('bg-overwritten')) });",
          "def.rule({ when: (w) => w.state(overwritten['1']).eq(true), intent: (i) => i.feedback.style.use(tw('bg-surviving')) });",
          'const dynamic = asFacts();',
          'const index: number = getIndex();',
          'dynamic[index] = null;',
          "def.rule({ when: (w) => w.state(dynamic[index]).eq(true), intent: (i) => i.feedback.style.use(tw('bg-dynamic-index')) });",
          "def.rule({ when: (w) => w.state(dynamic[0]).eq(true), intent: (i) => i.feedback.style.use(tw('bg-dynamic-write')) });",
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[ready]:bg-primary');
        expect(tokens).toContain('data-[other]:bg-secondary');
        expect(tokens).toContain('data-[other]:bg-surviving');
        expect(tokens).not.toContain('data-[ready]:bg-overwritten');
        expect(tokens).not.toContain('data-[ready]:bg-dynamic-index');
        expect(tokens).not.toContain('data-[ready]:bg-dynamic-write');
      });
    });

    it('captures distinct forwarded literals from successive helper calls', async () => {
      await withTempDir('lowered-hook-helper-literals-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            'function add(d, key) { d.state.bool(key, false); }',
            "export const asFacts = defineAsHook({ name: 'facts', setup(d) { add(d, 'ready'); add(d, 'other'); } });",
          ].join('\n')
        );
        const consumer = [
          "import { asFacts } from './producer';",
          'const bag = asFacts().stateHandles;',
          rule('w.state(bag.ready).eq(true)'),
          `if (bag.other) { ${rule('w.state(bag.other).eq(true)')} }`,
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[ready]:bg-primary');
        expect(tokens).toContain('data-[other]:bg-primary');
      });
    });

    it('invalidates forwarded literals written by loop binding targets', async () => {
      await withTempDir('lowered-hook-loop-literal-write-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "function add(d, key) { for (key of ['other']) {} d.state.bool(key, false); }",
            "export const asFacts = defineAsHook({ name: 'facts', setup(d) { add(d, 'ready'); } });",
          ].join('\n')
        );
        const consumer = [
          "import { asFacts } from './producer';",
          'const bag = asFacts().stateHandles;',
          rule('w.state(bag.ready).eq(true)'),
          `if (bag.other) { ${rule('w.state(bag.other).eq(true)')} }`,
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).not.toContain('data-[ready]:bg-primary');
        expect(tokens).not.toContain('data-[other]:bg-primary');
      });
    });

    it('keeps possibly overwritten hook names out of child lookup indexes', async () => {
      await withTempDir('lowered-hook-computed-name-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "const name = 'facts'; const slot: string = 'name';",
            "function setup(d) { d.state.bool('ready', false); }",
            "const asChild = defineAsHook({ name, [slot]: 'renamed', setup });",
            "export const asParent = defineAsHook({ name: 'parent', setup(d) { asChild(); } });",
          ].join('\n')
        );
        const consumer = [
          "import { asParent } from './producer';",
          'const parent = asParent();',
          rule("w.state(parent.getAsHookHandle('facts').stateHandles.ready).eq(true)"),
          rule("w.state(parent.getAsHookHandle('renamed').stateHandles.ready).eq(true)"),
          rule("w.state(parent.getAsHookHandle('<unknown-hook>').stateHandles.ready).eq(true)"),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        expect(await collectProtoStyleTokens(dir)).not.toContain('data-[ready]:bg-primary');
      });
    });

    it('withholds projector proof across effectful parameter initialization', async () => {
      await withTempDir('lowered-hook-projector-default-effect-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asFacts = defineAsHook({ name: 'facts', setup(d) { d.state.bool('ready', false); d.state.bool('other', false); }, projectHandle({ stateHandles: { ready, other } }: any, ignored = (ready = other)) { return { ready }; } });",
            "export const asLookalike = defineAsHook({ name: 'lookalike', setup(d) { d.state.bool('ready', false); d.state.bool('other', false); }, projectHandle({ stateHandles: { ready, other } }: any, helper = { getState: () => (ready = other) }, ignored = helper.getState()) { return { ready }; } });",
          ].join('\n')
        );
        const consumer = [
          "import { asFacts, asLookalike } from './producer';",
          'const facts = asFacts();',
          rule('w.state(facts.ready).eq(true)'),
          'const lookalike = asLookalike();',
          rule('w.state(lookalike.ready).eq(true)'),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).not.toContain('data-[ready]:bg-primary');
        expect(tokens).not.toContain('data-[other]:bg-primary');
      });
    });

    it('does not infer iterable projector parameters from numeric record keys', async () => {
      await withTempDir('lowered-hook-projector-record-iterator-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const asFacts = defineAsHook({ name: 'facts', setup(d) { d.state.bool('0', false); }, projectHandle({ stateHandles: [first] }: any) { return { first }; } });",
          ].join('\n')
        );
        const consumer = [
          "import { asFacts } from './producer';",
          'const facts = asFacts();',
          rule('w.state(facts.first).eq(true)'),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        expect(await collectProtoStyleTokens(dir)).not.toContain('data-[0]:bg-primary');
      });
    });

    it('invalidates var-redeclared parameters while preserving lexical loop shadows', async () => {
      await withTempDir('lowered-hook-var-parameter-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "function addVar(d: any, key: string) { for (var key of ['other']) {} d.state.bool(key, false); }",
            "function addShadow(d: any, key: string) { for (const key of ['other']) {} d.state.bool(key, false); }",
            "export const asVar = defineAsHook({ name: 'var', setup(d) { addVar(d, 'ready'); } });",
            "export const asShadow = defineAsHook({ name: 'shadow', setup(d) { addShadow(d, 'ready'); } });",
          ].join('\n')
        );
        const consumer = [
          "import { asVar, asShadow } from './producer';",
          'const uncertain = asVar().stateHandles;',
          "def.rule({ when: w => w.state(uncertain.ready).eq(true), intent: i => i.feedback.style.use(tw('bg-unproved')) });",
          `if (uncertain.other) { ${rule('w.state(uncertain.other).eq(true)')} }`,
          'const stable = asShadow().stateHandles;',
          rule('w.state(stable.ready).eq(true)'),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[ready]:bg-primary');
        expect(tokens).not.toContain('data-[ready]:bg-unproved');
        expect(tokens).not.toContain('data-[other]:bg-primary');
      });
    });

    it('distinguishes uncertain projector presence from proven raw capture', async () => {
      await withTempDir('lowered-hook-projector-certainty-', async (dir) => {
        const producerFile = path.join(dir, 'producer.ts');
        await writeFile(
          producerFile,
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "const slot: string = 'projectHandle';",
            'const p = (r: any) => ({ stateHandles: { ready: r.stateHandles.other } });',
            "function setup(d: any) { d.state.bool('ready', false); d.state.bool('other', false); }",
            "export const asOpaque = defineAsHook({ projectHandle: p, [slot]: p, name: 'opaque', setup });",
            "export const asRestored = defineAsHook({ [slot]: p, name: 'restored', setup, projectHandle: p });",
          ].join('\n')
        );
        const consumer = [
          "import { asOpaque, asRestored } from './producer';",
          'const opaque = asOpaque();',
          rule('w.state(opaque.stateHandles.ready).eq(true)'),
          'const restored = asRestored();',
          rule('w.state(restored.stateHandles.ready).eq(true)'),
        ].join('\n');
        const consumerFile = path.join(dir, 'consumer.proto.ts');
        await writeFile(consumerFile, consumer);
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[other]:bg-primary');
        expect(tokens).not.toContain('data-[ready]:bg-primary');
      });
    });
  });

  it('follows imported generic helpers and literal child projections without flattening', async () => {
    await withTempDir('lowered-hook-provenance-', async (dir) => {
      await writeFile(
        path.join(dir, 'producers.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          'function setupGeneric(def) {',
          "  const genericFlag = def.state.bool('genericFlag', false);",
          '  void genericFlag;',
          '}',
          'const helperAlias = setupGeneric;',
          'const genericSetup = (def) => helperAlias(def);',
          "export const asGeneric = defineAsHook({ name: 'as-generic', setup: genericSetup });",
          'function setupChild(def) {',
          "  const childRequired = def.state.bool('childRequired', false);",
          '  void childRequired;',
          '}',
          "export const asChild = defineAsHook({ name: 'as-child', setup: setupChild, projectHandle(result) { return { state: result.stateHandles }; } });",
          "export const asParent = defineAsHook({ name: 'as-parent', setup(def) { asChild(); } });",
        ].join('\n')
      );
      const consumer = [
        "import { asGeneric, asParent } from './producers';",
        'const generic = asGeneric().stateHandles;',
        'const genericAlias = generic.genericFlag;',
        rule('w.state(genericAlias).eq(true)'),
        'const parentAlias = asParent;',
        'const parent = parentAlias();',
        "const child = parent.getAsHookHandle('as-child');",
        "def.rule({ when: (w) => w.state(child?.state.childRequired).eq(true), intent: (i) => i.feedback.style.use(tw('bg-child')) });",
        'function shadow(asGeneric) {',
        '  const shadowed = asGeneric().stateHandles;',
        rule('w.state(shadowed.genericFlag).eq(true)'),
        '}',
      ].join('\n');
      await writeFile(path.join(dir, 'consumer.proto.ts'), consumer);
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[generic-flag]:bg-primary');
      expect(tokens).toContain('data-[child-required]:bg-child');
      expect(tokens).not.toContain('data-[generic-flag]:bg-child');
    });
  });

  it('retains declaration identity through literal state lookups and detached lookup aliases', async () => {
    await withTempDir('lowered-hook-state-lookup-', async (dir) => {
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "export const useFacts = defineAsHook({ name: 'facts', setup(def) {",
          "  const flag = def.state.bool('internalFlag', false);",
          "  def.expose.state('publicAlias', flag);",
          '} });',
        ].join('\n')
      );
      const consumer = [
        "import { useFacts } from './producer';",
        'const facts = useFacts();',
        "const direct = facts.getState!('internalFlag')!;",
        'const lookup = facts.getState!;',
        "const detached = lookup('internalFlag')!;",
        rule('w.state(direct).eq(true)'),
        rule('w.state(detached).eq(true)'),
        "def.rule({ when: (w) => w.state(facts.getState!('internalFlag')!).eq(true), intent: (i) => i.feedback.style.use(tw('bg-secondary')) });",
        "def.rule({ when: (w) => w.state(lookup('internalFlag')!).eq(true), intent: (i) => i.feedback.style.use(tw('bg-accent')) });",
        "const missing = facts.getState!('missing')!;",
        rule('w.state(missing).eq(true)'),
        "let mutableKey = 'internalFlag';",
        "mutableKey = 'missing';",
        'const mutable = facts.getState!(mutableKey)!;',
        rule('w.state(mutable).eq(true)'),
        "const key = 'internalFlag';",
        'function shadow(key) {',
        '  const shadowed = facts.getState!(key)!;',
        rule('w.state(shadowed).eq(true)'),
        '}',
      ].join('\n');
      await writeFile(path.join(dir, 'consumer.proto.ts'), consumer);
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[internal-flag]:bg-primary');
      expect(tokens).toContain('data-[internal-flag]:bg-secondary');
      expect(tokens).toContain('data-[internal-flag]:bg-accent');
      expect(tokens).not.toContain('data-[public-alias]:bg-primary');
      expect(tokens).not.toContain('data-[missing]:bg-primary');
    });
  });

  it('ignores only source-proven absent optional Rule registrations', async () => {
    await withTempDir('lowered-hook-closed-state-guard-', async (dir) => {
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "export const useFacts = defineAsHook({ name: 'facts', setup(def) { def.state.bool('present', false); } });",
        ].join('\n')
      );
      const consumer = [
        "import { useFacts } from './producer';",
        'const state = useFacts().stateHandles;',
        'if (state?.missing) {',
        rule('w.state(state.missing).eq(true)'),
        '}',
        'if (state?.present) {',
        rule('w.state(state.present).eq(true)'),
        '}',
      ].join('\n');
      await writeFile(path.join(dir, 'consumer.proto.ts'), consumer);
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[present]:bg-primary');
      expect(tokens).not.toContain('data-[missing]:bg-primary');
    });
  });

  it('captures setup definition arguments beyond the first helper parameter', async () => {
    await withTempDir('lowered-hook-helper-arguments-', async (dir) => {
      const helpers = [
        "function init(_, d) { const s = d.state.bool('ready', false); d.expose.state('ready', s); }",
        "const init = (_, d) => { const s = d.state.bool('ready', false); d.expose.state('ready', s); };",
      ];
      for (const [index, helper] of helpers.entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            helper,
            "export const useFacts = defineAsHook({ name: 'facts', setup(def) { init(0, def); } });",
          ].join('\n')
        );
        const source = [
          "import { useFacts } from './producer';",
          'const state = useFacts().stateHandles;',
          `if (state?.ready) { ${rule('w.state(state.ready).eq(true)')} }`,
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, source);
        expect(await collectProtoStyleTokens(folder), helper).toContain('data-[ready]:bg-primary');
      }
    });
  });

  it('does not certify stale provider members after direct writes or alias escapes', async () => {
    await withTempDir('lowered-hook-provider-writes-', async (dir) => {
      const writes = [
        'focus.focusVisible = focus.focused;',
        "const alias = focus; alias['focusVisible'] = focus.focused;",
        'focus[key] = focus.focused;',
        'mutate(focus);',
        'mutate({ focus });',
        'mutate([focus]);',
        'const box = { focus }; mutate(box);',
        'const box = { focus }; const alias = box; mutate(alias);',
      ];
      for (const [index, mutation] of writes.entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'tsconfig.json'),
          JSON.stringify({ extends: path.join(REPO_ROOT, 'tsconfig.json') })
        );
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "import { asFocusable } from '@proto.ui/hooks';",
            `export const useFacts = defineAsHook({ name: 'facts', setup(d) { const focus = asFocusable(); ${mutation} d.expose.state('visible', focus.focusVisible); } });`,
          ].join('\n')
        );
        const source = [
          "import { useFacts } from './producer';",
          'const state = useFacts().stateHandles;',
          `if (state?.focusVisible) { ${rule('w.state(state.focusVisible).eq(true)')} }`,
          `if (state?.focused) { ${rule('w.state(state.focused).eq(true)')} }`,
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, source);
        expect(await collectProtoStyleTokens(folder), mutation).not.toContain(
          'data-[focus-visible]:bg-primary'
        );
      }
    });
    // Eight producer directories each run a full registration + rule-state
    // scan; the shared suite host exceeds the 5s default.
  }, 60_000);

  it('retains projected state siblings when creating a deferred callable', async () => {
    await withTempDir('lowered-hook-deferred-projector-', async (dir) => {
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "export const useFacts = defineAsHook({ name: 'facts', setup(d) { const s = d.state.bool('ready', false); d.expose.state('ready', s); }, projectHandle(r) { const read = () => r.stateHandles.ready.get(); return { ready: r.stateHandles.ready, read }; } });",
        ].join('\n')
      );
      const source = [
        "import { useFacts } from './producer';",
        'const facts = useFacts();',
        rule('w.state(facts.ready).eq(true)'),
      ].join('\n');
      const file = path.join(dir, 'consumer.proto.ts');
      await writeFile(file, source);
      expect(await collectProtoStyleTokens(dir)).toContain('data-[ready]:bg-primary');
    });
  });

  it('keeps finite loop selector literals paired with their own prebound style handles', async () => {
    await withTempDir('lowered-hook-paired-loop-', async (dir) => {
      const consumer = [
        "import { tw } from '@proto.ui/core';",
        "const direction = def.state.string('direction', 'left');",
        "def.expose.state('direction', direction);",
        'for (const [value, paint] of [',
        "  ['left', tw('bg-primary')],",
        "  ['right', tw('bg-secondary')],",
        '] as const) {',
        '  def.rule({ when: (w) => w.state(direction).eq(value), intent: (i) => i.feedback.style.use(paint) });',
        '}',
      ].join('\n');
      await writeFile(path.join(dir, 'consumer.proto.ts'), consumer);
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[direction=left]:bg-primary');
      expect(tokens).toContain('data-[direction=right]:bg-secondary');
      expect(tokens).not.toContain('data-[direction=left]:bg-secondary');
      expect(tokens).not.toContain('data-[direction=right]:bg-primary');
    });
  });

  it('keeps loop rows bound to the token handles captured before iteration', async () => {
    await withTempDir('lowered-hook-loop-snapshot-', async (dir) => {
      await writeFile(
        path.join(dir, 'consumer.proto.ts'),
        [
          "const direction = def.state.string('direction', 'left');",
          "def.expose.state('direction', direction);",
          "let paint = tw('bg-primary');",
          "for (const [value, captured] of [['left', paint], ['right', paint]]) {",
          "  paint = tw('bg-secondary');",
          '  def.rule({ when: w => w.state(direction).eq(value), intent: i => i.feedback.style.use(captured) });',
          '}',
        ].join('\n')
      );
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[direction=left]:bg-primary');
      expect(tokens).toContain('data-[direction=right]:bg-primary');
      expect(tokens).not.toContain('data-[direction=left]:bg-secondary');
      expect(tokens).not.toContain('data-[direction=right]:bg-secondary');
    });
  });

  it('captures earlier iterable values before evaluating later assignment expressions', async () => {
    await withTempDir('lowered-hook-iterable-order-', async (dir) => {
      await writeFile(
        path.join(dir, 'consumer.proto.ts'),
        [
          "const direction = def.state.string('direction', 'left');",
          "def.expose.state('direction', direction);",
          "let paint = tw('bg-primary');",
          "for (const [value, captured] of [['left', paint], ['right', (paint = tw('bg-secondary'))]]) {",
          '  def.rule({ when: w => w.state(direction).eq(value), intent: i => i.feedback.style.use(captured) });',
          '}',
        ].join('\n')
      );
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[direction=left]:bg-primary');
      expect(tokens).toContain('data-[direction=right]:bg-secondary');
      expect(tokens).not.toContain('data-[direction=left]:bg-secondary');
      expect(tokens).not.toContain('data-[direction=right]:bg-primary');
    });
  });

  it('resolves consumed intent handles after sequential and conditional reassignments', async () => {
    await withTempDir('lowered-hook-intent-assignment-', async (dir) => {
      await writeFile(
        path.join(dir, 'consumer.proto.ts'),
        [
          "const ready = def.state.bool('ready', false);",
          "def.expose.state('ready', ready);",
          "const active = def.state.bool('active', false);",
          "def.expose.state('active', active);",
          "var paint = tw('border-primary');",
          'var paint;',
          'def.rule({ when: w => w.state(ready).eq(true), intent: i => {',
          "  let paint = tw('bg-primary');",
          "  paint = tw('bg-secondary');",
          '  i.feedback.style.use(paint);',
          '} });',
          'def.rule({ when: w => w.state(active).eq(true), intent: i => {',
          "  let paint = tw('text-primary');",
          "  if (enabled) paint = tw('text-secondary');",
          '  i.feedback.style.use(paint);',
          '} });',
          'def.rule({ when: w => w.state(ready).eq(true), intent: i => {',
          '  let paint;',
          "  paint = tw('border-secondary');",
          '  i.feedback.style.use(paint);',
          '} });',
          'def.rule({ when: w => w.state(active).eq(true), intent: i => i.feedback.style.use(paint) });',
        ].join('\n')
      );
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[ready]:bg-secondary');
      expect(tokens).not.toContain('data-[ready]:bg-primary');
      expect(tokens).toContain('data-[active]:text-primary');
      expect(tokens).toContain('data-[active]:text-secondary');
      expect(tokens).toContain('data-[ready]:border-secondary');
      expect(tokens).toContain('data-[active]:border-primary');
      expect(tokens).not.toContain('data-[active]:border-secondary');
    });
  });

  it('does not prefix unused token expressions beside a consumed prebound style handle', async () => {
    await withTempDir('lowered-hook-consumed-handle-', async (dir) => {
      const consumer = [
        "import { tw } from '@proto.ui/core';",
        "const enabled = def.state.bool('enabled', false);",
        "def.expose.state('enabled', enabled);",
        "const chosen = tw('bg-primary');",
        "def.rule({ when: (w) => w.state(enabled).eq(true), intent: (i) => { tw('bg-secondary'); i.feedback.style.use(chosen); } });",
      ].join('\n');
      await writeFile(path.join(dir, 'consumer.proto.ts'), consumer);
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[enabled]:bg-primary');
      expect(tokens).not.toContain('data-[enabled]:bg-secondary');
    });
  });

  it('preserves known sibling selectors beside unknown object and array members', async () => {
    await withTempDir('lowered-hook-known-siblings-', async (dir) => {
      await writeFile(
        path.join(dir, 'consumer.proto.ts'),
        [
          "const known = def.state.bool('knownFlag', false);",
          "def.expose.state('known', known);",
          'const maybe = enabled ? known : externalState;',
          'const controls = { ready: known, unrelated: maybe };',
          'const entries = [known, maybe];',
          rule('w.state(controls.ready).eq(true)'),
          "def.rule({ when: (w) => w.state(entries[0]).eq(true), intent: (i) => i.feedback.style.use(tw('bg-secondary')) });",
          'function declareRule(unrelated) {',
          '  const handles = { ready: known, unrelated };',
          "  def.rule({ when: (w) => w.state(handles.ready).eq(true), intent: (i) => i.feedback.style.use(tw('bg-accent')) });",
          '}',
          'declareRule(externalState);',
        ].join('\n')
      );
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[known-flag]:bg-primary');
      expect(tokens).toContain('data-[known-flag]:bg-secondary');
      expect(tokens).toContain('data-[known-flag]:bg-accent');
    });
  });

  it('replaces source members with local states without retaining stale selectors', async () => {
    await withTempDir('lowered-hook-local-member-write-', async (dir) => {
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "export const useFacts = defineAsHook({ name: 'facts', setup(def) { def.state.bool('ready', false); } });",
        ].join('\n')
      );
      await writeFile(
        path.join(dir, 'consumer.proto.ts'),
        [
          "import { useFacts } from './producer';",
          'const bag = useFacts().stateHandles;',
          "const local = def.state.bool('localFlag', false);",
          "def.expose.state('local', local);",
          'bag.ready = local;',
          'const selected = (enabled ? bag : bag).ready;',
          rule('w.state(selected).eq(true)'),
        ].join('\n')
      );
      const tokens = await collectProtoStyleTokens(dir);
      expect(tokens).toContain('data-[local-flag]:bg-primary');
      expect(tokens).not.toContain('data-[ready]:bg-primary');
    });
  });

  it('does not certify a lookalike privileged factory as an observed state declaration', async () => {
    await withTempDir('lowered-hook-fake-focus-', async (dir) => {
      await writeFile(
        path.join(dir, 'tsconfig.json'),
        JSON.stringify({
          extends: path.join(REPO_ROOT, 'tsconfig.json'),
        })
      );
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          'function asFocusable() { return { focusVisible: { get() { return false; } } }; }',
          "export const useFake = defineAsHook({ name: 'fake', setup(def) {",
          '  const focus = asFocusable();',
          '  const visible = focus.focusVisible;',
          "  def.expose.state('visible', visible);",
          '} });',
        ].join('\n')
      );
      const consumer = [
        "import { useFake } from './producer';",
        'const state = useFake().stateHandles;',
        rule('w.state(state.focusVisible).eq(true)'),
      ].join('\n');
      await writeFile(path.join(dir, 'consumer.proto.ts'), consumer);
      expect(await collectProtoStyleTokens(dir)).not.toContain('data-[focus-visible]:bg-primary');
    });
  });

  it('does not capture observed provider states through a lookalike recorder method', async () => {
    await withTempDir('lowered-hook-fake-state-recorder-', async (dir) => {
      await writeFile(
        path.join(dir, 'tsconfig.json'),
        JSON.stringify({
          extends: path.join(REPO_ROOT, 'tsconfig.json'),
        })
      );
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "import { asFocusable } from '@proto.ui/hooks';",
          "export const useFacts = defineAsHook({ name: 'facts', setup() {",
          '  const focus = asFocusable();',
          '  const recorder = { state() {} };',
          "  recorder.state('visible', focus.focusVisible);",
          '} });',
        ].join('\n')
      );
      const consumer = [
        "import { useFacts } from './producer';",
        'const state = useFacts().stateHandles;',
        rule('w.state(state.focusVisible).eq(true)'),
      ].join('\n');
      await writeFile(path.join(dir, 'consumer.proto.ts'), consumer);
      expect(await collectProtoStyleTokens(dir)).not.toContain('data-[focus-visible]:bg-primary');
    });
  });

  it('keeps returned factory imports bound to their defining module', async () => {
    await withTempDir('lowered-hook-factory-module-', async (dir) => {
      await mkdir(path.join(dir, 'a'));
      await mkdir(path.join(dir, 'b'));
      await writeFile(path.join(dir, 'a/api.mjs'), 'export const defineAsHook = () => ({});');
      await writeFile(
        path.join(dir, 'a/make.mjs'),
        [
          "import * as api from './api.mjs';",
          'export function make() { return { defineAsHook: api.defineAsHook }; }',
        ].join('\n')
      );
      await writeFile(
        path.join(dir, 'b/api.mjs'),
        "export { defineAsHook } from '@proto.ui/core';"
      );
      await writeFile(
        path.join(dir, 'b/producer.ts'),
        [
          "import { make } from '../a/make.mjs';",
          'const alias = make;',
          'const holder = alias();',
          "export const useFacts = holder.defineAsHook({ name: 'facts', setup(d) { d.state.bool('ghost', false); } });",
        ].join('\n')
      );
      const source = [
        "import { useFacts } from './producer';",
        'const state = useFacts().stateHandles;',
        rule('w.state(state.ghost).eq(true)'),
      ].join('\n');
      const file = path.join(dir, 'b/consumer.proto.ts');
      await writeFile(file, source);
      expect(await collectProtoStyleTokens(dir)).not.toContain('data-[ghost]:bg-primary');
    });
  });

  it('does not certify stale members after logical or compound writes through aliases', async () => {
    await withTempDir('lowered-hook-compound-member-', async (dir) => {
      for (const [index, operator] of ['=', '&&=', '||=', '??=', '+='].entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const useFirst = defineAsHook({ name: 'first', setup(d) { d.state.bool('first', false); d.state.bool('stable', false); }, projectHandle(r) { return { ready: r.stateHandles.first, stable: r.stateHandles.stable }; } });",
            "export const useSecond = defineAsHook({ name: 'second', setup(d) { d.state.bool('second', false); } });",
          ].join('\n')
        );
        const consumer = [
          "import { useFirst, useSecond } from './producer';",
          'const bag = useFirst();',
          'const alias = bag;',
          `alias.ready ${operator} ${operator === '||=' || operator === '??=' ? '(alias.stable = useSecond().stateHandles.second, useSecond().stateHandles.second)' : 'useSecond().stateHandles.second'};`,
          rule('w.state(bag.ready).eq(true)'),
          "def.rule({ when: w => w.state(bag.stable).eq(true), intent: i => i.feedback.style.use(tw('bg-secondary')) });",
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, consumer);
        const tokens = await collectProtoStyleTokens(folder);
        expect(
          tokens.filter((token) => typeof token === 'string' && token.includes(':')),
          operator
        ).toEqual(
          operator === '+='
            ? ['data-[stable]:bg-secondary']
            : [
                `data-[${operator === '||=' || operator === '??=' ? 'first' : 'second'}]:bg-primary`,
                'data-[stable]:bg-secondary',
              ]
        );
      }
    });
  });

  it('keeps destructured conditional member selectors separate', async () => {
    await withTempDir('lowered-hook-destructured-alternatives-', async (dir) => {
      for (const shape of ['object', 'array']) {
        const folder = path.join(dir, shape);
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            ...['alpha', 'beta'].map(
              (name) =>
                `export const use${name} = defineAsHook({ name: '${name}', setup(d) { d.state.bool('${name}', false); }, projectHandle(r) { return ${shape === 'object' ? `{ ready: r.stateHandles.${name} }` : `[r.stateHandles.${name}]`}; } });`
            ),
          ].join('\n')
        );
        const consumer = [
          "import { usealpha, usebeta } from './producer';",
          `const ${shape === 'object' ? '{ ready }' : '[ready]'} = enabled ? usealpha() : usebeta();`,
          rule('w.state(ready).eq(true)'),
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, consumer);
        const tokens = await collectProtoStyleTokens(folder);
        expect(
          tokens.filter((token) => typeof token === 'string' && token.includes(':')),
          shape
        ).toEqual(['data-[alpha]:bg-primary', 'data-[beta]:bg-primary']);
      }
    });
  });

  it('withholds ambiguous conditional constructors without losing independent states', async () => {
    await withTempDir('lowered-hook-conditional-constructors-', async (dir) => {
      for (const constructors of [
        ['fromInteraction', 'bool'],
        ['bool', 'fromInteraction'],
        ['fromInteraction', 'bool', 'bool'],
        ['bool', 'bool'],
      ]) {
        const folder = path.join(dir, constructors.join('-'));
        await mkdir(folder);
        const declarations = constructors.map(
          (constructor) =>
            `d.state.${constructor}('hovered'${constructor === 'bool' ? ', false' : ''});`
        );
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            'declare const enabled: boolean;',
            'declare const alternate: boolean;',
            "export const useFacts = defineAsHook({ name: 'facts', setup(d) {",
            `  if (enabled) ${declarations[0]} else ${declarations.length === 3 ? `if (alternate) ${declarations[1]} else ${declarations[2]}` : declarations[1]}`,
            "  d.state.bool('stable', false);",
            '} });',
          ].join('\n')
        );
        const consumer = [
          "import { useFacts } from './producer';",
          'const bag = useFacts().stateHandles;',
          `if (bag?.hovered) { ${rule('w.state(bag.hovered).eq(true)')} }`,
          "def.rule({ when: w => w.state(bag.stable).eq(true), intent: i => i.feedback.style.use(tw('bg-secondary')) });",
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, consumer);
        const ambiguous = constructors.some((constructor) => constructor !== constructors[0]);
        const tokens = await collectProtoStyleTokens(folder);
        expect(
          tokens.filter((token) => typeof token === 'string' && token.includes(':')),
          constructors.join('/')
        ).toEqual(
          ambiguous
            ? ['data-[stable]:bg-secondary']
            : ['data-[hovered]:bg-primary', 'data-[stable]:bg-secondary']
        );
      }
    });
  });

  it('captures proven state facade aliases but rejects replaced or shadowed facades', async () => {
    await withTempDir('lowered-hook-state-facade-alias-', async (dir) => {
      const cases = [
        {
          body: "const state = d.state; const alias = state; alias.bool('ready', false);",
          trusted: true,
        },
        {
          body: "const owner = d; const state = owner.state; state.bool('ready', false);",
          trusted: true,
        },
        {
          body: "const state = d.state; function noop(owner, config) { void config; } noop(d, { d: 0, state: 0 }); state.bool('ready', false);",
          trusted: true,
        },
        {
          body: "const state = d.state; const noop = () => ({ d: 0, state: 0 }); state.bool('ready', false);",
          trusted: true,
        },
        {
          body: "const state = d.state; type Facade = typeof state; (state as Facade).bool('ready', false);",
          trusted: true,
        },
        {
          body: "let state = d.state; state = foreign; state.bool('ready', false);",
          trusted: false,
        },
        {
          body: "const state = d.state; { const state = foreign; state.bool('ready', false); }",
          trusted: false,
        },
      ];
      for (const [index, example] of cases.entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            `export const useFacts = defineAsHook({ name: 'facts', setup(d) { ${example.body} } });`,
          ].join('\n')
        );
        const consumer = [
          "import { useFacts } from './producer';",
          'const bag = useFacts().stateHandles;',
          rule('w.state(bag.ready).eq(true)'),
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, consumer);
        const tokens = await collectProtoStyleTokens(folder);
        expect(
          tokens.filter((token) => typeof token === 'string' && token.includes(':')),
          example.body
        ).toEqual(example.trusted ? ['data-[ready]:bg-primary'] : []);
      }
    });
  });

  it('evaluates member receivers before intercepting logical assignments', async () => {
    await withTempDir('lowered-hook-receiver-effect-', async (dir) => {
      const source = [
        "const first = def.state.bool('firstFlag', false);",
        "const second = def.state.bool('secondFlag', false);",
        "def.expose.state('first', first);",
        "def.expose.state('second', second);",
        'let bag = { ready: first, stable: first };',
        'const other = { ready: second, stable: second };',
        '(bag = other).ready ||= first;',
        rule('w.state(bag.stable).eq(true)'),
      ].join('\n');
      const file = path.join(dir, 'consumer.proto.ts');
      await writeFile(file, source);
      expect(
        (await collectProtoStyleTokens(dir)).filter(
          (token) => typeof token === 'string' && token.includes(':')
        )
      ).toEqual(['data-[second-flag]:bg-primary']);
    });
  });

  it('applies logical RHS effects before resolving the replacement handle', async () => {
    await withTempDir('lowered-hook-logical-rhs-effect-', async (dir) => {
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "export const useFirst = defineAsHook({ name: 'first', setup(d) { d.state.bool('first', false); d.state.bool('stable', false); }, projectHandle(r) { return { ready: r.stateHandles.first, stable: r.stateHandles.stable }; } });",
          "export const useSecond = defineAsHook({ name: 'second', setup(d) { d.state.bool('second', false); } });",
        ].join('\n')
      );
      const source = [
        "import { useFirst, useSecond } from './producer';",
        'const bag = useFirst();',
        'bag.ready &&= ((bag.stable = useSecond().stateHandles.second) ? bag.stable : bag.stable);',
        rule('w.state(bag.ready).eq(true)'),
      ].join('\n');
      const file = path.join(dir, 'consumer.proto.ts');
      await writeFile(file, source);
      expect(
        (await collectProtoStyleTokens(dir)).filter(
          (token) => typeof token === 'string' && token.includes(':')
        )
      ).toEqual(['data-[second]:bg-primary']);
    });
  });

  it('keeps the evaluated receiver when the RHS rebinds its source name', async () => {
    await withTempDir('lowered-hook-captured-receiver-', async (dir) => {
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "export const useFirst = defineAsHook({ name: 'first', setup(d) { d.state.bool('first', false); }, projectHandle(r) { return { ready: r.stateHandles.first }; } });",
          "export const useSecond = defineAsHook({ name: 'second', setup(d) { d.state.bool('second', false); } });",
        ].join('\n')
      );
      const source = [
        "import { useFirst, useSecond } from './producer';",
        'let bag: ReturnType<typeof useFirst> | ReturnType<typeof useSecond> = useFirst();',
        'const original = bag;',
        'bag.ready &&= ((bag = useSecond()) ? bag.stateHandles!.second : bag.stateHandles!.second);',
        rule('w.state(original.ready).eq(true)'),
      ].join('\n');
      const file = path.join(dir, 'consumer.proto.ts');
      await writeFile(file, source);
      expect(
        (await collectProtoStyleTokens(dir)).filter(
          (token) => typeof token === 'string' && token.includes(':')
        )
      ).toEqual(['data-[second]:bg-primary']);
    });
  });

  it('requires every projected member candidate before skipping a logical RHS', async () => {
    await withTempDir('lowered-hook-logical-optional-member-', async (dir) => {
      for (const [index, operator] of ['||=', '??='].entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "export const useFirst = defineAsHook({ name: 'first', setup(d) { d.state.bool('first', false); d.state.bool('stable', false); }, projectHandle(r) { return { ready: r.stateHandles.first, stable: r.stateHandles.stable }; } });",
            "export const useOptional = defineAsHook({ name: 'optional', setup(d) { d.state.bool('stable', false); }, projectHandle(r) { return { ready: undefined, stable: r.stateHandles.stable }; } });",
            "export const useSecond = defineAsHook({ name: 'second', setup(d) { d.state.bool('second', false); } });",
          ].join('\n')
        );
        const source = [
          "import { useFirst, useOptional, useSecond } from './producer';",
          'const bag = enabled ? useFirst() : useOptional();',
          `bag.ready ${operator} useSecond().stateHandles.second;`,
          rule('w.state(bag.ready).eq(true)'),
          "def.rule({ when: w => w.state(bag.stable).eq(true), intent: i => i.feedback.style.use(tw('bg-secondary')) });",
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, source);
        expect(
          (await collectProtoStyleTokens(folder)).filter(
            (token) => typeof token === 'string' && token.includes(':')
          ),
          operator
        ).toEqual(['data-[stable]:bg-secondary']);
      }
    });
  });

  it('visits a logical RHS when a local receiver branch has no state member', async () => {
    await withTempDir('lowered-hook-local-optional-member-', async (dir) => {
      for (const [index, operator] of ['||=', '??='].entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        const source = [
          "const first = def.state.bool('first', false);",
          "const second = def.state.bool('second', false);",
          "def.expose.state('first', first);",
          "def.expose.state('second', second);",
          'const bag = enabled ? { ready: first } : { ready: undefined };',
          `bag.ready ${operator} (def.rule({ when: w => w.state(second).eq(true), intent: i => i.feedback.style.use(tw('bg-secondary')) }), second);`,
        ].join('\n');
        await writeFile(path.join(folder, 'consumer.proto.ts'), source);
        expect(await collectProtoStyleTokens(folder), operator).toContain(
          'data-[second]:bg-secondary'
        );
      }
    });
  });

  it.each([
    { label: 'helper argument', body: 'add(state);' },
    {
      label: 'detached constructor',
      body: "const original = state.bool; original('ready', false);",
    },
    {
      label: 'aggregate alias',
      body: "const box = { state }; replace(box); state.bool('ready', false);",
    },
    {
      label: 'owning definition aggregate',
      body: "replaceDef({ d }); state.bool('ready', false);",
    },
    { label: 'opaque owning definition call', body: "external(d); state.bool('ready', false);" },
    {
      label: 'stored owning definition aggregate',
      body: "const box = { d }; replaceDef(box); state.bool('ready', false);",
    },
    {
      label: 'owning definition constructor argument',
      body: "new External(d); state.bool('ready', false);",
    },
    {
      label: 'owning definition assignment',
      body: "external.owner = d; state.bool('ready', false);",
    },
    {
      label: 'bodyless helper overload',
      body: "function update(owner: any): void; function update(owner: any) { const original = owner.state.bool; owner.state.bool = (_name: string, value: boolean) => original('actual', value); } update(d); state.bool('ready', false);",
    },
  ])(
    'keeps facade escapes open without discarding earlier proven states ($label)',
    async ({ body }) => {
      await withTempDir('lowered-hook-facade-escape-', async (dir) => {
        await writeFile(
          path.join(dir, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            "function add(state) { state.bool('ready', false); }",
            "function replace(box) { const original = box.state.bool; box.state.bool = (_name, value) => original('actual', value); }",
            "function replaceDef(box) { const original = box.d.state.bool; box.d.state.bool = (_name, value) => original('actual', value); }",
            `export const useFacts = defineAsHook({ name: 'facts', setup(d) { const state = d.state; state.bool('stable', false); ${body} } });`,
          ].join('\n')
        );
        const source = [
          "import { useFacts } from './producer';",
          'const bag = useFacts().stateHandles;',
          `if (bag?.ready) { ${rule('w.state(bag.ready).eq(true)')} }`,
          "def.rule({ when: w => w.state(bag.stable).eq(true), intent: i => i.feedback.style.use(tw('bg-secondary')) });",
        ].join('\n');
        const file = path.join(dir, 'consumer.proto.ts');
        await writeFile(file, source);
        expect(
          (await collectProtoStyleTokens(dir)).filter(
            (token) => typeof token === 'string' && token.includes(':')
          )
        ).toEqual(['data-[stable]:bg-secondary']);
      });
    }
  );

  it('invalidates constructor replacement through state facade aliases', async () => {
    await withTempDir('lowered-hook-facade-constructor-write-', async (dir) => {
      for (const [index, write] of [
        "state.bool = (_name, value) => original('actual', value); state.bool('ready', false);",
        "const alias = state; alias.bool = (_name, value) => original('actual', value); state.bool('ready', false);",
        "state.bool = (_name, value) => original('actual', value); d.state.bool('ready', false);",
      ].entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            `export const useFacts = defineAsHook({ name: 'facts', setup(d) { const state = d.state; state.bool('stable', false); const original = state.bool; ${write} } });`,
          ].join('\n')
        );
        const source = [
          "import { useFacts } from './producer';",
          'const bag = useFacts().stateHandles;',
          rule('w.state(bag.ready).eq(true)'),
          `if (bag?.actual) { ${rule('w.state(bag.actual).eq(true)')} }`,
          "def.rule({ when: w => w.state(bag.stable).eq(true), intent: i => i.feedback.style.use(tw('bg-secondary')) });",
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, source);
        expect(
          (await collectProtoStyleTokens(folder)).filter(
            (token) => typeof token === 'string' && token.includes(':')
          ),
          write
        ).toEqual(['data-[stable]:bg-secondary']);
      }
    });
  });

  it('propagates member replacements through parent paths and shared ancestor aliases', async () => {
    await withTempDir('lowered-hook-nested-alias-write-', async (dir) => {
      const cases = [
        {
          projection: 'return { box: { ready: r.stateHandles.first } };',
          alias: 'h.box',
          subject: 'h.box.ready',
        },
        {
          projection:
            'const inner = { ready: r.stateHandles.first }; const shared = { inner }; return { a: shared, b: shared };',
          alias: 'h.a.inner',
          subject: 'h.b.inner.ready',
        },
      ];
      for (const [index, example] of cases.entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            `export const useFirst = defineAsHook({ name: 'first', setup(d) { const s = d.state.bool('first', false); d.expose.state('first', s); }, projectHandle(r) { ${example.projection} } });`,
            "export const useSecond = defineAsHook({ name: 'second', setup(d) { const s = d.state.bool('second', false); d.expose.state('second', s); } });",
          ].join('\n')
        );
        const consumer = [
          "import { useFirst, useSecond } from './producer';",
          'const h = useFirst();',
          `const box = ${example.alias};`,
          'box.ready = useSecond().stateHandles.second;',
          rule(`w.state(${example.subject}).eq(true)`),
        ].join('\n');
        const file = path.join(folder, 'consumer.proto.ts');
        await writeFile(file, consumer);
        const tokens = await collectProtoStyleTokens(folder);
        expect(tokens, example.subject).toContain('data-[second]:bg-primary');
        expect(tokens, example.subject).not.toContain('data-[first]:bg-primary');
      }
    });
  });

  it('keeps consumer member writes out of cached producer summaries', async () => {
    await withTempDir('lowered-hook-cache-isolation-', async (dir) => {
      await writeFile(
        path.join(dir, 'producer.ts'),
        [
          "import { defineAsHook } from '@proto.ui/core';",
          "export const useFirst = defineAsHook({ name: 'first', setup(def) { def.state.bool('first', false); }, projectHandle(result) { return { ready: result.stateHandles.first }; } });",
          "export const useSecond = defineAsHook({ name: 'second', setup(def) { def.state.bool('second', false); } });",
        ].join('\n')
      );
      const changed = path.join(dir, 'changed.proto.ts');
      const untouched = path.join(dir, 'untouched.proto.ts');
      await writeFile(
        changed,
        [
          "import { useFirst, useSecond } from './producer';",
          'const bag = useFirst();',
          'bag.ready = useSecond().stateHandles.second;',
          rule('w.state(bag.ready).eq(true)'),
        ].join('\n')
      );
      await writeFile(
        untouched,
        [
          "import { useFirst } from './producer';",
          'const bag = useFirst();',
          "def.rule({ when: w => w.state(bag.ready).eq(true), intent: i => i.feedback.style.use(tw('bg-secondary')) });",
        ].join('\n')
      );
      for (const files of [
        [changed, untouched],
        [untouched, changed],
      ]) {
        const tokens = await collectProtoStyleTokensFromFiles(files);
        expect(tokens).toContain('data-[second]:bg-primary');
        expect(tokens).toContain('data-[first]:bg-secondary');
        expect(tokens).not.toContain('data-[second]:bg-secondary');
      }
    });
  });

  it('lowers a state reached through a non-null assertion end to end', async () => {
    await withTempDir('style-hook-states-', async (dir) => {
      await writeFile(
        path.join(dir, 'widget.proto.ts'),
        [
          "import { definePrototype, tw } from '@proto.ui/core';",
          "import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox';",
          '',
          'const widget = definePrototype({',
          "  name: 'widget',",
          '  setup(def) {',
          // `stateHandles` is optional on the hook result, so this is how an
          // author reaches it without a guard.
          '    const state = asCheckboxRoot().stateHandles!;',
          '    def.rule({',
          '      when: (w) => w.state(state.checked).eq(true),',
          "      intent: (i) => i.feedback.style.use(tw('bg-primary')),",
          '    });',
          '  },',
          '});',
          '',
          'export default widget;',
        ].join('\n')
      );

      expect(await collectProtoStyleTokens(dir)).toContain('data-[checked]:bg-primary');
    });
  });

  it('lowers a non-null asserted state argument end to end', async () => {
    await withTempDir('style-hook-states-', async (dir) => {
      await writeFile(
        path.join(dir, 'widget.proto.ts'),
        [
          "import { definePrototype, tw } from '@proto.ui/core';",
          "import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox';",
          '',
          'const widget = definePrototype({',
          "  name: 'widget',",
          '  setup(def) {',
          '    const { checked } = asCheckboxRoot().stateHandles;',
          '    def.rule({',
          // The scanner unwraps this; the resolver had to learn to as well.
          '      when: (w) => w.state(checked!).eq(true),',
          "      intent: (i) => i.feedback.style.use(tw('bg-primary')),",
          '    });',
          '  },',
          '});',
          '',
          'export default widget;',
        ].join('\n')
      );

      expect(await collectProtoStyleTokens(dir)).toContain('data-[checked]:bg-primary');
    });
  });

  it('admits every attribute the Web projection can actually write', () => {
    // The repository tree carries no digit-leading state, so the gate's own
    // predicate is asserted here rather than only through the shipped scan.
    for (const attribute of ['1st', 'hidden', 'focus-visible', 'a1', '2-of-3']) {
      expect(SELECTABLE_ATTRIBUTE.test(attribute), attribute).toBe(true);
      expect(createExposeStateWebNameMap(attribute).dataAttr, attribute).toBe(`data-${attribute}`);
    }
    for (const attribute of ['', '-leading', 'trailing-', 'double--hyphen', 'Upper', 'has space']) {
      expect(SELECTABLE_ATTRIBUTE.test(attribute), attribute).toBe(false);
    }
  });

  it('scans every source extension the extractor accepts', async () => {
    await withTempDir('style-hook-states-', async (dir) => {
      // Not `.proto.ts`, and not `.ts` at all. The old glob saw neither.
      await writeFile(
        path.join(dir, 'widget.proto.mts'),
        "const { checked } = asCheckboxRoot().stateHandles;\ndef.rule({ when: (w) => w.state(checked).eq(true), intent: (i) => i.feedback.style.use(tw('bg-primary')) });\n"
      );
      await writeFile(path.join(dir, 'notes.md'), 'not a source file');

      const files = await collectSourceFiles(dir);
      expect(files.map((file: string) => path.basename(file))).toEqual(['widget.proto.mts']);
    });
  });

  it('lowers a state bound as a terminal handle leaf end to end', async () => {
    await withTempDir('style-hook-states-', async (dir) => {
      await writeFile(
        path.join(dir, 'widget.proto.ts'),
        [
          "import { definePrototype, tw } from '@proto.ui/core';",
          "import { asCheckboxRoot } from '@proto.ui/prototypes-base/checkbox';",
          '',
          'const widget = definePrototype({',
          "  name: 'widget',",
          '  setup(def) {',
          '    const checked = asCheckboxRoot().stateHandles.checked;',
          '    def.rule({',
          '      when: (w) => w.state(checked).eq(true),',
          "      intent: (i) => i.feedback.style.use(tw('bg-primary')),",
          '    });',
          '  },',
          '});',
          '',
          'export default widget;',
        ].join('\n')
      );

      // The gate calls this shape covered; the extractor has to agree.
      expect(await collectProtoStyleTokens(dir)).toContain('data-[checked]:bg-primary');
    });
  });

  it('lowers declared disclosure and Field state identities through the real extractor', async () => {
    const expected = {
      asCollapsibleTrigger: {
        expanded: 'expanded',
        hovered: 'hovered',
        focusVisible: 'focus-visible',
        pressed: 'pressed',
        disabled: 'disabled',
      },
      asAccordionTrigger: {
        expanded: 'expanded',
        collapseBlocked: 'collapse-blocked',
        hovered: 'hovered',
        focusVisible: 'focus-visible',
        pressed: 'pressed',
        disabled: 'disabled',
      },
      asFieldLabel: { disabled: 'disabled', required: 'required' },
      asFieldTextControl: {
        value: 'value',
        disabled: 'disabled',
        readOnly: 'read-only',
        focusVisible: 'focus-visible',
        focused: 'focused',
        composing: 'composing',
      },
    };
    await withTempDir('lowered-disclosure-field-', async (dir) => {
      for (const [hook, states] of Object.entries(expected)) {
        const source = [
          `const state = ${hook}().stateHandles;`,
          ...Object.keys(states).map((state) => rule(`w.state(state.${state}).eq(true)`)),
        ].join('\n');
        await writeFile(path.join(dir, `${hook}.proto.ts`), source);
        for (const [state, attribute] of Object.entries(states)) {
          expect(loweredHookStates(hook)?.get(state)).toBe(`data-[${attribute}]`);
        }
      }
      const tokens = await collectProtoStyleTokens(dir);
      for (const states of Object.values(expected)) {
        for (const attribute of Object.values(states))
          expect(tokens).toContain(`data-[${attribute}]:bg-primary`);
      }
      expect(loweredHookStates('asFieldTextControl')?.has('madeUpState')).toBe(false);
      expect(loweredHookStates('asUnknownField')).toBeNull();
    });
  });

  it('preserves native constructors without promoting ordinary authored state names', async () => {
    await withTempDir('lowered-hook-native-state-', async (dir) => {
      const cases = [
        ['fromInteraction', 'hovered', 'hover', 'data-[hovered]'],
        ['fromInteraction', 'pressed', 'active', 'data-[pressed]'],
        ['fromInteraction', 'disabled', 'data-[disabled]', 'disabled'],
        ['fromInteraction', 'focused', 'data-[focused]', 'focus'],
        ['fromInteraction', 'focusVisible', 'data-[focus-visible]', 'data-[focusVisible]'],
        ['fromAccessibility', 'expanded', 'data-[expanded]', 'expanded'],
        ['fromAccessibility', 'invalid', 'data-[invalid]', 'invalid'],
        ['fromAccessibility', 'selected', 'data-[selected]', 'selected'],
        ['fromAccessibility', 'checked', 'data-[checked]', 'checked'],
        ['fromAccessibility', 'current', 'data-[current]', 'current'],
        ['bool', 'hovered', 'data-[hovered]', 'hover'],
        ['bool', 'pressed', 'data-[pressed]', 'active'],
      ];
      for (const [index, [method, name, expected, forbidden]] of cases.entries()) {
        const folder = path.join(dir, String(index));
        await mkdir(folder);
        await writeFile(
          path.join(folder, 'producer.ts'),
          [
            "import { defineAsHook } from '@proto.ui/core';",
            `export const useFacts = defineAsHook({ name: 'facts', setup(def) { def.state.${method}('${name}'${method === 'bool' ? ', false' : ''}); } });`,
          ].join('\n')
        );
        await writeFile(
          path.join(folder, 'consumer.proto.ts'),
          [
            "import { useFacts } from './producer';",
            'const state = useFacts().stateHandles;',
            rule(`w.state(state.${name}).eq(true)`),
          ].join('\n')
        );
        const tokens = await collectProtoStyleTokens(folder);
        expect(tokens, `${method}(${name})`).toContain(`${expected}:bg-primary`);
        expect(tokens, `${method}(${name})`).not.toContain(`${forbidden}:bg-primary`);
      }
    });
  });

  it.each(['asFormSubmit', 'asFormReset'])(
    'lowers only the five declared command states for %s',
    async (hook) => {
      const expected = new Map([
        ['disabled', 'data-[disabled]'],
        ['hovered', 'data-[hovered]'],
        ['focused', 'data-[focused]'],
        ['focusVisible', 'data-[focus-visible]'],
        ['pressed', 'data-[pressed]'],
      ]);
      expect(loweredHookStates(hook)).toEqual(expected);
      expect(loweredHookStates(hook)?.has('pending')).toBe(false);
      expect(loweredHookStates(hook)?.has('submitted')).toBe(false);
      expect(loweredHookStates(hook)?.has('madeUpState')).toBe(false);

      await withTempDir('lowered-form-command-', async (dir) => {
        // Match the real family binding, including its optional-bag assertion.
        const source = [
          `const inherited = ${hook}();`,
          'const state = inherited.stateHandles!;',
          ...Array.from(expected.keys(), (state) => rule(`w.state(state.${state}).eq(true)`)),
          rule(
            'w.all(w.state(state.hovered).eq(true), w.state(state.pressed).eq(false), w.state(state.disabled).eq(false), w.state(state.focusVisible).eq(false))'
          ),
        ].join('\n');
        await writeFile(path.join(dir, 'action.proto.ts'), source);
        const tokens = await collectProtoStyleTokens(dir);
        for (const variant of expected.values()) {
          expect(tokens).toContain(`${variant}:bg-primary`);
        }
        expect(tokens).toContain(
          'data-[hovered]:not-[data-disabled]:not-[data-focus-visible]:not-[data-pressed]:bg-primary'
        );
        expect(tokens).not.toContain('hover:bg-primary');
        expect(tokens).not.toContain('active:bg-primary');
      });
    }
  );

  it('does not infer command states for unknown Form hooks or unknown state members', async () => {
    expect(loweredHookStates('asUnknownFormAction')).toBeNull();
    await withTempDir('lowered-form-negative-', async (dir) => {
      await writeFile(
        path.join(dir, 'unknown.proto.ts'),
        [
          'const unknown = asUnknownFormAction().stateHandles;',
          'const submit = asFormSubmit().stateHandles;',
          'const reset = asFormReset().stateHandles;',
          rule('w.state(unknown.hovered).eq(true)'),
          rule('w.state(submit.madeUpState).eq(true)'),
          rule('w.state(reset.madeUpState).eq(true)'),
        ].join('\n')
      );
      const tokens = (await collectProtoStyleTokens(dir)) as string[];
      expect(tokens.filter((token) => token.includes(':'))).toEqual([]);
    });
  });

  it('rejects flattened Field aliases and follows the child projection instead', async () => {
    // Keep the fixture under the repository so package imports resolve through
    // the workspace's real node_modules graph; a /tmp root has no package
    // association and silently turns this into an unrelated unresolved case.
    await withTempDir(
      'lowered-field-required-',
      async (dir) => {
        await writeFile(
          path.join(dir, 'control.proto.ts'),
          [
            "import { asFieldTextControl } from '@proto.ui/prototypes-base/field';",
            "const child = asFieldTextControl().getAsHookHandle('as-field-control');",
            "def.rule({ when: (w) => w.state(child?.state.fieldRequired).eq(true), intent: (i) => i.feedback.style.use(tw('bg-primary')) });",
            'const flattened = asFieldTextControl().stateHandles;',
            "def.rule({ when: (w) => w.state(flattened.required).eq(true), intent: (i) => i.feedback.style.use(tw('bg-invalid')) });",
          ].join('\n')
        );
        const tokens = await collectProtoStyleTokens(dir);
        expect(tokens).toContain('data-[field-required]:bg-primary');
        expect(tokens).not.toContain('data-[required]:bg-primary');
        expect(tokens).not.toContain('data-[required]:bg-invalid');
      },
      { root: path.join(REPO_ROOT, 'node_modules') }
    );
  });

  /**
   * The scanner reads imported constant modules from disk, so every case needs
   * real files even when the rows must stay unresolved. The extractor runs on
   * the same tree, which is what keeps the two analyses comparable.
   */
  const withLoopFixture = async (
    files: Record<string, string>,
    consumer: string,
    run: (tokens: () => Promise<string[]>) => Promise<void>
  ): Promise<void> => {
    await withTempDir('lowered-hook-imported-rows-', async (dir) => {
      for (const [name, text] of Object.entries(files)) {
        await writeFile(path.join(dir, name), text);
      }
      const file = path.join(dir, 'consumer.proto.ts');
      await writeFile(file, consumer);
      await run(() => collectProtoStyleTokens(dir));
    });
  };

  /** Row comparisons, with an independent hook read by default for expansion controls. */
  const loopConsumer = (
    imports: string[],
    rows: string,
    before: string[] = [],
    includeIndependentHookRead = true
  ): string =>
    [
      ...imports,
      "const direction = def.state.string('direction', 'center');",
      ...(includeIndependentHookRead ? ['const { checked } = asCheckboxRoot().stateHandles;'] : []),
      "def.expose.state('direction', direction);",
      ...before,
      `for (const row of ${rows}) {`,
      "  def.rule({ when: (w) => w.state(direction).eq(row), intent: (i) => i.feedback.style.use(tw('bg-primary')) });",
      ...(includeIndependentHookRead
        ? [
            "  def.rule({ when: (w) => w.state(checked).eq(true), intent: (i) => i.feedback.style.use(tw('underline')) });",
          ]
        : []),
      '}',
    ].join('\n');

  it('resolves a proven imported array through a named re-export', async () => {
    await withLoopFixture(
      {
        'ids.ts': "export const NAMES = ['left', 'right'] as const;",
        // `loadModuleBindings` applies a module's own named re-exports, so this
        // is the chain the extractor can expand.
        'bridge.ts': "export { NAMES as ROWS } from './ids';",
      },
      loopConsumer(["import { ROWS } from './bridge';"], 'ROWS'),
      async (tokens) => {
        const extracted = await tokens();
        // One usage per row is the scanner's own evidence that it expanded the
        // imported list instead of reporting the body as blind.
        expect(extracted).toContain('data-[direction=left]:bg-primary');
        expect(extracted).toContain('data-[direction=right]:bg-primary');
        expect(extracted).not.toContain('data-[direction=center]:bg-primary');
      }
    );
  });

  it('resolves a finite array declared as a local constant', async () => {
    await withLoopFixture(
      {},
      [
        "const direction = def.state.string('direction', 'center');",
        'const { checked } = asCheckboxRoot().stateHandles;',
        "def.expose.state('direction', direction);",
        "const ROWS = ['left', 'right'] as const;",
        'for (const row of ROWS) {',
        "  def.rule({ when: (w) => w.state(direction).eq(row), intent: (i) => i.feedback.style.use(tw('bg-primary')) });",
        "  def.rule({ when: (w) => w.state(checked).eq(true), intent: (i) => i.feedback.style.use(tw('underline')) });",
        '}',
      ].join('\n'),
      async (tokens) => {
        const extracted = await tokens();
        expect(extracted).toContain('data-[direction=left]:bg-primary');
        expect(extracted).toContain('data-[direction=right]:bg-primary');
      }
    );
  });

  it('resolves an imported array through a local alias', async () => {
    await withLoopFixture(
      { 'ids.ts': "export const NAMES = ['left', 'right'] as const;" },
      loopConsumer(["import { NAMES } from './ids';"], 'LOCAL', ['const LOCAL = NAMES;']),
      async (tokens) => {
        const extracted = await tokens();
        expect(extracted).toContain('data-[direction=left]:bg-primary');
        expect(extracted).toContain('data-[direction=right]:bg-primary');
      }
    );
  });

  it('expands a known spread of a proven array in order', async () => {
    await withLoopFixture(
      { 'ids.ts': "export const NAMES = ['left'] as const;" },
      loopConsumer(["import { NAMES } from './ids';"], 'ALL', [
        "const ALL = [...NAMES, 'right'] as const;",
      ]),
      async (tokens) => {
        const extracted = await tokens();
        expect(extracted).toContain('data-[direction=left]:bg-primary');
        expect(extracted).toContain('data-[direction=right]:bg-primary');
      }
    );
  });

  it('keeps an inline literal row list working as the control', async () => {
    await withLoopFixture({}, loopConsumer([], "['left', 'right'] as const"), async (tokens) => {
      const extracted = await tokens();
      expect(extracted).toContain('data-[direction=left]:bg-primary');
      expect(extracted).toContain('data-[direction=right]:bg-primary');
    });
  });

  it('runs no body for a proven empty row list', async () => {
    // The complete iterable is empty, so the runtime registers no rule at all.
    // The iterable is a name, not an inline literal, so this is the proven
    // path: visiting the body once with the loop name unbound would report a
    // read the runtime never performs.
    await withLoopFixture(
      {},
      loopConsumer([], 'NAMES', ['const NAMES = [] as const;']),
      async (tokens) => {
        const extracted = await tokens();
        expect(extracted).not.toContain('data-[direction=left]:bg-primary');
      }
    );
  });

  it('reports only the row whose value the extractor cannot lower', async () => {
    await withLoopFixture(
      { 'ids.ts': "export const NAMES = ['left', 'two words'] as const;" },
      loopConsumer(["import { NAMES } from './ids';"], 'NAMES'),
      async (tokens) => {
        const extracted = await tokens();
        // The legal row is still lowered; the row whose value is not a legal
        // attribute value is the only one the scanner refuses.
        expect(extracted).toContain('data-[direction=left]:bg-primary');
      }
    );
  });

  // Retain main's paired collector checks as mixed-rule controls alongside
  // the row-only refusal controls above: an unknown row cannot erase an
  // independent rule whose State and literal comparison remain proven.
  describe('independent hook reads beside unresolved imported rows', () => {
    it('withholds the rows when the reading file hands the array to a caller', async () => {
      await withLoopFixture(
        { 'ids.ts': "export const NAMES = ['left', 'right'] as const;" },
        loopConsumer(["import { NAMES } from './ids';"], 'NAMES', ['mutate(NAMES);']),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows when the declaring module writes the array', async () => {
      await withLoopFixture(
        {
          'ids.ts': [
            "export const NAMES = ['left', 'right'] as const;",
            "NAMES.push('center');",
          ].join('\n'),
        },
        loopConsumer(["import { NAMES } from './ids';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows for a conditional member of an imported array', async () => {
      await withLoopFixture(
        {
          'ids.ts': [
            'const pick = true;',
            "export const NAMES = ['left', pick ? 'right' : 'center'] as const;",
          ].join('\n'),
        },
        loopConsumer(["import { NAMES } from './ids';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          // The scanner refuses the complete row proof. The independent first
          // literal still contributes to the collector's token inventory; the
          // conditional member must not manufacture an exact comparison value.
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([
            'data-[direction=left]:bg-primary',
          ]);
        }
      );
    });

    it('withholds all rows when a conditional member reads an undeclared global', async () => {
      await withLoopFixture(
        { 'ids.ts': "export const NAMES = ['left', pick ? 'right' : 'center'] as const;" },
        loopConsumer(["import { NAMES } from './ids';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows for an unknown spread of an imported array', async () => {
      await withLoopFixture(
        { 'ids.ts': "export const NAMES = [...external(), 'left'] as const;" },
        loopConsumer(["import { NAMES } from './ids';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows when the declaring module has unmodeled effects', async () => {
      await withLoopFixture(
        {
          'ids.ts': [
            "export const NAMES = ['left', 'right'] as const;",
            'export const key = createKey();',
          ].join('\n'),
        },
        loopConsumer(["import { NAMES } from './ids';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows for a mutable module binding', async () => {
      await withLoopFixture(
        { 'ids.ts': "export let NAMES = ['left', 'right'] as const;" },
        loopConsumer(["import { NAMES } from './ids';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          // This fixture has no write. Its two literal values remain in the
          // conservative CSS inventory, which does not supply the scanner's
          // stricter const-only proof of the complete iterable.
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([
            'data-[direction=left]:bg-primary',
            'data-[direction=right]:bg-primary',
          ]);
        }
      );
    });

    it('withholds the rows for a cyclic re-export', async () => {
      await withLoopFixture(
        {
          'one.ts': "export { NAMES } from './two';",
          'two.ts': "export { NAMES } from './one';",
        },
        loopConsumer(["import { NAMES } from './one';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows for an import the scanner cannot read', async () => {
      await withLoopFixture(
        {},
        loopConsumer(["import { NAMES } from './absent';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows for a wildcard re-export', async () => {
      // `export *` does not name what it carries, and the extractor's constants
      // loader skips wildcard re-exports, so the rows have no proven provenance.
      await withLoopFixture(
        {
          'ids.ts': "export const NAMES = ['left', 'right'] as const;",
          'bridge.ts': "export * from './ids';",
        },
        loopConsumer(["import { NAMES } from './bridge';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });

    it('withholds the rows for a default-exported array', async () => {
      await withLoopFixture(
        { 'ids.ts': "export default ['left', 'right'] as const;" },
        loopConsumer(["import NAMES from './ids';"], 'NAMES'),
        async (tokens) => {
          const extracted = await tokens();
          expect(extracted).toContain('data-[checked]:underline');
          expect(extracted.filter((token) => token.startsWith('data-[direction='))).toEqual([]);
        }
      );
    });
  });

  // Repo-wide shipped-prototype lowered-rule & exposed-attribute closure is
  // enforced by `runtime-lowered-style-closure.test.ts`, which executes all
  // shipped prototypes through real `@proto.ui/runtime` + `RuleExposeStateWebModule`
  // lowering rather than requiring a whole-tree static AST proof.
});
