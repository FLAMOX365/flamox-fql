# Contributing

Thank you for improving FQL.

1. Open an issue before a change to the language itself, so that the grammar, parser and editor support stay in step.
2. Create a branch, make the change and add tests for new behavior.
3. Run `yarn verify`.
4. Open a pull request. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/).

A merge into `main` publishes all packages. Grammar changes always update the parser in `libs/fql-language`, the editor grammars in `libs/codemirror-lang-fql` and `libs/monaco-fql` and the [language reference](docs/language.md) together.
