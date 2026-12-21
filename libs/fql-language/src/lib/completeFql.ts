// #region Imports

import { FqlLexer } from './FqlLexer.js';
import { formatIdentifier } from './formatIdentifier.js';
import type { IFqlCompletion } from './IFqlCompletion.js';
import type { IFqlCompletionOptions } from './IFqlCompletionOptions.js';
import type { IFqlCompletionResult } from './IFqlCompletionResult.js';
import type { IFqlToken } from './IFqlToken.js';
import { fqlKeywords } from './keywords.js';

// #endregion

const statements = ['SOURCE', 'JOIN', 'FILTER', 'DIMENSION', 'MEASURE', 'SORT', 'LIMIT', 'VISUALIZE'];
const namePattern = '(?:`(?:``|[^`])*`|[A-Za-z_][A-Za-z0-9_]*)';
const referencePattern = new RegExp(`(${namePattern})\\.([A-Za-z_][A-Za-z0-9_]*)?$`, 'u');

/**
 * Suggests keywords, sources, fields and aliases for any editor. The parser remains authoritative for validity.
 *
 * @param source - Complete FQL source text.
 * @param offset - Cursor position as a UTF-16 offset.
 * @param options - Catalog and kind of request.
 * @returns Suggestions, or null when none apply at this position.
 * @public
 */
export function completeFql(source: string, offset: number, options: IFqlCompletionOptions = {}): IFqlCompletionResult | null {
    const before = source.slice(0, offset);
    const word = /[A-Za-z_][A-Za-z0-9_]*$/u.exec(before);
    const lineBefore = /[^\n\r\u2028\u2029]*$/u.exec(before)?.[0] ?? '';
    if (before.length > 32768 || (!word && !options.explicit && !lineBefore.endsWith('.'))) {
        return null;
    }
    const scan = new FqlLexer(before).scan();
    if (scan.open) {
        return null;
    }

    const from = word?.index ?? before.length;
    const reference = referencePattern.exec(lineBefore);
    if (reference) {
        const sourceId = collectAliases(scan.tokens).get(decodeName(reference[1] ?? ''));
        const fields = options.catalog?.sources.find((entry) => entry.id === sourceId)?.fields ?? [];
        return result(
            from,
            fields.map((field) => (typeof field === 'string' ? nameCompletion('FIELD', field) : nameCompletion('FIELD', field.id, field.label))),
        );
    }
    if (/\bSOURCE\s+(?:[A-Za-z_][A-Za-z0-9_]*)?$/iu.test(lineBefore)) {
        return result(from, options.catalog?.sources.map((entry) => nameCompletion('SOURCE', entry.id, entry.label)) ?? []);
    }
    if (/\b(?:JOIN\s+(?:INNER|LEFT)\s+|FILTER\s+|DIMENSION\s+|\(\s*)[A-Za-z_]*$/iu.test(lineBefore)) {
        return result(
            from,
            [...collectAliases(scan.tokens).keys()].map((alias) => nameCompletion('ALIAS', alias)),
        );
    }
    const statementStart = /(?:^|;)\s*[A-Za-z_]*$/u.test(before);
    const keywords: ReadonlyArray<string> = statementStart ? statements : fqlKeywords;
    return result(
        from,
        keywords.map((keyword) => ({ kind: 'KEYWORD', label: keyword, insertText: keyword })),
    );
}

function result(from: number, items: ReadonlyArray<IFqlCompletion>): IFqlCompletionResult | null {
    return items.length > 0 ? { from, items } : null;
}

function nameCompletion(kind: IFqlCompletion['kind'], name: string, detail?: string): IFqlCompletion {
    return { kind, label: name, insertText: formatIdentifier(name), ...(detail === undefined ? {} : { detail }) };
}

function decodeName(name: string): string {
    return String(new FqlLexer(name).scan().tokens[0]?.value ?? name);
}

function collectAliases(tokens: ReadonlyArray<IFqlToken>): ReadonlyMap<string, string> {
    const aliases = new Map<string, string>();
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
            aliases.set(alias.value, dataset.value);
        }
    }
    return aliases;
}

function isName(token: IFqlToken | undefined): token is IFqlToken & { readonly value: string } {
    return (token?.kind === 'IDENTIFIER' || token?.kind === 'KEYWORD') && typeof token.value === 'string';
}
