/**
 * Standard Source Map v3 (ECMA-426) and structured authored-origin mapping
 * shared by TypeScript/Web and Rust/GPUI target printers.
 */
import path from 'node:path';
import type ts from 'typescript';
import type { SourceSpan } from './ir.ts';

export interface NodeOrigin {
  readonly source: SourceSpan;
  readonly name?: string;
}

export interface GeneratedSpanMark {
  /** 0-based generated line index. */
  readonly generatedLine: number;
  /** 0-based generated column index (UTF-16 code units). */
  readonly generatedColumn: number;
  readonly source: SourceSpan;
  readonly name?: string;
}

export interface SourceOriginEntry {
  /** 1-based generated line number. */
  readonly generatedLine: number;
  /** 1-based generated column number (UTF-16 code units). */
  readonly generatedColumn: number;
  /** Authored source file key matching the IR SourceSpan. */
  readonly file: string;
  /** 1-based authored line number. */
  readonly line: number;
  /** 1-based authored column number (UTF-16 code units). */
  readonly column: number;
  /** 0-based UTF-16 start offset in the authored file. */
  readonly start: number;
  /** 0-based UTF-16 end offset in the authored file. */
  readonly end: number;
  readonly name?: string;
}

export interface SourceMapV3 {
  readonly version: 3;
  readonly file?: string;
  readonly sources: readonly string[];
  readonly sourcesContent?: readonly (string | null)[];
  readonly names: readonly string[];
  readonly mappings: string;
}

export interface EmittedArtifact {
  readonly code: string;
  readonly sourceMap: SourceMapV3;
  readonly origins: readonly SourceOriginEntry[];
}

export interface DecodedMapping {
  /** 1-based generated line number. */
  readonly generatedLine: number;
  /** 1-based generated column number. */
  readonly generatedColumn: number;
  readonly source: string;
  /** 1-based original line number. */
  readonly originalLine: number;
  /** 1-based original column number. */
  readonly originalColumn: number;
  readonly name?: string;
}

export interface ResolvedSourcePosition {
  readonly source: string;
  /** 1-based authored line number. */
  readonly line: number;
  /** 1-based authored column number. */
  readonly column: number;
  readonly name?: string;
}

export type SourceTextLookup = ReadonlyMap<string, string> | Readonly<Record<string, string>>;

export interface SourceMapEmitOptions {
  readonly file?: string;
  readonly sources?: SourceTextLookup;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_DECODE = new Map<string, number>([...BASE64].map((ch, idx) => [ch, idx]));

const compareCanonical = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/** Encode a signed integer as a Base64 VLQ string per Source Map v3. */
export function encodeVlq(value: number): string {
  if (!Number.isSafeInteger(value)) throw new RangeError(`VLQ requires a safe integer: ${value}`);
  // Take the sign and four low bits first. Doubling the whole magnitude could
  // lose precision at the safe-integer limit. Only shift individual digits.
  let magnitude = Math.abs(value);
  let digit = ((magnitude & 15) << 1) | (value < 0 ? 1 : 0);
  magnitude = Math.floor(magnitude / 16);
  let out = '';
  while (magnitude) {
    out += BASE64[digit | 32]!;
    digit = magnitude & 31;
    magnitude = Math.floor(magnitude / 32);
  }
  return out + BASE64[digit]!;
}

/** Decode one signed Base64 VLQ integer starting at `start`. */
export function decodeVlq(input: string, start: number): [value: number, nextIndex: number] {
  let result = 0n;
  let shift = 0n;
  let index = start;
  for (;;) {
    if (index >= input.length) throw new Error('Unexpected end of Base64 VLQ sequence.');
    const ch = input[index++]!;
    const digit = BASE64_DECODE.get(ch);
    if (digit === undefined) throw new Error(`Invalid Base64 VLQ character: ${JSON.stringify(ch)}`);
    const continuation = (digit & 0x20) !== 0;
    result |= BigInt(digit & 0x1f) << shift;
    shift += 5n;
    if (!continuation) break;
    if (shift >= 60n) throw new RangeError('Base64 VLQ sequence exceeds safe integer range.');
  }
  const negative = (result & 1n) === 1n;
  const magnitude = result >> 1n;
  if (magnitude > MAX_SAFE_BIGINT) {
    throw new RangeError(`Decoded Base64 VLQ exceeds safe integer range: ${magnitude}`);
  }
  return [Number(negative ? -magnitude : magnitude), index];
}

/** Compute 0-based UTF-16 character offsets of every line start in `text`. */
export function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 10 /* \n */) {
      starts.push(i + 1);
    } else if (ch === 13 /* \r */) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    }
  }
  return starts;
}

/** Map a 0-based UTF-16 offset into 0-based `{ line, column }` using `lineStarts`. */
export function offsetToLineCol(
  lineStarts: readonly number[],
  offset: number
): { line: number; column: number } {
  const clamped = Math.max(0, offset);
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (lineStarts[mid]! <= clamped) low = mid;
    else high = mid - 1;
  }
  return { line: low, column: clamped - lineStarts[low]! };
}

