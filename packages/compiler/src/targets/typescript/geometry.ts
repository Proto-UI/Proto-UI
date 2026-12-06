import ts from 'typescript';
import type { Geometry, GeometryChoice, SvgView } from '../component-ir.ts';
import { svgAttributeName } from '../svg.ts';
import { arrow, atSource, block, call, f, id, property, str } from './ast.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';

export function geometryAttributes(program: TsProgram, node: SvgView, env: Environment) {
  return node.attributes.map((attr) =>
    atSource(
      property(
        program.unit.host.target === 'react' ? attr.name : svgAttributeName(attr.name),
        invoke(program.functions.get(attr.fn)!, [], env)
      ),
      attr.source
    )
  );
}

/** Each return constructs only the selected geometry, including multi-shape glyphs. */
export function geometryChoice(
  node: GeometryChoice,
  selector: ts.Expression,
  render: (node: Geometry) => ts.Expression
): ts.Expression {
  const cases = node.cases.map((arm) =>
    f.createCaseClause(str(arm.key), [
      f.createReturnStatement(
        f.createArrayLiteralExpression(
          arm.children.map((child) =>
            child.kind === 'geometry-choice' ? f.createSpreadElement(render(child)) : render(child)
          )
        )
      ),
    ])
  );
  const invalid = f.createThrowStatement(
    f.createNewExpression(id('RangeError'), undefined, [str('Unknown geometry key')])
  );
  return call(
    f.createParenthesizedExpression(
      arrow([], block([f.createSwitchStatement(selector, f.createCaseBlock(cases)), invalid]))
    )
  );
}
