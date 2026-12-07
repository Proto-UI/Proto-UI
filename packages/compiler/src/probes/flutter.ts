import { lower } from '../middle/pipeline.ts';
import type { ResolvedSegment, SegmentStatement } from '../middle/segments.ts';
import { eventName } from '../middle/target.ts';
import {
  lookupDataType,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type ElementView,
  type SourceSpan,
  type ViewNode,
} from '../targets/component-ir.ts';
import { Names } from '../targets/typescript/ast.ts';
import { reject, unsupportedHostName } from '../targets/validation/diagnostic.ts';
import { viewBindings } from '../targets/view.ts';
import {
  collectTaskStepBlocks,
  emitBlockedActionMethod,
  emitTaskMethods,
  type CfgContext,
  type ResolvedExternCall,
} from './flutter/cfg.ts';
import { DartData, createDialect } from './flutter/data.ts';
import {
  CLASS_RESERVED,
  DART_WORDS,
  HOST,
  OBJECT_MEMBERS,
  STATE_MEMBERS,
  SUPPORT,
  TOP_LEVEL_DART_NAMES,
  WIDGET_MEMBERS,
  checkPublicDartName,
  dartLiteral,
  dartString,
  refuse,
} from './flutter/names.ts';
import { PROBES } from './hosts.ts';
import { Printer, printSegment, type Callee, type Terms } from './print.ts';

export interface FlutterExternBinding {
  readonly import: string;
  readonly name: string;
}

export type FlutterExternBindings = Readonly<Record<string, FlutterExternBinding>>;

export interface EmitFlutterOptions {
  readonly support?: string;
  readonly bindings?: FlutterExternBindings;
}

/** Flutter `ValueKey<String>` reconciles children only within the same parent widget's child list. */
function checkFlutterChildTopology(unit: ComponentIR): void {
  for (const body of [unit, ...unit.components]) {
    const parents = new Map<string, { parent: number; child: ChildView }>();
    let occurrence = 0;

    function visit(view: ElementView): void {
      const parent = occurrence++;
      for (const child of view.children) {
        if (child.kind === 'element') {
          visit(child);
        } else if (child.kind === 'child') {
          const previous = parents.get(child.component);
          if (previous && previous.parent !== parent) {
            reject(
              'child-parent-topology',
              child.source,
              `The ${HOST} probe does not yet support logical keyed child identity for ${JSON.stringify(child.component)} across different host element parents.`,
              [body.id, child.component, previous.child.key, child.key]
            );
          }
          parents.set(child.component, { parent, child });
        }
      }
    }

    if (body.view.kind === 'element') visit(body.view);
  }
}

function scanSegmentStartedTasks(list: readonly SegmentStatement[], started: Set<string>): void {
  for (const item of list) {
    if (item.kind === 'post-commit') {
      for (const effect of item.effects) {
        if (effect.kind === 'start') started.add(effect.task);
      }
    } else if (item.kind === 'if') {
      scanSegmentStartedTasks(item.then, started);
      scanSegmentStartedTasks(item.else, started);
    } else if (item.kind === 'presence') {
      scanSegmentStartedTasks(item.present, started);
      scanSegmentStartedTasks(item.omitted, started);
    } else if (item.kind === 'match') {
      for (const arm of item.cases) scanSegmentStartedTasks(arm.body, started);
    }
  }
}

/** Print one Dart library of Flutter widgets from resolved segments, Context scopes,
 * child compositions, and owned async tasks. `dart format` gives the file its shape. */