/**
 * Canonical source-file name recorded by ModuleProducer: relative POSIX path
 * inside `currentDirectory`, or basename for external files.
 */
export function canonicalSpanFileName(fileName: string, currentDirectory: string): string {
  const rel = path.relative(currentDirectory, fileName);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel)
    ? rel.split(path.sep).join('/')
    : path.basename(fileName);
}

/**
 * Resolve an IR SourceSpan file name back to the unique matching SourceFile in
 * `program`. ModuleProducer records in-root files relative to `currentDirectory`
 * and external files by basename (`canonicalSpanFileName`). Returns `undefined`
 * when `name` is empty or matches zero or multiple SourceFiles, so an ambiguous
 * external basename is never attributed to one of several loaded files.
 */
export function findSpanSourceFile(
  program: ts.Program,
  currentDirectory: string,
  name: string | undefined
): ts.SourceFile | undefined {
  if (!name) return undefined;
  let match: ts.SourceFile | undefined;
  for (const file of program.getSourceFiles()) {
    if (canonicalSpanFileName(file.fileName, currentDirectory) !== name) continue;
    if (match) return undefined;
    match = file;
  }
  return match;
}

/**
 * Extract a deterministic `spanFile -> text` lookup map from a Proto `ts.Program`.
 * Ambiguous external basenames are omitted rather than misattributed.
 */
export function sourceTextsFromProgram(
  program: ts.Program,
  currentDirectory = program.getCurrentDirectory()
): ReadonlyMap<string, string> {
  const buckets = new Map<string, string | undefined>();
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile) continue;
    const key = canonicalSpanFileName(sf.fileName, currentDirectory);
    buckets.set(key, buckets.has(key) ? undefined : sf.text);
  }
  const map = new Map<string, string>();
  for (const key of [...buckets.keys()].sort(compareCanonical)) {
    const text = buckets.get(key);
    if (text !== undefined) map.set(key, text);
  }
  return map;
}

function lookupSourceText(sources: SourceTextLookup | undefined, file: string): string | undefined {
  if (!sources) return undefined;
  if (sources instanceof Map) return sources.get(file);
  const record = sources as Readonly<Record<string, string>>;
  return Object.hasOwn(record, file) ? record[file] : undefined;
}

function spanWidth(span: SourceSpan): number {
  return Math.max(0, span.end - span.start);
}

/**
 * Build a deterministic Source Map v3 and structured origin mapping table from
 * generated code and raw AST-tracked `(generatedLine, generatedColumn) -> SourceSpan` marks.
 */
export function buildEmittedArtifact(
  code: string,
  marks: readonly GeneratedSpanMark[],
  options: SourceMapEmitOptions = {}
): EmittedArtifact {
  // Stable sort retains printer order for coincident marks. Compact the private
  // copy in place, preferring the last of equally narrow spans.
  const deduped = marks
    .slice()
    .sort((a, b) => a.generatedLine - b.generatedLine || a.generatedColumn - b.generatedColumn);
  let count = 0;
  for (const mark of deduped) {
    const prev = deduped[count - 1];
    if (
      prev &&
      prev.generatedLine === mark.generatedLine &&
      prev.generatedColumn === mark.generatedColumn
    ) {
      if (spanWidth(mark.source) <= spanWidth(prev.source)) {
        deduped[count - 1] = mark;
      }
      continue;
    }
    deduped[count++] = mark;
  }
  deduped.length = count;

  const sourceSet = new Set<string>();
  const nameSet = new Set<string>();
  for (const mark of deduped) {
    sourceSet.add(mark.source.file);
    if (mark.name) nameSet.add(mark.name);
  }
  const sources = [...sourceSet].sort(compareCanonical);
  const names = [...nameSet].sort(compareCanonical);
  const sourceIndexByFile = new Map(sources.map((file, idx) => [file, idx]));
  const nameIndexByName = new Map(names.map((name, idx) => [name, idx]));

  const lineStartsByFile = new Map<string, number[]>();
  const sourcesContent: (string | null)[] = [];
  let hasAnyContent = false;
  for (const file of sources) {
    const text = lookupSourceText(options.sources, file);
    if (text !== undefined) {
      hasAnyContent = true;
      sourcesContent.push(text);
      lineStartsByFile.set(file, computeLineStarts(text));
    } else {
      sourcesContent.push(null);
    }
  }

  const generatedLineCount = computeLineStarts(code).length;
  const mappings = new Array<string>(generatedLineCount);
  const origins: SourceOriginEntry[] = [];

  let prevSourceIndex = 0;
  let prevOrigLine = 0;
  let prevOrigCol = 0;
  let prevNameIndex = 0;
  let lastLine = -1;
  let prevGenCol = 0;

  for (const mark of deduped) {
    if (mark.generatedLine < 0 || mark.generatedLine >= generatedLineCount) continue;
    if (mark.generatedLine !== lastLine) {
      lastLine = mark.generatedLine;
      prevGenCol = 0;
    }
    const sourceIndex = sourceIndexByFile.get(mark.source.file)!;
    const lineStarts = lineStartsByFile.get(mark.source.file);
    const orig = lineStarts
      ? offsetToLineCol(lineStarts, mark.source.start)
      : { line: 0, column: Math.max(0, mark.source.start) };

    let segment =
      encodeVlq(mark.generatedColumn - prevGenCol) +
      encodeVlq(sourceIndex - prevSourceIndex) +
      encodeVlq(orig.line - prevOrigLine) +
      encodeVlq(orig.column - prevOrigCol);
    prevGenCol = mark.generatedColumn;
    prevSourceIndex = sourceIndex;
    prevOrigLine = orig.line;
    prevOrigCol = orig.column;

    if (mark.name) {
      const nameIndex = nameIndexByName.get(mark.name)!;
      segment += encodeVlq(nameIndex - prevNameIndex);
      prevNameIndex = nameIndex;
    }
    const line = mappings[mark.generatedLine];
    mappings[mark.generatedLine] = line ? `${line},${segment}` : segment;

    origins.push({
      generatedLine: mark.generatedLine + 1,
      generatedColumn: mark.generatedColumn + 1,
      file: mark.source.file,
      line: orig.line + 1,
      column: orig.column + 1,
      start: mark.source.start,
      end: mark.source.end,
      ...(mark.name ? { name: mark.name } : {}),
    });
  }

  const sourceMap: SourceMapV3 = {
    version: 3,
    ...(options.file !== undefined ? { file: options.file } : {}),
    sources,
    ...(hasAnyContent ? { sourcesContent } : {}),
    names,
    mappings: mappings.join(';'),
  };
  return { code, sourceMap, origins };
}

