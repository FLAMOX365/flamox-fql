# FQL

**Describe a report as text.**

FQL (Flamox Query Language) is a small, declarative language for report queries. A document names the data sources, joins, filters, groupings, measures, sorting and visualization of one report. FQL is neither SQL nor GraphQL: it never touches a database, and your application decides which data a query may read.

[![CI](https://github.com/FLAMOX365/flamox-fql/actions/workflows/release.yml/badge.svg)](https://github.com/FLAMOX365/flamox-fql/actions/workflows/release.yml)
![Node.js 22.18+](https://img.shields.io/badge/Node.js-22.18%2B-417E38?style=flat-square)
![Native ESM](https://img.shields.io/badge/modules-native_ESM-263445?style=flat-square)
[![MIT license](https://img.shields.io/badge/license-MIT-E87939?style=flat-square)](LICENSE)

```fql
FQL 1;
SOURCE orders AS o NAME "Orders";
FILTER AND(
    o.createdAt >= "2026-01-01",
    o.createdAt < "2027-01-01"
);
DIMENSION MONTH(o.createdAt) AS created_month NAME "Month";
MEASURE SUM(o.amount) AS revenue NAME "Revenue";
SORT created_month ASC;
VISUALIZE BAR CATEGORY created_month VALUE revenue;
```

## Packages

| Package                                                                | Purpose                                                                       |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [`@flamox365/fql-language`](libs/fql-language/README.md)               | Parser, validator and formatter. Runs in Node.js and in the browser.          |
| [`@flamox365/codemirror-lang-fql`](libs/codemirror-lang-fql/README.md) | CodeMirror 6 language support: highlighting, folding, completion, diagnostics |
| [`@flamox365/monaco-fql`](libs/monaco-fql/README.md)                   | Monaco Editor support: highlighting, completion, diagnostics                  |

All packages always share one version. The [language reference](docs/language.md) describes the grammar and its limits.

## Install

The packages are published to **GitHub Packages**. GitHub requires a token even for public npm packages. For Yarn 4, add the scope to `.yarnrc.yml`:

```yaml
npmScopes:
    flamox365:
        npmRegistryServer: 'https://npm.pkg.github.com'
        npmAlwaysAuth: true
        npmAuthToken: '${NODE_AUTH_TOKEN}'
```

Set `NODE_AUTH_TOKEN` to a GitHub personal access token (classic) with `read:packages`, then install what you need:

```sh
yarn add @flamox365/fql-language
```

```ts
import { FqlLanguage } from '@flamox365/fql-language';

const language = new FqlLanguage();
const result = language.parse('FQL 1; SOURCE orders AS o; MEASURE COUNT(o) AS total; VISUALIZE TABLE;');

if (result.document) console.log(language.format(result.document));
else console.error(result.diagnostics);
```

## Build from source

Use Node.js 22.18 or newer.

```sh
corepack enable
yarn install
yarn verify
```

`yarn verify` generates the editor grammar, formats the code and runs every check that CI runs.

## Releases

Every merge into `main` publishes a patch release of all packages after the checks pass on Linux, macOS and Windows. Versions come from Git tags; the version in the source manifests is only a placeholder. Run the _Release FQL packages_ workflow by hand for a minor or major release.

## License

[MIT](LICENSE)
