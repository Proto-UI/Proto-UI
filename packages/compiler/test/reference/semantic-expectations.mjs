/**
 * Hand-computed expectations for a bounded slice of golden snapshots.
 *
 * These literals are deliberately independent of the compiler and of the
 * captured baselines: each value was derived by reading the authored fixture
 * and the recorded ComponentIR, then walking the scenario by hand. The test
 * that consumes them executes the recorded IR with the reference interpreter,
 * so recapturing a semantically different compiler output cannot silently
 * satisfy the assertions.
 *
 * Snapshot ids are looked up verbatim in
 * `test/golden/baseline/snapshots.archive.golden`.
 */
export const SELECTED_SNAPSHOTS = Object.freeze({
  reactLocalCounter: 'virtual/local-only-react/LocalCounter-106ce5ad',
  backendLocalCounter: 'ir/backend-programs/localCounter',
  keyedTaskIdentity: 'source/authoring-keyed-tasks/owner.KeyedTaskOwner',
  contextRead: 'source/authoring-context/owner.LevelOwner',
  contextTask: 'source/authoring-context-task/owner.LevelTaskOwner',
  taskPolicies: 'source/authoring-task-policies/owner.PolicyReader',
});

export const EXPECTED = Object.freeze({
  /**
   * `count` starts at 0 and `press.commit` adds one. The rendered text is
   * `two` at 2, `one` at 1, and `zero` otherwise.
   */
  localCounterText: Object.freeze(['zero', 'one', 'two', 'zero', 'zero']),
  localCounterStatuses: Object.freeze(['delivered', 'delivered', 'delivered', 'delivered']),

  /** The mounted state is the `initial` prop; each increment adds one. */
  backendCounter: Object.freeze([7, 8, 9]),

  /**
   * Two keyed `KeyedTaskItem` children are addressed by the `first` and
   * `second` props. Each item renders `id:initialZone/currentZone/answer`,
   * and its mount task answers with `text@startedIn>currentZone`.
   *
   * Scenario: A/B mount under Z1 and settle; the props swap to B/A; `first`
   * becomes C (removing A, adding C); C settles; the provider changes to Z2.
   */
  keyed: Object.freeze({
    mount: 'A:Z1/Z1/pendingB:Z1/Z1/pending',
    answered: 'A:Z1/Z1/a1@Z1>Z1B:Z1/Z1/b1@Z1>Z1',
    reordered: 'B:Z1/Z1/b1@Z1>Z1A:Z1/Z1/a1@Z1>Z1',
    removed: 'C:Z1/Z1/pendingB:Z1/Z1/b1@Z1>Z1',
    answeredC: 'C:Z1/Z1/c1@Z1>Z1B:Z1/Z1/b1@Z1>Z1',
    contextual: 'C:Z1/Z2/c1@Z1>Z1B:Z1/Z2/b1@Z1>Z1',
    answers: Object.freeze({ A: 'a1@Z1>Z1', B: 'b1@Z1>Z1' }),
  }),

  /**
   * `LevelOwner` exposes its state as the child's Context. The child's
   * `initial` state captures the mount value while `current` follows the
   * provider; selecting `next` therefore leaves `initial` at `seed`.
   */
  context: Object.freeze({
    initialText: 'seed / seed',
    selectedText: 'seed / next',
    initial: 'seed',
    currentBefore: 'seed',
    currentAfter: 'next',
  }),

  /**
   * The child task is serial. Each run reads the Context as `before`, awaits
   * `waitTurn`, then logs `before>currentContext=turn`. Updating the provider
   * while the second run is awaiting changes only the second half.
   */
  contextTask: Object.freeze({
    firstLog: 'first>first=turn1',
    secondLog: 'first>second=turn2',
    queuedCall: 'first',
  }),

  /**
   * `queue` is a serial task and `submit` starts an independent parallel task.
   * The log shape is `log + id + "@" + startContext + ">" + endContext + "=" +
   * answer + ";"`, so a Context change during the await is visible in `end`
   * while `start` retains the value captured when the run began.
   */
  taskPolicies: Object.freeze({
    serialLog: 'a@Z>Z=r-a;b@Z>Z=r-b;',
    textAfterSerial:
      'a@Z>Z=r-a;b@Z>Z=r-b; | y@Z>Z=r-y;x@Z>Z=r-x;',
    serialWithContext: 'a@Z>Z=r-a;b@Z>Z=r-b;d@Z>N=r-d;',
    serialFinal: 'a@Z>Z=r-a;b@Z>Z=r-b;d@Z>N=r-d;c@N>N=r-c;',
    parallelLog: 'y@Z>Z=r-y;x@Z>Z=r-x;',
    textFinal:
      'a@Z>Z=r-a;b@Z>Z=r-b;d@Z>N=r-d;c@N>N=r-c; | y@Z>Z=r-y;x@Z>Z=r-x;',
  }),
});
