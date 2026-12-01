---
title: 'Build'
desp: 'Writing a prototype, connecting a host and building the compiler share one method: define first, then translate, then show evidence'
description: 'Writing a prototype, connecting a host and building the compiler share one method: define first, then translate, then show evidence'
---

This chapter is for people who build Proto UI: those who write prototypes or Modules, connect hosts, or work on the compiler. These jobs look different. They use one method and hit the same kinds of traps.

Why the project is designed this way is in the [Whitepaper](/en/whitepaper/0-preface/). How semantics are decided is in the [Specifications](/en/specifications/introduction/). A first hands-on path is in [Start Here](/en/start-here/what-you-saw/). This chapter covers how the work is done.

## Four kinds of work

| What you are doing | What you own | What you do not own | Where to start |
| --- | --- | --- | --- |
| Writing a prototype | How one component interacts: state, events, public surface and structure | How a host renders and schedules | [Prototypes](/en/build/prototypes/) |
| Writing a Module or capability | One piece of semantics, and the bounded service it asks of the host | How a particular host provides that service | [Module & Extension Architecture](/en/build/module-extension-architecture/), [Host Caps](/en/build/host-caps/) |
| Writing an Adapter | Connecting a host's inputs, lifecycle and capabilities to the Runtime | Semantics. An Adapter does not interpret a prototype | [Adapter Guide](/en/build/adapter-guide/), [Runtime Architecture](/en/build/runtime-architecture/) |
| Building the compiler | Doing the same translation before run time, with output that approaches handwritten code | Semantics, and it ships no general runtime | [Compiler Guide](/en/build/compiler-guide/) |

When it is unclear who owns something, ask one question: does it still hold on another host? If it does, it belongs to the prototype or a Module. If it does not, it belongs to the translation layer.

## One method

### Define first, then implement

Behavior is written in spec entities: `C-*` contracts, `P-*` prototypes and `T-*` tests. Code and tests are evidence. Where an implementation disagrees with its definition, that is drift to fix, not a new rule that took effect. [Contracts & Tests](/en/build/contracts-and-tests/) explains the layers of evidence.

### Promise only what others can observe

A contract states what others can observe, not which mechanism produces it. The compiler's contract once named a write set, a reentry queue and a rollback. Every backend then built them literally beside the framework, and the output was nearly ten times the size of a handwritten component. Stating results instead left room to use what each host already provides.

### A host is a fact, not a special case

Write a host's differences down as data: whether it pulls or pushes, when its state can be read, how it spells an event, who decides how long a component lives. Differences belong in the translation layer. A prototype that says "if this is Vue" has something in the wrong layer.

### Translate honestly

State how each capability is realized: native, translated or emulated. State the outcome: faithful, an authorized bounded degradation, or unsupported. Refusing with a reason is more reliable than producing something that only looks as if it runs. These questions do not answer one another; see [chapter 5](/en/whitepaper/5-translation-layer/) of the whitepaper.

### Report at the earliest reliable boundary

What compile time can settle is reported before any output exists. What only instance creation reveals is reported at setup. What needs a real host surface is reported the moment the fact is certain. Nobody should meet a silent no-op at run time.

### Probe first, then commit

Before connecting a new host, take one or two components and one full interaction trace, and collect the list of problems. A probe is not published and not in the compatibility table. Its most valuable output is what it found. The probes for Flutter and Qt Quick found the problems with public names, controlled values and batching before either host had one line of production code.

### State the expectation in the evidence

Every host replays the same trace, and the expectation is written on its own. Two implementations compared with each other are not evidence, because they can fail in the same place. Evidence binds to a specific obligation, profile and host version: a React test is no evidence for Qt.

### Delete old logic completely

When refactoring or retiring code, remove the old path entirely, and leave no compatibility shim to keep old tests green. An intermediate state may be red; follow the errors forward to the new structure.

## Five kinds of trap that keep returning

The same kind of problem appears once when writing a prototype, an Adapter and the compiler, in a different form each time.

| Kind | Writing a prototype | Writing an Adapter | Building the compiler |
| --- | --- | --- | --- |
| Names | A public name uses a word the host already owns | A host field swallows a prop of the same name | A public name meets the host's carrier and compilation is refused |
| Lifetime | Assuming unmount means disposal | Treating disconnection or an effect replay as disposal | A compiled component and its Adapter releasing by different rules |
| Timing | Assuming a State change re-renders the template | `commit()` without `done()` | Host state that can be read only inside a render |
| Vocabulary | DOM structure or framework-private behavior written into a prototype | One Web host's practice taken as cross-host practice | Tags and class tokens that mean nothing to a non-DOM host |
| Evidence | Tried on one host only | A passing fake host taken as a passing host | Two implementations agreeing on a wrong answer |

The details and the current practice for each row are in [portability traps for prototypes](/en/build/prototypes/portability/), the [Adapter Guide](/en/build/adapter-guide/#traps-already-hit) and the [Compiler Guide](/en/build/compiler-guide/#traps-already-hit).

## Where to start

- Whether a prototype should be written, how, and how to split it: [Prototypes](/en/build/prototypes/).
- Bringing Proto UI to a new host: read the six questions in the [Adapter Guide](/en/build/adapter-guide/), then decide on a probe.
- Improving compiled output: start from the four questions under "Writing a pass" in the [Compiler Guide](/en/build/compiler-guide/).
- Why a conclusion holds: [Contracts & Tests](/en/build/contracts-and-tests/).

Scattered implementation records stay in the repository under `internal/records/`. Once a judgment is stable it is promoted into an engineering page here, a specification or a contract.
