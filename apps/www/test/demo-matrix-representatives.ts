import { readFileSync } from 'node:fs';
import ts from 'typescript';
import {
  getAvailableDemos,
  getDemoSourcePath,
} from '../src/components/PrototypePreviewer/demo-modules';

/** The prototype families committed to 0.3. Other libraries stay diagnostic-only. */
export const RELEASE_03_PROTOTYPE = /^(base|shadcn|brutalist|lucide)-/;

export interface DemoPrototypeEntry {
  readonly id: string;
  readonly prototypeIds: readonly string[];
}

export interface RepresentativeSelection {
  readonly selected: readonly string[];
  readonly covered: readonly string[];
}

/** Read the static `prototypeId` properties of a demo recipe without executing it. */
export function prototypeIdsFromDemoSource(source: string): Set<string> {
  const file = ts.createSourceFile(
    'demo.ts',
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS
  );
  const ids = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node)) {
      const name = node.name;
      const named =
        (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === 'prototypeId';
      if (
        named &&
        (ts.isStringLiteral(node.initializer) ||
          ts.isNoSubstitutionTemplateLiteral(node.initializer))
      ) {
        ids.add(node.initializer.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return ids;
}

const canonical = (entry: DemoPrototypeEntry) =>
  entry.prototypeIds.some((id) => entry.id === `demo-${id}`) ? 0 : 1;

/**
 * Deterministic maximum-coverage selection. Every step takes the demo that
 * covers the most not-yet-covered 0.3 prototypes; canonical demo names win
 * ties, then shorter names, then lexical order. The result is independent of
 * filesystem enumeration order.
 */
export function selectRepresentativeDemos(
  entries: readonly DemoPrototypeEntry[]
): RepresentativeSelection {
  const ordered = [...entries].sort((a, b) => a.id.localeCompare(b.id));
  const universe = new Set(ordered.flatMap((entry) => entry.prototypeIds));
  const covered = new Set<string>();
  const selected: string[] = [];
  while (covered.size < universe.size) {
    let best: DemoPrototypeEntry | undefined;
    let bestGain = 0;
    for (const entry of ordered) {
      const gain = entry.prototypeIds.filter((id) => !covered.has(id)).length;
      if (!gain) continue;
      if (
        gain > bestGain ||
        (gain === bestGain &&
          best !== undefined &&
          (canonical(entry) < canonical(best) ||
            (canonical(entry) === canonical(best) &&
              (entry.id.length < best.id.length ||
                (entry.id.length === best.id.length && entry.id.localeCompare(best.id) < 0)))))
      ) {
        best = entry;
        bestGain = gain;
      }
    }
    if (!best) break;
    selected.push(best.id);
    for (const id of best.prototypeIds) covered.add(id);
  }
  return { selected: selected.sort((a, b) => a.localeCompare(b)), covered: [...covered].sort() };
}

/** Select the repository's 0.3 Matrix representatives from the real demo registry. */
export function release03Representatives(): RepresentativeSelection & {
  readonly demos: number;
  readonly withoutPrototype: number;
  readonly prototypes: number;
} {
  const demos = getAvailableDemos()
    .slice()
    .sort((a, b) => a.localeCompare(b));
  const entries = demos.map((id) => {
    const prototypeIds = [
      ...prototypeIdsFromDemoSource(readFileSync(getDemoSourcePath(id), 'utf8')),
    ]
      .filter((prototypeId) => RELEASE_03_PROTOTYPE.test(prototypeId))
      .sort((a, b) => a.localeCompare(b));
    return { id, prototypeIds };
  });
  return {
    ...selectRepresentativeDemos(entries),
    demos: demos.length,
    withoutPrototype: entries.filter((entry) => entry.prototypeIds.length === 0).length,
    prototypes: new Set(entries.flatMap((entry) => entry.prototypeIds)).size,
  };
}
