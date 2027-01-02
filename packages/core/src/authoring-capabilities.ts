import {
  createAnatomyFamily as createCoreAnatomyFamily,
  type AnatomyCardinality,
  type AnatomyFamilyDecl,
  type AnatomyFamily as CoreFamily,
  type AnatomyOrderView,
  type AnatomyQueryOrderView,
  type AnatomyPartView,
} from './anatomy.ts';
import type { AuthoringPreferenceKey } from './authoring-contract.ts';
import { equals } from './authoring-values.ts';
import { recordPlain } from './data-admission.ts';
import type {
  AnatomyFamily,
  AnatomyOrder,
  AnatomyScrollbars,
  FocusRequestOptions,
  KeyFacts,
  Option,
  PlainValue,
  OrderedParts,
  PartRequest,
  PartRequestResult,
  PartRole,
  PartRoles,
  PartScalar,
  PartState,
  PartView,
  PointerFacts,
  ReadContext,
  ReadHandle,
  PressCommitFacts,
  PreferenceValues,
  TableCoordinates,
  TextEditFacts,
  TextSelectionFacts,
} from './authoring-types.ts';
import type { TextControlEvent } from './text-control.ts';
import { firstAvailableColumn, occupyGrid, type GridInterval } from './table-grid.ts';
import { tableValidityFromParts } from './table-structure.ts';

const PART_STATES = new Set<string>(['boolean', 'number', 'string', 'data']);
const PART_SCALARS = new Set<string>(['boolean', 'number', 'string']);
type RoleSpec = PartRole & { wrapOrderedParts: typeof wrapOrderedParts };
const anatomySpecs = new WeakMap<
  object,
  {
    roles: Record<string, RoleSpec>;
    scrollbars: AnatomyScrollbars | undefined;
    captureAlignment: typeof captureParts;
  }
>();

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validateRoleSpec(roleName: string, raw: unknown): RoleSpec {
  if (!isPlainRecord(raw))
    throw new TypeError(`[Authoring] anatomy role ${roleName} must be a plain record`);
  const statesRaw = raw.states;
  let states: Record<string, PartState> | undefined;
  if (statesRaw !== undefined) {
    if (!isPlainRecord(statesRaw))
      throw new TypeError(`[Authoring] anatomy role ${roleName}.states must be a plain record`);
    states = Object.create(null) as Record<string, PartState>;
    for (const [key, scalar] of Object.entries(statesRaw)) {
      if (typeof scalar !== 'string' || !PART_STATES.has(scalar))
        throw new TypeError(
          `[Authoring] anatomy role ${roleName}.states.${key} needs a part scalar or data`
        );
      states[key] = scalar as PartState;
    }
    Object.freeze(states);
  }
  const actionsRaw = raw.actions;
  let actions: Record<string, readonly PartScalar[]> | undefined;
  if (actionsRaw !== undefined) {
    if (!isPlainRecord(actionsRaw))
      throw new TypeError(`[Authoring] anatomy role ${roleName}.actions must be a plain record`);
    actions = Object.create(null) as Record<string, readonly PartScalar[]>;
    for (const [key, params] of Object.entries(actionsRaw)) {
      if (
        !Array.isArray(params) ||
        params.some((p) => typeof p !== 'string' || !PART_SCALARS.has(p))
      )
        throw new TypeError(
          `[Authoring] anatomy role ${roleName}.actions.${key} needs a list of part scalars`
        );
      actions[key] = Object.freeze([...params]) as readonly PartScalar[];
    }
    Object.freeze(actions);
  }
  let requests: Record<string, PartRequest> | undefined;
  if (raw.requests !== undefined) {
    if (!isPlainRecord(raw.requests)) throw new TypeError('[Authoring] invalid requests');
    requests = Object.create(null) as Record<string, PartRequest>;
    for (const [key, request] of Object.entries(raw.requests)) {
      if (
        !key ||
        (actions && Object.hasOwn(actions, key)) ||
        (states && Object.hasOwn(states, key)) ||
        (raw.focusSelf && key === 'focusSelf') ||
        !isPlainRecord(request) ||
        !Array.isArray(request.params) ||
        request.params.some((p) => !PART_SCALARS.has(p)) ||
        typeof request.result !== 'string' ||
        !PART_SCALARS.has(request.result)
      )
        throw new TypeError(`[Authoring] invalid anatomy request ${roleName}.${key}`);
      requests[key] = Object.freeze({
        params: Object.freeze([...request.params]),
        result: request.result as PartScalar,
      });
    }
    Object.freeze(requests);
  }
  if (raw.focusSelf !== undefined && raw.focusSelf !== true)
    throw new TypeError(`[Authoring] anatomy role ${roleName}.focusSelf must be true when present`);
  return Object.freeze({
    wrapOrderedParts,
    ...(states !== undefined ? { states } : {}),
    ...(actions !== undefined ? { actions } : {}),
    ...(requests && { requests }),
    ...(raw.focusSelf === true ? { focusSelf: true as const } : {}),
  });
}

