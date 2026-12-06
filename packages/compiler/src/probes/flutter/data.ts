import {
  lookupDataType,
  type DataRef,
  type DataType,
  type SourceSpan,
  type ValueType,
} from '../../targets/component-ir.ts';
import type { Names } from '../../targets/typescript/ast.ts';
import { reject } from '../../targets/validation/diagnostic.ts';
import { EQUALITY, atom, wrap, type Dialect, type Printed } from '../print.ts';
import {
  DATA_MEMBER_RESERVED,
  HOST,
  checkPublicDartName,
  dartLiteral,
  dartString,
} from './names.ts';

interface TaggedMeta {
  readonly className: string;
  readonly discriminant: string;
  readonly payloadField: string;
  readonly variants: ReadonlyMap<string, { readonly className: string; readonly payload: DataRef }>;
}

export class DartData {
  readonly #target: string;
  readonly #types: readonly DataType[];
  readonly #topNames: Names;
  readonly #records = new Map<DataRef, string>();
  readonly #tagged = new Map<DataRef, TaggedMeta>();
  readonly #sameFns = new Map<DataRef, string>();
  readonly #used = new Set<DataRef>();
  readonly #allocated: string[] = [];
  usesSameTokens = false;
  usesSameNumber = false;

  constructor(target: string, unitName: string, topNames: Names, types: readonly DataType[]) {
    this.#target = target;
    this.#types = types;
    this.#topNames = topNames;
    for (let index = 0; index < types.length; index++) {
      const ref: DataRef = `data:${index}`;
      const data = types[index]!;
      if (data.kind === 'record') {
        const className = topNames.take(`${unitName}Data${index}`);
        this.#records.set(ref, className);
        this.#allocated.push(className);
      } else if (data.kind === 'tagged') {
        const className = topNames.take(`${unitName}Data${index}`);
        this.#allocated.push(className);
        const variants = new Map<
          string,
          { readonly className: string; readonly payload: DataRef }
        >();
        for (const item of data.cases) {
          const suffix = /^[A-Za-z0-9$]+$/.test(item.tag)
            ? item.tag
            : item.tag.replace(/[^A-Za-z0-9$]+/g, '_').replace(/^_+|_+$/g, '') || 'case';
          const variantClass = topNames.take(`${className}_${suffix}`);
          this.#allocated.push(variantClass);
          variants.set(item.tag, { className: variantClass, payload: item.payload });
        }
        this.#tagged.set(ref, {
          className,
          discriminant: data.discriminant,
          payloadField: data.discriminant === 'payload' ? '$payload' : 'payload',
          variants,
        });
      }
    }
  }

  get reservedNames(): readonly string[] {
    return this.#allocated;
  }

  #isTokens(type: ValueType): boolean {
    return type === 'tokens' || lookupDataType(this.#types, type)?.kind === 'text-list';
  }

  #isOptionalTokens(type: ValueType): boolean {
    const data = lookupDataType(this.#types, type);
    return data?.kind === 'presence' && this.#isTokens(data.value);
  }

  #containsNumber(type: ValueType): boolean {
    if (type === 'number') return true;
    const data = lookupDataType(this.#types, type);
    if (!data) return false;
    switch (data.kind) {
      case 'part':
      case 'parts':
        return reject(
          'host-lowering',
          data.source,
          `The ${HOST} probe needs a native part projection.`
        );
      case 'text-list':
      case 'text-literal':
        return false;
      case 'presence':
        return this.#containsNumber(data.value);
      case 'record':
        return data.fields.some((field) => this.#containsNumber(field.type));
      case 'tagged':
        return data.cases.some((item) => this.#containsNumber(item.payload));
    }
  }

  #use(ref: DataRef, source?: SourceSpan): DataType {
    const data = lookupDataType(this.#types, ref);
    if (!data) {
      return reject('host-lowering', source, `The ${HOST} probe could not resolve ${ref}.`);
    }
    if (this.#used.has(ref)) return data;
    this.#used.add(ref);
    switch (data.kind) {
      case 'part':
      case 'parts':
        return reject(
          'host-lowering',
          data.source,
          `The ${HOST} probe needs a native part projection.`
        );
      case 'text-literal':
        break;
      case 'presence': {
        if (data.value === 'unit') {
          reject(
            'host-lowering',
            source ?? data.source,
            `The ${HOST} probe does not print an optional unit type.`
          );
        }
        if (lookupDataType(this.#types, data.value)?.kind === 'presence') {
          reject(
            'host-lowering',
            source ?? data.source,
            `The ${HOST} probe does not print nested presence types because Dart flattens nullable types.`
          );
        }
        this.valueType(data.value, data.source);
        break;
      }
      case 'record': {
        for (const field of data.fields) {
          checkPublicDartName(
            this.#target,
            field.name,
            DATA_MEMBER_RESERVED,
            'Dart reserves this member name on generated data classes.',
            field.source,
            [`${ref}.${field.name}`]
          );
          this.valueType(field.type, field.source);
          if (this.#isTokens(field.type) || this.#isOptionalTokens(field.type)) {
            this.usesSameTokens = true;
          }
        }
        break;
      }
      case 'tagged': {
        checkPublicDartName(
          this.#target,
          data.discriminant,
          DATA_MEMBER_RESERVED,
          'Dart reserves this member name on generated data classes.',
          data.source,
          [`${ref}.${data.discriminant}`]
        );
        for (const item of data.cases) {
          this.valueType(item.payload, item.source);
        }
        break;
      }
    }
    return data;
  }

  valueType(type: ValueType, source?: SourceSpan): string {
    switch (type) {
      case 'bool':
        return 'bool';
      case 'number':
        return 'double';
      case 'text':
        return 'String';
      case 'tokens':
        return 'List<String>';
      case 'unit':
        return reject(
          'host-lowering',
          source,
          `The ${HOST} probe does not print a unit value slot.`
        );
    }
    const data = this.#use(type, source);
    switch (data.kind) {
      case 'part':
      case 'parts':
        return reject(
          'host-lowering',
          data.source,
          `The ${HOST} probe needs a native part projection.`
        );
      case 'text-list':
        return 'List<String>';
      case 'text-literal':
        return 'String';
      case 'presence':
        return `${this.valueType(data.value, data.source)}?`;
      case 'record':
        return this.#records.get(type)!;
      case 'tagged':
        return this.#tagged.get(type)!.className;
    }
  }

  returnType(type: ValueType, source?: SourceSpan): string {
    return type === 'unit' ? 'void' : this.valueType(type, source);
  }

  /** A unit await result is a control token, not a Dart value. `Null` gives the
   * generated resume slot a concrete type while preserving its emptiness. */
  slotType(type: ValueType, source?: SourceSpan): string {
    return type === 'unit' ? 'Null' : this.valueType(type, source);
  }

  taggedMeta(type: DataRef, source?: SourceSpan): TaggedMeta {
    this.#use(type, source);
    return this.#tagged.get(type)!;
  }

  equal(left: Printed, right: Printed, type: ValueType, source: SourceSpan): Printed {
    this.valueType(type, source);
    if (this.#isTokens(type) || this.#isOptionalTokens(type)) {
      this.usesSameTokens = true;
      return atom(`sameTokens(${left.text}, ${right.text})`);
    }
    return {
      text: `${wrap(left, EQUALITY + 1)} == ${wrap(right, EQUALITY + 1)}`,
      level: EQUALITY,
    };
  }

  #sameExpr(type: ValueType, left: string, right: string, source?: SourceSpan): string {
    this.valueType(type, source);
    if (type === 'number') {
      this.usesSameNumber = true;
      return `sameNumber(${left}, ${right})`;
    }
    if (this.#isTokens(type) || this.#isOptionalTokens(type)) {
      this.usesSameTokens = true;
      return `sameTokens(${left}, ${right})`;
    }
    if (!this.#containsNumber(type)) {
      return `${left} == ${right}`;
    }
    const ref = type as DataRef;
    const data = this.#use(ref, source);
    if (data.kind === 'presence') {
      return `(${left} == null ? ${right} == null : (${right} != null && ${this.#sameExpr(data.value, `${left}!`, `${right}!`, data.source)}))`;
    }
    let helper = this.#sameFns.get(ref);
    if (!helper) {
      const index = ref.slice('data:'.length);
      helper = `_${this.#topNames.take(`sameData${index}`)}`;
      this.#sameFns.set(ref, helper);
      this.#allocated.push(helper);
      if (data.kind === 'record') {
        for (const field of data.fields) {
          this.#sameExpr(field.type, 'a', 'b', field.source);
        }
      } else if (data.kind === 'tagged') {
        for (const item of data.cases) {
          this.#sameExpr(item.payload, 'a', 'b', item.source);
        }
      }
    }
    return `${helper}(${left}, ${right})`;
  }

  /** Commit-sameness tear-off or closure for `ProtoContextKey<K, T>` (must be a `const`-valid expression). */
  sameComparator(type: ValueType, source?: SourceSpan): string {
    this.valueType(type, source);
    if (type === 'number') {
      this.usesSameNumber = true;
      return 'sameNumber';
    }
    if (this.#isTokens(type) || this.#isOptionalTokens(type)) {
      this.usesSameTokens = true;
      return 'sameTokens';
    }
    if (!this.#containsNumber(type)) {
      let fn = this.#sameFns.get(type as DataRef);
      if (!fn) {
        const dartT = this.valueType(type, source);
        const hint = type.startsWith('data:') ? `eq_${type.slice(5)}` : `eq_${type}`;
        fn = `_${this.#topNames.take(hint)}`;
        this.#sameFns.set(type as DataRef, `${fn}@${dartT}`);
        this.#allocated.push(fn);
      } else {
        fn = fn.split('@')[0]!;
      }
      return fn;
    }
    const ref = type as DataRef;
    const data = this.#use(ref, source);
    if (data.kind === 'presence') {
      let fn = this.#sameFns.get(ref);
      if (!fn) {
        fn = `_${this.#topNames.take(`sameData${ref.slice(5)}`)}`;
        this.#sameFns.set(ref, fn);
        this.#allocated.push(fn);
        this.#sameExpr(data.value, 'a', 'b', data.source);
      }
      return fn;
    }
    this.#sameExpr(ref, 'a', 'b', source);
    return this.#sameFns.get(ref)!;
  }

  record(
    type: DataRef,
    fields: readonly { readonly name: string; readonly value: string }[],
    source: SourceSpan
  ): string {
    this.#use(type, source);
    const className = this.#records.get(type)!;
    return `${className}(${fields.map((field) => `${field.name}: ${field.value}`).join(', ')})`;
  }

  member(object: string, field: string, type: DataRef, source: SourceSpan): string {
    this.#use(type, source);
    return `${object}.${field}`;
  }

  tagged(type: DataRef, tag: string, payload: string, source: SourceSpan): string {
    this.#use(type, source);
    const variant = this.#tagged.get(type)!.variants.get(tag)!;
    return `${variant.className}(${payload})`;
  }

  tag(object: string, type: DataRef, source: SourceSpan): string {
    this.#use(type, source);
    return `${object}.${this.#tagged.get(type)!.discriminant}`;
  }

  match(
    subject: string,
    type: DataRef,
    arms: readonly {
      readonly tag: string;
      readonly payload?: string;
      readonly body: string[];
      readonly fallsThrough: boolean;
    }[],
    source: SourceSpan
  ): string[] {
    this.#use(type, source);
    const meta = this.#tagged.get(type)!;
    const out = [`switch (${subject}) {`];
    for (const arm of arms) {
      const variantClass = meta.variants.get(arm.tag)!.className;
      const pattern =
        arm.payload === undefined
          ? `${variantClass}()`
          : arm.payload === meta.payloadField
            ? `${variantClass}(:final ${arm.payload})`
            : `${variantClass}(${meta.payloadField}: final ${arm.payload})`;
      out.push(`case ${pattern}:`, ...arm.body);
      if (arm.fallsThrough) out.push('break;');
    }
    out.push('}');
    return out;
  }

  declarations(): string[] {
    const out: string[] = [];
    for (let index = 0; index < this.#types.length; index++) {
      const ref: DataRef = `data:${index}`;
      if (!this.#used.has(ref)) continue;
      const data = this.#types[index]!;
      if (data.kind === 'record') {
        const className = this.#records.get(ref)!;
        out.push(`final class ${className} {`);
        if (data.fields.length === 0) {
          out.push(`const ${className}();`);
        } else {
          const parameters: string[] = [];
          const initializers: string[] = [];
          for (const field of data.fields) {
            const optional = lookupDataType(this.#types, field.type)?.kind === 'presence';
            if (this.#isTokens(field.type)) {
              parameters.push(`required List<String> ${field.name}`);
              initializers.push(`${field.name} = List<String>.unmodifiable(${field.name})`);
            } else if (this.#isOptionalTokens(field.type)) {
              parameters.push(`List<String>? ${field.name}`);
              initializers.push(
                `${field.name} = ${field.name} == null ? null : List<String>.unmodifiable(${field.name})`
              );
            } else if (optional) {
              parameters.push(`this.${field.name}`);
            } else {
              parameters.push(`required this.${field.name}`);
            }
          }
          const header = `${initializers.length ? '' : 'const '}${className}({${parameters.join(', ')}})`;
          out.push(
            initializers.length ? `${header} : ${initializers.join(', ')};` : `${header};`,
            '',
            ...data.fields.map(
              (field) => `final ${this.valueType(field.type, field.source)} ${field.name};`
            )
          );
        }
        const checks = data.fields.map((field) => {
          const lhs = field.name === 'other' ? 'this.other' : field.name;
          return this.#isTokens(field.type) || this.#isOptionalTokens(field.type)
            ? `sameTokens(${lhs}, other.${field.name})`
            : `${lhs} == other.${field.name}`;
        });
        const hashTerms = data.fields.map((field) => {
          const lhs = field.name === 'other' ? 'this.other' : field.name;
          if (this.#isTokens(field.type)) return `Object.hashAll(${lhs})`;
          if (this.#isOptionalTokens(field.type)) {
            return `(${lhs} == null ? null : Object.hashAll(${lhs}!))`;
          }
          return lhs;
        });
        const hashExpr =
          data.fields.length === 0
            ? `(${className}).hashCode`
            : data.fields.length < 20
              ? `Object.hash(${[className, ...hashTerms].join(', ')})`
              : `Object.hashAll([${[className, ...hashTerms].join(', ')}])`;
        out.push(
          '',
          '@override',
          `bool operator ==(Object other) => ${[`other is ${className}`, ...checks].join(' && ')};`,
          '',
          '@override',
          `int get hashCode => ${hashExpr};`,
          '}',
          ''
        );
      } else if (data.kind === 'tagged') {
        const meta = this.#tagged.get(ref)!;
        out.push(
          `sealed class ${meta.className} {`,
          `const ${meta.className}();`,
          '',
          `String get ${meta.discriminant};`,
          '}',
          ''
        );
        for (const item of data.cases) {
          const variant = meta.variants.get(item.tag)!;
          const payloadType = this.valueType(item.payload, item.source);
          const payloadField = meta.payloadField;
          out.push(
            `final class ${variant.className} extends ${meta.className} {`,
            `const ${variant.className}(this.${payloadField});`,
            '',
            `final ${payloadType} ${payloadField};`,
            '',
            '@override',
            `String get ${meta.discriminant} => ${dartString(item.tag)};`,
            '',
            '@override',
            `bool operator ==(Object other) => other is ${variant.className} && ${payloadField} == other.${payloadField};`,
            '',
            '@override',
            `int get hashCode => Object.hash(${variant.className}, ${payloadField});`,
            '}',
            ''
          );
        }
      }
    }

    for (const [key, rawName] of this.#sameFns) {
      if (rawName.includes('@')) {
        const [fn, dartT] = rawName.split('@') as [string, string];
        out.push(`bool ${fn}(${dartT} left, ${dartT} right) => left == right;`, '');
        continue;
      }
      const data = this.#types[Number(key.slice('data:'.length))]!;
      const dartT = this.valueType(key, data.source);
      if (data.kind === 'presence') {
        const inner = this.#sameExpr(data.value, 'left', 'right', data.source);
        out.push(
          `bool ${rawName}(${dartT} left, ${dartT} right) => left == null ? right == null : (right != null && ${inner});`,
          ''
        );
      } else if (data.kind === 'record') {
        const checks = data.fields.map((field) =>
          this.#sameExpr(field.type, `left.${field.name}`, `right.${field.name}`, field.source)
        );
        out.push(
          `bool ${rawName}(${dartT} left, ${dartT} right) => ${checks.length ? checks.join(' && ') : 'true'};`,
          ''
        );
      } else if (data.kind === 'tagged') {
        const meta = this.#tagged.get(key)!;
        const arms = data.cases.map((item) => {
          const variant = meta.variants.get(item.tag)!;
          const check = this.#sameExpr(
            item.payload,
            `left.${meta.payloadField}`,
            `right.${meta.payloadField}`,
            item.source
          );
          return `case ${variant.className}(): return right is ${variant.className} && ${check};`;
        });
        out.push(
          `bool ${rawName}(${dartT} left, ${dartT} right) {`,
          'switch (left) {',
          ...arms,
          '}',
          '}',
          ''
        );
      }
    }
    return out;
  }
}

export function createDialect(types: readonly DataType[], data: DartData): Dialect {
  return {
    host: HOST,
    types,
    literal: dartLiteral,
    equal: (left, right, type, source) => data.equal(left, right, type, source),
    hasValue: (value) => `${value} != null`,
    local: (name, value) => `final ${name} = ${value};`,
    join: (name, binding) => `${data.valueType(binding.type, binding.source)} ${name};`,
    workingCopy: (name, value) => `var ${name} = ${value};`,
    record: (type, fields, source) => data.record(type, fields, source),
    member: (object, field, type, source) => data.member(object, field, type, source),
    tagged: (type, tag, payload, source) => data.tagged(type, tag, payload, source),
    tag: (object, type, source) => data.tag(object, type, source),
    match: (subject, type, arms, source) => data.match(subject, type, arms, source),
  };
}
