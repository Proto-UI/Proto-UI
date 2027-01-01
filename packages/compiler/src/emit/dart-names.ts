/** Dart names a generated Flutter library must not claim, shared by its printers. */
import type { SourceSpan } from '../ir.ts';
import { unsupportedHostName } from '../targets/validate.ts';
import { IDENT_RE } from './names.ts';

const wordSet = (words: string, extra?: Iterable<string>) =>
  new Set([...(extra ?? []), ...words.split(' ')]);

const RESERVED = wordSet(
  'assert break case catch class const continue default do else enum extends false final finally for if in is new null rethrow return super switch this throw true try var void while with'
);
export const KEYWORDS = wordSet(
  'abstract as async await covariant deferred dynamic export extension external factory Function get hide implements import interface late library mixin on operator part required sealed set show static sync typedef when yield',
  RESERVED
);
export const OBJECT_MEMBERS = wordSet('hashCode runtimeType toString noSuchMethod');
export const WIDGET_MEMBERS = wordSet(
  'key createState createElement toStringShort toDiagnosticsNode debugFillProperties debugDescribeChildren',
  OBJECT_MEMBERS
);
export const DATA_MEMBERS = wordSet(
  'Object bool int double num String List Type Null Never sameTokens',
  OBJECT_MEMBERS
);
export const CLASS_RESERVED = wordSet(
  'Error StateError ArgumentError FlutterError FlutterErrorDetails Future Widget StatefulWidget State BuildContext Key GlobalKey ValueKey VoidCallback ValueChanged ProtoContextKey ProtoContextSource ControlLabelRef InstanceAssociations ProtoControlLabel ProtoControlTarget ProtoViewEpoch ProtoPart ProtoPartScope ProtoParts TokenTheme TokenTransition protoWatchParts protoWatchControls protoAfterFrame protoFinishFrame ProtoEntryNode ProtoRovingNode ProtoRovingGroup SemanticsRole ProtoFocus ProtoKeys ProtoPress ProtoKeyPress OwnedTaskGroup TaskPolicy TokenStyle ProtoGlass ProtoGlassVariant ProtoActionFailure ProtoActionDispatch ProtoActionDispatcher ProtoTaskInvocation ProtoPostCommitFailure sameValue samePlain protoPlain protoPlainHash protoIsEmptyPlain protoPlainTextLength sameNumber sameOptNumber protoCleanup protoReportErrors protoStepInvalid protoFormatNumber protoSliceUtf16 protoTrimText protoKeepText protoListUnique protoListWithout protoListAppend protoListTake protoKey protoKeyCode protoCurrentColor protoSvgColor protoSvgFill protoSvgStroke protoSvgViewBox protoSvgWidth',
  new Set([...KEYWORDS, ...DATA_MEMBERS])
);
export const LOCAL_RESERVED = [
  ...KEYWORDS,
  ...OBJECT_MEMBERS,
  'widget',
  'context',
  'mounted',
  'setState',
];

/** Authoring marks an exposed member that only related parts call with `__`. Dart keeps a name with
 * a leading underscore inside its library, so the handle says `family` instead. */
export const dartMemberName = (name: string): string =>
  name.replace(/^__+(.?)/, (_, first: string) => `family${first.toUpperCase()}`);

export function checkDartName(
  name: string,
  blocked: ReadonlySet<string>,
  reason: string,
  source: SourceSpan,
  bindings: string[]
): void {
  if (name[0] === '_' || !IDENT_RE.test(name) || RESERVED.has(name) || blocked.has(name)) {
    unsupportedHostName('Flutter', name, source, reason, bindings);
  }
}