export function createAnatomyFamily<const R extends PartRoles>(
  debugName: string,
  spec: {
    roles: R;
    cardinality?: Partial<Record<keyof R & string, Partial<AnatomyCardinality>>>;
    relations?: AnatomyFamilyDecl['relations'];
    profiles?: AnatomyFamilyDecl['profiles'];
    scrollbars?: AnatomyScrollbars<keyof R & string>;
  }
): AnatomyFamily<R> {
  if (typeof debugName !== 'string' || debugName === '')
    throw new TypeError('[Authoring] anatomy family debugName must be a non-empty string');
  if (!isPlainRecord(spec) || !isPlainRecord(spec.roles))
    throw new TypeError('[Authoring] createAnatomyFamily requires a { roles } specification');
  if (!Object.hasOwn(spec.roles, 'root'))
    throw new TypeError('[Authoring] createAnatomyFamily requires a root role');
  const normalized: Record<string, RoleSpec> = Object.create(null);
  const coreRoles: AnatomyFamilyDecl['roles'] = {};
  for (const [roleName, roleSpec] of Object.entries(spec.roles)) {
    normalized[roleName] = validateRoleSpec(roleName, roleSpec);
    const cardinality = spec.cardinality?.[roleName as keyof R & string];
    coreRoles[roleName] = {
      cardinality: {
        min: cardinality?.min ?? 0,
        max: cardinality?.max ?? '*',
      },
    };
  }
  const { scrollbars } = spec;
  if (
    scrollbars &&
    (!Object.hasOwn(normalized, scrollbars.thumb) ||
      scrollbars.thumb === scrollbars.scrollbar ||
      normalized[scrollbars.scrollbar]?.states?.[scrollbars.orientation] !== 'string')
  )
    throw new TypeError(
      '[Authoring] scrollbars needs two roles, and a string state of the scrollbar for its orientation'
    );
  const family = createCoreAnatomyFamily(debugName, {
    roles: coreRoles,
    ...(spec.relations ? { relations: spec.relations } : {}),
    ...(spec.profiles ? { profiles: spec.profiles } : {}),
  }) as AnatomyFamily<R>;
  // Keep part capture with the family so entries that never define anatomy can omit it.
  anatomySpecs.set(family, {
    roles: Object.freeze(normalized),
    scrollbars: scrollbars && Object.freeze({ ...scrollbars }),
    captureAlignment: captureParts,
  });
  return family;
}

export const getAnatomyScrollbars = (family: object) => anatomySpecs.get(family)?.scrollbars;

export function getAnatomyRoles(family: unknown) {
  return typeof family === 'object' && family !== null
    ? anatomySpecs.get(family)?.roles
    : undefined;
}

export function labelOptions(
  options: { naming: boolean | ReadHandle<boolean>; activation: boolean | ReadHandle<boolean> },
  owned: (value: unknown) => boolean
) {
  if (
    !options ||
    (typeof options.naming !== 'boolean' && !owned(options.naming)) ||
    (typeof options.activation !== 'boolean' && !owned(options.activation))
  )
    throw new TypeError(
      '[Authoring] asControlLabel().label requires boolean or owned read handle naming and activation'
    );
  function value(read: ReadContext, key: 'naming' | 'activation') {
    const input = options[key];
    const result = typeof input === 'boolean' ? input : read.get(input);
    if (typeof result !== 'boolean')
      throw new TypeError(`[Authoring] asControlLabel().label ${key} requires a boolean value`);
    return result;
  }
  return (read: ReadContext) => ({
    naming: value(read, 'naming'),
    activation: value(read, 'activation'),
  });
}

export function validateLabelPair(
  pair: import('./control-label.ts').ControlLabelAnatomyPair | undefined,
  claims: ReadonlyMap<object, string>,
  kind: 'label' | 'target'
) {
  if (pair === undefined) return;
  const roles = getAnatomyRoles(pair?.family);
  if (
    !roles ||
    !isPlainRecord(pair) ||
    Reflect.ownKeys(pair).length !== 3 ||
    !['family', 'labelRole', 'targetRole'].every((key) => Object.hasOwn(pair, key)) ||
    typeof pair.labelRole !== 'string' ||
    typeof pair.targetRole !== 'string' ||
    pair.labelRole === pair.targetRole ||
    !Object.hasOwn(roles, pair.labelRole) ||
    !Object.hasOwn(roles, pair.targetRole) ||
    claims.get(pair.family) !== (kind === 'label' ? pair.labelRole : pair.targetRole)
  )
    throw new TypeError(
      '[Authoring] control-label requires a matching anatomy claim and distinct roles'
    );
}