export function emitFlutter(authored: ComponentIR, options: EmitFlutterOptions = {}): string {
  const description = PROBES.flutter;
  const lowered = lower(authored, description, {
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const unit = lowered.ir;
  const allBodies: readonly ComponentBody[] = [unit, ...unit.components];

  for (const ir of allBodies) {
    if (ir.presentation)
      refuse(
        ir,
        `it requires committed view geometry for ${ir.presentation[0]!.kind}`,
        ir.presentation[0]!.source
      );
    if (ir.traits?.preferences)
      refuse(ir, 'it reads host preference metadata', ir.traits.preferences.source);
    if (ir.materialRules?.length)
      refuse(ir, 'it declares material feedback rules', ir.materialRules[0]!.source);
    if (ir.nativeControl)
      refuse(ir, `it declares a ${ir.nativeControl.kind}`, ir.nativeControl.source);
    if (ir.connections?.length) {
      refuse(ir, 'it connects pointer events', ir.connections[0]!.source);
    }
  }
  checkFlutterChildTopology(unit);

  const claimedTopNames = new Map<string, string>();
  const claimPublicTop = (
    name: string,
    what: string,
    source: SourceSpan,
    bindings: readonly string[]
  ) => {
    checkPublicDartName(
      description.name,
      name,
      CLASS_RESERVED,
      'Dart reserves this top-level name.',
      source,
      bindings
    );
    const existing = claimedTopNames.get(name);
    if (existing !== undefined) {
      unsupportedHostName(
        description.name,
        name,
        source,
        `${existing} already uses this top-level Dart name. Choose a distinct public name.`,
        bindings
      );
    }
    claimedTopNames.set(name, what);
  };

  for (const ir of allBodies) {
    claimPublicTop(ir.name, 'Another component', ir.source, [ir.id]);
    claimPublicTop(`${ir.name}State`, `The State class of ${JSON.stringify(ir.name)}`, ir.source, [
      ir.id,
    ]);
    claimPublicTop(
      `${ir.name}Handle`,
      `The Handle class of ${JSON.stringify(ir.name)}`,
      ir.source,
      [ir.id]
    );
  }
  for (const key of unit.keys) {
    if (key.exportName !== undefined) {
      claimPublicTop(key.exportName, 'Another declaration', key.binding.source, [key.binding.id]);
    }
  }

  // Resolve extern bindings for all reached externs in the unit.
  const externById = new Map(unit.externs.map((ext) => [ext.binding.id, ext]));
  const importPrefixes = new Map<string, string>();
  const resolvedExterns = new Map<string, ResolvedExternCall>();
  const topNames = new Names([
    ...DART_WORDS,
    ...TOP_LEVEL_DART_NAMES,
    ...OBJECT_MEMBERS,
    ...claimedTopNames.keys(),
  ]);

  for (const reached of lowered.reached) {
    const ext = reached.extern;
    const entry =
      options.bindings && Object.hasOwn(options.bindings, ext.name)
        ? options.bindings[ext.name]
        : undefined;
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof entry.import !== 'string' ||
      entry.import.length === 0 ||
      typeof entry.name !== 'string' ||
      !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(entry.name) ||
      DART_WORDS.includes(entry.name)
    ) {
      reject(
        'extern-unbound',
        reached.source,
        `Register extern ${JSON.stringify(ext.name)} in the flutter host binding table with valid string fields import, name.`,
        reached.callPath
      );
    }
    let prefix = importPrefixes.get(entry.import);
    if (prefix === undefined) {
      prefix = topNames.take(`$ext${importPrefixes.size}`);
      importPrefixes.set(entry.import, prefix);
    }
    resolvedExterns.set(ext.binding.id, {
      extern: externById.get(ext.binding.id) ?? ext,
      prefix,
      callName: entry.name,
    });
  }

  const data = new DartData(description.name, unit.name, topNames, unit.types);
  const dialect = createDialect(unit.types, data);

  // Determine which Context keys are referenced across bodies or exported publicly.
  const referencedKeys = new Set<string>();
  for (const ir of allBodies) {
    for (const consume of ir.consumes) referencedKeys.add(consume.key);
    for (const provide of ir.provides) referencedKeys.add(provide.key);
  }
  const keyNames = new Map<string, { marker: string; constant: string }>();
  const contextDeclarations: string[] = [];
  for (const [index, key] of unit.keys.entries()) {
    if (key.exportName === undefined && !referencedKeys.has(key.binding.id)) continue;
    const marker =
      key.exportName !== undefined
        ? topNames.take(`${unit.name}Context${index}`)
        : `_${topNames.take(`ContextMarker${index}`)}`;
    const constant =
      key.exportName !== undefined ? key.exportName : `_${topNames.take(`contextKey${index}`)}`;
    keyNames.set(key.binding.id, { marker, constant });
    const valueType = data.valueType(key.binding.type, key.binding.source);
    const sameFn = data.sameComparator(key.binding.type, key.binding.source);
    contextDeclarations.push(
      `final class ${marker} {`,
      `const ${marker}._();`,
      '}',
      '',
      `const ${constant} = ProtoContextKey<${marker}, ${valueType}>(${dartString(key.debugName)}, ${sameFn});`,
      ''
    );
  }

  const bodiesById = new Map(allBodies.map((b) => [b.id, b]));
  const usedExternPrefixes = new Set<string>();
  let usesSupport = contextDeclarations.length > 0;
  let usesAsync = false;
  const componentBlocks: string[] = [];

  for (const ir of allBodies) {
    const stateClass = `${ir.name}State`;
    const handleClass = `${ir.name}Handle`;
    const facts = lowered.facts.get(ir.id)!;
    const realizations = lowered.behaviors.get(ir.id)!;
    const segments = new Map<string, ResolvedSegment>();
    const blockedEntries = new Set<string>();
    for (const [fn, resolution] of lowered.segments.get(ir.id) ?? []) {
      if (resolution.kind === 'resolved' || resolution.kind === 'ordered-effects') {
        segments.set(fn, resolution.segment);
      } else {
        blockedEntries.add(fn);
      }
    }

    const behaviors = new Map(ir.behaviors.map((fn) => [fn.binding.id, fn]));
    const props = new Map(ir.props.map((prop) => [prop.id, prop]));
    const fieldTypes = new Map(ir.fields.map(({ binding }) => [binding.id, binding.type]));
    const contextReads = new Map(ir.consumes.map((c) => [c.binding.id, c]));
    const fixed = ir.props.filter((prop) => prop.controlMode === 'fixed-instance');
    const signals = new Map(ir.signals.map((signal) => [signal.id, signal]));
    const callback = (signal: string) =>
      eventName(description.framework.eventNames, signals.get(signal)!.name);
    const hasHandle = ir.projections.length > 0 || ir.actions.length > 0;

    // Identify tasks actually started by live segments, blocked actions, or tasks.
    const startedTasks = new Set<string>();
    for (const seg of segments.values()) scanSegmentStartedTasks(seg.statements, startedTasks);
    const blockedHelpers = new Set<string>();
    const visitBlocked = (fnId: string): void => {
      const fn = behaviors.get(fnId);
      if (!fn) return;
      for (const block of fn.blocks) {
        for (const op of block.instructions) {
          if (op.kind === 'start') startedTasks.add(op.task);
          if (op.kind === 'invoke' && !blockedHelpers.has(op.fn)) {
            blockedHelpers.add(op.fn);
            visitBlocked(op.fn);
          }
        }
      }
    };
    for (const fnId of blockedEntries) visitBlocked(fnId);
    // Transitive starts from started tasks themselves.
    const taskQueue = [...startedTasks];
    while (taskQueue.length > 0) {
      const taskId = taskQueue.shift()!;
      const fn = behaviors.get(taskId);
      if (!fn) continue;
      for (const block of fn.blocks) {
        for (const op of block.instructions) {
          if (op.kind === 'start' && !startedTasks.has(op.task)) {
            startedTasks.add(op.task);
            taskQueue.push(op.task);
          }
        }
      }
    }
    const activeTasks = ir.tasks.filter(
      (task) => startedTasks.has(task.fn) && behaviors.has(task.fn)
    );
    if (activeTasks.length > 0) usesAsync = true;

    const handleMembers = new Map<string, string>();
    for (const { name, fn } of [...ir.projections, ...ir.actions]) {
      const source = behaviors.get(fn)!.binding.source;
      checkPublicDartName(
        description.name,
        name,
        OBJECT_MEMBERS,
        'Every Dart Object already has a member of this name.',
        source,
        [fn]
      );
      if (handleMembers.has(name)) {
        unsupportedHostName(
          description.name,
          name,
          source,
          'A projection and an action share this name.',
          [handleMembers.get(name)!, fn]
        );
      }
      handleMembers.set(name, fn);
    }

    const privates = new Names();
    const inputsMember = fixed.length ? `_${privates.take('inputs')}` : 'widget';
    const createdFlag = ir.created.length ? `_${privates.take('created')}` : undefined;
    const contextMembers = new Map<string, string>();
    for (const consume of ir.consumes) {
      contextMembers.set(
        consume.binding.id,
        `_${privates.take(`context_${consume.binding.name}`)}`
      );
    }
    const members = new Map<string, string>();
    for (const { binding } of ir.fields) {
      members.set(binding.id, `_${privates.take(binding.name)}`);
    }
    const taskGroups = new Map<string, string>();
    const taskStepMaps = new Map<string, Map<string, string>>();
    const taskEntries = new Map<string, string>();
    for (const task of activeTasks) {
      const fn = behaviors.get(task.fn)!;
      taskGroups.set(task.fn, `_${privates.take(`task_${fn.binding.name}`)}`);
      const stepMap = new Map<string, string>();
      for (const block of collectTaskStepBlocks(fn)) {
        stepMap.set(block.id, `_${privates.take(`run_${fn.binding.name}`)}`);
      }
      taskStepMaps.set(task.fn, stepMap);
      taskEntries.set(task.fn, stepMap.get(fn.entry)!);
    }
    const helperActions = new Map<string, string>();
    for (const helperId of blockedHelpers) {
      helperActions.set(helperId, `_${privates.take(behaviors.get(helperId)!.binding.name)}`);
    }
    for (const fn of [...facts.behaviors.keys(), ...segments.keys(), ...blockedEntries]) {
      const behavior = behaviors.get(fn);
      if (!behavior || behavior.phase === 'task') continue;
      const inline = realizations.get(fn)?.inline !== undefined;
      const joined = behavior.phase === 'action' && !segments.has(fn) && !blockedEntries.has(fn);
      if (!members.has(fn) && !inline && !joined) {
        members.set(fn, `_${privates.take(behavior.binding.name)}`);
      }
    }

    const allReserved = () => [
      ...DART_WORDS,
      ...STATE_MEMBERS,
      ...SUPPORT,
      ...claimedTopNames.keys(),
      ...data.reservedNames,
      ...importPrefixes.values(),
      inputsMember,
      ...(createdFlag ? [createdFlag] : []),
      ...contextMembers.values(),
      ...members.values(),
      ...taskGroups.values(),
      ...taskEntries.values(),
      ...[...taskStepMaps.values()].flatMap((m) => [...m.values()]),
      ...helperActions.values(),
    ];
    const locals = () => new Names(allReserved());

    const callee = (fn: string, receiver = ''): Callee => {
      const behavior = behaviors.get(fn)!;
      const inline = realizations.get(fn)?.inline;
      return inline
        ? { inline, params: behavior.params, type: behavior.binding.type }
        : {
            call: (args) => `${receiver}${members.get(fn)!}(${args.join(', ')})`,
            type: behavior.binding.type,
          };
    };
    const read = (id: string) => {
      if (props.has(id)) return `${inputsMember}.${props.get(id)!.name}`;
      if (contextMembers.has(id)) return `${contextMembers.get(id)!}.read()`;
      return members.get(id)!;
    };
    const typeOf = (id: string) =>
      props.get(id)?.type ?? contextReads.get(id)?.binding.type ?? fieldTypes.get(id)!;
    const printer = new Printer(dialect, { read, typeOf, behavior: (fn) => callee(fn) });
    const handlePrinter = new Printer(dialect, {
      read: (id) => `_state.${read(id)}`,
      typeOf,
      behavior: (fn) => callee(fn, '_state.'),
    });
    const invoke = (fn: string, source: SourceSpan) =>
      printer.value({ kind: 'call', fn, args: [] }, new Map(), source);
    const invokeFromHandle = (fn: string, source: SourceSpan) =>
      handlePrinter.value({ kind: 'call', fn, args: [] }, new Map(), source);

    // Fields read by the view or by provided Context projections trigger setState.
    const rendered = new Set<string>();
    for (const binding of viewBindings(ir.view)) {
      if (binding.role !== 'activate') {
        for (const id of facts.behaviors.get(binding.fn)!.reads) rendered.add(id);
      }
    }
    for (const provide of ir.provides) {
      for (const id of facts.behaviors.get(provide.fn)!.reads) rendered.add(id);
    }

    const terms: Terms = {
      publish(writes) {
        if (writes.length === 0) return [];
        const assignments = writes.map((write) => `${members.get(write.field)!} = ${write.value};`);
        return writes.some((write) => rendered.has(write.field))
          ? ['setState(() {', ...assignments, '});']
          : assignments;
      },
      emit(signal, value) {
        const listener = `${inputsMember}.${callback(signal)}`;
        return [
          signals.get(signal)!.type === 'unit'
            ? `return sendEvent(${listener});`
            : `return sendSignal(${listener}, ${value});`,
        ];
      },
      postCommit(writes, effects) {
        const published = terms.publish(writes);
        const callbacks: string[] = [];
        for (const effect of effects) {
          if (effect.kind === 'emit') {
            const listener = `${inputsMember}.${callback(effect.signal)}`;
            callbacks.push(
              effect.value === undefined
                ? `() => ${listener}?.call()`
                : `() => ${listener}?.call(${effect.value})`
            );
          } else if (effect.kind === 'start') {
            const group = taskGroups.get(effect.task);
            const entry = taskEntries.get(effect.task);
            if (group !== undefined && entry !== undefined) {
              callbacks.push(
                `() => observeNativeTask(${group}.start(() => ${entry}(${effect.args.join(', ')})))`
              );
            }
          } else {
            const group = taskGroups.get(effect.task);
            if (group !== undefined) {
              callbacks.push(`() => ${group}.cancel()`);
            }
          }
        }
        return callbacks.length > 0
          ? [...published, `return sendSignals(this, [${callbacks.join(', ')},]);`]
          : [...published, 'return const ActionCommitted();'];
      },
      fail: (reason) => [`return const ActionFailed(${dartString(reason)});`],
      leave: () => ['return const ActionCommitted();'],
      finish: () => ['return const ActionCommitted();'],
    };

    if (
      segments.size !== 0 ||
      blockedEntries.size !== 0 ||
      ir.actions.length !== 0 ||
      ir.created.length !== 0 ||
      activeTasks.length !== 0 ||
      ir.consumes.length !== 0 ||
      ir.provides.length !== 0 ||
      viewBindings(ir.view).some((binding) => binding.role === 'style')
    ) {
      usesSupport = true;
    }

    const body: string[] = [`class ${ir.name} extends StatefulWidget {`];
    const parameters = ['super.key'];
    const declarations: string[] = [];
    const widgetFields = new Map<string, string>();
    for (const prop of ir.props) {
      checkPublicDartName(
        description.name,
        prop.name,
        WIDGET_MEMBERS,
        'Every StatefulWidget already has a member of this name.',
        prop.source,
        [prop.id]
      );
      widgetFields.set(prop.name, prop.id);
      const optional = lookupDataType(unit.types, prop.type)?.kind === 'presence';
      parameters.push(
        optional
          ? `this.${prop.name}`
          : prop.default
            ? `this.${prop.name} = ${dartLiteral(prop.default)}`
            : `required this.${prop.name}`
      );
      declarations.push(`final ${data.valueType(prop.type, prop.source)} ${prop.name};`);
    }
    for (const signal of ir.signals) {
      const name = callback(signal.id);
      checkPublicDartName(
        description.name,
        name,
        WIDGET_MEMBERS,
        'Every StatefulWidget already has a member of this name.',
        signal.source,
        [signal.id]
      );
      const existing = widgetFields.get(name);
      if (existing !== undefined) {
        unsupportedHostName(
          description.name,
          signal.name,
          signal.source,
          `Its listener is the field ${JSON.stringify(name)}, which another Widget member already uses.`,
          [existing, signal.id]
        );
      }
      widgetFields.set(name, signal.id);
      parameters.push(`this.${name}`);
      declarations.push(
        `final ${signal.type === 'unit' ? 'VoidCallback' : `ValueChanged<${data.valueType(signal.type, signal.source)}>`}? ${name};`
      );
    }
    body.push(`const ${ir.name}({${parameters.join(', ')}});`, '', ...declarations, '');
    body.push('@override', `State<${ir.name}> createState() => ${stateClass}();`, '}', '');

    body.push(`class ${stateClass} extends State<${ir.name}> {`);
    if (fixed.length) body.push(`late ${ir.name} ${inputsMember};`);
    if (hasHandle) body.push(`late final ${handleClass} handle = ${handleClass}._(this);`);
    if (createdFlag) body.push(`bool ${createdFlag} = false;`);

    const starts: string[] = fixed.length ? [`${inputsMember} = widget;`] : [];
    const depsUpdates: string[] = [];
    for (const consume of ir.consumes) {
      const member = contextMembers.get(consume.binding.id)!;
      const valueType = data.valueType(consume.binding.type, consume.binding.source);
      const keyConst = keyNames.get(consume.key)!.constant;
      const origin = dartString(`${ir.name}.${consume.binding.name}`);
      body.push(`late ProtoContextSource<${valueType}> ${member};`);
      starts.push(`${member} = ${keyConst}.readOnce(context, ${origin});`);
      depsUpdates.push(`${member} = ${keyConst}.depend(context, ${origin});`);
    }

    for (const { binding, init } of ir.fields) {
      const type = data.valueType(binding.type, binding.source);
      const immutable = facts.written.has(binding.id) ? '' : 'final ';
      const member = members.get(binding.id)!;
      const constant =
        realizations.get(init)?.inline !== undefined && facts.behaviors.get(init)!.reads.size === 0;
      if (constant) body.push(`${immutable}${type} ${member} = ${invoke(init, binding.source)};`);
      else {
        body.push(`late ${immutable}${type} ${member};`);
        starts.push(`${member} = ${invoke(init, binding.source)};`);
      }
    }

    for (const task of activeTasks) {
      const fn = behaviors.get(task.fn)!;
      const retType = data.returnType(fn.binding.type, fn.binding.source);
      const groupMember = taskGroups.get(task.fn)!;
      body.push(`late final OwnedTaskGroup<${retType}> ${groupMember};`);
      starts.push(`${groupMember} = OwnedTaskGroup<${retType}>(this, TaskPolicy.${task.policy});`);
    }

    if (starts.length) {
      body.push('', '@override', 'void initState() {', 'super.initState();', ...starts, '}');
    }

    if (depsUpdates.length || ir.created.length) {
      const createdCalls = ir.created.map((fn) => `observeNativeAction(${members.get(fn)!}());`);
      body.push(
        '',
        '@override',
        'void didChangeDependencies() {',
        'super.didChangeDependencies();'
      );
      body.push(...depsUpdates);
      if (createdFlag) {
        body.push(`if (!${createdFlag}) {`, `${createdFlag} = true;`, ...createdCalls, '}');
      }
      body.push('}');
    }

    if (fixed.length) {
      const checks = fixed.map(
        (prop) =>
          `if ((${inputsMember}.${prop.name} == null) != (widget.${prop.name} == null)) { throw ArgumentError(${dartString(`Fixed-instance input "${prop.name}" cannot change presence.`)}); }`
      );
      body.push(
        '',
        '@override',
        `void didUpdateWidget(covariant ${ir.name} oldWidget) {`,
        'super.didUpdateWidget(oldWidget);',
        ...checks,
        `${inputsMember} = widget;`,
        '}'
      );
    }

    if (activeTasks.length) {
      body.push(
        '',
        '@override',
        'void dispose() {',
        ...activeTasks.map((task) => `${taskGroups.get(task.fn)!}.dispose();`),
        'super.dispose();',
        '}'
      );
    }

    for (const [fn, name] of members) {
      const behavior = behaviors.get(fn);
      if (!behavior || behavior.phase === 'action' || behavior.phase === 'task') continue;
      const structured =
        realizations.get(fn)!.structured ??
        refuse(
          ir,
          `the behavior ${JSON.stringify(behavior.binding.name)} keeps the block form`,
          behavior.binding.source
        );
      const names = locals();
      const paramBindings = behavior.params.map((param) => ({
        binding: param,
        name: names.take(param.name),
      }));
      const signature = paramBindings
        .map(
          ({ binding, name: paramName }) =>
            `${data.valueType(binding.type, binding.source)} ${paramName}`
        )
        .join(', ');
      const lines = printer.body(structured, paramBindings, names, {
        ...terms,
        leave: (value) => (value === undefined ? ['return;'] : [`return ${value};`]),
      });
      body.push(
        '',
        `${data.returnType(behavior.binding.type, behavior.binding.source)} ${name}(${signature}) {`,
        ...lines,
        '}'
      );
    }

    for (const [fn, segment] of segments) {
      const names = locals();
      const printed = printSegment(
        dialect,
        segment,
        {
          field: (id) => members.get(id)!,
          fieldName: (id) => members.get(id)!.slice(1),
          typeOf,
          input: (id) => (props.has(id) || contextMembers.has(id) ? read(id) : undefined),
          behavior: callee,
          terms,
        },
        names
      );
      const signature = printed.params
        .map(({ binding, name }) => `${data.valueType(binding.type, binding.source)} ${name}`)
        .join(', ');
      body.push(
        '',
        `ActionDispatch ${members.get(fn)!}(${signature}) {`,
        'return dispatchAction(this, () {',
        ...printed.body,
        '});',
        '}'
      );
    }

    const cfgCtx: CfgContext = {
      ir,
      dialect,
      data,
      behaviors,
      members,
      rendered,
      signals,
      callback,
      inputsMember,
      read,
      typeOf,
      callee: (fn) => callee(fn),
      locals,
      taskGroups,
      taskEntries,
      helperActions,
      externs: resolvedExterns,
      usedExternPrefixes,
    };

    for (const helperId of blockedHelpers) {
      body.push(
        ...emitBlockedActionMethod(
          cfgCtx,
          behaviors.get(helperId)!,
          helperActions.get(helperId)!,
          'action-helper'
        )
      );
    }
    for (const fnId of blockedEntries) {
      body.push(
        ...emitBlockedActionMethod(cfgCtx, behaviors.get(fnId)!, members.get(fnId)!, 'action-entry')
      );
    }
    for (const task of activeTasks) {
      body.push(...emitTaskMethods(cfgCtx, behaviors.get(task.fn)!, taskStepMaps.get(task.fn)!));
    }

    const widget = (node: ViewNode): string => {
      if (node.kind === 'text') return `Text(${invoke(node.value, node.source)})`;
      if (node.kind === 'child') {
        const targetBody = bodiesById.get(node.component)!;
        const args = [`key: ValueKey<String>(${invoke(node.key, node.source)})`];
        for (const prop of node.props) {
          args.push(`${prop.name}: ${invoke(prop.fn, prop.source)}`);
        }
        return `${targetBody.name}(${args.join(', ')})`;
      }
      if (node.kind !== 'element') return refuse(ir, `it renders ${node.kind}`, node.source);
      return element(node);
    };
    const element = (node: ElementView): string => {
      if (node.kind === 'svg') return refuse(ir, 'it renders SVG geometry', node.source);
      const children = node.children.map(widget);
      const block = node.tag === 'div' || node.tag === 'section';
      const layout = block
        ? 'Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, '
        : 'Row(mainAxisSize: MainAxisSize.min, ';
      let content =
        children.length === 0
          ? 'const SizedBox.shrink()'
          : children.length === 1
            ? children[0]!
            : `${layout}children: [${children.join(', ')},],)`;
      if (node.style !== undefined) {
        content = `TokenStyle(tokens: ${invoke(node.style, node.source)}, child: ${content},)`;
      }
      if (node.activate !== undefined || node.disabled !== undefined) {
        const disabled =
          node.disabled === undefined ? undefined : invoke(node.disabled, node.source);
        const semantics = [`button: ${node.tag === 'button'}`];
        if (node.disabled !== undefined) {
          semantics.push(
            `enabled: ${printer.value({ kind: 'not', value: { kind: 'call', fn: node.disabled, args: [] } }, new Map(), node.source)}`
          );
        }
        if (node.activate !== undefined) {
          const press = `() => observeNativeAction(${members.get(node.activate)!}())`;
          const onTap = disabled === undefined ? press : `${disabled} ? null : ${press}`;
          content = `GestureDetector(onTap: ${onTap}, behavior: HitTestBehavior.opaque, child: ${content},)`;
        }
        return `Semantics(${semantics.join(', ')}, child: ${content},)`;
      }
      return content;
    };

    const buildNames = locals();
    const buildLines: string[] = [];
    const provided = ir.provides.map((provide, index) => {
      const snapName = buildNames.take(`provided${index}`);
      const expr = invoke(provide.fn, provide.source);
      buildLines.push(`final ${snapName} = ${expr};`);
      return {
        keyConst: keyNames.get(provide.key)!.constant,
        snapName,
        liveExpr: expr,
      };
    });
    let builtTree = widget(ir.view);
    for (const item of [...provided].reverse()) {
      builtTree = `${item.keyConst}.provideValue(sourceToken: this, value: ${item.snapName}, read: () => mounted ? ${item.liveExpr} : ${item.snapName}, child: ${builtTree},)`;
    }
    buildLines.push(`return ${builtTree};`);

    body.push('', '@override', 'Widget build(BuildContext context) {', ...buildLines, '}', '}');

    if (hasHandle) {
      body.push(
        '',
        `class ${handleClass} {`,
        `${handleClass}._(this._state);`,
        '',
        `final ${stateClass} _state;`
      );
      for (const { name, fn } of ir.projections) {
        const behavior = behaviors.get(fn)!;
        body.push(
          '',
          `${data.valueType(behavior.binding.type, behavior.binding.source)} get ${name} {`,
          `if (!_state.mounted) { throw StateError('This component has been disposed.'); }`,
          `return ${invokeFromHandle(fn, behavior.binding.source)};`,
          '}'
        );
      }
      for (const { name, fn } of ir.actions) {
        const behavior = behaviors.get(fn)!;
        const paramNames = new Names([
          ...DART_WORDS,
          ...OBJECT_MEMBERS,
          ...SUPPORT,
          ...claimedTopNames.keys(),
          ...data.reservedNames,
          ...importPrefixes.values(),
          '_state',
        ]);
        const params = behavior.params.map((param) => ({
          type: data.valueType(param.type, param.source),
          name: paramNames.take(param.name),
        }));
        const signature = params.map((param) => `${param.type} ${param.name}`).join(', ');
        const args = params.map((param) => param.name).join(', ');
        body.push(
          '',
          `ActionDispatch ${name}(${signature}) => _state.${members.get(fn)!}(${args});`
        );
      }
      body.push('}');
    }

    componentBlocks.push(...body, '');
  }

  const dataDeclarations = data.declarations();
  if (data.usesSameTokens || data.usesSameNumber) usesSupport = true;

  const out: string[] = [];
  if (usesAsync) out.push(`import 'dart:async';`, '');
  out.push(`import 'package:flutter/widgets.dart';`);
  if (usesSupport) out.push(`import ${dartString(options.support ?? 'proto_support.dart')};`);
  for (const [uri, prefix] of importPrefixes) {
    if (usedExternPrefixes.has(prefix)) {
      out.push(`import ${dartString(uri)} as ${prefix};`);
    }
  }
  out.push('', ...dataDeclarations, ...contextDeclarations, ...componentBlocks);
  while (out.length > 0 && out.at(-1) === '') out.pop();
  return `${out.join('\n')}\n`;
}
