# @flamox365/fql-language

Parser, validator and formatter for the [Flamox Query Language (FQL)](https://github.com/FLAMOX365/flamox-fql/blob/main/docs/language.md).

The package is pure and deterministic. It performs no database access, permission checks or query execution, and it runs in Node.js and in the browser. Your application stays responsible for the available data sources, their field types and who may read them.

```ts
import { FqlError, FqlLanguage } from '@flamox365/fql-language';

const language = new FqlLanguage();

const { document, diagnostics, tokens } = language.parse(source);
const text = language.format(document);
```

- `parse(source)` returns a document only when the whole text is valid. Otherwise it returns diagnostics with a stable code, a message and the exact source position. Tokens are always available for editor tooling.
- `format(document)` prints the canonical text of a document. It throws an `FqlError` with diagnostics when the document is invalid.
- `formatIdentifier(value)` quotes and escapes a single identifier when required.
- `completeFql(source, offset, options)` returns the suggestions for an editor at one position.
- `fqlKeywords` lists every reserved keyword.

Parsing the formatted text of a valid document returns the same document; only surrounding spaces of display names are trimmed.

Offsets are UTF-16 code units and `end` is exclusive. Lines and columns start at 1. Source text is limited to 32 KiB.
