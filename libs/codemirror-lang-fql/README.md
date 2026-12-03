# @flamox365/codemirror-lang-fql

[CodeMirror 6](https://codemirror.net) language support for the [Flamenco Query Language (FQL)](https://github.com/FLAMOX365/flamox-fql/blob/main/docs/language.md).

```ts
import { basicSetup, EditorView } from 'codemirror';
import { fql } from '@flamox365/codemirror-lang-fql';

new EditorView({
    parent: document.body,
    extensions: [
        basicSetup,
        fql({
            catalog: {
                sources: [{ id: 'orders', label: 'Orders', fields: ['createdAt', { id: 'amount', label: 'Amount' }] }],
            },
        }),
    ],
});
```

The package provides incremental Lezer parsing, syntax highlighting, bracket handling, indentation and folding of filter groups, completion of keywords, sources and fields, and diagnostics.

| Option        | Default | Purpose                                                         |
| ------------- | ------- | --------------------------------------------------------------- |
| `catalog`     | none    | Sources and fields to suggest. Pass only what the user may see. |
| `completions` | `true`  | Set to `false` to turn off completion.                          |
| `diagnostics` | `true`  | Set to `false` to turn off error markers.                       |

The catalog only feeds suggestions; it does not validate or authorize a query. Error markers come from [`@flamox365/fql-language`](https://github.com/FLAMOX365/flamox-fql/tree/main/libs/fql-language), which alone decides whether a document is valid. Validate every query again where you execute it.

## Change the grammar

Edit `src/lib/syntax.grammar` and run `yarn generate` in the repository root. Commit the generated `parser.ts` and `parser.terms.ts` together with the grammar.