const fallbackPartIds = new WeakMap<object, string>();
let nextFallbackPartId = 1;

export function partIdOf(part: AnatomyPartView): string {
  if (typeof part.id === 'string' && part.id !== '') return part.id;
  let id = fallbackPartIds.get(part);
  if (!id) {
    id = `pui-part-${nextFallbackPartId++}`;
    fallbackPartIds.set(part, id);
  }
  return id;
}

export function foldText(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function stepOrderedIndex(
  length: number,
  fromIndex: number,
  delta: number,
  wrap = false
): number {
  if (!Number.isInteger(fromIndex) || !Number.isInteger(delta))
    throw new RangeError('[Authoring] OrderedParts.step requires integer fromIndex and delta');
  if (length <= 0) return -1;
  if (fromIndex < 0 || fromIndex >= length) return delta >= 0 ? 0 : length - 1;
  if (wrap) return (((fromIndex + delta) % length) + length) % length;
  return Math.max(0, Math.min(length - 1, fromIndex + delta));
}

export function matchOrderedPrefix(
  length: number,
  readLabel: (index: number) => string,
  query: string,
  fromIndex = 0
): number {
  if (!Number.isInteger(fromIndex))
    throw new RangeError('[Authoring] OrderedParts.matchPrefix requires an integer fromIndex');
  if (length <= 0) return -1;
  const needle = foldText(query);
  if (needle === '') return -1;
  const start = ((fromIndex % length) + length) % length;
  for (let offset = 0; offset < length; offset++) {
    const idx = (start + offset) % length;
    const raw = readLabel(idx);
    if (typeof raw === 'string' && foldText(raw).startsWith(needle)) return idx;
  }
  return -1;
}

export function computeTableCellCoordinates(
  rows: readonly { readonly id: string }[],
  cells: readonly {
    readonly rowId: string;
    readonly rowSpan: number;
    readonly columnSpan: number;
  }[],
  cellIndex: number
): TableCoordinates {
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= cells.length)
    throw new RangeError(`[Authoring] table cell index out of bounds: ${cellIndex}`);
  const rowCount = rows.length;
  const invalid = (columnCount = 0): TableCoordinates =>
    Object.freeze({
      valid: false,
      rowCount,
      columnCount,
      rowIndex: 0,
      columnIndex: 0,
      rowSpan: 0,
      columnSpan: 0,
    });
  if (rowCount === 0) return invalid(0);

  const rowIndexById = new Map<string, number>();
  for (let i = 0; i < rowCount; i++) rowIndexById.set(rows[i]!.id, i);
  const cellsByRow: Array<Array<{ index: number; rowSpan: number; columnSpan: number }>> =
    Array.from({ length: rowCount }, () => []);

  let tableValid = true;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]!;
    const rowIdx = rowIndexById.get(cell.rowId);
    if (
      rowIdx === undefined ||
      !Number.isSafeInteger(cell.rowSpan) ||
      cell.rowSpan <= 0 ||
      !Number.isSafeInteger(cell.columnSpan) ||
      cell.columnSpan <= 0 ||
      rowIdx + cell.rowSpan > rowCount
    ) {
      tableValid = false;
      continue;
    }
    cellsByRow[rowIdx]!.push({ index: i, rowSpan: cell.rowSpan, columnSpan: cell.columnSpan });
  }

  const occupied = new Map<number, GridInterval[]>();
  const placed = new Map<
    number,
    { rowIndex: number; columnIndex: number; rowSpan: number; columnSpan: number }
  >();
  let columnCount = 0;
  for (let row = 0; row < rowCount; row++) {
    const rowCells = cellsByRow[row]!;
    if (rowCells.length === 0) tableValid = false;
    let cursor = 0;
    for (const cell of rowCells) {
      const col = firstAvailableColumn(occupied, row, cursor, cell.rowSpan, cell.columnSpan);
      if (col === null) {
        tableValid = false;
        continue;
      }
      occupyGrid(occupied, row, col, cell.rowSpan, cell.columnSpan);
      cursor = col + cell.columnSpan;
      columnCount = Math.max(columnCount, cursor);
      placed.set(cell.index, {
        rowIndex: row + 1,
        columnIndex: col + 1,
        rowSpan: cell.rowSpan,
        columnSpan: cell.columnSpan,
      });
    }
  }

  const hit = placed.get(cellIndex);
  if (!tableValid || !hit) return invalid(columnCount);
  return Object.freeze({
    valid: true,
    rowCount,
    columnCount,
    rowIndex: hit.rowIndex,
    columnIndex: hit.columnIndex,
    rowSpan: hit.rowSpan,
    columnSpan: hit.columnSpan,
  });
}

