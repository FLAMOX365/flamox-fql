import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { FqlLanguage, formatIdentifier, fqlKeywords, type IFqlToken } from '@flamox365/fql-language';
import type { FqlCatalog } from './FqlCatalog.js';

const statements = ['SOURCE', 'JOIN', 'FILTER', 'DIMENSION', 'MEASURE', 'SORT', 'VISUALIZE'];
const namePattern = '(?:`(?:``|[^`])*`|[A-Za-z_][A-Za-z0-9_]*)';
const referencePattern = new RegExp(`(${namePattern})\\.([A-Za-z_][A-Za-z0-9_]*)?$`, 'u');
const fqlLanguage = new FqlLanguage();

/**
 * Creates the FQL completion source. The FQL parser remains authoritative for validity.
 *
 * @param catalog - Optional source and field suggestions.
 * @returns A CodeMirror completion source.
 * @public
 */
export function fqlCompletionSource(catalog?: FqlCatalog): CompletionSource {
    return (context: CompletionContext): CompletionResult | null => {
        const node = syntaxTree(context.state).resolveInner(context.pos, -1);
        if (['String', 'QuotedIdentifier', 'LineComment', 'BlockComment'].includes(node.name)) {
            return null;
        }

        const before = context.state.doc.sliceString(0, context.pos);
        const line = context.state.doc.lineAt(context.pos);
        const lineBefore = context.state.doc.sliceString(line.from, context.pos);
        const word = context.matchBefore(/[A-Za-z_][A-Za-z0-9_]*$/u);
        if (!word && !context.explicit && !lineBefore.endsWith('.')) {
            return null;
        }

        const from = word?.from ?? context.pos;
        const reference = referencePattern.exec(lineBefore);
        if (reference) {
            const aliases = collectAliases(before);
            const sourceId = aliases.get(decodeName(reference[1] ?? ''));
            const source = catalog?.sources.find((entry) => entry.id === sourceId);
            return result(
                from,
                source?.fields.map((field) =>
                    typeof field === 'string' ? nameCompletion(field, 'property') : nameCompletion(field.id, 'property', field.label),
                ) ?? [],
            );
        }

        if (/\bSOURCE\s+(?:[A-Za-z_][A-Za-z0-9_]*)?$/iu.test(lineBefore)) {
            return result(from, catalog?.sources.map((source) => nameCompletion(source.id, 'class', source.label)) ?? []);
        }

        if (/\b(?:JOIN\s+(?:INNER|LEFT)\s+|FILTER\s+|DIMENSION\s+|\(\s*)[A-Za-z_]*$/iu.test(lineBefore)) {
            return result(
                from,
                [...collectAliases(before).keys()].map((alias) => nameCompletion(alias, 'variable')),
            );
        }

        const statementStart = /(?:^|;)\s*[A-Za-z_]*$/u.test(before);
        const candidates: ReadonlyArray<string> = statementStart ? statements : fqlKeywords;
        return result(
            from,
            candidates.map((keyword) => ({ label: keyword, type: 'keyword' })),
        );
    };
}

function result(from: number, options: ReadonlyArray<Completion>): CompletionResult | null {
    return options.length > 0 ? { from, options, validFor: /^[A-Za-z_][A-Za-z0-9_]*$/u } : null;
}

function nameCompletion(name: string, type: string, detail?: string): Completion {
    return { label: name, apply: formatIdentifier(name), type, detail };
}

function decodeName(name: string): string {
    return name.startsWith('`') ? name.slice(1, -1).replaceAll('``', '`') : name;
}

function collectAliases(source: string): ReadonlyMap<string, string> {
    const aliases = new Map<string, string>();
    const tokens = fqlLanguage.parse(source).tokens;
    for (let index = 0; index + 3 < tokens.length; index += 1) {
        const [sourceKeyword, dataset, asKeyword, alias] = tokens.slice(index, index + 4);
        if (
            sourceKeyword?.kind === 'KEYWORD' &&
            sourceKeyword.text.toUpperCase() === 'SOURCE' &&
            isName(dataset) &&
            asKeyword?.kind === 'KEYWORD' &&
            asKeyword.text.toUpperCase() === 'AS' &&
            isName(alias)
        ) {
            aliases.set(String(alias.value), String(dataset.value));
        }
    }
    return aliases;
}

function isName(token: IFqlToken | undefined): token is IFqlToken & { readonly value: string } {
    return (token?.kind === 'IDENTIFIER' || token?.kind === 'KEYWORD') && typeof token.value === 'string';
}
