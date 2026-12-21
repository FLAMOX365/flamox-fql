import { CompletionContext } from '@codemirror/autocomplete';
import { language, syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { fqlKeywords } from '@flamox365/fql-language';
import { describe, expect, it } from 'vitest';
import { fqlCompletionSource } from './completions.js';
import { fqlDiagnostics } from './diagnostics.js';
import { fql } from './language.js';
import { parser } from './parser.js';
import { specializeKeyword } from './tokens.js';

describe('FQL CodeMirror language', () => {
    it('recognizes every keyword of the FQL core', () => {
        expect(fqlKeywords.every((keyword) => specializeKeyword(keyword, null) > 0)).toBe(true);
    });

    it('parses the full editor structure including comments, quoted names, and nested filters', () => {
        const source = `fql 1;
-- Query input
source \`order-items\` as s;
/* Active orders */
filter and(s.\`created-at\` >= "2026-01-01", s.active = true);
measure count(s) as total;
visualize table;`;
        const tree = parser.parse(source);
        const errors: string[] = [];
        tree.iterate({
            enter: (node) => {
                if (node.type.isError) {
                    errors.push(node.name);
                }
            },
        });

        expect(tree.length).toBe(source.length);
        expect(errors).toEqual([]);
        expect(tree.toString()).toContain('FilterGroup');
        expect(tree.toString()).toContain('QuotedIdentifier');
    });

    it('provides a CodeMirror language and authoritative diagnostics with source ranges', () => {
        const valid = 'FQL 1; SOURCE orders AS o; MEASURE COUNT(o) AS total; VISUALIZE TABLE;';
        const state = EditorState.create({ doc: valid, extensions: [fql({ diagnostics: false })] });
        const invalid = 'FQL 1; SOURCE orders AS o; MEASURE COUNT(o AS total; VISUALIZE TABLE;';

        expect(state.facet(language)?.name).toBe('fql');
        expect(syntaxTree(state).length).toBe(valid.length);
        expect(fqlDiagnostics(valid)).toEqual([]);
        expect(fqlDiagnostics(invalid)).toEqual(
            expect.arrayContaining([expect.objectContaining({ severity: 'error', source: 'FQL_SYNTAX', from: expect.any(Number) })]),
        );
    });

    it('keeps the incremental grammar aligned with complete, valid FQL documents', () => {
        const source = `FQL 1;
SOURCE customers AS s NAME "Customers";
SOURCE orders AS o;
JOIN LEFT s.id = o.customerId;
FILTER AND(s.createdAt >= "2026-01-01", OR(s.active = true, o.status IS NULL));
DIMENSION MONTH(s.createdAt) AS month NAME "Month";
MEASURE COUNT(s) AS total;
SORT month ASC;
VISUALIZE PIE CATEGORY month VALUE total;`;
        const errors: string[] = [];
        parser.parse(source).iterate({
            enter: (node) => {
                if (node.type.isError) {
                    errors.push(node.name);
                }
            },
        });

        expect(fqlDiagnostics(source)).toEqual([]);
        expect(errors).toEqual([]);
    });

    it.each([
        'DIMENSION QUARTER(o.createdAt) AS quarter; VISUALIZE BAR HORIZONTAL STACKED CATEGORY quarter VALUE total, revenue;',
        'DIMENSION WEEK(o.createdAt) AS week; SORT total DESC; LIMIT 10; VISUALIZE BAR CATEGORY week VALUE total;',
        'FILTER OR(o.createdAt IN THIS YEAR, o.createdAt IN PREVIOUS WEEK, o.createdAt IN LAST 30 DAYS, o.createdAt IN NEXT 1 QUARTER); VISUALIZE TABLE;',
        // Names spelled like the new keywords stay names.
        'DIMENSION o.last AS week; SORT week ASC; VISUALIZE BAR CATEGORY week VALUE total;',
    ])('keeps the incremental grammar aligned with the core: %s', (statements) => {
        const source = `FQL 1; SOURCE orders AS o; MEASURE COUNT(o) AS total; MEASURE SUM(o.amount) AS revenue; ${statements}`;
        const errors: string[] = [];
        parser.parse(source).iterate({
            enter: (node) => {
                if (node.type.isError) errors.push(node.name);
            },
        });

        expect(fqlDiagnostics(source)).toEqual([]);
        expect(errors).toEqual([]);
    });

    it.each(['DONUT', 'POLAR_AREA', 'RADIAL_BAR', 'RADAR', 'TREEMAP', 'SCATTER', 'HEATMAP'])(
        'recognizes the %s visualization in the incremental grammar',
        (kind) => {
            const source = `FQL 1; SOURCE orders AS o; DIMENSION o.status AS status; MEASURE COUNT(o) AS total; VISUALIZE ${kind} CATEGORY status VALUE total;`;
            const errors: string[] = [];
            parser.parse(source).iterate({
                enter: (node) => {
                    if (node.type.isError) errors.push(node.name);
                },
            });
            expect(errors).toEqual([]);
        },
    );

    it('suggests authorized datasets and fields without requiring reporting code', async () => {
        const catalog = {
            sources: [
                {
                    id: 'orders',
                    label: 'Orders',
                    fields: [{ id: 'amount', label: 'Amount' }, 'createdAt', 'line\nbreak'],
                },
            ],
        };
        const source = fqlCompletionSource(catalog);
        const datasetText = 'FQL 1;\nSOURCE ord';
        const datasetState = EditorState.create({ doc: datasetText, extensions: [fql({ diagnostics: false })] });
        const fieldText = 'FQL 1;\nSOURCE orders AS o;\nFILTER o.amo';
        const fieldState = EditorState.create({ doc: fieldText, extensions: [fql({ diagnostics: false })] });

        const dataset = await source(new CompletionContext(datasetState, datasetText.length, true));
        const field = await source(new CompletionContext(fieldState, fieldText.length, true));

        expect(dataset?.options).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'orders', detail: 'Orders' })]));
        expect(field?.options).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'amount', detail: 'Amount' })]));
        expect(field?.options).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'line\nbreak', apply: '`line\\nbreak`' })]));
    });

    it('does not offer completions inside strings or comments', async () => {
        const source = fqlCompletionSource();
        const text = 'FQL 1; SOURCE orders AS o NAME "comment';
        const state = EditorState.create({ doc: text, extensions: [fql({ diagnostics: false })] });

        const result = await source(new CompletionContext(state, text.length, true));

        expect(result).toBeNull();
    });

    it('does not collect source aliases from comments', async () => {
        const catalog = { sources: [{ id: 'orders', fields: ['amount'] }] };
        const source = fqlCompletionSource(catalog);
        const text = 'FQL 1;\n-- SOURCE orders AS fake;\nFILTER fake.amo';
        const state = EditorState.create({ doc: text, extensions: [fql({ diagnostics: false })] });

        const result = await source(new CompletionContext(state, text.length, true));

        expect(result).toBeNull();
    });
});