function readExpose(part: AnatomyPartView, name: string): unknown {
  const exposed = part.getExpose(name);
  if (
    exposed &&
    typeof exposed === 'object' &&
    typeof (exposed as { get?: unknown }).get === 'function'
  )
    return (exposed as { get(): unknown }).get();
  return exposed;
}

export type Reply = PartRequestResult<boolean | string | number>;
export type BindReply = (action: unknown) => (result: Reply) => void;

function deliverRequest(
  part: AnatomyPartView,
  name: string,
  args: unknown[],
  spec: PartRequest,
  reply: (result: Reply) => void
) {
  const method = part.getExpose(name);
  if (typeof method !== 'function') return reply({ kind: 'invalid' });
  const finish = (value: unknown) => {
    if (!part.hasExpose(name)) return reply({ kind: 'cancelled' });
    if (typeof value !== spec.result) throw new TypeError(`[Authoring] invalid result for ${name}`);
    reply({ kind: 'ok', value: value as string | number | boolean });
  };
  const complete = (out: import('./authoring-publication.ts').Outcome) => {
    if (out.status === 'disposed') return reply({ kind: 'cancelled' });
    if (out.status === 'effect-failed')
      throw new AggregateError(out.errors, 'Post-commit delivery failed.');
    finish(out.value);
  };
  const out = method(...args);
  if (out?.status === 'queued') {
    void Promise.resolve(out.completion)
      .then(complete)
      .catch((error) =>
        queueMicrotask(() => {
          throw error;
        })
      );
  } else if (out?.status === 'disposed' || out?.status === 'effect-failed') complete(out);
  else finish(out);
}
// The public wrapper carries no host token. Only views created here resolve to a claim.
const rawViews = new WeakMap<object, AnatomyPartView>();
export function resolveScrollPart(part: PartView<{}> | AnatomyPartView): AnatomyPartView {
  const raw = rawViews.get(part);
  if (!raw) return part as AnatomyPartView;
  (part as PartView<{}>).id();
  return raw;
}

type PartMap = WeakMap<object, AnatomyPartView | readonly AnatomyPartView[]>;
export type AlignmentParts = { family: object; parts: PartMap };

export const captureAlignment: typeof captureParts = (request, scope, snapshot) =>
  anatomySpecs.get(scope.family)!.captureAlignment(request, scope, snapshot);

function captureParts(
  request: import('./authoring-types').TargetAlignmentRequest | null,
  scope: AlignmentParts,
  snapshot: (value: unknown) => unknown
) {
  const refs = scope.parts;
  const part = (view: object) => {
    const raw = refs.get(view);
    if (!raw || Array.isArray(raw)) throw new TypeError('[Authoring] expected current PartView');
    return raw as AnatomyPartView;
  };
  if (request === null) return null;
  const size = request.sizeMatch;
  const targets = size && refs.get(size.targets);
  if (size && !Array.isArray(targets))
    throw new TypeError('[Authoring] expected current OrderedParts');
  return {
    surface: part(request.surface),
    scrollport: part(request.scrollport),
    blockReference: part(request.blockReference),
    inlineReference: part(request.inlineReference),
    blockTarget: part(request.blockTarget),
    inlineTarget: part(request.inlineTarget),
    atStart: request.atStart,
    atEnd: request.atEnd,
    ...(request.inlineStart && { inlineStart: request.inlineStart }),
    constraints: snapshot(
      request.constraints
    ) as import('./positioning').TargetAlignmentConstraints,
    ...(size && {
      sizeMatch: {
        reference: part(size.reference),
        targets: [...(targets as readonly AnatomyPartView[])],
      },
    }),
  };
}

type AnatomyQuery = {
  readonly order: AnatomyOrderView;
  descendantsOf(
    family: CoreFamily,
    ancestor: AnatomyPartView,
    role: string
  ): readonly AnatomyPartView[];
};

