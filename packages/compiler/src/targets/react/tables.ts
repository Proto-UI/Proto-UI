import { TRAIT_MODULES } from '../typescript/traits.ts';
import ts from 'typescript';
import {
  arrow,
  atSource,
  call,
  constDecl,
  f,
  id,
  param,
  semanticExport,
  str,
} from '../typescript/ast.ts';
import type { TsHost, TsUnit } from '../typescript/unit.ts';

import { INPUT_SUPPORT } from '../typescript/events.ts';

const modules = {
  ...TRAIT_MODULES,
  'react-dom': ['createPortal'],
  '@proto.ui/compiler/support/elements': INPUT_SUPPORT,
  react: [
    'CSSProperties',
    'ReactNode',
    'Fragment',
    'Ref',
    'createElement',
    'createContext',
    'useContext',
    'forwardRef',
    'useInsertionEffect',
    'useLayoutEffect',
    'useRef',
    'useState',
    'useReducer',
    'useSyncExternalStore',
  ],
  '@proto.ui/compiler/support/react': [
    'ActionDispatch',
    'ActionFailure',
    'ContextValue',
    'FieldDraft',
    'FieldStore',
    'HostValueError',
    'InputLease',
    'InputPresence',
    'SignalQueue',
    'checkTaskResult',
    'createNativeContext',
    'committed',
    'deferAction',
    'dispatchAction',
    'dispatchViewCleanup',
    'disposed',
    'finishAction',
    'missingInput',
    'numberFromBits',
    'observeCallback',
    'observeNativeAction',
    'observeNativeActions',
    'observeNativeTask',
    'omittedInput',
    'ownMember',
    'presentInput',
    'readBool',
    'readCallback',
    'readNumber',
    'readObject',
    'readText',
    'readEnum',
    'readTokens',
    'readTextList',
    'readUnit',
    'sameTokens',
    'sendSignal',
    'sendSignals',
    'useContextSnapshot',
    'useFixedInputs',
    'useInputPublication',
    'useProvidedContext',
    'usePublishedInputs',
    'useRequiredContext',
  ],
  '@proto.ui/compiler/support/react/retained': [
    'useRetainedHandle',
    'useRetainedInputs',
    'useRetainedView',
    'useCreatedActions',
    'useTaskLifetime',
  ],
  '@proto.ui/compiler/support/owned-tasks': [
    'OwnedTaskGroup',
    'PostCommit',
    'TaskControl',
    'TaskExit',
  ],
};
const hostLocals = [
  '$props',
  '$self',
  '$inputs',
  '$checked',
  '$fields',
  '$draft',
  '$signals',
  '$owner',
  '$lease',
  '$store',
  '$ref',
  '$bindInputs',
  '$geometry',
  '$presence',
  '$window',
  '$revision',
  '$windowRequest',
  '$refresh',
  '$triggerRoute',
  '$labelParticipant',
  '$focusTarget',
  '$preferences',
  '$material',
  '$candidates',
  '$portalOwner',
  '$setPortalOwner',
  '$overlay',
  '$nativeControl',
  '$key',
  '$index',
  '$facts',
  '$part',
  '$parts',
  '$domain',
  '$values',
  '$handle',
  '$before',
  '$after',
  '$view',
  '$task',
  '$tasks',
  '$enter',
  '$body',
  '$retireTasks',
  '$signal',
  '$outcome',
  '$group',
  '$afterCommit',
  '$effect',
];

/** The React 19.2 and later host. Its support uses React's own hooks alone. */
export const REACT: TsHost = {
  target: 'react',
  label: 'React',
  modules,
  locals: hostLocals,
  reservedProps: ['key', 'ref', '__self', '__source', '__proto__'],
  signalListenerProps: true,
};

/** Support whose form depends on the React release that loads. */
const VERSIONED = new Set([
  'usePublishedInputs',
  'useProvidedContext',
  'useRetainedInputs',
  'useRetainedHandle',
  'useRetainedView',
  'useTaskLifetime',
]);

/** The host for the whole supported range, from React 18.3. The versioned names
 * come from `support/react/earlier`, which picks each form as it loads. */
export const REACT_FROM_18_3: TsHost = {
  ...REACT,
  modules: {
    ...Object.fromEntries(
      Object.entries(modules).map(([module, names]) => [
        module,
        names.filter((name) => !VERSIONED.has(name)),
      ])
    ),
    '@proto.ui/compiler/support/react/earlier': [...VERSIONED],
  },
};

/** One nominal React context per Context key the unit uses. */
export function channels(unit: TsUnit): ts.Statement[] {
  const declarations: ts.Statement[] = [];
  const exports: ts.ExportSpecifier[] = [];
  for (const { key, name, identity } of unit.keys.values()) {
    const { type, source } = key.binding;
    const origin = str(`Context ${JSON.stringify(key.debugName)}`);
    const check = arrow([param('$value')], unit.data.read(type, id('$value'), origin));
    const same = arrow(
      [param('$before'), param('$after')],
      unit.data.compare(type, id('$before'), id('$after'), true)
    );
    declarations.push(atSource(constDecl(identity, call(id('Symbol'))), source));
    const domain = [unit.data.type(type), f.createTypeQueryNode(id(identity))];
    const channel = f.createCallExpression(unit.use('createNativeContext'), domain, [
      id(identity),
      str(key.debugName),
      check,
      same,
    ]);
    declarations.push(atSource(constDecl(name, channel), source));
    if (key.exportName !== undefined) exports.push(semanticExport(name, key.exportName));
  }
  if (exports.length)
    declarations.push(f.createExportDeclaration(undefined, false, f.createNamedExports(exports)));
  return declarations;
}
