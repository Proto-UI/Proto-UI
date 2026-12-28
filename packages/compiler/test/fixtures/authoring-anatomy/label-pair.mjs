export function withLabelPair(source) {
  return source
    .replace('asFocusable,', 'asControlLabel, asFocusable,')
    .replace(
      'const selection =',
      `const pair = {family, labelRole: 'indicator', targetRole: 'choice'} as const;
    const selection =`
    )
    .replace(
      `const focus = asFocusable();`,
      `asControlLabel().target(mark,pair);
    const focus = asFocusable();`
    )
    .replace(
      `def.anatomy.claim(family, { role: 'indicator' });`,
      `def.anatomy.claim(family, { role: 'indicator' });
    asControlLabel().label({naming:false,activation:true}, pair);`
    );
}