type TableAnatomyPort = {
  resolveSelfInstance(): unknown;
  resolvePartInstance(part: AnatomyPartView): unknown | null;
  resolveSelfRole(family: CoreFamily): string | null;
  resolveDomainScope(family: CoreFamily): unknown | null;
  resolveAncestorInstance(family: CoreFamily, part: AnatomyPartView, role: string): unknown | null;
  order: { parts(family: CoreFamily, options: { missing: 'empty' }): readonly AnatomyPartView[] };
};
export function createAnatomyOrder({
  structure,
  refs,
  bindReply,
  getAnatomy,
  isCleanup,
  claimedRoles,
  stage,
  snapshot,
  check,
}: {
  structure?: TableAnatomyPort;
  refs?: AlignmentParts;
  bindReply: BindReply;
  getAnatomy: () => AnatomyQuery | undefined;
  isCleanup: () => boolean;
  claimedRoles: ReadonlyMap<object, string>;
  stage: (effect: () => void) => void;
  snapshot: (value: unknown) => unknown;
  check: () => void;
}): AnatomyOrder {
  const getOrder = () => getAnatomy()?.order;
  const descendants = (family: CoreFamily, ancestor: AnatomyPartView, role: string) =>
    getAnatomy()?.descendantsOf(family, ancestor, role) ?? [];
  return Object.freeze<AnatomyOrder>({
    tableValidity(family, options) {
      check();
      if (claimedRoles.get(family) !== 'root')
        throw new Error('[Authoring] tableValidity requires the claimed root');
      const roles = getAnatomyRoles(family);
      const names = ['root', 'caption', 'row', 'headerCell', 'cell'];
      if (
        !roles ||
        Object.keys(roles).length !== names.length ||
        names.some((role) => !Object.hasOwn(roles, role))
      )
        throw new TypeError('[Authoring] tableValidity requires the five Table roles');
      const fields = [
        'headerKeyState',
        'headerKindState',
        'headersState',
        'rowSpanState',
        'columnSpanState',
      ];
      if (
        !options ||
        Object.keys(options).length !== fields.length ||
        Object.keys(options).some((key) => !fields.includes(key))
      )
        throw new TypeError('[Authoring] tableValidity requires five declared state names');
      for (const [field, kind, used] of [
        ['headerKeyState', 'string', ['headerCell']],
        ['headerKindState', 'string', ['headerCell']],
        ['headersState', 'data', ['headerCell', 'cell']],
        ['rowSpanState', 'number', ['headerCell', 'cell']],
        ['columnSpanState', 'number', ['headerCell', 'cell']],
      ] as const) {
        const name = options[field];
        if (used.some((role) => roles[role]?.states?.[name] !== kind))
          throw new TypeError('[Authoring] tableValidity requires declared state ' + field);
      }
      if (!structure)
        throw new Error('[Authoring] tableValidity requires the Anatomy structure port');
      const scope = structure.resolveDomainScope(family);
      if (scope === null || structure.resolveSelfRole(family) !== 'root') return false;
      const parts = structure.order.parts(family, { missing: 'empty' });
      const refs = parts.map((part) => ({ part, ref: structure.resolvePartInstance(part) }));
      if (refs.some((part) => part.ref === null)) return false;
      const roots = refs.filter((p) => p.part.role === 'root');
      const root = structure.resolveSelfInstance();
      if (roots.length !== 1 || roots[0]?.ref !== root) return false;
      return tableValidityFromParts({
        root,
        captions: refs.filter((p) => p.part.role === 'caption').map((p) => p.ref),
        rows: refs.filter((p) => p.part.role === 'row').map((p) => p.ref),
        cells: refs
          .filter((p) => p.part.role === 'cell' || p.part.role === 'headerCell')
          .map(({ part, ref }) => ({
            ref,
            row: structure.resolveAncestorInstance(family, part, 'row'),
            kind: part.role === 'headerCell' ? 'headerCell' : 'cell',
            headerKey:
              part.role === 'headerCell' ? readExpose(part, options.headerKeyState) : undefined,
            headerKind:
              part.role === 'headerCell' ? readExpose(part, options.headerKindState) : undefined,
            headers: readExpose(part, options.headersState),
            rowSpan: readExpose(part, options.rowSpanState),
            columnSpan: readExpose(part, options.columnSpanState),
          })),
      });
    },
    partsOf<R extends PartRoles, K extends keyof R & string>(family: AnatomyFamily<R>, role: K) {
      check();
      const roles = getAnatomyRoles(family);
      if (!roles || !Object.hasOwn(roles, role))
        throw new TypeError(`[Authoring] unknown anatomy role ${String(role)}`);
      // A view or part can already be detached from its logical anatomy domain
      // while its lifecycle cleanup still releases owned Root contributions.
      const order = getOrder() as
        | {
            partsOf(
              family: AnatomyFamily<R>,
              role: K,
              options?: { missing: 'empty' }
            ): readonly AnatomyPartView[];
          }
        | undefined;
      const rawParts =
        order?.partsOf(family, role, isCleanup() ? { missing: 'empty' } : undefined) ?? [];
      return roles[role]!.wrapOrderedParts<R[K]>(
        rawParts,
        stage,
        snapshot,
        check,
        bindReply,
        refs?.family === family ? refs.parts : undefined
      );
    },
    descendantsOf<R extends PartRoles, A extends keyof R & string, K extends keyof R & string>(
      family: AnatomyFamily<R>,
      ancestor: PartView<R[A]>,
      role: K
    ) {
      check();
      const roles = getAnatomyRoles(family);
      if (!roles || !Object.hasOwn(roles, role))
        throw new TypeError(`[Authoring] unknown anatomy role ${String(role)}`);
      const raw = rawViews.get(ancestor);
      const rawParts = raw ? descendants(family, raw, role) : [];
      return roles[role]!.wrapOrderedParts<R[K]>(
        rawParts,
        stage,
        snapshot,
        check,
        bindReply,
        refs?.family === family ? refs.parts : undefined
      );
    },
    indexOfSelf<R extends PartRoles>(family: AnatomyFamily<R>) {
      check();
      const role = claimedRoles.get(family);
      if (!role) throw new Error('[Authoring] anatomy.order.indexOfSelf requires a claimed role');
      // 订阅回调可能晚于根节点的移除，逻辑域消失时已没有当前位置。
      const order = getOrder() as AnatomyQueryOrderView | undefined;
      return order?.indexOfSelf(family, role, { missing: 'null' }) ?? -1;
    },
    idOfSelf<R extends PartRoles>(family: AnatomyFamily<R>) {
      check();
      const role = claimedRoles.get(family);
      if (!role) throw new Error('[Authoring] anatomy.order.idOfSelf requires a claimed role');
      const order = getOrder();
      if (order?.idOfSelf) return order.idOfSelf(family, role);
      const idx = order?.indexOfSelf(family, role) ?? -1;
      if (idx < 0) return '';
      const rawParts = order?.partsOf(family, role) ?? [];
      const selfPart = rawParts[idx];
      return selfPart ? partIdOf(selfPart) : '';
    },
    tableCell<
      R extends PartRoles,
      RowRole extends keyof R & string,
      CellRole extends keyof R & string,
    >(
      family: AnatomyFamily<R>,
      options: {
        rowRole: RowRole;
        cellRole: CellRole;
        additionalCellRole?: keyof R & string;
        rowIdState: string;
        rowSpanState?: string;
        columnSpanState?: string;
      },
      cellIndex: number
    ) {
      check();
      if (!claimedRoles.has(family))
        throw new Error('[Authoring] anatomy.order.tableCell requires a claimed family');
      const roles = getAnatomyRoles(family);
      if (!roles || !options || !Object.hasOwn(roles, options.rowRole))
        throw new TypeError(`[Authoring] unknown anatomy rowRole ${String(options?.rowRole)}`);
      if (!Object.hasOwn(roles, options.cellRole))
        throw new TypeError(`[Authoring] unknown anatomy cellRole ${String(options?.cellRole)}`);
      const additionalRole = options.additionalCellRole;
      if (
        additionalRole !== undefined &&
        (!Object.hasOwn(roles, additionalRole) ||
          additionalRole === options.cellRole ||
          additionalRole === options.rowRole)
      )
        throw new TypeError(
          `[Authoring] invalid additional anatomy cell role ${String(additionalRole)}`
        );
      const cellStates = [roles[options.cellRole]?.states];
      if (additionalRole !== undefined) cellStates.push(roles[additionalRole]?.states);
      for (const [field, expected] of [
        ['rowIdState', 'string'],
        ['rowSpanState', 'number'],
        ['columnSpanState', 'number'],
      ] as const) {
        const name = options[field];
        if (name === undefined && field !== 'rowIdState') continue;
        if (cellStates.some((states) => states?.[name!] !== expected))
          throw new TypeError(
            `[Authoring] anatomy.order.tableCell ${field} ${String(name)} must be a ${expected} state`
          );
      }
      const order = getOrder();
      const rawRows = order?.partsOf(family, options.rowRole) ?? [];
      const primaryCells = order?.partsOf(family, options.cellRole) ?? [];
      let rawCells = primaryCells;
      let selectedIndex = cellIndex;
      if (additionalRole !== undefined) {
        const selected = primaryCells[cellIndex];
        if (!Number.isInteger(cellIndex) || cellIndex < 0 || selected === undefined)
          throw new RangeError(`[Authoring] table cell index out of bounds: ${cellIndex}`);
        const selectedId = partIdOf(selected);
        rawCells = (order?.parts(family) ?? []).filter(
          (cell) => cell.role === options.cellRole || cell.role === additionalRole
        );
        selectedIndex = rawCells.findIndex(
          (cell) => cell.role === options.cellRole && partIdOf(cell) === selectedId
        );
        if (selectedIndex < 0)
          throw new RangeError(`[Authoring] table cell index out of bounds: ${cellIndex}`);
      }
      return computeTableCellCoordinates(
        rawRows.map((row) => ({ id: partIdOf(row) })),
        rawCells.map((cell) => ({
          rowId: String(readExpose(cell, options.rowIdState) ?? ''),
          rowSpan: options.rowSpanState ? Number(readExpose(cell, options.rowSpanState)) : 1,
          columnSpan: options.columnSpanState
            ? Number(readExpose(cell, options.columnSpanState))
            : 1,
        })),
        selectedIndex
      );
    },
  });
}

