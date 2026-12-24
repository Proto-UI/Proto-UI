import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

describe('private-style-handle-map-proof function boundary soundness', () => {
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
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
