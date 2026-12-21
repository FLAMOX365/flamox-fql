// #region Imports

import { describe, expect, it } from 'vitest';
import { FqlDocument } from './FqlDocument.js';
import { FqlError } from './FqlError.js';
import { FqlLanguage } from './FqlLanguage.js';

// #endregion

const language = new FqlLanguage();

const query: FqlDocument = {
    kind: 'QUERY',
    version: 1,
    sources: [
        { dataset: 'customers', alias: 's', name: 'Customers' },
        { dataset: 'orders', alias: 'o', name: 'Orders' },
    ],
    joins: [
        {
            kind: 'LEFT',
            left: { source: 's', field: 'id' },
            right: { source: 'o', field: 'customerId' },
        },
    ],
    filter: {
        kind: 'GROUP',
        combinator: 'AND',
        children: [
            {
                kind: 'RULE',
                field: { source: 's', field: 'createdAt' },
                operator: 'GTE',
                value: '2026-01-01',
            },
            {
                kind: 'GROUP',
                combinator: 'OR',
                children: [
                    { kind: 'RULE', field: { source: 's', field: 'active' }, operator: 'EQ', value: true },
                    { kind: 'RULE', field: { source: 'o', field: 'status' }, operator: 'IS_NULL' },
                ],
            },
        ],
    },
    dimensions: [{ id: 'created_month', field: { source: 's', field: 'createdAt' }, bucket: 'MONTH', name: 'Month' }],
    measures: [{ id: 'count', source: 's', operation: 'COUNT', name: 'Count' }],
    sort: [{ column: 'created_month', direction: 'ASC' }],
    visualization: { kind: 'PIE', category: 'created_month', value: 'count' },
};

