// #region Imports

import { completeFql, type IFqlCompletion } from '@flamox365/fql-language';
import type * as Monaco from 'monaco-editor';
import type { IMonacoFqlOptions } from './IMonacoFqlOptions.js';

// #endregion

export function createCompletionProvider(monaco: typeof Monaco, options: () => IMonacoFqlOptions): Monaco.languages.CompletionItemProvider {
    const kinds: Readonly<Record<IFqlCompletion['kind'], Monaco.languages.CompletionItemKind>> = {
        SOURCE: monaco.languages.CompletionItemKind.Class,
        FIELD: monaco.languages.CompletionItemKind.Field,
        ALIAS: monaco.languages.CompletionItemKind.Variable,
        KEYWORD: monaco.languages.CompletionItemKind.Keyword,
    };
    return {
        triggerCharacters: ['.'],
        provideCompletionItems(model, position) {
            const { catalog, completions } = options();
            if (completions === false) {
                return { suggestions: [] };
            }
            const completion = completeFql(model.getValue(), model.getOffsetAt(position), { catalog, explicit: true });
            if (completion === null) {
                return { suggestions: [] };
            }
            const start = model.getPositionAt(completion.from);
            const range = {
                startLineNumber: start.lineNumber,
                startColumn: start.column,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
            };
            return {
                suggestions: completion.items.map((item) => ({
                    label: item.label,
                    insertText: item.insertText,
                    kind: kinds[item.kind],
                    detail: item.detail,
                    range,
                })),
            };
        },
    };
}
