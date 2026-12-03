// #region Imports

import type { languages } from 'monaco-editor';

// #endregion

/**
 * Comments, brackets and automatic closing of FQL.
 *
 * @public
 */
export const fqlLanguageConfiguration: languages.LanguageConfiguration = {
    comments: { lineComment: '--', blockComment: ['/*', '*/'] },
    brackets: [['(', ')']],
    autoClosingPairs: [
        { open: '(', close: ')', notIn: ['string', 'comment'] },
        { open: '"', close: '"', notIn: ['string', 'comment'] },
        { open: '`', close: '`', notIn: ['string', 'comment'] },
    ],
    surroundingPairs: [
        { open: '(', close: ')' },
        { open: '"', close: '"' },
        { open: '`', close: '`' },
    ],
    indentationRules: {
        increaseIndentPattern: /\([^)]*$/u,
        decreaseIndentPattern: /^\s*\)/u,
    },
};
