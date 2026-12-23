/** CLI entry point for `proto-compiler lint`. */
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  createProtoProgram,
  locationOf,
  PROTO_TARGETS,
} from './frontend.ts';
import { canonicalSpanFileName } from './sourcemap.ts';

const require = createRequire(import.meta.url);

const USAGE = `Usage: proto-compiler lint <source...> [--target T] [--project FILE] [--json]\nTargets: ${PROTO_TARGETS.join(', ')}\n`;

let targetLowering;
function loadTargetLowering() {
  if (!targetLowering) {
    targetLowering = {
      produceComponentIR: require('./producer.ts').produceComponentIR,
      ComponentIRDiagnostic: require('./targets/validate.ts').ComponentIRDiagnostic,
      emitters: {
        react: require('./targets/react.ts').emitReact,
        gpui: require('./targets/gpui.ts').emitGpui,
        vue2: require('./targets/vue2.ts').emitVue2,
        vue3: require('./targets/vue3.ts').emitVue3,
        'web-components': require('./targets/web-components.ts').emitWebComponents,
        flutter: require('./targets/flutter.ts').emitFlutter,
      },
    };
  }
  return targetLowering;
}

/** Exported Prototype values on the linted root modules. Pure helper modules have none. */
function prototypeEntries(program, rootNames) {
  const checker = program.getTypeChecker();
  const prelude = program.getSourceFile(AUTHORING_DECLARATIONS);
  const decl =
    prelude &&
    prelude.statements.find(
      (stmt) => ts.isInterfaceDeclaration(stmt) && stmt.name.text === 'Prototype'
    );
  const symbol = decl && checker.getSymbolAtLocation(decl.name);
  const protoType = symbol ? checker.getDeclaredTypeOfSymbol(symbol) : undefined;
  if (!protoType) return [];
  const entries = [];
  for (const rootName of [...new Set(rootNames)].sort()) {
    const file =
      program.getSourceFile(rootName) ??
      program.getSourceFiles().find((item) => path.resolve(item.fileName) === rootName);
    if (!file || file.isDeclarationFile) continue;
    const mod = checker.getSymbolAtLocation(file);
    if (!mod) continue;
    for (const exported of checker.getExportsOfModule(mod)) {
      const target =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      if (!(target.flags & ts.SymbolFlags.Value)) continue;
      const site = target.valueDeclaration ?? target.declarations?.[0] ?? file;
      if (checker.isTypeAssignableTo(checker.getTypeOfSymbolAtLocation(target, site), protoType)) {
        entries.push({ fileName: rootName, exportName: exported.name });
      }
    }
  }
  return entries.sort(
    (a, b) => a.fileName.localeCompare(b.fileName) || a.exportName.localeCompare(b.exportName)
  );
}

function spanLocation(program, cwd, span) {
  if (!span || typeof span.file !== 'string') return undefined;
  const matches = program
    .getSourceFiles()
    .filter((file) => canonicalSpanFileName(file.fileName, cwd) === span.file);
  return matches.length === 1
    ? locationOf(matches[0], span.start, span.end - span.start)
    : undefined;
}

function targetDiagnosticOf(error, target, program, cwd, ComponentIRDiagnostic) {
  const structured = error instanceof ComponentIRDiagnostic ? error : undefined;
  const rawCategory = structured?.category;
  const category =
    rawCategory === 'backend-missing' ||
    rawCategory === 'extern-unbound' ||
    rawCategory === 'host-limit' ||
    rawCategory === 'compiler-missing'
      ? rawCategory
      : 'compiler-missing';
  const span = structured?.source;
  const location = spanLocation(program, cwd, span);
  const rawMessage = structured ? structured.message : String(error?.message ?? error);
  const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
  const message =
    location && rawMessage.startsWith(prefix) ? rawMessage.slice(prefix.length) : rawMessage;
  const code = structured?.code || 'PUI_COMPILER_MISSING';
  return {
    code,
    ruleId: 'proto/target-lowering',
    criterion: ['C-COMPILER-FOUNDATION-0001-LANGUAGE', 'C-COMPILER-FOUNDATION-0001-DIAGNOSTICS'],
    category,
    severity: structured?.severity === 'warning' ? 'warning' : 'info',
    message,
    ...(location ? { location } : {}),
    ...(structured?.bindings?.length ? { callChain: [...structured.bindings] } : {}),
    capabilityKey:
      target === 'producer' ? `producer/target-lowering/${code}` : `target/${target}/${code}`,
    trackingRef: null,
  };
}

const compareDiagnostics = (a, b) =>
  (a.location?.file ?? '\uffff').localeCompare(b.location?.file ?? '\uffff') ||
  (a.location?.line ?? 0) - (b.location?.line ?? 0) ||
  (a.location?.column ?? 0) - (b.location?.column ?? 0) ||
  a.ruleId.localeCompare(b.ruleId) ||
  a.message.localeCompare(b.message);

/** A warning is one per fact, whichever targets and parts report it. */
const identityOf = (d) =>
  JSON.stringify(d.severity === 'warning' && d.location ? [d.code, d.location] : d);

function mergeDiagnostics(diagnostics) {
  return [...new Map(diagnostics.map((d) => [identityOf(d), d])).values()].sort(compareDiagnostics);
}

/**
 * C-COMPILER-LINT-0001-RESULT-STATE: once source analysis is complete and valid, each target's
 * `compilable` comes from real IR production and target admission/lowering (the same producer and
 * target entry points `compile` runs), never from the absence of source diagnostics.
 */
