import { inputPredicates, type ComponentBody } from '../targets/component-ir.ts';
import type { BodyFacts } from './analyze.ts';
import { segmentEntries } from './walk.ts';

/**
 * Projections, Context consumers and input-deadline predicates can all read
 * inside a host notification. Publish their shared fields as a single commit.
 */
export function observedFields(body: ComponentBody, facts: BodyFacts): ReadonlySet<string> {
  const fields = new Set(body.fields.map((field) => field.binding.id));
  const observed = new Set<string>();
  const readers = [...body.projections, ...body.provides].map(({ fn }) => fn);
  for (const fn of [...readers, ...inputPredicates(body)]) {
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
  const writeSets = segments.map((fn) => facts.behaviors.get(fn)!.writtenFields);
  const accepted = body.controlled?.flatMap((pair) => (pair.local ? [pair.local] : []));
  if (accepted?.length) writeSets.push(new Set(accepted));
  for (const fields of writeSets) {
    const together = order.filter((id) => fields.has(id));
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
