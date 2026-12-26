/**
 * Compiler ProtoDiagnostic catalog: single owner of static compiler diagnostic codes
 * (the PUI_* family and trigger-branch), ProtoDiagnostic categories and lint rule
 * code/ruleId/criterion bindings, and of the warnings that a target gives. The other
 * ComponentIRDiagnostic codes from targets/validate.ts belong to the IR validator and still
 * pass through produceComponentIR unchanged.
 */
export type ProtoDiagnosticCategory =
  | 'source-invalid'
  | 'compiler-missing'
  | 'backend-missing'
  | 'extern-unbound'
  | 'host-limit'
  | 'host-unavailable';

export const DIAGNOSTIC_CODES = {
  // Frontend lint rule codes bound by DIAGNOSTIC_RULES.
  boolCondition: 'PUI_BOOL_CONDITION',
  capabilityAssertion: 'PUI_CAPABILITY_ASSERTION',
  compositeMutation: 'PUI_COMPOSITE_MUTATION',
  compositeOperatorEquality: 'PUI_COMPOSITE_OPERATOR_EQUALITY',
  implicitCoercion: 'PUI_IMPLICIT_COERCION',
  inputResponseEffect: 'PUI_INPUT_RESPONSE_EFFECT',
  persistentCapture: 'PUI_PERSISTENT_CAPTURE',
  pureDerivation: 'PUI_PURE_DERIVATION',
  textApi: 'PUI_TEXT_API',
  unicodeLiteral: 'PUI_UNICODE_LITERAL',

  // Frontend and producer completeness/entry codes.
  compilerMissing: 'PUI_COMPILER_MISSING',
  missingEntry: 'PUI_MISSING_ENTRY',

  // Producer source check codes.
  a11yPart: 'PUI_A11Y_PART',
  a11yRelation: 'PUI_A11Y_RELATION',
  anatomyCall: 'PUI_ANATOMY_CALL',
  anatomyCancel: 'PUI_ANATOMY_CANCEL',
  anatomyCardinality: 'PUI_ANATOMY_CARDINALITY',
  anatomyClaim: 'PUI_ANATOMY_CLAIM',
  anatomyContract: 'PUI_ANATOMY_CONTRACT',
  anatomyMethod: 'PUI_ANATOMY_METHOD',
  anatomyRelation: 'PUI_ANATOMY_RELATION',
  anatomyRole: 'PUI_ANATOMY_ROLE',
  anatomyScope: 'PUI_ANATOMY_SCOPE',
  anatomyState: 'PUI_ANATOMY_STATE',
  anatomySubscription: 'PUI_ANATOMY_SUBSCRIPTION',
  anatomyTable: 'PUI_ANATOMY_TABLE',
  capabilityCallback: 'PUI_CAPABILITY_CALLBACK',
  capabilityInput: 'PUI_CAPABILITY_INPUT',
  capabilityMode: 'PUI_CAPABILITY_MODE',
  capabilityPolicy: 'PUI_CAPABILITY_POLICY',
  contextMethod: 'PUI_CONTEXT_METHOD',
  exposeHandle: 'PUI_EXPOSE_HANDLE',
  exposeKey: 'PUI_EXPOSE_KEY',
  exposeMethod: 'PUI_EXPOSE_METHOD',
  focusRequired: 'PUI_FOCUS_REQUIRED',
  hitParticipationMode: 'PUI_HIT_PARTICIPATION_MODE',
  motionInput: 'PUI_MOTION_INPUT',
  lifecycleAction: 'PUI_LIFECYCLE_ACTION',
  lifecycleMethod: 'PUI_LIFECYCLE_METHOD',
  materialCandidate: 'PUI_MATERIAL_CANDIDATE',
  materialSlot: 'PUI_MATERIAL_SLOT',
  nativeRoot: 'PUI_NATIVE_ROOT',
  operationArguments: 'PUI_OPERATION_ARGUMENTS',
  options: 'PUI_OPTIONS',
  preferenceKey: 'PUI_PREFERENCE_KEY',
  propSchema: 'PUI_PROP_SCHEMA',
  propType: 'PUI_PROP_TYPE',
  renderCycle: 'PUI_RENDER_CYCLE',
  rootSurface: 'PUI_ROOT_SURFACE',
  ruleTarget: 'PUI_RULE_TARGET',
  slotDuplicate: 'PUI_SLOT_DUPLICATE',
  stateConstraint: 'PUI_STATE_CONSTRAINT',
  staticName: 'PUI_STATIC_NAME',
  svgNested: 'PUI_SVG_NESTED',
  textControlOptions: 'PUI_TEXT_CONTROL_OPTIONS',
  traitArgument: 'PUI_TRAIT_ARGUMENT',
  triggerBranch: 'trigger-branch',
  unknownOption: 'PUI_UNKNOWN_OPTION',
  viewArguments: 'PUI_VIEW_ARGUMENTS',

  // Compiler CLI JSON error envelope codes.
  cliUsage: 'PUI_CLI_USAGE',
  compileError: 'PUI_COMPILE_ERROR',
  projectError: 'PUI_PROJECT_ERROR',
} as const;

export type ProtoDiagnosticCode = (typeof DIAGNOSTIC_CODES)[keyof typeof DIAGNOSTIC_CODES];

/** An accepted fact that the target's host has no property for. The part works without it. */
export const HOST_UNEXPRESSED = {
  code: 'host-unexpressed',
  category: 'host-limit',
} as const;

export const DIAGNOSTIC_RULES = {
  bool: [DIAGNOSTIC_CODES.boolCondition, 'proto/explicit-bool-condition', ['VALUES']],
  coer: [DIAGNOSTIC_CODES.implicitCoercion, 'proto/no-implicit-coercion', ['VALUES', 'EQUALITY']],
  text: [DIAGNOSTIC_CODES.textApi, 'proto/text-api', ['TEXT']],
  uni: [DIAGNOSTIC_CODES.unicodeLiteral, 'proto/text-api', ['TEXT']],
  pure: [DIAGNOSTIC_CODES.pureDerivation, 'proto/pure-derivation', ['PHASES']],
  resp: [DIAGNOSTIC_CODES.inputResponseEffect, 'proto/input-response', ['EFFECTS']],
  cap: [
    DIAGNOSTIC_CODES.capabilityAssertion,
    'proto/no-capability-assertion',
    ['LANGUAGE', 'VALUES'],
  ],
  mut: [
    DIAGNOSTIC_CODES.compositeMutation,
    'proto/composite-value-semantics',
    ['VALUES', 'EQUALITY'],
  ],
  eq: [
    DIAGNOSTIC_CODES.compositeOperatorEquality,
    'proto/composite-value-semantics',
    ['VALUES', 'EQUALITY'],
  ],
  pc: [DIAGNOSTIC_CODES.persistentCapture, 'proto/persistent-capture-state', ['CAPTURES']],
} as const;

export function typescriptDiagnosticCode(tsCode: number): `PUI_TYPESCRIPT_${number}` {
  return `PUI_TYPESCRIPT_${tsCode}`;
}
