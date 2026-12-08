import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type { HostToPeerMessage, PeerToHostMessage } from '@proto.ui/host-protocol';

import { createBaseBundle } from '../src/bundle';
import { createPeerProcess, PEER_NAME } from '../src/stdio';
import { createFrameDecoder, createStreamTransport, encodeFrame } from '../src/transport';

/** The process entry, driven in-process through its byte interface. */
function harness() {
  const decoder = createFrameDecoder<PeerToHostMessage>();
  const received: PeerToHostMessage[] = [];
  const peer = createPeerProcess({
    bundle: createBaseBundle(),
    write: (bytes) => received.push(...decoder.push(bytes)),
  });
  const send = (message: HostToPeerMessage) => peer.push(encodeFrame(message));
  const kinds = () => received.map((message) => message.kind);
  return { peer, received, send, kinds };
}

const OPEN: HostToPeerMessage = {
  kind: 'session.open',
  sessionId: 's-1',
  instanceId: 'button-1',
  prototypeKey: 'base-button',
  props: {},
};

describe('gpui peer: stdio process', () => {
  it('says hello first, naming the entries its bundle can run', () => {
    const { received } = harness();
    expect(received).toHaveLength(1);
    const hello = received[0]!;
    expect(hello.kind).toBe('peer.hello');
    if (hello.kind !== 'peer.hello') return;
    expect(hello.peer.name).toBe(PEER_NAME);
    expect(hello.bundle.entries).toEqual([
      'base-label-root',
      'base-text-root',
      'base-button',
      'base-toggle',
      'base-switch-root',
      'base-switch-thumb',
      'base-tabs-root',
      'base-tabs-list',
      'base-tabs-trigger',
      'base-tabs-content',
      'base-tabs-indicator',
      'base-transition',
      'base-checkbox-root',
      'base-checkbox-indicator',
    ]);
  });

  it('opens a session by bundle key and mounts it', async () => {
    const { peer, send, kinds, received } = harness();
    send(OPEN);
    await peer.idle();
    // Opened is reported before anything the mount sends.
    expect(kinds().indexOf('session.opened')).toBeLessThan(kinds().indexOf('projection.install'));
    const opened = received.find((message) => message.kind === 'session.opened');
    expect(opened).toMatchObject({ sessionId: 's-1', status: 'ok' });
  });

  it('installs Base Text as a passive default slot', async () => {
    const { peer, send, received } = harness();
    send({
      ...OPEN,
      instanceId: 'text-1',
      prototypeKey: 'base-text-root',
      props: { size: 'lg', tone: 'muted' },
    });
    await peer.idle();

    expect(received.find((message) => message.kind === 'session.opened')).toEqual({
      kind: 'session.opened',
      sessionId: 's-1',
      status: 'ok',
      diagnostics: [],
    });
    const install = received.find((message) => message.kind === 'projection.install');
    expect(install?.transaction).toMatchObject({
      template: { kind: 'root', children: [{ kind: 'slot', ref: 'slot-default' }] },
      slots: { slots: ['slot-default'] },
      events: { registrations: [] },
      style: [],
    });
    expect(
      install?.transaction.focus.targets.filter(
        (target) => target.sequential || target.programmatic
      )
    ).toEqual([]);
    expect(install?.transaction.a11y).toEqual({
      semanticObjectId: expect.any(String),
      states: {},
      actions: {},
      relations: {},
    });
  });

  it('refuses a prototype the bundle does not carry', async () => {
    const { peer, send, received } = harness();
    send({ ...OPEN, prototypeKey: 'arbitrary/import/path' } as HostToPeerMessage);
    await peer.idle();
    const opened = received.find((message) => message.kind === 'session.opened');
    expect(opened).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'unknown-prototype' }],
    });
    expect(received.some((message) => message.kind === 'projection.install')).toBe(false);
  });

  it('activates only after the host acknowledges, however the bytes are chunked', async () => {
    const { peer, send, received } = harness();
    send(OPEN);
    await peer.idle();
    const install = received.find((message) => message.kind === 'projection.install');
    if (install?.kind !== 'projection.install') throw new Error('no projection.install');
    expect(received.some((message) => message.kind === 'projection.activate')).toBe(false);

    // The acknowledgement arrives one byte at a time: framing must not care.
    const { transaction } = install;
    const frame = encodeFrame({
      kind: 'projection.ack',
      ack: {
        sessionId: transaction.sessionId,
        viewEpoch: transaction.viewEpoch,
        commitId: transaction.commitId,
        status: 'applied',
        readySurfaces: ['proto-surface'],
        diagnostics: [],
      },
    } satisfies HostToPeerMessage);
    for (const byte of frame) peer.push(Uint8Array.of(byte));
    await peer.idle();

    const activate = received.find((message) => message.kind === 'projection.activate');
    expect(activate).toMatchObject({
      sessionId: 's-1',
      viewEpoch: transaction.viewEpoch,
      commitId: transaction.commitId,
    });
  });

  it('reports a message for a session that is not open', async () => {
    const { peer, send, received } = harness();
    send({ kind: 'props.set', sessionId: 'nobody', props: {} });
    await peer.idle();
    expect(received.at(-1)).toMatchObject({
      kind: 'diagnostic',
      sessionId: 'nobody',
      diagnostic: { code: 'unknown-session' },
    });
  });

  it('disposes a session on request and forgets it', async () => {
    const { peer, send, received } = harness();
    send(OPEN);
    await peer.idle();
    send({ kind: 'session.dispose', sessionId: 's-1' });
    await peer.idle();
    expect(received.some((message) => message.kind === 'session.disposed')).toBe(true);

    send({ kind: 'props.set', sessionId: 's-1', props: {} });
    await peer.idle();
    expect(received.at(-1)).toMatchObject({
      kind: 'diagnostic',
      diagnostic: { code: 'unknown-session' },
    });
  });

  it('opens a part inside the instance it belongs to, and refuses one whose parent is not open', async () => {
    const { peer, send, received } = harness();
    const part = (sessionId: string, parentSessionId: string): HostToPeerMessage => ({
      kind: 'session.open',
      sessionId,
      instanceId: `${sessionId}:instance`,
      prototypeKey: 'base-switch-thumb',
      props: {},
      parentSessionId,
    });
    send(part('orphan', 'nobody'));
    await peer.idle();
    expect(
      received.find((m) => m.kind === 'session.opened' && m.sessionId === 'orphan')
    ).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'unknown-parent' }],
    });

    // Inside an instance that provides nothing the thumb needs, its setup fails.
    send(OPEN);
    await peer.idle();
    send(part('stray', 's-1'));
    await peer.idle();
    expect(
      received.find((m) => m.kind === 'session.opened' && m.sessionId === 'stray')
    ).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'setup-failed' }],
    });

    send({ ...OPEN, sessionId: 'root', prototypeKey: 'base-switch-root' });
    await peer.idle();
    send(part('thumb', 'root'));
    await peer.idle();
    expect(
      received.find((m) => m.kind === 'session.opened' && m.sessionId === 'thumb')
    ).toMatchObject({
      status: 'ok',
    });
  });

  it('ends the parts opened inside a session with it, innermost first', async () => {
    const { peer, send, received } = harness();
    const open = (sessionId: string, prototypeKey: string, parentSessionId?: string) =>
      send({
        kind: 'session.open',
        sessionId,
        instanceId: `${sessionId}:instance`,
        prototypeKey,
        props: {},
        ...(parentSessionId ? { parentSessionId } : {}),
      });
    open('root', 'base-switch-root');
    open('thumb', 'base-switch-thumb', 'root');
    send({ kind: 'session.dispose', sessionId: 'root' });
    await peer.idle();
    expect(
      received.flatMap((message) =>
        message.kind === 'session.disposed' ? [message.sessionId] : []
      )
    ).toEqual(['thumb', 'root']);

    // Neither is open any more, so nothing reaches or opens inside them.
    send({ kind: 'props.set', sessionId: 'thumb', props: {} });
    await peer.idle();
    expect(received.at(-1)).toMatchObject({
      kind: 'diagnostic',
      sessionId: 'thumb',
      diagnostic: { code: 'unknown-session' },
    });
    open('thumb-2', 'base-switch-thumb', 'root');
    await peer.idle();
    expect(
      received.find((m) => m.kind === 'session.opened' && m.sessionId === 'thumb-2')
    ).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'unknown-parent' }],
    });
  });

  it('lets every session read, as rule meta, the environment the host last set', async () => {
    const { peer, send, received } = harness();
    // Closed, with a minute-long enter that only reduced motion ends at once.
    const props = (open: boolean) => ({ open, enterDuration: 60_000 });
    send({ ...OPEN, prototypeKey: 'base-transition', props: props(false) } as HostToPeerMessage);
    await peer.idle();
    // Set after the session opened: the Prototype reads it when the phase starts.
    send({ kind: 'meta.set', meta: { reducedMotion: 'reduce' } });
    send({ kind: 'props.set', sessionId: 's-1', props: props(true) });
    await peer.idle();
    for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      received.flatMap((message) => (message.kind === 'expose.signal' ? [message.name] : []))
    ).toEqual(['beforeEnter', 'afterEnter']);
  });

  it('reads each change of the environment in the phases that start after it, in every session', async () => {
    vi.useFakeTimers();
    try {
      const { peer, send, received } = harness();
      const phases = (sessionId: string) =>
        received.flatMap((message) =>
          message.kind === 'expose.signal' && message.sessionId === sessionId ? [message.name] : []
        );
      const props = (open: boolean) => ({ open, enterDuration: 60_000, leaveDuration: 60_000 });
      const run = async (ms: number) => {
        await peer.idle();
        await vi.advanceTimersByTimeAsync(ms);
        await peer.idle();
      };

      // Reduced: an enter ends at once.
      send({ kind: 'meta.set', meta: { reducedMotion: 'reduce' } });
      send({ ...OPEN, prototypeKey: 'base-transition', props: props(false) } as HostToPeerMessage);
      send({ kind: 'props.set', sessionId: 's-1', props: props(true) });
      await run(0);
      expect(phases('s-1')).toEqual(['beforeEnter', 'afterEnter']);

      // No preference: the next phase waits its configured time. Reduced
      // motion set while it waits does not cut short the wait it began with.
      send({ kind: 'meta.set', meta: { reducedMotion: 'no-preference' } });
      send({ kind: 'props.set', sessionId: 's-1', props: props(false) });
      await run(0);
      send({ kind: 'meta.set', meta: { reducedMotion: 'reduce' } });
      await run(59_000);
      expect(phases('s-1').at(-1)).toBe('beforeLeave');
      await run(1_000);
      expect(phases('s-1').at(-1)).toBe('afterLeave');

      // An empty environment replaces the last one whole: no reduce is left.
      send({ kind: 'meta.set', meta: {} });
      send({ kind: 'props.set', sessionId: 's-1', props: props(true) });
      await run(0);
      expect(phases('s-1').at(-1)).toBe('beforeEnter');
      await run(60_000);
      expect(phases('s-1').at(-1)).toBe('afterEnter');

      // A session opened now reads the same, latest environment as the old one.
      send({ kind: 'meta.set', meta: { reducedMotion: 'reduce' } });
      send({
        ...OPEN,
        sessionId: 's-2',
        instanceId: 'transition-2',
        prototypeKey: 'base-transition',
        props: props(false),
      } as HostToPeerMessage);
      send({ kind: 'props.set', sessionId: 's-2', props: props(true) });
      send({ kind: 'props.set', sessionId: 's-1', props: props(false) });
      await run(0);
      expect(phases('s-2')).toEqual(['beforeEnter', 'afterEnter']);
      expect(phases('s-1').slice(-2)).toEqual(['beforeLeave', 'afterLeave']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('detaches stream listeners and clears buffered bytes on close() and EOF', () => {
    const input = new EventEmitter();
    const writes: Uint8Array[] = [];
    const output = { write: (chunk: Uint8Array) => writes.push(chunk) };

    for (let cycle = 0; cycle < 5; cycle++) {
      const received: HostToPeerMessage[] = [];
      const transport = createStreamTransport(input, output);
      transport.onMessage((msg) => received.push(msg));
      expect(input.listenerCount('data')).toBe(1);
      expect(input.listenerCount('end')).toBe(1);
      expect(input.listenerCount('close')).toBe(1);

      const frame = encodeFrame(OPEN);
      // Feed only a partial frame before closing so buffered bytes must not linger.
      input.emit('data', frame.subarray(0, 6));
      expect(received).toHaveLength(0);

      transport.close();
      expect(input.listenerCount('data')).toBe(0);
      expect(input.listenerCount('end')).toBe(0);
      expect(input.listenerCount('close')).toBe(0);

      // Post-close writes and remaining bytes are ignored.
      input.emit('data', frame.subarray(6));
      transport.send({
        kind: 'diagnostic',
        sessionId: 's-1',
        diagnostic: { code: 'unknown-session', message: 'ignored' },
      });
      expect(received).toHaveLength(0);
      expect(writes).toHaveLength(0);
    }

    // Stream EOF also detaches all transport listeners automatically.
    const transport = createStreamTransport(input, output);
    expect(input.listenerCount('data')).toBe(1);
    input.emit('end');
    expect(input.listenerCount('data')).toBe(0);
    expect(input.listenerCount('end')).toBe(0);
    expect(input.listenerCount('close')).toBe(0);
    transport.close();
  });

  it('recovers from malformed JSON and oversized frames without dropping preceding valid frames or deadlocking', async () => {
    const { peer, received } = harness();

    // Build [validFrame1, malformedJsonFrame, validFrame2] in a single chunk.
    const valid1 = encodeFrame({ ...OPEN, sessionId: 'before-bad' });
    const badBody = new TextEncoder().encode('{not-valid-json');
    const badFrame = new Uint8Array(4 + badBody.byteLength);
    new DataView(badFrame.buffer).setUint32(0, badBody.byteLength, false);
    badFrame.set(badBody, 4);
    const valid2 = encodeFrame({ ...OPEN, sessionId: 'after-bad' });

    const combined = new Uint8Array(valid1.byteLength + badFrame.byteLength + valid2.byteLength);
    combined.set(valid1, 0);
    combined.set(badFrame, valid1.byteLength);
    combined.set(valid2, valid1.byteLength + badFrame.byteLength);
    peer.push(combined);
    await peer.idle();

    expect(
      received.filter((m) => m.kind === 'diagnostic' && m.diagnostic.code === 'frame-invalid')
    ).toHaveLength(1);
    expect(
      received.filter((m) => m.kind === 'session.opened').map((m) => [m.sessionId, m.status])
    ).toEqual([
      ['before-bad', 'ok'],
      ['after-bad', 'ok'],
    ]);

    // Oversized frame header resets buffer so subsequent valid chunks still decode.
    const oversized = new Uint8Array(8);
    new DataView(oversized.buffer).setUint32(0, 16 * 1024 * 1024 + 1, false);
    peer.push(oversized);
    peer.push(encodeFrame({ ...OPEN, sessionId: 'after-oversized' }));
    await peer.idle();

    expect(
      received.filter((m) => m.kind === 'diagnostic' && m.diagnostic.code === 'frame-invalid')
    ).toHaveLength(2);
    expect(
      received.find((m) => m.kind === 'session.opened' && m.sessionId === 'after-oversized')
    ).toMatchObject({ status: 'ok' });
  });

  it('replies with session.opened status=failed for Object.prototype keys and rejected lazy loaders', async () => {
    const decoder = createFrameDecoder<PeerToHostMessage>();
    const received: PeerToHostMessage[] = [];
    const peer = createPeerProcess({
      bundle: {
        bundleId: 'failing-bundle',
        digest: 'test',
        entries: {
          broken: async () => {
            throw new Error('module load boom');
          },
        },
      },
      write: (bytes) => received.push(...decoder.push(bytes)),
    });

    peer.push(encodeFrame({ ...OPEN, sessionId: 'proto-key', prototypeKey: 'toString' }));
    peer.push(encodeFrame({ ...OPEN, sessionId: 'broken-load', prototypeKey: 'broken' }));
    await peer.idle();

    expect(
      received.find((m) => m.kind === 'session.opened' && m.sessionId === 'proto-key')
    ).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'unknown-prototype' }],
    });
    expect(
      received.find((m) => m.kind === 'session.opened' && m.sessionId === 'broken-load')
    ).toMatchObject({
      status: 'failed',
      diagnostics: [{ code: 'load-failed', message: expect.stringContaining('module load boom') }],
    });
  });
});