function wrapOrderedParts<R extends PartRole>(
  this: PartRole,
  rawParts: readonly AnatomyPartView[],
  stage: (effect: () => void) => void,
  snapshot: (value: unknown) => unknown,
  check: () => void,
  bindReply: BindReply,
  refs?: PartMap
): OrderedParts<R> {
  const role = this;
  function wrapView(part: AnatomyPartView): PartView<R> {
    const partId = partIdOf(part);
    const view = Object.freeze({
      id() {
        check();
        return partId;
      },
      get(name: string) {
        check();
        return readExpose(part, name);
      },
      getExpose(name: string) {
        check();
        return part.getExpose(name) ?? undefined;
      },
      request(name: string, action: unknown, ...args: unknown[]) {
        check();
        const spec = role.requests?.[name];
        if (
          !spec ||
          args.length !== spec.params.length ||
          args.some((arg, i) => typeof arg !== spec.params[i])
        )
          throw new TypeError(`[Authoring] invalid request ${name}`);
        const captured = snapshot(args) as unknown[];
        const reply = bindReply(action);
        stage(() => deliverRequest(part, name, captured, spec, reply));
      },
      call(name: string, ...args: unknown[]) {
        check();
        const captured = snapshot(args) as unknown[];
        stage(() => {
          const fn = part.getExpose(name);
          if (typeof fn === 'function') (fn as (...a: unknown[]) => unknown)(...captured);
        });
      },
      focusSelf(options?: FocusRequestOptions) {
        check();
        const captured =
          options === undefined ? undefined : (snapshot(options) as FocusRequestOptions);
        stage(() => {
          const fn = part.getExpose('focusSelf');
          // An authored action takes a left out argument, never an explicit undefined.
          if (typeof fn === 'function')
            (fn as (...given: FocusRequestOptions[]) => void)(...(captured ? [captured] : []));
        });
      },
    }) as PartView<R>;
    refs?.set(view, part);
    rawViews.set(view, part);
    return view;
  }

  function makeList(entries: readonly AnatomyPartView[]): OrderedParts<R> {
    // Cardinality, filtering and searches only need the claims. Materialize the
    // segment-bound facade once per accessed position, never across segments.
    const views: PartView<R>[] = [];
    function read(part: AnatomyPartView, state: string) {
      check();
      return readExpose(part, state);
    }
    const list = Object.freeze({
      get length() {
        check();
        return entries.length;
      },
      at(index: number) {
        check();
        if (!Number.isInteger(index) || index < 0 || index >= entries.length)
          throw new RangeError(`[Authoring] part index out of bounds: ${index}`);
        return (views[index] ??= wrapView(entries[index]!));
      },
      where(state: string, value: unknown) {
        check();
        return makeList(entries.filter((part) => equals(read(part, state), value)));
      },
      whereIn(state: string, values: readonly string[]) {
        check();
        const wanted = new Set(values);
        return makeList(entries.filter((part) => wanted.has(read(part, state) as string)));
      },
      values(state: string) {
        check();
        return entries.map((part) => read(part, state) as string);
      },
      record(key: string, value: string) {
        check();
        return recordPlain(
          entries.map((part) => [read(part, key) as string, read(part, value) as PlainValue])
        );
      },
      indexOfState(state: string, value: unknown) {
        check();
        return entries.findIndex((part) => equals(read(part, state), value));
      },
      indexOfId(id: string) {
        check();
        if (typeof id !== 'string' || id === '') return -1;
        return entries.findIndex((part) => partIdOf(part) === id);
      },
      step(fromIndex: number, delta: number, wrap = false) {
        check();
        return stepOrderedIndex(entries.length, fromIndex, delta, Boolean(wrap));
      },
      matchPrefix(state: string, query: string, fromIndex = 0) {
        check();
        return matchOrderedPrefix(
          entries.length,
          (idx) => String(read(entries[idx]!, state) ?? ''),
          query,
          fromIndex
        );
      },
    }) as OrderedParts<R>;
    refs?.set(list, entries);
    return list;
  }

  return makeList(rawParts.slice());
}

