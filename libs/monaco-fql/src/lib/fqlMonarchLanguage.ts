// #region Imports

import { fqlKeywords } from '@flamox365/fql-language';
import type { languages } from 'monaco-editor';

// #endregion

/**
 * Syntax highlighting of FQL. It tolerates unfinished text and never decides about validity.
 *
 * @public
 */
export const fqlMonarchLanguage: languages.IMonarchLanguage = {
    defaultToken: 'invalid',
    ignoreCase: true,
    tokenPostfix: '.fql',
    keywords: [...fqlKeywords],
    brackets: [{ open: '(', close: ')', token: 'delimiter.parenthesis' }],
    tokenizer: {
        root: [
            [/\s+/, 'white'],
            [/--.*$/, 'comment'],
            [/\/\*/, 'comment', '@comment'],
            // A name behind a dot is always a field, even when it is spelled like a keyword.
            [/(\.)([a-z_][a-z0-9_]*)/, ['delimiter', 'identifier']],
            [/[a-z_][a-z0-9_]*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }],
            [/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/, 'number'],
            [/"(?:[^"\\]|\\.)*$/, 'string.invalid'],
            [/"/, 'string', '@string'],
            [/`(?:[^`\\]|\\.)*$/, 'identifier.invalid'],
            [/`/, 'identifier.quote', '@quotedIdentifier'],
            [/[()]/, '@brackets'],
            [/!=|<=|>=|[=<>]/, 'operator'],
            [/[;,.]/, 'delimiter'],
        ],
        comment: [
            [/[^*]+/, 'comment'],
            [/\*\//, 'comment', '@pop'],
            [/\*/, 'comment'],
        ],
        string: [
            [/[^"\\]+/, 'string'],
            [/\\(?:["`\\/bfnrt]|u[0-9a-f]{4})/, 'string.escape'],
            [/\\./, 'string.escape.invalid'],
            [/"/, 'string', '@pop'],
        ],
        quotedIdentifier: [
            [/[^`\\]+/, 'identifier'],
            [/``/, 'identifier'],
            [/\\(?:["`\\/bfnrt]|u[0-9a-f]{4})/, 'string.escape'],
            [/\\./, 'string.escape.invalid'],
            [/`/, 'identifier.quote', '@pop'],
        ],
    },
};