describe('FQL language', () => {
    it('round-trips a complete report query without losing nested groups or display names', () => {
        // arrange
        const source = language.format(query);

        // act
        const result = language.parse(source);

        // assert
        expect(result.diagnostics).toEqual([]);
        expect(result.document).toEqual(query);
        expect(language.format(result.document as FqlDocument)).toBe(source);
    });

    it.each(['TABLE', 'BAR', 'LINE', 'AREA', 'PIE', 'DONUT', 'POLAR_AREA', 'RADIAL_BAR', 'RADAR', 'TREEMAP', 'SCATTER', 'KPI'] as const)(
        'preserves the %s visualization mode',
        (kind) => {
            // arrange
            const document: FqlDocument = {
                ...query,
                visualization: {
                    kind,
                    ...(kind === 'TABLE' || kind === 'KPI' ? {} : { category: 'created_month' }),
                    ...(kind === 'TABLE' ? {} : { value: 'count' }),
                },
            };

            // act
            const result = language.parse(language.format(document));

            // assert
            expect(result.diagnostics).toEqual([]);
            expect(result.document?.visualization).toEqual(document.visualization);
        },
    );

    it('round-trips a heatmap with two explicit dimensions', () => {
        const document: FqlDocument = {
            ...query,
            dimensions: [...query.dimensions, { id: 'status', field: { source: 'o', field: 'status' } }],
            visualization: { kind: 'HEATMAP', category: 'created_month', series: 'status', value: 'count' },
        };
        expect(language.parse(language.format(document)).document).toEqual(document);
    });

    it('parses all field-based aggregations without converting them into counts', () => {
        // arrange
        const source = `FQL 1;
SOURCE invoices AS i;
MEASURE SUM(i.amount) AS sum;
MEASURE AVG(i.amount) AS average;
MEASURE MIN(i.amount) AS minimum;
MEASURE MAX(i.amount) AS maximum;
VISUALIZE TABLE;`;

        // act
        const result = language.parse(source);

        // assert
        expect(result.diagnostics).toEqual([]);
        expect(result.document?.measures.map((measure) => measure.operation)).toEqual(['SUM', 'AVG', 'MIN', 'MAX']);
    });

    it('accepts quoted identifiers, comments, negative numbers, and case-insensitive keywords', () => {
        // arrange
        const source = `fql 1;
-- Dataset keys need not be plain identifiers.
source \`order-items\` as s name "A \\n B";
/* The grammar never treats this as SQL. */
filter and(s.\`order\` >= -1.2e3, s.active = false);
measure count(s) as total;
visualize table;
`;

        // act
        const result = language.parse(source);

        // assert
        expect(result.diagnostics).toEqual([]);
        expect(result.document?.sources[0]).toEqual({ dataset: 'order-items', alias: 's', name: 'A \n B' });
        expect(result.document?.filter).toEqual({
            kind: 'GROUP',
            combinator: 'AND',
            children: [
                { kind: 'RULE', field: { source: 's', field: 'order' }, operator: 'GTE', value: -1200 },
                { kind: 'RULE', field: { source: 's', field: 'active' }, operator: 'EQ', value: false },
            ],
        });
        expect(language.parse(language.format(result.document as FqlDocument)).document).toEqual(result.document);
    });

    it('preserves negative zero in numeric filter values', () => {
        // arrange
        const source = 'FQL 1; SOURCE invoices AS i; FILTER i.amount = -0; MEASURE COUNT(i) AS total; VISUALIZE TABLE;';

        // act
        const parsed = language.parse(source);
        const printed = language.format(parsed.document as FqlDocument);
        const reparsed = language.parse(printed);

        // assert
        expect(printed).toContain('i.amount = -0');
        expect(reparsed.document).toEqual(parsed.document);
    });

    it('preserves escaped control characters and backticks in catalog identifiers', () => {
        // arrange
        const document: FqlDocument = {
            kind: 'QUERY',
            version: 1,
            sources: [{ dataset: 'order\nitems`\u2028\\x', alias: 's', name: 'Order\u2029items' }],
            joins: [],
            filter: {
                kind: 'RULE',
                field: { source: 's', field: 'field\t\u2029name' },
                operator: 'EQ',
                value: 'open\u2028now',
            },
            dimensions: [],
            measures: [{ id: 'total', source: 's', operation: 'COUNT' }],
            sort: [],
            visualization: { kind: 'TABLE' },
        };

        // act
        const result = language.parse(language.format(document));

        // assert
        expect(result.diagnostics).toEqual([]);
        expect(result.document).toEqual(document);
    });

    it('distinguishes keyword-shaped dataset aliases from filter groups and time buckets', () => {
        // arrange
        const filterSource = 'FQL 1; SOURCE orders AS and; FILTER and.createdAt >= "2026-01-01"; MEASURE COUNT(and) AS total; VISUALIZE TABLE;';
        const dimensionSource = 'FQL 1; SOURCE orders AS month; DIMENSION month.createdAt AS created; MEASURE COUNT(month) AS total; VISUALIZE TABLE;';

        // act
        const filterResult = language.parse(filterSource);
        const dimensionResult = language.parse(dimensionSource);

        // assert
        expect(filterResult.diagnostics).toEqual([]);
        expect(dimensionResult.diagnostics).toEqual([]);
        expect(filterResult.document?.filter).toMatchObject({ kind: 'RULE', field: { source: 'and' } });
        expect(dimensionResult.document?.dimensions[0]).toMatchObject({ field: { source: 'month' }, id: 'created' });
        expect(language.parse(language.format(filterResult.document as FqlDocument)).document).toEqual(filterResult.document);
        expect(language.parse(language.format(dimensionResult.document as FqlDocument)).document).toEqual(dimensionResult.document);
    });

    it('rejects arbitrary SQL instead of treating it as an executable escape hatch', () => {
        // arrange
        const source = 'FQL 1; SELECT * FROM users; MEASURE COUNT(s) AS total; VISUALIZE TABLE;';

        // act
        const result = language.parse(source);

        // assert
        expect(result.document).toBeNull();
        expect(result.diagnostics.some((diagnostic) => diagnostic.code === 'FQL_LEX' || diagnostic.code === 'FQL_SYNTAX')).toBe(true);
    });

    it('returns source-positioned diagnostics while retaining tokens for incomplete editor text', () => {
        // arrange
        const source = 'FQL 1;\nSOURCE orders AS o;\nMEASURE COUNT(o AS total;\nVISUALIZE TABLE;';

        // act
        const result = language.parse(source);

        // assert
        expect(result.document).toBeNull();
        expect(result.diagnostics[0]).toMatchObject({ code: 'FQL_SYNTAX', line: 3 });
        expect(result.tokens.at(-1)?.kind).toBe('EOF');
    });

    it('rejects unsupported versions and unterminated literals with distinct diagnostics', () => {
        // arrange
        const unsupported = 'FQL 2; SOURCE orders AS o; MEASURE COUNT(o) AS total; VISUALIZE TABLE;';
        const ambiguous = 'FQL 1.0; SOURCE orders AS o; MEASURE COUNT(o) AS total; VISUALIZE TABLE;';
        const unterminated = 'FQL 1; SOURCE orders AS o NAME "broken';

        // act
        const versionResult = language.parse(unsupported);
        const ambiguousResult = language.parse(ambiguous);
        const literalResult = language.parse(unterminated);

        // assert
        expect(versionResult.diagnostics[0]?.code).toBe('FQL_VERSION');
        expect(ambiguousResult.diagnostics[0]?.code).toBe('FQL_VERSION');
        expect(literalResult.diagnostics[0]?.code).toBe('FQL_LEX');
        expect(versionResult.document).toBeNull();
        expect(literalResult.document).toBeNull();
    });

    it('rejects undeclared aliases, duplicate output IDs, and incompatible chart references', () => {
        // arrange
        const source = `FQL 1;
SOURCE orders AS o;
DIMENSION x.createdAt AS total;
MEASURE COUNT(o) AS total;
SORT missing ASC;
VISUALIZE PIE CATEGORY missing VALUE total;`;

        // act
        const result = language.parse(source);

        // assert
        expect(result.document).toBeNull();
        expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(
            expect.arrayContaining([
                'DIMENSION references an undeclared dataset alias.',
                'Output aliases must be unique.',
                'SORT must reference an output alias.',
                'A chart CATEGORY must reference a dimension.',
            ]),
        );
    });

    it('rejects a disconnected second dataset before backend execution', () => {
        // arrange
        const source = `FQL 1;
SOURCE orders AS o;
SOURCE customers AS c;
MEASURE COUNT(o) AS total;
VISUALIZE TABLE;`;

        // act
        const result = language.parse(source);

        // assert
        expect(result.document).toBeNull();
        expect(result.diagnostics[0]?.message).toBe('Every additional dataset requires one connected JOIN.');
    });

    it('rejects a non-text CONTAINS value before backend execution', () => {
        // arrange
        const source = 'FQL 1; SOURCE orders AS o; FILTER o.name CONTAINS 7; MEASURE COUNT(o) AS total; VISUALIZE TABLE;';

        // act
        const result = language.parse(source);

        // assert
        expect(result.document).toBeNull();
        expect(result.diagnostics[0]?.message).toBe('CONTAINS requires a text value.');
    });

    it('rejects documents beyond the source limit without scanning unbounded text', () => {
        // arrange
        const source = ' '.repeat(32769);

        // act
        const result = language.parse(source);

        // assert
        expect(result.document).toBeNull();
        expect(result.diagnostics[0]?.code).toBe('FQL_LIMIT');
        expect(result.tokens).toEqual([]);
    });

    it('refuses to print an invalid query document', () => {
        // arrange
        const invalid: FqlDocument = { ...query, sources: [] };

        // act
        const format = (): string => language.format(invalid);

        // assert
        expect(format).toThrow(FqlError);
    });

    it('rejects an over-nested filter before recursive schema validation', () => {
        // arrange
        let filter: NonNullable<FqlDocument['filter']> = {
            kind: 'RULE',
            field: { source: 's', field: 'active' },
            operator: 'EQ',
            value: true,
        };
        for (let index = 0; index < 1000; index += 1) {
            filter = { kind: 'GROUP', combinator: 'AND', children: [filter] };
        }

        // act
        const format = (): string => language.format({ ...query, filter });

        // assert
        expect(format).toThrow(FqlError);
    });

    describe('relative periods', () => {
        it.each([
            ['IN THIS YEAR', { position: 'THIS', unit: 'YEAR' }, 'IN THIS YEAR'],
            ['in previous quarter', { position: 'PREVIOUS', unit: 'QUARTER' }, 'IN PREVIOUS QUARTER'],
            ['IN LAST 30 DAYS', { position: 'LAST', count: 30, unit: 'DAY' }, 'IN LAST 30 DAYS'],
            ['IN NEXT 1 WEEKS', { position: 'NEXT', count: 1, unit: 'WEEK' }, 'IN NEXT 1 WEEK'],
        ])('reads and prints %s', (text, period, canonical) => {
            // act
            const { document, diagnostics } = language.parse(count(`FILTER o.createdAt ${text};`));

            // assert
            expect(diagnostics).toEqual([]);
            expect(document?.filter).toEqual({ kind: 'PERIOD', field: { source: 'o', field: 'createdAt' }, period });
            expect(language.format(document as FqlDocument)).toContain(`FILTER o.createdAt ${canonical};`);
            expect(language.parse(language.format(document as FqlDocument)).document).toEqual(document);
        });

        it.each(['IN LAST DAYS', 'IN LAST 0 DAYS', 'IN LAST 1.5 DAYS', 'IN LAST 1001 DAYS', 'IN THIS 3 YEARS', 'IN THIS YEARS', 'IN "2026"'])(
            'rejects the incomplete or unbounded period %s',
            (text) => {
                // act
                const { document, diagnostics } = language.parse(count(`FILTER o.createdAt ${text};`));

                // assert
                expect(document).toBeNull();
                expect(diagnostics[0]?.code).toBe('FQL_SYNTAX');
            },
        );

        it('rejects a period of an undeclared source inside a group', () => {
            // act
            const { document, diagnostics } = language.parse(count('FILTER AND(x.createdAt IN THIS YEAR);'));

            // assert
            expect(document).toBeNull();
            expect(diagnostics[0]?.message).toBe('FILTER references an undeclared dataset alias.');
        });
    });

    it.each(['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR'] as const)('round-trips the time bucket %s', (bucket) => {
        // act
        const { document } = language.parse(count(`DIMENSION ${bucket}(o.createdAt) AS created;`));

        // assert
        expect(document?.dimensions[0]?.bucket).toBe(bucket);
        expect(language.parse(language.format(document as FqlDocument)).document).toEqual(document);
    });

    it('keeps names spelled like the keywords of later releases valid', () => {
        // arrange
        const source = `FQL 1; SOURCE orders AS last; FILTER last.this = "in"; DIMENSION last.week AS quarter;
MEASURE COUNT(last) AS limit; SORT limit DESC; VISUALIZE BAR CATEGORY quarter VALUE limit;`;

        // act
        const { document, diagnostics } = language.parse(source);

        // assert
        expect(diagnostics).toEqual([]);
        expect(document?.dimensions[0]).toEqual({ id: 'quarter', field: { source: 'last', field: 'week' } });
        expect(language.parse(language.format(document as FqlDocument)).document).toEqual(document);
    });

    describe('chart options', () => {
        const measures = 'DIMENSION o.status AS status; DIMENSION o.region AS region; MEASURE SUM(o.amount) AS revenue;';

        it('reads several values and modifiers in any order and prints them canonically', () => {
            // act
            const { document, diagnostics } = language.parse(
                count(`${measures} VISUALIZE BAR STACKED HORIZONTAL VALUE total, revenue CATEGORY status;`, false),
            );

            // assert
            expect(diagnostics).toEqual([]);
            expect(document?.visualization).toEqual({
                kind: 'BAR',
                horizontal: true,
                stacked: true,
                category: 'status',
                value: 'total',
                additionalValues: ['revenue'],
            });
            expect(language.format(document as FqlDocument)).toContain('VISUALIZE BAR HORIZONTAL STACKED CATEGORY status VALUE total, revenue;');
            expect(language.parse(language.format(document as FqlDocument)).document).toEqual(document);
        });

        it.each([
            ['LINE HORIZONTAL CATEGORY status VALUE total', 'HORIZONTAL applies only to BAR.'],
            ['TABLE STACKED', 'STACKED applies only to BAR and AREA.'],
            ['LINE STACKED CATEGORY status VALUE total SERIES region', 'STACKED applies only to BAR and AREA.'],
            ['BAR STACKED CATEGORY status VALUE total', 'STACKED requires a SERIES or several values.'],
            ['TREEMAP CATEGORY status VALUE total, revenue', 'Several values are supported only by BAR, LINE, AREA, and RADAR.'],
            ['BAR CATEGORY status VALUE total, revenue SERIES region', 'Several values cannot be combined with SERIES.'],
            ['BAR CATEGORY status VALUE total, total', 'A chart can show each VALUE only once.'],
            ['BAR CATEGORY status VALUE total, region', 'A chart VALUE must reference a measure.'],
        ])('rejects %s', (visualization, message) => {
            // act
            const { document, diagnostics } = language.parse(count(`${measures} VISUALIZE ${visualization};`, false));

            // assert
            expect(document).toBeNull();
            expect(diagnostics.map((diagnostic) => diagnostic.message)).toContain(message);
        });

        it('rejects a repeated modifier', () => {
            expect(language.parse(count(`${measures} VISUALIZE BAR STACKED STACKED CATEGORY status VALUE total;`, false)).diagnostics[0]?.message).toBe(
                'STACKED can appear only once.',
            );
        });
    });

    describe('limit', () => {
        it('round-trips a limit behind the sorting', () => {
            // act
            const { document, diagnostics } = language.parse(count('LIMIT 10; SORT total DESC;'));

            // assert
            expect(diagnostics).toEqual([]);
            expect(document?.limit).toBe(10);
            expect(language.format(document as FqlDocument)).toContain('SORT total DESC;\nLIMIT 10;\nVISUALIZE TABLE;');
        });

        it.each([
            ['LIMIT 10;', 'LIMIT requires a SORT.'],
            ['SORT total DESC; LIMIT 0;', 'LIMIT requires a whole number between 1 and 500.'],
            ['SORT total DESC; LIMIT 501;', 'LIMIT requires a whole number between 1 and 500.'],
            ['SORT total DESC; LIMIT 5; LIMIT 6;', 'LIMIT can appear only once.'],
        ])('rejects %s', (statements, message) => {
            // act
            const { document, diagnostics } = language.parse(count(statements));

            // assert
            expect(document).toBeNull();
            expect(diagnostics[0]?.message).toBe(message);
        });

        it('rejects a limit that would cut off parts of a series', () => {
            // act
            const { document, diagnostics } = language.parse(
                count(
                    'DIMENSION o.status AS status; DIMENSION o.region AS region; SORT total DESC; LIMIT 10; VISUALIZE BAR CATEGORY status VALUE total SERIES region;',
                    false,
                ),
            );

            // assert
            expect(document).toBeNull();
            expect(diagnostics[0]?.message).toBe('LIMIT cannot be combined with SERIES.');
        });
    });
});

/** Builds a query that counts orders, as a table unless the statements bring their own visualization. */
function count(statements: string, table = true): string {
    return `FQL 1; SOURCE orders AS o; MEASURE COUNT(o) AS total; ${statements}${table ? ' VISUALIZE TABLE;' : ''}`;
}
