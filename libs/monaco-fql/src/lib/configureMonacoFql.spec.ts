// #region Imports

import { fqlKeywords } from '@flamox365/fql-language';
import * as monaco from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureMonacoFql } from './configureMonacoFql.js';
import { createCompletionProvider } from './createCompletionProvider.js';
import { fqlLanguageId } from './fqlLanguageId.js';
import type { IMonacoFql } from './IMonacoFql.js';

// #endregion

const valid = 'FQL 1; SOURCE orders AS o; MEASURE COUNT(o) AS total; VISUALIZE TABLE;';
const invalid = 'FQL 1; SOURCE orders AS o; MEASURE COUNT(o AS total; VISUALIZE TABLE;';
const catalog = { sources: [{ id: 'orders', label: 'Orders', fields: [{ id: 'amount', label: 'Amount' }, 'line\nbreak'] }] };
let support: IMonacoFql;

function markers(model: monaco.editor.ITextModel) {
    return monaco.editor.getModelMarkers({ resource: model.uri, owner: fqlLanguageId });
}
function tokenTypes(line: string): ReadonlyArray<string> {
    return (monaco.editor.tokenize(line, fqlLanguageId)[0] ?? []).map((token) => token.type).filter((type) => type !== 'white.fql');
}

beforeEach(() => {
    support = configureMonacoFql(monaco, { catalog });
});

afterEach(() => {
    support.dispose();
    monaco.editor.getModels().forEach((model) => model.dispose());
    vi.useRealTimers();
});

describe('Monaco FQL language', () => {
    it('registers the language once even after a second configuration', () => {
        configureMonacoFql(monaco).dispose();

        expect(monaco.languages.getLanguages().filter((language) => language.id === fqlLanguageId)).toHaveLength(1);
    });

    it('highlights every keyword of the language core without regard to case', () => {
        for (const keyword of fqlKeywords) {
            expect(tokenTypes(keyword)).toEqual(['keyword.fql']);
            expect(tokenTypes(keyword.toLowerCase())).toEqual(['keyword.fql']);
        }
    });

    it('highlights literals, comments, operators and fields spelled like keywords', () => {
        expect(tokenTypes('o.name >= -1.5e3')).toEqual(['identifier.fql', 'delimiter.fql', 'identifier.fql', 'operator.fql', 'number.fql']);
        expect(tokenTypes('"a\\n\\x"')).toEqual(['string.fql', 'string.escape.fql', 'string.escape.invalid.fql', 'string.fql']);
        expect(tokenTypes('`a``b`')).toEqual(['identifier.quote.fql', 'identifier.fql', 'identifier.quote.fql']);
        expect(tokenTypes('-- SOURCE')).toEqual(['comment.fql']);
        expect(tokenTypes('"open')).toEqual(['string.invalid.fql']);
    });

    it('keeps block comments open across lines', () => {
        const lines = monaco.editor.tokenize('/* a\nSOURCE */ SOURCE', fqlLanguageId);

        expect(lines[1]?.map((token) => token.type)).toEqual(['comment.fql', 'white.fql', 'keyword.fql']);
    });

    it('marks invalid documents at the exact position, also with Windows line breaks', () => {
        const model = monaco.editor.createModel(invalid.replaceAll('; ', ';\r\n'), fqlLanguageId);

        expect(markers(model)).toEqual([expect.objectContaining({ code: 'FQL_SYNTAX', severity: monaco.MarkerSeverity.Error, startLineNumber: 3 })]);
    });

    it('checks a changed document once after the user stops typing', () => {
        vi.useFakeTimers();
        const model = monaco.editor.createModel(valid, fqlLanguageId);
        model.setValue(invalid);

        vi.advanceTimersByTime(299);
        expect(markers(model)).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(markers(model)).toHaveLength(1);
    });

    it('follows language changes and ignores other languages', () => {
        const model = monaco.editor.createModel(invalid, 'plaintext');
        expect(markers(model)).toEqual([]);

        monaco.editor.setModelLanguage(model, fqlLanguageId);
        expect(markers(model)).toHaveLength(1);

        monaco.editor.setModelLanguage(model, 'plaintext');
        expect(markers(model)).toEqual([]);
    });

    it('applies updated options to open documents', () => {
        const model = monaco.editor.createModel(invalid, fqlLanguageId);

        support.update({ diagnostics: false });
        expect(markers(model)).toEqual([]);
        support.update({});
        expect(markers(model)).toHaveLength(1);
    });

    it('removes markers and stops checking after disposal', () => {
        vi.useFakeTimers();
        const model = monaco.editor.createModel(invalid, fqlLanguageId);
        model.setValue(`${invalid} `);
        support.dispose();
        vi.runAllTimers();

        expect(markers(model)).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('suggests catalog fields and replaces only the started word', () => {
        const text = 'FQL 1;\nSOURCE orders AS o;\nFILTER o.amo';
        const model = monaco.editor.createModel(text, fqlLanguageId);
        const position = model.getPositionAt(text.length);
        const suggest = (options: object) =>
            createCompletionProvider(monaco, () => options).provideCompletionItems(
                model,
                position,
                { triggerKind: monaco.languages.CompletionTriggerKind.Invoke },
                new monaco.CancellationTokenSource().token,
            ) as monaco.languages.CompletionList;

        expect(suggest({ catalog }).suggestions).toEqual([
            {
                label: 'amount',
                insertText: 'amount',
                detail: 'Amount',
                kind: monaco.languages.CompletionItemKind.Field,
                range: { startLineNumber: 3, startColumn: 10, endLineNumber: 3, endColumn: 13 },
            },
            expect.objectContaining({ label: 'line\nbreak', insertText: '`line\\nbreak`' }),
        ]);
        expect(suggest({ catalog, completions: false }).suggestions).toEqual([]);
    });
});
