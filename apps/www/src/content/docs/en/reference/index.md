---
title: 'Reference'
description: 'Lookup material: the authoring API, Adapter compatibility, and where other questions are answered.'
---

Reference is the lookup layer of the docs site: come with one specific question, find the answer and leave, without reading a chapter through.

## What is here

| You want to confirm | Go to |
| --- | --- |
| Which authoring entry points exist, and in which phase each is available | [Prototype API](/en/reference/prototype-api/) |
| Which Modules and capabilities of an official Adapter are audited | [Compatibility](/en/reference/compatibility/) |

## Where other questions are answered

| You want to confirm | Go to |
| --- | --- |
| A component's props, events and usage | Its page under [UI Libraries](/en/ui-libraries/base/) |
| How a behavior is actually defined | [Specifications](/en/specifications/introduction/), and the [spec catalog](https://github.com/Proto-UI/Proto-UI/blob/main/spec/README.md) in the repository |
| Which targets and commands the compiler supports | [Compiler Guide](/en/build/compiler-guide/#where-it-stands) |
| What must be answered to connect a host | [Adapter Guide](/en/build/adapter-guide/) |
| What is released now and what comes next | [Status](/en/project/status/) and [Roadmap](/en/project/roadmap/) |

## How to read a reference page

A reference page is a projection of spec entities and source. Where the two disagree, the applicable entity governs and the page is the side to fix.

An entity carries a lifecycle: `active` is a current guarantee, and `draft` is a cataloged direction. An API that can already be called does not make the entity behind it `active`.
