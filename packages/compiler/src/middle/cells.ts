import type { ComponentBody } from '../targets/component-ir.ts';
import type { BodyFacts } from './analyze.ts';
import { segmentEntries } from './walk.ts';

/**
 * State an observer outside the component reads through a projection or a
 * provided Context value, directly or through a derivation. The view, a listener
 * and a task read published state after a commit; a projection, or a consumer
 * reading a provided value, can read while a commit is still writing.
 */
export function observedFields(body: ComponentBody, facts: BodyFacts): ReadonlySet<string> {
  const fields = new Set(body.fields.map((field) => field.binding.id));
  const observed = new Set<string>();
  for (const { fn } of [...body.projections, ...body.provides]) {
    for (const id of facts.behaviors.get(fn)!.reads) if (fields.has(id)) observed.add(id);
  }
  return observed;
}

/**
 * Publication cells: observed fields that some segment publishes together,
 * closed over the segments that share a field. A host that notifies inside a
 * write holds a cell as one value and changes it in one write, so its observers
 * see a commit whole. Each cell lists two or more fields in declaration order,
 * and cells follow their first field.
 */
export function publicationCells(
  body: ComponentBody,
  facts: BodyFacts,
  observed: ReadonlySet<string>
): readonly (readonly string[])[] {
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  // A helper an action invokes shares its segment, so its writes are the caller's.
  const known = new Map<string, ReadonlySet<string>>();
  const writes = (id: string): ReadonlySet<string> => {
    const settled = known.get(id);
    if (settled) return settled;
    const own = new Set<string>();
    known.set(id, own);
    for (const block of byId.get(id)!.blocks) {
      for (const op of block.instructions) {
        if (op.kind === 'write') own.add(op.target);
        if (op.kind === 'invoke') for (const field of writes(op.fn)) own.add(field);
      }
    }
    return own;
  };

  const order = body.fields.map((field) => field.binding.id).filter((id) => observed.has(id));
  const parent = new Map(order.map((id) => [id, id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  // An entry is one segment. A task publishes at each resume what its blocks wrote.
  const segments = [
    ...segmentEntries(body),
    ...body.tasks.map((task) => task.fn).filter((fn) => facts.behaviors.has(fn)),
  ];
  for (const fn of segments) {
    const together = order.filter((id) => writes(fn).has(id));
    for (const id of together.slice(1)) parent.set(find(id), find(together[0]!));
  }
  const cells = new Map<string, string[]>();
  for (const id of order) {
    const root = find(id);
    const cell = cells.get(root);
    if (cell) cell.push(id);
    else cells.set(root, [id]);
  }
  return [...cells.values()].filter((cell) => cell.length > 1);
}
