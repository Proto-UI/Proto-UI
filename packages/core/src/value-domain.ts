// Shared by IR admission and host readers. The Unicode flag treats a surrogate pair as one scalar.
export const isScalarText = (v: unknown): v is string =>
  typeof v === 'string' && !/[\uD800-\uDFFF]/u.test(v);

export const isStyleToken = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && !/[\t\n\f\r \uD800-\uDFFF]/u.test(v);
