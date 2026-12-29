# Ship an application layer on top of the protocol and the compiler

## Decision

The application layer composes Components into portable features, screens, state and user workflows. `@proto.ui/app` uses one manifest and the `pui` command to generate ordinary host source and invoke the host's build, run and package tools.

The decision stays draft until both applications build through the manifest and run their generated components in real feature traces. The [Compiler 99 ledger](https://github.com/Proto-UI/Proto-UI/issues/2519) records the React Adapter path for Shenko (C43) and generated GPUI components for Verdant (C44). Keep each result tied to its revision and execution path.

## Rationale

**Why an application layer at all.** Interaction knowledge that no application uses is not preserved in practice. An application author needs one path from source to a running application, and each consumer builds that path by hand today: a list of compile units and a script that regenerates and checks them.

**Who owns a conversation workflow.** Shared application code can own the selected conversation, editing state, navigation state, save/retry policy and cancellation. A typed `declareExtern` binds an operation such as loading or saving a record to the host. Concrete windows, network/storage access and rendering remain host responsibilities. Generic typed collections and shared row/page construction are still implementation work.

**Why the protocol stays at Component level.** Each Component owns its interaction channels; the application layer composes them and owns higher-level policy. This permits shared screens without turning every individual Prototype into an application. Existing expressions, analyses and host mechanisms come first; a real missing portable behavior receives a minimal language extension. [Component boundaries](../../apps/www/src/content/docs/en/whitepaper/3-component-boundary.md) · [Ownership above Components](../../apps/www/src/content/docs/en/whitepaper/7-evolving-within-boundaries.md)

**Why host commands belong in the manifest.** `pui build` first regenerates source, then runs optional `host.build`. `pui run` and `pui package` also require and invoke `host.run` or `host.package`. A missing final command refuses before generation. Compilation failure, a failed command or stopping ends the pipeline. The existing host process lifecycle serves these commands as well as development.

**Why build and development differ on broken source.** Build, run and package need a completely successful generation before a host command starts. Development deliberately keeps the last good outputs available while the author repairs a source. `pui dev` retains that behavior and invokes only `host.dev`; it does not run the build pipeline after every edit.

**What the replay proves.** The [async Tabs replay](../../internal/compiler/application-consumers.md#existing-shared-workflow) drives generated React, Vue 2, Vue 3, Web Components, GPUI and Flutter panels from one recording. It checks which request may publish after a provider change, reload, cancellation or replacement. The [application toolchain tests](../../packages/compiler/test/c45-app-toolchain.node-test.mjs) exercise a shared rule change in list, detail and edit workflows. Each application still needs its own [feature checks](../../internal/compiler/application-consumers.md).

**How design is reviewed.** In Shenko, check that switching conversations preserves orientation and keyboard focus when responses arrive out of order. In Verdant, check that a drag preview, a committed edit and a cancellation are visually distinct. Use each host’s input conventions and an original layout. Assess legibility, hierarchy and feedback in the running application. Pixel similarity to another product cannot establish those properties.

**Why files in the application's tree and not a bundler plugin or a runtime.** A file works for every target, Rust included, and under any bundler. The host's own tools compile it, type-check it and reload it. The project still runs when the tool is removed. A bundler plugin serves the JavaScript hosts only and can be added on top of the files later. A runtime would be the second framework that the compiler's native-output bar forbids.

**Why the command is `pui`.** It is the project's own abbreviation and the prefix of its agent skills. `proto` already names other tools. The public `proto-ui` CLI is in the 0.3.0 release lockstep and cannot depend on the private compiler yet. The two merge when the compiler is published.

**Why one file per unit, named after the component.** The application imports generated source by a path it can predict from the manifest. Two units that would write one file are refused, and the message names both sources: silently letting the later one win would change which component an import means.

**Why a shared declaration gets a file of its own.** Parts of one library find each other through a Context key or an anatomy family, and a host matches these by object identity. If each unit declared its own copy, a part compiled in one file could not find a provider from another. Joining the parts into one file would break the predictable path above, and matching by debug name would connect unrelated keys that happen to share one. The file is named after the constant and a hash of its source path and target, because two libraries may each declare a `FAMILY`. Only generated files import it.

**Why the tool records what it wrote.** `outDir` belongs to the application, which may keep its own files there. The record `.pui-outputs.json` lists the tool's files, so a unit that leaves the project loses exactly its own output. A file the record does not list is never deleted.

**Why a file the record does not list is not replaced.** A unit whose output path holds such a file is refused. Overwriting the file would make it the tool's own, and removing the unit later would delete it. A file that already holds the bytes the unit would write is adopted, which keeps a project working after its record is lost.

**Why case is folded between units and not against the disk.** Two units whose names differ only in case are refused as one file, because the default macOS and Windows volumes hold one file for both names. Whether a file on disk is the tool's own is decided by the name the file has there. On a volume that tells case apart, `badge.ts` beside a recorded `Badge.ts` is another file, and folding its name would hand the application's file to the tool.

**Why a failing unit keeps its last output.** The host application keeps compiling and running while a source is broken, and the failure is reported with its position. Deleting or truncating the output would turn one author error into a broken host build and a second, unrelated error message. The file stays that unit's until the unit has written its output under another name. Another unit that asks for the path meanwhile is refused, because handing the file over would turn the application's import into a different component.

**Why a write is one rename and is skipped for equal bytes.** A host's file watcher then fires only for a real change and never reads half a file. This is what lets the host's own hot reload serve as the reload channel.

**Why a new spelling takes a second rename.** On a volume that ignores case, a renamed component finds its output under the old spelling. The new bytes first replace that file in one rename, then a second rename changes the spelling. macOS and Windows do that in place, so the file is never missing and a failed rename leaves a current file under the old name. Removing the old file first would leave a moment with no output, and would lose the last good output when the rename failed. A volume that treats the two spellings as one name ignores the second rename. There the file leaves its name for a moment and goes back if the new name cannot be taken.

**Why watch follows the source closure.** The compiler reports every file a unit was compiled from and every lookup that found nothing. Using that list recompiles a unit when a helper, a configuration or a newly created file changes its result, and leaves the other units alone. A rule derived from import syntax would miss configuration and resolution changes. A project whose configuration cannot be used fails before there is a closure, so the compiler's project error carries the files its lookup read and the lookups it made. The unit depends on those and is rebuilt when a tsconfig reached through `extends` is repaired.

**Why a lookup that found nothing is watched only inside the project root.** Lookups for a tsconfig, a `package.json` and `node_modules` climb from a source toward the filesystem root. Watching each directory where one found nothing would watch every directory above the project, the home directory and the filesystem root among them, for files that almost never appear. A file a unit read is watched wherever it is: a tsconfig or a linked package above the root is followed through edits and through a break and its repair. What is not seen is a file that appears outside the root where a lookup found nothing, such as the first tsconfig above the root or a helper imported by a relative path that was deleted and comes back. The unit's next compile or a restart of `pui dev` picks it up.

**Why each unit has its own compiler Program.** A unit's closure and its failure stay its own: one broken source does not make the other units unavailable. The price is that the shared declarations are parsed once per unit.

**Why `pui dev` runs the host's own command.** An author wants one command that gives a running application. The command comes from the manifest and runs as a package script would, so `pui dev` knows nothing about the host's own tool and any host command fits. It starts after the first build because a host that starts first reports the missing generated source as its own error. A first build that fails does not hold the host back: a failing unit keeps its last output, and an application that has one should start while a source is broken.

**Why stopping `pui dev` ends the host's whole process tree.** The command runs through a shell, as a package script does, and a host has children of its own. A signal to the shell alone leaves them running with the port taken whenever the stop reaches `pui dev` alone: `kill`, a supervisor, an editor's stop button. `pui dev` therefore signals every process that descends from the shell and waits for them. Descent is not enough: at an interrupt typed in the terminal a wrapper ends at once, and a server it started that handles the interrupt slowly, or ignores it, no longer leads back to the command. The host's environment carries a `PUI_HOST` value that its processes inherit, and `pui dev` finds them by it as well. A process in another session is left alone. The host put it there, as a development server does with the browser it opens, and closing an author's browser because a server stopped would be wrong.

**Why the host stays in the process group of `pui dev`.** A group of its own would make the stop one call. But a tool that starts a development command and ends it by killing the command's process group, as a browser test runner does with its web server command, would then leave the host behind. Sharing the group also keeps the terminal's own signals reaching the host.

**Why hot reload is left to the host.** The host already watches its source tree and knows how to replace a module. A file that changes in one rename, and only when its bytes change, is all it needs. A reload channel in `pui` would be a second mechanism to keep correct for every host.

**Why a template is a directory of real files.** `pui create` copies ordinary files, with two renames and three substitutions, so a template is read and edited as the application it becomes. The test checks a project created from it the way an application is checked: it builds it, type-checks it, bundles it and edits a Prototype in a browser. The exact versions the template names are the ones that test ran with.

**Why the Vue template is what Vite's own Vue template is, with the same Prototype as the React one.** An author who knows Vue finds single-file components, `vue-tsc` and `@vue/tsconfig` where they expect them, and the generated component is imported like any other. The Prototype source is the same file in both templates, because one source for every host is what the layer is for. After an edit Vue creates the importing component anew, where React replaces the generated one alone. That is each host's own rule for a changed module. `pui` adds no reload channel, so it does not change that rule; only a host plugin could.

**Why `pui create` installs and compiles nothing.** Installing belongs to the package manager, and a compile needs the installed compiler. The author installs, and the project's `dev` script then compiles and starts the host. While the two packages are unpublished the project links a checkout, which pnpm installs and npm refuses.

**Why a new project links the checkout.** Neither package is published, so a version in the project's manifest could not be installed. The link is honest about that, and it is replaced by versions when the packages are published.

## Rejected Alternatives

**Extending the public `proto-ui` CLI now.** That package is published in the release lockstep, and the compiler it would call is private. The dependency would either publish the compiler early or ship a command that cannot run.

**A bundler plugin as the first step.** It covers one family of hosts and hides the generated source inside a build. The motivating GPUI application has no bundler.

**A shared application runtime.** It would make every host application depend on Proto UI at run time, which contradicts the reason the compiler exists.
