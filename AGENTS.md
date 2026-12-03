# FQL — Agent Guide

Nx monorepo for the Flamox Query Language. Yarn 4 through Corepack; `package.json` is authoritative.

| Path                       | Responsibility                                                         |
| -------------------------- | ---------------------------------------------------------------------- |
| `libs/fql-language`        | Lexer, parser, validator, formatter. Pure: no framework, no I/O.       |
| `libs/codemirror-lang-fql` | CodeMirror and Lezer support. Depends only on the core and CodeMirror. |
| `libs/monaco-fql`          | Monaco Editor support. Depends only on the core and Monaco.            |
| `docs/language.md`         | Language reference                                                     |
| `.github/scripts`, `tools` | Release and package checks                                             |

## Rules

- The core alone decides whether a document is valid. Editor packages must not add a second set of validity rules or their own suggestions.
- Change the parser, both editor grammars, tests and language reference together. An incompatible change needs a new FQL version; version 1 keeps its meaning.
- Never put product data, catalogs, permissions, SQL or user interface code into these packages.
- After editing `syntax.grammar`, run `yarn generate` and commit `parser.ts` and `parser.terms.ts`. Do not edit them by hand.
- Native ESM only. Relative imports end in `.js`.
- Class regions in this order: `Fields`, `Ctor`, `Properties`, `Methods`. Private fields start with `_`, interfaces with `I`. No `any`.
- Public exports carry a TSDoc block with `@public`.
- Run `yarn verify` before handing over a change.

## Releases

A merge into `main` publishes a patch release through `.github/workflows/release.yml`. Versions come from Git tags; keep `0.0.0` in the source manifests. The repository owner decides about releases. Never publish from a local machine, replace a published version or delete a package.
