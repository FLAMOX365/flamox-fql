# @flamox365/monaco-fql

[Monaco Editor](https://microsoft.github.io/monaco-editor/) support for the [Flamox Query Language (FQL)](https://github.com/FLAMOX365/flamox-fql/blob/main/docs/language.md).

```ts
import * as monaco from 'monaco-editor';
import { configureMonacoFql } from '@flamox365/monaco-fql';

const fql = configureMonacoFql(monaco, {
    catalog: {
        sources: [{ id: 'orders', label: 'Orders', fields: ['createdAt', { id: 'amount', label: 'Amount' }] }],
    },
});

monaco.editor.create(document.body, { language: 'fql', value: 'FQL 1;\n' });
```

The package adds syntax highlighting, bracket handling, completion of keywords, sources and fields, and error markers. It needs no web worker of its own.

Call `configureMonacoFql` once per Monaco instance:

- `fql.update(options)` replaces the options and checks every open FQL document again.
- `fql.dispose()` removes every feature.

| Option        | Default | Purpose                                                         |
| ------------- | ------- | --------------------------------------------------------------- |
| `catalog`     | none    | Sources and fields to suggest. Pass only what the user may see. |
| `completions` | `true`  | Set to `false` to turn off completion.                          |
| `diagnostics` | `true`  | Set to `false` to turn off error markers.                       |

The catalog only feeds suggestions; it does not validate or authorize a query. Error markers come from [`@flamox365/fql-language`](https://github.com/FLAMOX365/flamox-fql/tree/main/libs/fql-language), which alone decides whether a document is valid. Validate every query again where you execute it.
