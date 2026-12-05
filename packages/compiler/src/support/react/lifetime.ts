import { useInsertionEffect, useState } from 'react';
import { PublishedInputs, type InputLease } from '../actions.ts';

/** React 19.2 and later. `support/react/earlier` adds what earlier releases need. */
export function useCommittedInputs<Inputs, Owner extends PublishedInputs<Inputs>>(
  inputs: Inputs,
  create: () => Owner
): Owner {
  const [owner] = useState(create);
  // The mutation phase commits inputs even in a retained hidden subtree. These
  // hooks neither update React state nor read the DOM or uncommitted render data.
  useInsertionEffect(() => owner.publish(inputs), [owner, inputs]);
  useInsertionEffect(() => () => owner.release(), [owner]);
  return owner;
}

export function createInputs<Inputs>() {
  return new PublishedInputs<Inputs>();
}

export function usePublishedInputs<Inputs>(inputs: Inputs): InputLease<Inputs> {
  return useCommittedInputs(inputs, createInputs<Inputs>);
}
