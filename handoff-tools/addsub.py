import re,sys
# addsub.py family/part ... : adds the 0.4 subpaths of Base to package.json, both tsconfigs and the two lists
parts=sys.argv[1:]
def edit(p,f):
    s=open(p).read(); n=f(s); assert n!=s,p; open(p,'w').write(n)
def pkg(s):
    k='    "./field/description/proto": {'; assert k in s
    return s.replace(k,''.join(f'''    "./{q}/proto": {{
      "proto": "./src/{q}.proto.ts",
      "types": "./dist/{q}.proto.d.ts",
      "import": "./dist/{q}.proto.js",
      "default": "./dist/{q}.proto.js"
    }},
''' for q in parts)+k,1)
edit('packages/prototypes/base/package.json',pkg)
def ts(s):
    m=re.search(r'( *)"@proto\.ui/prototypes-base/field/description/proto": \[\n *"([^"]*)"',s)
    t=''.join(f'{m[1]}"@proto.ui/prototypes-base/{q}/proto": [\n{m[1]}  "{m[2].replace("field/description",q)}"\n{m[1]}],\n' for q in parts)
    return s[:m.start()]+t+s[m.start():]
for p in ['tsconfig.json','apps/www/tsconfig.json']: edit(p,ts)
camel=lambda q:''.join(x.capitalize() for x in re.split('[/-]',q))
def pol(s):
    k="        './field/description/proto': {"
    return s.replace(k,''.join(f"""        './{q}/proto': {{
          kind: 'non-component',
          reason:
            'Atomic 0.4 authoring subpath for Base {camel(q)}. The family is documented at ./{q.split('/')[0]} (P-BASE-{q.split('/')[0].upper()}).',
        }},
""" for q in parts)+k,1)
edit('scripts/docs/public-doc-policy.mjs',pol)
