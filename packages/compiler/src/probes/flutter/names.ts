import type { ComponentBody, LiteralValue, SourceSpan } from '../../targets/component-ir.ts';
import { reject, unsupportedHostName } from '../../targets/validation/diagnostic.ts';

export const HOST = 'Flutter';

export const DART_RESERVED = new Set([
  'assert',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'do',
  'else',
  'enum',
  'extends',
  'false',
  'final',
  'finally',
  'for',
  'if',
  'in',
  'is',
  'new',
  'null',
  'rethrow',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'var',
  'void',
  'while',
  'with',
]);

// Words a Dart local or type name cannot be, beyond those TypeScript already reserves.
export const DART_WORDS = [
  ...DART_RESERVED,
  'abstract',
  'as',
  'async',
  'await',
  'covariant',
  'deferred',
  'dynamic',
  'export',
  'extension',
  'external',
  'factory',
  'Function',
  'get',
  'hide',
  'implements',
  'import',
  'interface',
  'late',
  'library',
  'mixin',
  'on',
  'operator',
  'part',
  'required',
  'sealed',
  'set',
  'show',
  'static',
  'sync',
  'typedef',
  'when',
  'yield',
];

export const OBJECT_MEMBERS = new Set(['hashCode', 'runtimeType', 'toString', 'noSuchMethod']);

export const SUPPORT = [
  'dispatchAction',
  'sendSignal',
  'sendEvent',
  'sendSignals',
  'observeNativeAction',
  'observeNativeTask',
  'sameTokens',
  'sameNumber',
];

export const TOP_LEVEL_DART_NAMES = [
  'Object',
  'bool',
  'int',
  'double',
  'num',
  'String',
  'List',
  'Null',
  'Never',
  'Type',
  'Error',
  'Exception',
  'StackTrace',
  'StateError',
  'ArgumentError',
  'Future',
  'FutureOr',
  'Completer',
  'Stream',
  'Widget',
  'StatefulWidget',
  'StatelessWidget',
  'InheritedWidget',
  'State',
  'BuildContext',
  'Key',
  'ValueKey',
  'GlobalKey',
  'ChangeNotifier',
  'ListenableBuilder',
  'FlutterError',
  'FlutterErrorDetails',
  'VoidCallback',
  'ValueChanged',
  'Text',
  'Column',
  'Row',
  'SizedBox',
  'GestureDetector',
  'Semantics',
  'HitTestBehavior',
  'MainAxisSize',
  'CrossAxisAlignment',
  'ActionDispatch',
  'ActionResult',
  'ActionCommitted',
  'ActionFailed',
  'ActionDisposed',
  'ActionEffectFailed',
  'ActionQueued',
  'MissingProviderError',
  'ProtoContextSource',
  'ProtoContextController',
  'ProtoContextKey',
  'ProtoContextProvider',
  'TaskPolicy',
  'TaskOutcome',
  'TaskCompleted',
  'TaskCancelled',
  'TaskSuperseded',
  'TaskOwnerEnded',
  'TaskFailed',
  'TaskEffectFailed',
  'TaskActionFailure',
  'TaskInvocation',
  'TaskStep',
  'TaskStepComplete',
  'TaskStepFailed',
  'TaskStepEffectFailed',
  'TaskStepPending',
  'TaskStepWait',
  'OwnedTaskGroup',
  'TokenTheme',
  'TokenStyle',
  ...SUPPORT,
];

export const CLASS_RESERVED = new Set([...DART_WORDS, ...TOP_LEVEL_DART_NAMES, ...OBJECT_MEMBERS]);

export const DATA_MEMBER_RESERVED = new Set([
  ...OBJECT_MEMBERS,
  'Object',
  'bool',
  'int',
  'double',
  'num',
  'String',
  'List',
  'Type',
  'Null',
  'Never',
  'sameTokens',
  'sameNumber',
]);

export const WIDGET_MEMBERS = new Set([
  ...OBJECT_MEMBERS,
  'key',
  'createState',
  'createElement',
  'toStringShort',
  'toDiagnosticsNode',
  'debugFillProperties',
  'debugDescribeChildren',
]);

// Members every State already has. Backing members are private (`_...`) and public
// projections/actions live on `state.handle`, so only local variables avoid these.
export const STATE_MEMBERS = [
  ...OBJECT_MEMBERS,
  'handle',
  'widget',
  'context',
  'mounted',
  'initState',
  'didUpdateWidget',
  'reassemble',
  'setState',
  'deactivate',
  'activate',
  'dispose',
  'build',
  'didChangeDependencies',
  'debugFillProperties',
  'toStringShort',
  'toDiagnosticsNode',
];

export function refuse(ir: ComponentBody, what: string, source: SourceSpan = ir.source): never {
  return reject(
    'host-lowering',
    source,
    `The ${HOST} probe does not print ${JSON.stringify(ir.name)}: ${what}.`,
    [ir.id]
  );
}

export function checkPublicDartName(
  target: string,
  name: string,
  reserved: ReadonlySet<string>,
  carrierReason: string,
  source: SourceSpan,
  bindings: readonly string[]
): void {
  if (name.startsWith('_') || !/^[A-Za-z$][A-Za-z0-9_$]*$/.test(name) || DART_RESERVED.has(name)) {
    unsupportedHostName(
      target,
      name,
      source,
      'Dart cannot expose this spelling as a public identifier.',
      bindings
    );
  }
  if (reserved.has(name)) {
    unsupportedHostName(
      target,
      name,
      source,
      `${carrierReason} Choose a distinct public name.`,
      bindings
    );
  }
}

export function dartString(value: string): string {
  const escapes: Record<string, string> = {
    '\\': '\\\\',
    "'": "\\'",
    $: '\\$',
    '\n': '\\n',
    '\r': '\\r',
    '\t': '\\t',
  };
  let out = '';
  for (const character of value) {
    const code = character.codePointAt(0)!;
    const control = code < 0x20 || code === 0x7f || (code >= 0xd800 && code <= 0xdfff);
    out += escapes[character] ?? (control ? `\\u{${code.toString(16)}}` : character);
  }
  return `'${out}'`;
}

export function dartLiteral(value: LiteralValue): string {
  switch (value.kind) {
    case 'bool':
      return String(value.value);
    case 'text':
      return dartString(value.value);
    case 'tokens':
      return `const [${value.values.map(dartString).join(', ')}]`;
  }
  const bits = new DataView(new ArrayBuffer(8));
  bits.setBigUint64(0, BigInt(`0x${value.bits}`));
  const number = bits.getFloat64(0);
  if (Number.isNaN(number)) return 'double.nan';
  if (!Number.isFinite(number)) return number < 0 ? 'double.negativeInfinity' : 'double.infinity';
  const text = Object.is(number, -0) ? '-0' : String(number);
  // A Dart literal without a point or an exponent is an int.
  return /[.e]/.test(text) ? text : `${text}.0`;
}
