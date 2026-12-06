import type { ProtoTarget } from '../frontend/types.ts';

/** How a host provides one capability. `native` is the host's own mechanism,
 * `translated` maps onto a different host mechanism with the same observable
 * result, and `emulated` needs support code the host lacks. */
export type RealizationKind = 'native' | 'translated' | 'emulated';

export interface Realization {
  readonly kind: RealizationKind;
  /** The host mechanism a printer uses. */
  readonly mechanism: string;
  /** Required for anything that is not native. */
  readonly reason?: string;
}

export const CAPABILITIES = [
  'local-state',
  'derivation',
  'atomic-publication',
  'published-read',
  'outgoing-event',
  'controlled-value',
  'imperative-action',
  'context',
  'owned-task',
  'absence',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Facts about the target language that decide how values and control print. */
export interface LanguageModel {
  readonly name: 'typescript' | 'rust' | 'dart' | 'javascript';
  readonly memory: 'gc' | 'ownership';
  readonly absence: 'undefined' | 'option' | 'nullable';
  readonly failure: 'union' | 'result';
  readonly sums: 'discriminated-union' | 'enum' | 'sealed-class';
  readonly async: 'promise' | 'future';
  readonly types: 'structural' | 'nominal' | 'dynamic';
  readonly valueNames: 'camelCase' | 'snake_case';
}

export type EventNames = 'onCamelCase' | 'camelCase' | 'kebab-case' | 'declared' | 'PascalCase';

/** Where projections and public actions live relative to any host carrier:
 * `exposed` hands the consumer the handle itself, `carrier-handle` isolates them
 * on a dedicated `handle` member of the host carrier, and `carrier` places them
 * on the host carrier directly. */
export type HandleSurface = 'exposed' | 'carrier-handle' | 'carrier';

/** Facts about the host framework that decide which realization fits. */
export interface FrameworkModel {
  /** `pull` hosts rerun a render function; `push` hosts update what a change reaches. */
  readonly update: 'pull' | 'push';
  /** How the host spells the name a listener attaches to. */
  readonly eventNames: EventNames;
  readonly composition: 'children' | 'slots' | 'parent-element';
  readonly handle: HandleSurface;
  /** `synchronous`: the host runs a watcher inside the write that reaches it. */
  readonly notification: 'synchronous' | 'deferred';
  /** A Context subscriber can run inside publication even when rendering is deferred. */
  readonly synchronousProviders?: boolean;
  /** Re-reads host inputs on action entry, which may invoke host getters. */
  readonly liveActionInputs?: boolean;
}

/** What a host is. Which realization forms a printer can already consume is the
 * printer's own statement, made when it calls the middle end. */
export interface TargetDescription<Name extends string = ProtoTarget> {
  readonly name: Name;
  readonly language: LanguageModel;
  readonly framework: FrameworkModel;
  readonly realizations: Readonly<Record<Capability, Realization>>;
}

const typescript: LanguageModel = {
  name: 'typescript',
  memory: 'gc',
  absence: 'undefined',
  failure: 'union',
  sums: 'discriminated-union',
  async: 'promise',
  types: 'structural',
  valueNames: 'camelCase',
};

const rust: LanguageModel = {
  name: 'rust',
  memory: 'ownership',
  absence: 'option',
  failure: 'result',
  sums: 'enum',
  async: 'future',
  types: 'nominal',
  valueNames: 'snake_case',
};

const native = (mechanism: string): Realization => ({ kind: 'native', mechanism });
const cancellation = 'AbortController';

export const TARGETS: Readonly<Record<ProtoTarget, TargetDescription>> = {
  react: {
    name: 'react',
    language: typescript,
    framework: {
      update: 'pull',
      eventNames: 'onCamelCase',
      composition: 'children',
      handle: 'exposed',
      notification: 'deferred',
    },
    realizations: {
      'local-state': native('useState'),
      derivation: native('expression in render'),
      'atomic-publication': native('automatic batching'),
      'published-read': {
        kind: 'translated',
        mechanism: 'instance record written at commit',
        reason:
          'React hands state to a render only. A handle, a listener and a second action in the same tick read the record.',
      },
      'outgoing-event': native('callback prop'),
      'controlled-value': native('value, defaultValue and onChange props'),
      'imperative-action': native('useImperativeHandle'),
      context: native('createContext'),
      'owned-task': {
        kind: 'translated',
        mechanism: cancellation,
        reason: 'React has no task ownership; a handler owns the request and aborts it.',
      },
      absence: native('undefined'),
    },
  },
  vue3: {
    name: 'vue3',
    language: typescript,
    // Vue 3 matches a camelCase event to a listener spelled either way.
    framework: {
      update: 'push',
      eventNames: 'camelCase',
      composition: 'slots',
      handle: 'exposed',
      notification: 'synchronous',
      liveActionInputs: true,
    },
    realizations: {
      'local-state': native('shallowRef'),
      derivation: native('expression in the render function'),
      'atomic-publication': {
        kind: 'translated',
        mechanism: 'one shallowRef of a frozen record per publication cell',
        reason:
          'The scheduler batches renders, but a flush: "sync" watcher runs inside each ref write. Fields that publish together share one ref, so one write shows the commit whole.',
      },
      'published-read': native('ref value'),
      'outgoing-event': native('emits'),
      'controlled-value': native('v-model'),
      'imperative-action': native('expose'),
      context: native('provide and inject'),
      'owned-task': {
        kind: 'translated',
        mechanism: `${cancellation} with onScopeDispose`,
        reason: 'Vue ties cleanup to the effect scope, not to a task.',
      },
      absence: native('undefined'),
    },
  },
  vue2: {
    name: 'vue2',
    language: typescript,
    // Vue 2 matches an event name exactly, and a DOM template lowercases a listener.
    framework: {
      update: 'push',
      eventNames: 'kebab-case',
      composition: 'slots',
      handle: 'carrier-handle',
      notification: 'synchronous',
      liveActionInputs: true,
    },
    realizations: {
      'local-state': {
        kind: 'translated',
        mechanism: 'data, with a frozen value cell for mutable numbers',
        reason:
          'Vue 2 compares primitive assignments with ===, so a numeric cell preserves signed-zero changes.',
      },
      derivation: native('expression in the render function'),
      'atomic-publication': {
        kind: 'translated',
        mechanism: 'one data property of a frozen record per publication cell',
        reason:
          'The scheduler batches renders, but a sync: true watcher runs inside each data write. Fields that publish together share one property, so one write shows the commit whole.',
      },
      'published-read': native('instance property'),
      'outgoing-event': native('$emit'),
      'controlled-value': native('model option'),
      'imperative-action': {
        kind: 'translated',
        mechanism: 'methods, gathered with the projections in a computed handle',
        reason:
          'Props, state, methods and Vue internals share the instance, so projections and public actions live on instance.handle.',
      },
      context: native('provide and inject'),
      'owned-task': {
        kind: 'translated',
        mechanism: `${cancellation} with beforeDestroy`,
        reason: 'Vue 2 ties cleanup to the instance lifecycle, not to a task.',
      },
      absence: native('undefined'),
    },
  },
  'web-components': {
    name: 'web-components',
    language: typescript,
    framework: {
      update: 'push',
      eventNames: 'declared',
      composition: 'slots',
      handle: 'carrier',
      notification: 'deferred',
      synchronousProviders: true,
      liveActionInputs: true,
    },
    realizations: {
      'local-state': {
        kind: 'translated',
        mechanism: 'private field and a patch of the bound nodes',
        reason:
          'A custom element has no state primitive; a write the view reads schedules the patch.',
      },
      derivation: {
        kind: 'translated',
        mechanism: 'recompute in the patch',
        reason: 'A custom element has no derived-value primitive.',
      },
      'atomic-publication': {
        kind: 'translated',
        mechanism: 'one patch in the microtask after a commit',
        reason: 'The DOM applies each mutation at once; one deferred patch shows a segment whole.',
      },
      'published-read': native('private field'),
      'outgoing-event': native('CustomEvent'),
      'controlled-value': native('property and event'),
      'imperative-action': native('element methods'),
      context: {
        kind: 'emulated',
        mechanism: 'context request event',
        reason: 'The platform has no ambient value channel.',
      },
      'owned-task': {
        kind: 'translated',
        mechanism: `${cancellation} with disconnectedCallback`,
        reason: 'The platform ties cleanup to connection, not to a task.',
      },
      absence: native('undefined property'),
    },
  },
  gpui: {
    name: 'gpui',
    language: rust,
    framework: {
      update: 'pull',
      eventNames: 'PascalCase',
      composition: 'parent-element',
      handle: 'exposed',
      notification: 'deferred',
    },
    realizations: {
      'local-state': native('struct field with cx.notify'),
      derivation: native('expression in render'),
      'atomic-publication': native('one cx.notify per update'),
      'published-read': native('entity field'),
      'outgoing-event': native('EventEmitter'),
      'controlled-value': native('builder and subscription'),
      'imperative-action': native('Entity::update'),
      context: {
        kind: 'emulated',
        mechanism: 'explicit context scope',
        reason: 'GPUI has globals and explicit passing but no tree-scoped ambient value.',
      },
      'owned-task': native('held Task, cancelled on drop'),
      absence: native('Option<T>'),
    },
  },
};

/** A signal's public name in the spelling a host's listeners use. */
export function eventName(convention: EventNames, name: string): string {
  const first = String.fromCodePoint(name.codePointAt(0)!);
  const rest = name.slice(first.length);
  switch (convention) {
    case 'camelCase':
    case 'declared':
      return name;
    case 'onCamelCase':
      return `on${first.toUpperCase()}${rest}`;
    case 'PascalCase':
      return `${first.toUpperCase()}${rest}`;
    case 'kebab-case':
      return name.replace(/\B(\p{Lu})/gu, '-$1').toLowerCase();
  }
}
