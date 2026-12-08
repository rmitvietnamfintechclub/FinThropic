# 0022 React Bits code in a public repository

Status: accepted
Date: 2026-12-01   Decided by: Quoc Khanh (2 Dec 2026)

## Context
Several UI components are adapted from React Bits (list in `THIRD_PARTY_NOTICES.md`). Its
licence is MIT with the Commons Clause: use inside an application is allowed, but not selling,
sublicensing or redistributing the components on their own, alone, in a bundle or as a port. The
repository is public, and its own licence (ADR 0009, MIT) is still proposed. Anyone reading the
repository can copy the files.

## Options
1. Keep them, with the notice, as part of this application. The repository's MIT licence must say
   that it does not cover these files, or a reader could think they may redistribute them. Whether
   publishing the source of an adapted component counts as redistributing it is a judgement this
   record cannot make.
2. Ask the author of React Bits for written confirmation before merging. Safest, takes time.
3. Replace them with our own or MIT-only components. No licence question, but the design work is
   redone.

## Decision
Option 1, decided by the Project Leader on 2 December 2026. Keep the components as part of this
application, using only the free components of React Bits (no paid or Pro ones), with their
notice in `THIRD_PARTY_NOTICES.md` and a credit in the README.

## Consequences
- ADR 0009 and `LICENSE`, when added, must exclude the listed files, and no one may publish them
  as a component library.
- A new React Bits component must be a free one, and is added to `THIRD_PARTY_NOTICES.md` in the
  same pull request.
