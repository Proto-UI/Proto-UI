import { renderThemeCss as renderBootstrapThemeCss } from '@proto.ui/prototypes-duostrap/theme';
import { renderBrutalistThemeCss } from '@proto.ui/prototypes-brutalist/theme';
import { renderThemeCss as renderLiquidGlassThemeCss } from '@proto.ui/prototypes-liquid-glass/theme';
import { SHADCN_TYPOGRAPHY } from '@proto.ui/prototypes-shadcn/text';

export function GET() {
  // Keep the canonical Website Shadcn --pui-* input intact while another family
  // is active. Projection candidates can therefore prepare either family safely.
  const themeCss = [
    // A separate bank survives a retained non-Shadcn ancestor while the next
    // Shadcn generation stages. This does not paint the whole document.
    `:root {\n${Object.entries(SHADCN_TYPOGRAPHY)
      .map(([name, value]) => `  --site-shadcn-${name}: ${value};`)
      .join('\n')}\n}`,
    renderBootstrapThemeCss({
      variablePrefix: 'site-bootstrap-',
      lightSelector: ':root',
      darkSelector: ":root.dark, :root[data-theme='dark']",
    }),
    renderLiquidGlassThemeCss({
      variablePrefix: 'site-liquid-glass-',
      lightSelector: ':root',
      darkSelector: ":root.dark, :root[data-theme='dark']",
    }),
    renderBrutalistThemeCss({
      variablePrefix: 'site-brutalist-',
      includeSelection: false,
      lightSelector: ':root',
      darkSelector: ":root.dark, :root[data-theme='dark']",
    }),
    renderLiquidGlassThemeCss({
      variablePrefix: 'pui-',
      lightSelector: "[data-site-control-family='liquid-glass']",
      darkSelector:
        ":root.dark [data-site-control-family='liquid-glass'], :root[data-theme='dark'] [data-site-control-family='liquid-glass']",
    }),
    renderBrutalistThemeCss({
      variablePrefix: 'pui-',
      lightSelector: "[data-site-control-family='brutalist']",
      darkSelector:
        ":root.dark [data-site-control-family='brutalist'], :root[data-theme='dark'] [data-site-control-family='brutalist']",
    }),
  ].join('\n');
  return new Response(themeCss, { headers: { 'Content-Type': 'text/css; charset=utf-8' } });
}
