import { useInsertionEffect, useState } from 'react';
import { PublishedInputs, type InputLease } from '../actions.ts';

type InputOwnerHook = <Inputs, Owner extends PublishedInputs<Inputs>>(
  inputs: Inputs,
  create: () => Owner
) => Owner;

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

let useInputs: InputOwnerHook = useCommittedInputs;

/** Called once by `supportEarlierReact`, before any component renders. */
export function replaceInputOwner(hook: InputOwnerHook): void {
  useInputs = hook;
}

function createInputs<Inputs>() {
  return new PublishedInputs<Inputs>();
}

export function usePublishedInputs<Inputs>(inputs: Inputs): InputLease<Inputs> {
  return useInputs(inputs, createInputs<Inputs>);
}
