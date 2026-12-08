import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { createHookSourceSummaryContext } from '../src/services/hook-source-summary';
import { scanRuleStateReadInventory } from '../src/services/lowered-hook-coverage';
import { createPrivateStyleHandleMapProof } from '../src/services/private-style-handle-map-proof';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

async function observe({
  call = 'paint(def);',
  helperBody = `
    for (const profile of ['nova', 'mira'] as const) {
      def.rule({
        when: (w) => w.state(active).eq(profile),
        intent: (i) => i.feedback.style.use(TABLE[profile]),
      });
    }
  `,
  helperLocalExtra = '',
}: {
  call?: string;
  helperBody?: string;
  helperLocalExtra?: string;
}) {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-wave9-style-map-')));
  try {
    await writeFile(
      path.join(directory, 'tsconfig.json'),
      JSON.stringify({ extends: path.join(ROOT, 'tsconfig.json') })
    );
    await writeFile(
      path.join(directory, 'producer.ts'),
      `
        import { defineAsHook } from '@proto.ui/core';
        export const asProfile = defineAsHook({
          name: 'wave9-style-map-profile',
          setup(def) {
            def.state.enum('profile', 'nova', { options: ['nova', 'mira'] });
          },
          projectHandle: (result) => ({ profile: result.stateHandles.profile }),
        });
      `
    );
    const helper = path.join(directory, 'helper.ts');
    await writeFile(
      helper,
      `
        import { tw, type DefHandle } from '@proto.ui/core';
        import { asProfile } from './producer';
        const TABLE = { nova: tw('bg-primary'), mira: tw('bg-muted') };
        export function paint(def: DefHandle<any, any>) {
          const active = asProfile().profile;
          ${helperLocalExtra}
          ${helperBody}
        }
      `
    );
    const entry = path.join(directory, 'entry.proto.ts');
    await writeFile(
      entry,
      `
        import { definePrototype } from '@proto.ui/core';
        import { paint } from './helper';
        export default definePrototype({
          name: 'wave9-private-map-entry',
          setup(def) {
            ${call}
          },
        });
      `
    );
    const inventory = scanRuleStateReadInventory([entry]);
    return {
      evaluated: inventory.evaluated,
      unresolved: inventory.evaluated.flatMap((row) => row.unresolved),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe('Wave 9D: private-style-handle-map-proof function boundary soundness', () => {
  it.each([
    ['getter', 'const lazy = { get later() { paint(def); return null; } }; void lazy;'],
    ['setter', 'const lazy = { set later(_v: unknown) { paint(def); } }; void lazy;'],
    ['constructor', 'class Defer { constructor() { paint(def); } } void Defer;'],
    ['class static block', 'class Init { static { paint(def); } } void Init;'],
  ])('keeps deferred helper invocation inside a %s unresolved', async (_label, call) => {
    const result = await observe({ call });
    expect(result.evaluated.length).toBeGreaterThanOrEqual(2);
    expect(
      result.unresolved.some((row) => row.reason === 'intent' && row.expression.includes('TABLE'))
    ).toBe(true);
  });

  it.each([
    [
      'getter',
      `const lazy = {
        get later() {
          def.rule({
            when: (w) => w.state(active).eq('nova'),
            intent: (i) => i.feedback.style.use(TABLE.nova),
          });
          return null;
        },
      };
      void lazy;`,
    ],
    [
      'constructor',
      `class Defer {
        constructor() {
          def.rule({
            when: (w) => w.state(active).eq('nova'),
            intent: (i) => i.feedback.style.use(TABLE.nova),
          });
        }
      }
      void Defer;`,
    ],
    [
      'class static block',
      `class Defer {
        static {
          def.rule({
            when: (w) => w.state(active).eq('nova'),
            intent: (i) => i.feedback.style.use(TABLE.nova),
          });
        }
      }
      void Defer;`,
    ],
  ])('rejects def.rule wrapped inside a %s in nativeConsumer', async (_label, body) => {
    const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'pui-wave9-consumer-')));
    try {
      const entry = path.join(directory, 'entry.proto.ts');
      const sourceText = `
        import { definePrototype, tw } from '@proto.ui/core';
        const TABLE = { nova: tw('bg-primary') };
        export default definePrototype({
          name: 'wave9-consumer-entry',
          setup(def) {
            const active = def.state.string('profile', 'nova');
            ${body}
          },
        });
      `;
      await writeFile(entry, sourceText);
      const sourceFile = ts.createSourceFile(entry, sourceText, ts.ScriptTarget.Latest, true);
      let member: ts.PropertyAccessExpression | null = null;
      const findMember = (node: ts.Node) => {
        if (
          ts.isPropertyAccessExpression(node) &&
          ts.isIdentifier(node.expression) &&
          node.expression.text === 'TABLE' &&
          node.name.text === 'nova'
        ) {
          member = node;
        }
        ts.forEachChild(node, findMember);
      };
      findMember(sourceFile);
      expect(member).not.toBeNull();
      const summary = createHookSourceSummaryContext();
      const proof = createPrivateStyleHandleMapProof(() => null, sourceFile, summary);
      expect(proof(member!)).toBe(false);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('does not treat getter/setter/class-field member names matching TABLE as lexical reads', async () => {
    const result = await observe({
      helperLocalExtra: `
        const unrelated = { get TABLE() { return 1; }, set TABLE(_v: number) {} };
        class UnrelatedField { TABLE = 1; }
        void unrelated;
        void UnrelatedField;
      `,
    });
    expect(result.evaluated.length).toBeGreaterThanOrEqual(2);
    expect(result.unresolved).toHaveLength(0);
  });
});