function analyzeTargetAdmission(program, base, target, rootNames) {
  if (base.sourceValid !== true || !base.analysisComplete) return base;
  const entries = prototypeEntries(program, rootNames);
  if (entries.length === 0) return base;

  const { produceComponentIR, ComponentIRDiagnostic, emitters } = loadTargetLowering();
  const cwd = program.getCurrentDirectory();
  const targetCompilable = new Map(PROTO_TARGETS.map((t) => [t, true]));
  const targetDiagnostics = new Map(PROTO_TARGETS.map((t) => [t, []]));
  const producerDiagnostics = [];
  let irFailure = false;

  for (const entry of entries) {
    let produced;
    try {
      produced = produceComponentIR(program, {
        fileName: entry.fileName,
        exportName: entry.exportName,
      });
    } catch (error) {
      irFailure = true;
      producerDiagnostics.push(
        targetDiagnosticOf(error, 'producer', program, cwd, ComponentIRDiagnostic)
      );
      continue;
    }
    if (produced.status === 'unavailable') {
      const invalid = produced.diagnostics.filter((d) => d.category === 'source-invalid');
      if (invalid.length > 0) {
        return {
          ...base,
          sourceValid: false,
          targets: Object.fromEntries(
            PROTO_TARGETS.map((t) => [t, { compilable: false, reason: 'source-invalid' }])
          ),
          diagnostics: mergeDiagnostics([...base.diagnostics, ...invalid]),
        };
      }
      irFailure = true;
      producerDiagnostics.push(...produced.diagnostics.map((d) => ({ ...d, severity: 'info' })));
      continue;
    }
    for (const t of PROTO_TARGETS) {
      try {
        emitters[t](produced.component, {
          onWarning: (warning) =>
            targetDiagnostics
              .get(t)
              .push(targetDiagnosticOf(warning, t, program, cwd, ComponentIRDiagnostic)),
        });
      } catch (error) {
        targetCompilable.set(t, false);
        targetDiagnostics
          .get(t)
          .push(targetDiagnosticOf(error, t, program, cwd, ComponentIRDiagnostic));
      }
    }
  }

  const targets = Object.fromEntries(
    PROTO_TARGETS.map((t) => {
      const compilable = !irFailure && targetCompilable.get(t);
      return [
        t,
        compilable ? { compilable: true } : { compilable: false, reason: 'backend-missing' },
      ];
    })
  );
  const relevantTargetDiagnostics = target
    ? targetDiagnostics.get(target)
    : PROTO_TARGETS.flatMap((t) => targetDiagnostics.get(t));
  return {
    ...base,
    targets,
    diagnostics: mergeDiagnostics([
      ...base.diagnostics,
      ...producerDiagnostics,
      ...relevantTargetDiagnostics,
    ]),
  };
}

export function runLintCli(args, io = process) {
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    io.stdout.write(USAGE);
    return 0;
  }

  const options = { rootNames: [], json: false, target: undefined, project: undefined };
  let program;
  try {
    for (let index = 0; index < args.length; index++) {
      const arg = args[index];
      if (arg === '--json') {
        options.json = true;
      } else if (arg === '--target' || arg === '--project') {
        const value = args[++index];
        const key = arg.slice(2);
        if (!value || value.startsWith('--') || options[key]) throw new Error(`Invalid ${arg}.`);
        options[key] = value;
      } else if (arg.startsWith('-')) {
        throw new Error(`Unknown option: ${arg}`);
      } else {
        options.rootNames.push(path.resolve(arg));
      }
    }
    if (options.rootNames.length === 0) throw new Error('Source required.');
    if (options.target && !PROTO_TARGETS.includes(options.target)) {
      throw new Error(`Unknown target: ${options.target}`);
    }
    program = createProtoProgram({
      rootNames: options.rootNames,
      currentDirectory: process.cwd(),
      project: options.project,
    });
  } catch (error) {
    io.stderr.write(`${error instanceof Error ? error.message : error}\n${USAGE}`);
    return 64;
  }

  const report = analyzeTargetAdmission(
    program,
    analyzeProtoProgram(program, { target: options.target }),
    options.target,
    options.rootNames
  );
  if (options.json) {
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    for (const diag of report.diagnostics) {
      const prefix = diag.location
        ? `${diag.location.file}:${diag.location.line}:${diag.location.column}: `
        : '';
      io.stdout.write(
        `${prefix}${diag.severity} [${diag.ruleId}] (${diag.category}) ${diag.message}\n`
      );
    }
    const status =
      report.sourceValid === null ? 'undetermined' : report.sourceValid ? 'valid' : 'invalid';
    io.stdout.write(
      `Source: ${status}; analysis: ${report.analysisComplete ? 'complete' : 'incomplete'}\n`
    );
    for (const [target, readiness] of Object.entries(report.targets)) {
      io.stdout.write(`${target}: ${readiness.compilable ? 'compilable' : 'not compilable'}\n`);
    }
    io.stdout.write(
      `Source closure: ${report.sourceClosure.files.length} files; sha256 ${report.sourceClosure.digest}\n`
    );
  }

  if (report.sourceValid === false) return 1;
  if (!report.analysisComplete || report.sourceValid === null) return 2;
  if (options.target && !report.targets[options.target].compilable) return 2;
  return 0;
}
