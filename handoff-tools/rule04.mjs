// node rule04.mjs FILE... : rewrite 0.3 paint rules as 0.4 ones, in place.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const ts = createRequire('/home/user/Proto-UI/package.json')('typescript');
for (const file of process.argv.slice(2)) {
  let text = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const edits = [];
  const notes = new Set();
  const src = (n) => n.getText(sf);
  const call = (n, name) =>
    ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === name;
  const expr = (n, w, top = false) => {
    if (ts.isParenthesizedExpression(n)) return expr(n.expression, w);
    if (ts.isConditionalExpression(n)) return `${src(n.condition)} ? ${expr(n.whenTrue, w)} : ${expr(n.whenFalse, w)}`;
    if (call(n, 'all') || call(n, 'any')) {
      const and = n.expression.name.text === 'all';
      const parts = n.arguments.map((a) => expr(a, w));
      const joined = parts.join(and ? ' && ' : ' || ');
      return top || parts.length === 1 ? joined : `(${joined})`;
    }
    if (call(n, 'not')) {
      const e = expr(n.arguments[0], w);
      const m = e.match(/^(read\.get\([^()]*\)) === (.+)$/);
      return m && !/&&|\|\|/.test(e) ? `${m[1]} !== ${m[2]}` : /^read\.get\([^()]*\)$/.test(e) ? `!${e}` : `!(${e})`;
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const op = n.expression.name.text, of = n.expression.expression;
      const how = { eq: '===', gte: '>=', gt: '>', lte: '<=', lt: '<' }[op];
      if (how && ts.isCallExpression(of) && ts.isPropertyAccessExpression(of.expression)) {
        const kind = of.expression.name.text;
        let left;
        if (kind === 'state') left = `read.get(${src(of.arguments[0])})`;
        else if (kind === 'prop') { left = `read.get(props.${of.arguments[0].text})`; notes.add('props.' + of.arguments[0].text); }
        else if (kind === 'meta') { const k = of.arguments[0].text.replace('preference.', ''); left = `read.get(${k})`; notes.add(k); }
        else throw new Error(`${file}: ${src(n)}`);
        const right = src(n.arguments[0]);
        if (how === '===' && right === 'true') return left;
        if (how === '===' && right === 'false') return `!${left}`;
        return `${left} ${how} ${right}`;
      }
    }
    throw new Error(`${file}: cannot read ${src(n)}`);
  };
  const styleArgs = (args) => (args.length === 1 ? src(args[0]) : `tw(${args.map((a) => (ts.isCallExpression(a) && src(a.expression) === 'tw' ? a.arguments.map(src).join(', ') : src(a))).join(", ")})`);
  const visit = (n) => {
    if (call(n, 'use') && src(n.expression.expression) === 'def.feedback.style') {
      edits.push([n, `def.rule({ when: () => true, style: ${styleArgs(n.arguments)} })`]);
      return;
    }
    if (call(n, 'rule') && src(n.expression.expression) === 'def') {
      const o = n.arguments[0];
      const get = (k) => o.properties.find((p) => p.name?.getText(sf) === k)?.initializer;
      const when = get('when'), intent = get('intent');
      if (!when || !intent) return;
      const use = ts.isBlock(intent.body) ? null : intent.body;
      if (!use || !call(use, 'use')) { console.log('BY HAND', file, src(n).slice(0, 120)); return; }
      const target = use.expression.expression;
      const on = call(target, 'to') ? `, target: ${src(target.arguments[0])}` : '';
      const body = ts.isBlock(when.body) ? null : when.body;
      if (!body) { console.log('BY HAND', file, src(n).slice(0, 120)); return; }
      edits.push([n, `def.rule({ when: (read) => ${expr(body, 'w', true)}, style: ${styleArgs(use.arguments)}${on} })`]);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  for (const [n, t] of edits.reverse()) text = text.slice(0, n.getStart(sf)) + t + text.slice(n.end);
  writeFileSync(file, text);
  console.log(file, edits.length, 'rules; needs', [...notes].join(', ') || '-');
}
