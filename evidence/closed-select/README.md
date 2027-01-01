# Closed Select: cross-host reproduction

Independent evidence for [Proto-UI #3633](https://github.com/Proto-UI/Proto-UI/pull/3633), parent `3231d54b`. This branch adds the small candidate entry manifest needed to generate the real Glass Select framework hosts. No change to a production branch, runtime or release. In the repository with its dependencies and supported Node available:

```sh
node apps/www/scripts/generate-compiled-framework-hosts.mjs
export CHROME_PATH=/path/to/your/chromium
for host in vue vue2; do
  for recipe in root panel control; do
    timeout 25s node evidence/closed-select/probe.cjs "$host" "$recipe"
  done
done
```

The probe blocks external browser requests, bundles the checked local generated factories with the associated real Vue runtime and mounts them in Chromium. `root` = Root alone; `panel` = Root + an initially closed empty Content; `control` = Root + Trigger + Value, no Content or Item. Root alone and control deliver a 200 ms timer in both runtimes (the control has no item so its raw value is expected). Adding only the empty Content twice triggers Vue 3’s maximum-recursion warning. In Vue 2 the same initial render fails to deliver the timer and the probe closes its private page after 7 s. Timing out is evidence of the symptom, not a proof of its internal cause. The full 11-part route also displayed a raw first label with the real React modules, although choosing and reopening the next item worked. These are not four-platform passes. The candidate website still needs its independent WC namespace correction. No screenshots are required for this isolated diagnostic; no existing images are reused.
