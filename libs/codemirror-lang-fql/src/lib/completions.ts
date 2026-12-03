import type { CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { completeFql, type FqlCatalog, type IFqlCompletion } from '@flamox365/fql-language';

const types: Readonly<Record<IFqlCompletion['kind'], string>> = { SOURCE: 'class', FIELD: 'property', ALIAS: 'variable', KEYWORD: 'keyword' };

/**
 * Creates the FQL completion source. The FQL parser remains authoritative for validity.
 *
 * @param catalog - Optional source and field suggestions.
 * @returns A CodeMirror completion source.
 * @public
 */
export function fqlCompletionSource(catalog?: FqlCatalog): CompletionSource {
    return (context: CompletionContext): CompletionResult | null => {
        const completion = completeFql(context.state.doc.toString(), context.pos, { catalog, explicit: context.explicit });
        return (
            completion && {
                from: completion.from,
                options: completion.items.map((item) => ({ label: item.label, apply: item.insertText, type: types[item.kind], detail: item.detail })),
                validFor: /^[A-Za-z_][A-Za-z0-9_]*$/u,
            }
        );
    };
}
