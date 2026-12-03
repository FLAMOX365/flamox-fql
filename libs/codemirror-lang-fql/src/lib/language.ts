import { LRLanguage, LanguageSupport, continuedIndent, foldInside, foldNodeProp, indentNodeProp } from '@codemirror/language';
import { linter } from '@codemirror/lint';
import { styleTags, tags } from '@lezer/highlight';
import { fqlCompletionSource } from './completions.js';
import { fqlDiagnostics } from './diagnostics.js';
import type { FqlOptions } from './FqlOptions.js';
import { parser } from './parser.js';

const keywordNodes = parser.nodeSet.types
    .map((type) => type.name)
    .filter((name) => name.startsWith('Kw'))
    .join(' ');

/**
 * Incremental Lezer syntax for editor behavior, separate from FQL's validating parser.
 *
 * @public
 */
export const fqlLanguage = LRLanguage.define({
    name: 'fql',
    parser: parser.configure({
        props: [
            styleTags({
                [keywordNodes]: tags.keyword,
                String: tags.string,
                Number: tags.number,
                QuotedIdentifier: tags.special(tags.name),
                Identifier: tags.name,
                LineComment: tags.lineComment,
                BlockComment: tags.blockComment,
                Comparison: tags.compareOperator,
            }),
            indentNodeProp.add({ FilterGroup: continuedIndent({ except: /^\s*\)/u }) }),
            foldNodeProp.add({ FilterGroup: foldInside }),
        ],
    }),
    languageData: {
        commentTokens: { line: '--', block: { open: '/*', close: '*/' } },
        closeBrackets: { brackets: ['(', '"', '`'] },
    },
});

/**
 * Creates the FQL language support for a CodeMirror editor.
 *
 * @param options - Optional catalog and feature switches.
 * @returns Language support with highlighting, folding, indentation, completion and diagnostics.
 * @public
 */
export function fql(options: FqlOptions = {}): LanguageSupport {
    const support = [];
    if (options.completions !== false) {
        support.push(fqlLanguage.data.of({ autocomplete: fqlCompletionSource(options.catalog) }));
    }
    if (options.diagnostics !== false) {
        support.push(
            linter((view) => fqlDiagnostics(view.state.doc.toString()).slice(), {
                delay: 300,
            }),
        );
    }
    return new LanguageSupport(fqlLanguage, support);
}