const PREFERENCE_ALLOWED: Readonly<Record<AuthoringPreferenceKey, readonly string[]>> = {
  'preference.reducedMotion': ['no-preference', 'reduce', 'unknown'],
  'preference.reducedTransparency': ['no-preference', 'reduce', 'unknown'],
  'preference.contrast': ['no-preference', 'less', 'more', 'custom', 'unknown'],
  'preference.forcedColors': ['none', 'active', 'unknown'],
  'preference.colorScheme': ['light', 'dark', 'unknown'],
  'styleSupport.backdropBlur4px': ['supported', 'unsupported', 'unknown'],
  'preference.controlProfile': ['coarse', 'fine', 'unknown'],
  'preference.viewport': ['compact', 'wide', 'unknown'],
};

export function normalizePreferenceValue<K extends AuthoringPreferenceKey>(
  key: K,
  raw: unknown
): PreferenceValues[K] {
  // A host answers a support question with yes or no.
  if (key === 'styleSupport.backdropBlur4px' && typeof raw === 'boolean')
    return (raw ? 'supported' : 'unsupported') as PreferenceValues[K];
  if (typeof raw === 'string' && PREFERENCE_ALLOWED[key].includes(raw)) {
    return raw as PreferenceValues[K];
  }
  return 'unknown' as PreferenceValues[K];
}