/** Decode a Source Map v3 into 1-based mappings for inspection and round-trip lookup. */
export function decodeSourceMapV3(map: SourceMapV3): readonly DecodedMapping[] {
  if (map.version !== 3) throw new Error(`Unsupported source map version: ${String(map.version)}`);
  const out: DecodedMapping[] = [];
  const lines = map.mappings.split(';');
  let sourceIndex = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let nameIndex = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx]!;
    if (!line) continue;
    let generatedColumn = 0;
    const segments = line.split(',');
    for (const segment of segments) {
      if (!segment) continue;
      let cursor = 0;
      const [genColDelta, next1] = decodeVlq(segment, cursor);
      generatedColumn += genColDelta;
      cursor = next1;
      if (cursor >= segment.length) continue;

      const [srcDelta, next2] = decodeVlq(segment, cursor);
      const [origLineDelta, next3] = decodeVlq(segment, next2);
      const [origColDelta, next4] = decodeVlq(segment, next3);
      sourceIndex += srcDelta;
      originalLine += origLineDelta;
      originalColumn += origColDelta;
      cursor = next4;

      let name: string | undefined;
      if (cursor < segment.length) {
        const [nameDelta, next5] = decodeVlq(segment, cursor);
        nameIndex += nameDelta;
        cursor = next5;
        name = map.names[nameIndex];
      }
      if (cursor !== segment.length) throw new Error('Trailing bytes in Source Map VLQ segment.');

      const source = map.sources[sourceIndex];
      if (source === undefined) throw new Error(`Invalid source index ${sourceIndex}.`);
      out.push({
        generatedLine: lineIdx + 1,
        generatedColumn: generatedColumn + 1,
        source,
        originalLine: originalLine + 1,
        originalColumn: originalColumn + 1,
        ...(name !== undefined ? { name } : {}),
      });
    }
  }
  return out;
}

function precedingOnLine<T extends Pick<GeneratedSpanMark, 'generatedLine' | 'generatedColumn'>>(
  entries: readonly T[],
  line: number,
  column: number
): T | undefined {
  let best: T | undefined;
  for (const entry of entries) {
    if (entry.generatedLine !== line) continue;
    if (entry.generatedColumn <= column) best = entry;
    else break;
  }
  return best;
}

/**
 * Resolve a 1-based `(generatedLine, generatedColumn)` in generated output back
 * to its authored source position via a Source Map v3.
 */
export function resolveSourceMapPosition(
  map: SourceMapV3,
  generatedLine: number,
  generatedColumn = 1
): ResolvedSourcePosition | undefined {
  const best = precedingOnLine(decodeSourceMapV3(map), generatedLine, generatedColumn);
  if (!best) return undefined;
  return {
    source: best.source,
    line: best.originalLine,
    column: best.originalColumn,
    ...(best.name !== undefined ? { name: best.name } : {}),
  };
}

/**
 * Resolve a 1-based `(generatedLine, generatedColumn)` back to its exact
 * authored `SourceOriginEntry` (including UTF-16 `start`..`end` span).
 */
export function resolveOriginPosition(
  origins: readonly SourceOriginEntry[],
  generatedLine: number,
  generatedColumn = 1
): SourceOriginEntry | undefined {
  return precedingOnLine(origins, generatedLine, generatedColumn);
}
