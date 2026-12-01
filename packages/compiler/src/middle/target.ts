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
  readonly name: 'typescript' | 'rust';
  readonly memory: 'gc' | 'ownership';
  readonly absence: 'undefined' | 'option';
  readonly failure: 'union' | 'result';
  readonly sums: 'discriminated-union' | 'enum';
  readonly async: 'promise' | 'future';
  readonly types: 'structural' | 'nominal';
  readonly valueNames: 'camelCase' | 'snake_case';
}

/** Facts about the host framework that decide which realization fits. */
export interface FrameworkModel {
  /** `pull` hosts rerun a render function; `push` hosts update what a change reaches. */
  readonly update: 'pull' | 'push';
  readonly eventNames: 'onCamelCase' | 'kebab-case' | 'lowercase' | 'PascalCase';
  readonly composition: 'children' | 'slots' | 'parent-element';
}

/** What a host is. Which realization forms a printer can already consume is the
 * printer's own statement, made when it calls the middle end. */
export interface TargetDescription {
  readonly name: ProtoTarget;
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
    framework: { update: 'pull', eventNames: 'onCamelCase', composition: 'children' },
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
    framework: { update: 'push', eventNames: 'kebab-case', composition: 'slots' },
    realizations: {
      'local-state': native('shallowRef'),
      derivation: native('computed'),
      'atomic-publication': native('scheduler flush'),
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
    framework: { update: 'push', eventNames: 'kebab-case', composition: 'slots' },
    realizations: {
      'local-state': native('data'),
      derivation: native('computed'),
      'atomic-publication': native('scheduler flush'),
      'published-read': native('instance property'),
      'outgoing-event': native('$emit'),
      'controlled-value': native('model option'),
      'imperative-action': native('methods'),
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
    framework: { update: 'push', eventNames: 'lowercase', composition: 'slots' },
    realizations: {
      'local-state': {
        kind: 'translated',
        mechanism: 'private field with targeted DOM updates',
        reason: 'A custom element has no state primitive; the dependency sets drive the updates.',
      },
      derivation: {
        kind: 'translated',
        mechanism: 'recompute at commit',
        reason: 'A custom element has no derived-value primitive.',
      },
      'atomic-publication': {
        kind: 'translated',
        mechanism: 'one patch call per commit',
        reason: 'The DOM applies each mutation at once; one patch call publishes a segment.',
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
      absence: native('missing attribute'),
    },
  },
  gpui: {
    name: 'gpui',
    language: rust,
    framework: { update: 'pull', eventNames: 'PascalCase', composition: 'parent-element' },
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
