# Checked style controls: host isolation proof

Product commit: a60739ce6dc8ff226f0a004f398132091fef3bfb

This screenshot was recaptured during the new exact compiler and renderer test. Its bytes match the prior visual proof because the isolation fix intentionally leaves the visible controls unchanged. Actual 3/3 tests passed: SSR import and separate dependency graph, genuine WC marker admission and retirement, previous checked edit/reset/focus/manifest behavior. Screenshot is the isolated reviewed counter fixture, not a deployed route.

![Recaptured checked style controls](checked-controls.png)
