import { isScalarText } from '@proto.ui/core/value-equality';

/** The static descriptor is shared by the source producer and the independent IR receiver. */
export function checkDataShape(value: unknown, fail: (message: string) => never): void {
  function visit(shape: unknown, field = false): boolean {
    if (shape === 'null' || shape === 'boolean' || shape === 'string' || shape === 'number')
      return false;
    if (!shape || typeof shape !== 'object' || Array.isArray(shape))
      return fail('Invalid data shape.');
    const entries = Object.entries(shape);
    if (entries.length !== 1) return fail('Expected exactly one data shape kind.');
    const [kind, body] = entries[0]!;
    switch (kind) {
      case 'enum':
        if (!Array.isArray(body) || !body.length || !body.every(isScalarText))
          fail('enum requires a nonempty array of scalar strings.');
        return false;
      case 'optional':
        if (!field) fail('optional is only valid in record or plain fields.');
        return visit(body);
      case 'list':
        visit(body);
        return true;
      case 'record':
      case 'plain':
        if (!body || typeof body !== 'object' || Array.isArray(body))
          return fail(`${kind} requires a field map.`);
        for (const [name, entry] of Object.entries(body)) {
          if (!isScalarText(name)) fail('Invalid field name.');
          visit(entry, true);
        }
        return true;
      case 'oneOf': {
        if (!Array.isArray(body) || !body.length)
          return fail('oneOf requires a nonempty array of shapes.');
        let structured = false;
        for (const choice of body) {
          if (structured) fail('oneOf permits at most one structured branch, in last position.');
          structured = visit(choice);
        }
        return structured;
      }
      default:
        return fail(`Unknown data shape kind ${kind}.`);
    }
  }
  visit(value);
}

export function decodeDataShape(encoded: string, fail: (message: string) => never): unknown {
  let shape: unknown;
  try {
    shape = JSON.parse(encoded);
  } catch {
    return fail('Invalid data shape JSON.');
  }
  checkDataShape(shape, fail);
  if (JSON.stringify(shape) !== encoded) fail('Expected canonical data shape JSON.');
  return shape;
}
