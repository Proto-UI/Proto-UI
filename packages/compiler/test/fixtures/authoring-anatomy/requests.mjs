export function withRequests(source) {
  return source
    .replace('type KeyFacts,', 'type KeyFacts, type PartRequestResult,')
    .replace(
      'actions: { mark: [] },',
      `actions: { mark: [] }, requests: { admit: { params: ['string'], result: 'boolean' } },`
    )
    .replace(
      `def.expose.action('mark', mark);`,
      `def.expose.action('mark', mark);
    const admit = def.action('admit', (run, label: string) => label === run.get(props.label));
    def.expose.action('admit', admit);`
    )
    .replace(
      `const discard =`,
      `const reply = def.action<[PartRequestResult<boolean>],void>('reply',(run, result)=>{
      if(result.kind === 'ok') run.set(active,result.value ? 'accepted' : 'declined');
      else run.set(active, result.kind);
    });
    def.expose.action('probe',def.action('probe',(run,label: string)=>{
      const target = run.anatomy.order.partsOf(family, 'choice').at(0);
      target.request('admit', reply, label);
    }));
    const discard =`
    );
}
