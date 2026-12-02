# Ship an application layer on top of the protocol and the compiler

## Decision

Proto UI ships an application layer, package `@proto.ui/app` with the command `pui`. It takes a project from Prototype sources to a running host application and leaves the Component-level protocol as it is. The first step is one manifest, build and watch for every compiler target.

## Rationale

**Why an application layer at all.** Interaction knowledge that no application uses is not preserved in practice. An application author needs one path from source to a running application, and each consumer builds that path by hand today: a list of compile units and a script that regenerates and checks them.

**Why a separate layer and not a change to the protocol.** The knowledge has to outlive any one framework, this one included. A protocol that depends on its own application framework can only be used through it. Kept apart, the protocol, the Prototype libraries and the Adapters stay usable by other frameworks, and the application layer is one consumer among them.

**Why files in the application's tree and not a bundler plugin or a runtime.** A file works for every target, Rust included, and under any bundler. The host's own tools compile it, type-check it and reload it. The project still runs when the tool is removed. A bundler plugin serves the JavaScript hosts only and can be added on top of the files later. A runtime would be the second framework that the compiler's native-output bar forbids.

**Why the command is `pui`.** It is the project's own abbreviation and the prefix of its agent skills. `proto` already names other tools. The public `proto-ui` CLI is in the 0.3.0 release lockstep and cannot depend on the private compiler yet. The two merge when the compiler is published.

**Why one file per unit, named after the component.** The application imports generated source by a path it can predict from the manifest. Two units that would write one file are refused, and the message names both sources: silently letting the later one win would change which component an import means.

**Why the tool records what it wrote.** `outDir` belongs to the application, which may keep its own files there. The record `.pui-outputs.json` lists the tool's files, so a unit that leaves the project loses exactly its own output. A file the record does not list is never deleted.

**Why a file the record does not list is not replaced.** A unit whose output path holds such a file is refused. Overwriting the file would make it the tool's own, and removing the unit later would delete it. A file that already holds the bytes the unit would write is adopted, which keeps a project working after its record is lost.

**Why a failing unit keeps its last output.** The host application keeps compiling and running while a source is broken, and the failure is reported with its position. Deleting or truncating the output would turn one author error into a broken host build and a second, unrelated error message.

**Why a write is one rename and is skipped for equal bytes.** A host's file watcher then fires only for a real change and never reads half a file. This is what lets the host's own hot reload serve as the reload channel.

**Why watch follows the source closure.** The compiler reports every file a unit was compiled from and every lookup that found nothing. Using that list recompiles a unit when a helper, a configuration or a newly created file changes its result, and leaves the other units alone. A rule derived from import syntax would miss configuration and resolution changes.

**Why each unit has its own compiler Program.** A unit's closure and its failure stay its own: one broken source does not make the other units unavailable. The price is that the shared declarations are parsed once per unit.

## Rejected Alternatives

**Extending the public `proto-ui` CLI now.** That package is published in the release lockstep, and the compiler it would call is private. The dependency would either publish the compiler early or ship a command that cannot run.

**A bundler plugin as the first step.** It covers one family of hosts and hides the generated source inside a build. The motivating GPUI application has no bundler.

**A shared application runtime.** It would make every host application depend on Proto UI at run time, which contradicts the reason the compiler exists.
