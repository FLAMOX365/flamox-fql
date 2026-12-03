import { ExternalTokenizer } from '@lezer/lr';
import * as terms from './parser.terms.js';

const keywordTerms: Readonly<Record<string, number>> = {
    FQL: terms.KwFql,
    SOURCE: terms.KwSource,
    AS: terms.KwAs,
    NAME: terms.KwName,
    JOIN: terms.KwJoin,
    INNER: terms.KwInner,
    LEFT: terms.KwLeft,
    FILTER: terms.KwFilter,
    DIMENSION: terms.KwDimension,
    DAY: terms.KwDay,
    MONTH: terms.KwMonth,
    YEAR: terms.KwYear,
    MEASURE: terms.KwMeasure,
    COUNT: terms.KwCount,
    SUM: terms.KwSum,
    AVG: terms.KwAvg,
    MIN: terms.KwMin,
    MAX: terms.KwMax,
    SORT: terms.KwSort,
    ASC: terms.KwAsc,
    DESC: terms.KwDesc,
    VISUALIZE: terms.KwVisualize,
    TABLE: terms.KwTable,
    BAR: terms.KwBar,
    LINE: terms.KwLine,
    AREA: terms.KwArea,
    PIE: terms.KwPie,
    DONUT: terms.KwDonut,
    POLAR_AREA: terms.KwPolarArea,
    RADIAL_BAR: terms.KwRadialBar,
    RADAR: terms.KwRadar,
    TREEMAP: terms.KwTreemap,
    SCATTER: terms.KwScatter,
    HEATMAP: terms.KwHeatmap,
    KPI: terms.KwKpi,
    CATEGORY: terms.KwCategory,
    VALUE: terms.KwValue,
    SERIES: terms.KwSeries,
    AND: terms.KwAnd,
    OR: terms.KwOr,
    CONTAINS: terms.KwContains,
    IS: terms.KwIs,
    NOT: terms.KwNot,
    NULL: terms.KwNull,
    TRUE: terms.KwTrue,
    FALSE: terms.KwFalse,
};

/** Resolves FQL's case-insensitive keywords without reserving identifier spellings. */
export const specializeKeyword: (value: string, stack: unknown) => number = (value) => keywordTerms[value.toUpperCase()] ?? -1;

/** Keeps string and quoted-identifier tokenization incremental in CodeMirror. */
export const scanLiterals = new ExternalTokenizer((input) => {
    const next = (): number => input.next;
    if (next() === 34 || next() === 96) {
        const quote = next();
        input.advance();
        while (next() >= 0 && !isLineBreak(next())) {
            if (next() === 92) {
                input.advance();
                if (next() >= 0 && !isLineBreak(next())) {
                    input.advance();
                }
                continue;
            }
            if (next() === quote) {
                input.advance();
                if (quote === 96 && next() === 96) {
                    input.advance();
                    continue;
                }
                break;
            }
            input.advance();
        }
        input.acceptToken(quote === 34 ? terms.String : terms.QuotedIdentifier);
        return;
    }

    if (next() === 47 && input.peek(1) === 42) {
        input.advance(2);
        while (next() >= 0) {
            if (next() === 42 && input.peek(1) === 47) {
                input.advance(2);
                break;
            }
            input.advance();
        }
        input.acceptToken(terms.BlockComment);
    }
});

function isLineBreak(character: number): boolean {
    return character === 10 || character === 13 || character === 0x2028 || character === 0x2029;
}
