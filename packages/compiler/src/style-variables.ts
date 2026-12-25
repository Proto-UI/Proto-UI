/**
 * The exposed states that styles read as `var(--pui-<state>)`. The Adapters publish every exposed
 * number state on the root element under that name. A compiled part publishes the ones a style reads.
 */
import { createExposeStateWebNameMap } from '@proto.ui/core/internal';
import {
  componentBodies,
  stmtExprs,
  viewNodes,
  walkExpr,
  walkStmts,
  type ComponentBody,
  type ComponentIR,
  type Expr,
  type SourceSpan,
  type Stmt,
} from './ir.ts';
import { reject } from './targets/validate.ts';

export interface StyleVariable {
  /** The custom property, such as `--pui-percentage`. */
  readonly name: string;
  /** The projection that supplies its value, a number. */
  readonly fn: string;
  /** A style that reads it. */
  readonly source: SourceSpan;
  /** The token or text strings in the readers that reference it. */
  readonly tokens: readonly string[];
  /** Whether a body other than the supplier reads the variable from it. */
  readonly inherited?: boolean;
}

const walkValues = (body: readonly Stmt[], visit: (expr: Expr, stmt: Stmt) => void) =>
  walkStmts(body, (stmt) =>
    stmtExprs(stmt).forEach((value) => walkExpr(value, (expr) => visit(expr, stmt)))
  );

const variableOf = (state: string) => createExposeStateWebNameMap(state).cssVar;

/** Every `--pui-*` name that a style or a drawing of the body reads, with its first reader. */
function variableReads(
  body: ComponentBody
): Map<string, { source: SourceSpan; tokens: Set<string> }> {
  const reads = new Map<string, { source: SourceSpan; tokens: Set<string> }>();
  const byId = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
  const drawn = new Set(
    [...viewNodes(body.view)].flatMap((node) =>
      node.kind === 'svg' ? node.attributes.map((attribute) => attribute.fn) : []
    )
  );
  for (const id of drawn)
    walkValues(byId.get(id)?.body ?? [], (expr) => {
      if (expr.kind === 'call') drawn.add(expr.fn);
      else if (expr.kind === 'derived') drawn.add(expr.id);
    });
  for (const fn of body.behaviors) {
    const paints = fn.binding.type === 'tokens' || drawn.has(fn.binding.id);
    walkValues(fn.body, (expr, stmt) => {
      if (expr.kind !== 'lit') return;
      const { value } = expr;
      const texts =
        value.kind === 'tokens'
          ? value.values
          : paints && value.kind === 'text'
            ? [value.value]
            : [];
      for (const text of texts)
        for (const [, name] of text.matchAll(/var\(\s*(--pui-[\w-]+)/g)) {
          const read = reads.get(name!) ?? { source: stmt.source, tokens: new Set<string>() };
          read.tokens.add(text);
          reads.set(name!, read);
        }
    });
  }
  return reads;
}

/**
 * Per body, the variables its root publishes. A custom property inherits, so a name that the reader
 * does not expose comes from a part around it: one that composes it, or one whose role contains its
 * role in a family. A name that no state here carries belongs to the theme.
 */
export function styleVariables(ir: ComponentIR): Map<string, readonly StyleVariable[]> {
  const bodies = componentBodies(ir);
  const published = new Map(bodies.map((body) => [body.id, new Map<string, StyleVariable>()]));
  const claims = (body: ComponentBody) =>
    body.capabilities.flatMap((cap) =>
      cap.kind === 'anatomy' && cap.meta?.role
        ? [{ family: cap.meta.family, role: cap.meta.role }]
        : []
    );
  /** The roles that contain one role, however far apart. */
  const containing = (family: string, role: string) => {
    const relations = ir.families?.find((item) => item.id === family)?.relations ?? [];
    const roles = new Set([role]);
    for (const child of roles)
      for (const relation of relations) if (relation.child === child) roles.add(relation.parent);
    roles.delete(role);
    return roles;
  };
  /** The bodies that surround one body wherever it is mounted. */
  const around = (body: ComponentBody) => {
    const found = new Set([body]);
    for (const inner of found) {
      const roles = claims(inner).map(({ family, role }) => ({
        family,
        parents: containing(family, role),
      }));
      for (const outer of bodies)
        if (
          [...viewNodes(outer.view)].some(
            (node) => node.kind === 'child' && node.component === inner.id
          ) ||
          claims(outer).some((claim) =>
            roles.some(({ family, parents }) => family === claim.family && parents.has(claim.role))
          )
        )
          found.add(outer);
    }
    found.delete(body);
    return [...found];
  };
  const supplier = (body: ComponentBody, name: string) =>
    body.projections.find(
      (item) =>
        variableOf(item.name) === name &&
        body.behaviors.find((fn) => fn.binding.id === item.fn)?.binding.type === 'number'
    );
  for (const body of bodies)
    for (const [name, { source, tokens }] of variableReads(body)) {
      const outer = supplier(body, name) ? [] : around(body);
      const suppliers = supplier(body, name)
        ? [body]
        : outer.filter((item) => supplier(item, name));
      for (const item of suppliers) {
        const variables = published.get(item.id)!;
        const previous = variables.get(name);
        const inherited = item.id !== body.id || previous?.inherited === true;
        variables.set(name, {
          name,
          fn: supplier(item, name)!.fn,
          source: previous?.source ?? source,
          tokens: [...new Set([...(previous?.tokens ?? []), ...tokens])],
          ...(inherited ? { inherited: true } : {}),
        });
      }
      if (suppliers.length) continue;
      const states = [
        ...[body, ...outer].flatMap((item) => [
          ...item.projections.map((state) => state.name),
          ...item.fields.flatMap((field) => (field.kind === 'state' ? [field.binding.name] : [])),
        ]),
        ...claims(body).flatMap(({ family, role }) => {
          const parents = containing(family, role);
          return (ir.families?.find((item) => item.id === family)?.roles ?? [])
            .filter((item) => item.name === role || parents.has(item.name))
            .flatMap((item) => item.states.map((state) => state.name));
        }),
      ];
      const state = states.find((item) => variableOf(item) === name);
      if (state !== undefined)
        reject(
          'style-variable',
          source,
          `This style reads ${name}, but nothing publishes the state ${JSON.stringify(state)} there. Expose it from this part as a number.`,
          [body.id]
        );
    }
  return new Map([...published].map(([id, variables]) => [id, [...variables.values()]]));
}

/** Whether only the supplying body reads a variable, so its state value is local to that body. */
export const isOwnStyleVariable = (variable: StyleVariable): boolean => variable.inherited !== true;

/** A native style resolver receives the tokens only, so it cannot know the value of a state. */
export function refuseStyleVariables(
  target: string,
  styleVariables: ReadonlyMap<string, readonly StyleVariable[]>,
  admit?: (variable: StyleVariable) => boolean
): void {
  for (const [body, variables] of styleVariables) {
    const refused = admit ? variables.find((variable) => !admit(variable)) : variables[0];
    if (refused)
      reject(
        'host-lowering',
        refused.source,
        `${target} has no value for ${refused.name}: its style resolver receives the tokens without the state.`,
        [body, refused.fn]
      );
  }
}
