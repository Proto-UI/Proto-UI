import type { ModuleDef } from '@proto.ui/module-base';

type Node = {
  def: ModuleDef;
  allowed: Set<string>;
  dependents: Node[];
  pending: number;
};

export function buildModuleGraph(prototypeName: string, modules: ModuleDef[]) {
  const byName = new Map<string, Node>();
  for (const def of modules) {
    if (byName.has(def.name))
      throw new Error(`[Runtime] duplicate module name: ${prototypeName}/${def.name}`);
    byName.set(def.name, { def, allowed: new Set(def.deps), dependents: [], pending: 0 });
  }

  const order: Node[] = [];
  for (const node of byName.values()) {
    const { def, allowed } = node;
    for (const name of allowed) {
      if (!byName.has(name))
        throw new Error(
          `[Runtime] missing module dependency: ${prototypeName}/${def.name} deps -> ${name}`
        );
    }
    // A missing optional dependency still permits a lookup, but adds no edge.
    for (const name of def.optionalDeps ?? []) allowed.add(name);
    for (const name of allowed) {
      const source = byName.get(name);
      if (!source) continue;
      source.dependents.push(node);
      node.pending++;
    }
    if (!node.pending) order.push(node);
  }

  // Reuse the output as the ready queue, preserving registration order within ties.
  for (let i = 0; i < order.length; i++) {
    for (const next of order[i]!.dependents) if (--next.pending === 0) order.push(next);
  }
  if (order.length !== modules.length) {
    const remains = [...byName.values()]
      .filter((node) => node.pending)
      .map((node) => node.def.name)
      .join(', ');
    throw new Error(`[Runtime] module dependency cycle: ${prototypeName} remains=[${remains}]`);
  }
  return order;
}