export function normalizePointerFacts(raw: unknown): PointerFacts {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pt = src.pointerType;
  const pointerType: PointerFacts['pointerType'] =
    pt === 'mouse' || pt === 'touch' || pt === 'pen' ? pt : 'unknown';
  const pb = src.pointerButtons;
  const buttons = src.buttons;
  const pointerButtons: PointerFacts['pointerButtons'] =
    pb === 'none' || pb === 'active'
      ? pb
      : typeof buttons === 'number'
        ? buttons > 0
          ? 'active'
          : 'none'
        : 'unknown';
  return Object.freeze({ pointerType, pointerButtons });
}

export function normalizeKeyFacts(raw: unknown): KeyFacts {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.freeze({
    key: typeof src.key === 'string' ? src.key : '',
    code: typeof src.code === 'string' ? src.code : '',
    repeat: Boolean(src.repeat),
    altKey: Boolean(src.altKey),
    ctrlKey: Boolean(src.ctrlKey),
    metaKey: Boolean(src.metaKey),
    shiftKey: Boolean(src.shiftKey),
  });
}

export function normalizePressCommitFacts(raw: unknown): PressCommitFacts {
  const outer = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const detail = outer.detail;
  const src =
    typeof outer.key !== 'string' && detail && typeof detail === 'object'
      ? (detail as Record<string, unknown>)
      : outer;
  return Object.freeze({
    key: typeof src.key === 'string' ? src.key : '',
    altKey: Boolean(src.altKey),
    ctrlKey: Boolean(src.ctrlKey),
    metaKey: Boolean(src.metaKey),
    shiftKey: Boolean(src.shiftKey),
  });
}

const TEXT_EDIT_EVENT_MAP: Readonly<Record<TextControlEvent['type'], TextEditFacts['type']>> = {
  input: 'input',
  change: 'change',
  compositionstart: 'compositionStart',
  compositionupdate: 'compositionUpdate',
  compositionend: 'compositionEnd',
  selectionchange: 'selectionChange',
};

function optionOf<T>(value: T | null | undefined): Option<T> {
  return value === null || value === undefined
    ? Object.freeze({ kind: 'none' as const })
    : Object.freeze({ kind: 'some' as const, value: value as never });
}

export function normalizeTextEditFacts(event: TextControlEvent): TextEditFacts {
  const selection: Option<TextSelectionFacts> = event.selection
    ? Object.freeze({
        kind: 'some' as const,
        value: Object.freeze({
          start: event.selection.start,
          end: event.selection.end,
          direction: event.selection.direction,
        }),
      })
    : Object.freeze({ kind: 'none' as const });
  return Object.freeze({
    type: TEXT_EDIT_EVENT_MAP[event.type],
    value: event.value,
    composing: event.composing,
    data: optionOf(event.data),
    inputType: optionOf(event.inputType),
    selection,
  });
}
