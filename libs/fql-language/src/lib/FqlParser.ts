// #region Imports

import type { FqlDocument } from './FqlDocument.js';
import type { IFqlDiagnostic } from './IFqlDiagnostic.js';
import type { IFqlToken } from './IFqlToken.js';
import { timeUnits } from './schema.js';

// #endregion

type FilterNode = NonNullable<FqlDocument['filter']>;
type Reference = FqlDocument['dimensions'][number]['field'];
type Period = Extract<FilterNode, { kind: 'PERIOD' }>['period'];
type TimeUnit = Period['unit'];

export interface IClauseLocations {
    readonly sources: ReadonlyArray<IFqlToken>;
    readonly joins: ReadonlyArray<IFqlToken>;
    readonly dimensions: ReadonlyArray<IFqlToken>;
    readonly measures: ReadonlyArray<IFqlToken>;
    readonly sort: ReadonlyArray<IFqlToken>;
    readonly filter?: IFqlToken;
    readonly limit?: IFqlToken;
    readonly visualization?: IFqlToken;
}

export interface IParsedFql {
    readonly document: FqlDocument | null;
    readonly diagnostics: ReadonlyArray<IFqlDiagnostic>;
    readonly locations: IClauseLocations;
}

class ParseFault extends Error {
    // #region Fields

    public readonly diagnostic: IFqlDiagnostic;

    // #endregion

    // #region Ctor

    public constructor(diagnostic: IFqlDiagnostic) {
        super(diagnostic.message);
        this.diagnostic = diagnostic;
    }

    // #endregion
}

export class FqlParser {
    // #region Fields

    private readonly _tokens: ReadonlyArray<IFqlToken>;
    private readonly _diagnostics: IFqlDiagnostic[] = [];
    private readonly _sources: FqlDocument['sources'][number][] = [];
    private readonly _joins: FqlDocument['joins'][number][] = [];
    private readonly _dimensions: FqlDocument['dimensions'][number][] = [];
    private readonly _measures: FqlDocument['measures'][number][] = [];
    private readonly _sort: FqlDocument['sort'][number][] = [];
    private readonly _sourceLocations: IFqlToken[] = [];
    private readonly _joinLocations: IFqlToken[] = [];
    private readonly _dimensionLocations: IFqlToken[] = [];
    private readonly _measureLocations: IFqlToken[] = [];
    private readonly _sortLocations: IFqlToken[] = [];
    private _filter: FilterNode | undefined;
    private _limit: number | undefined;
    private _visualization: FqlDocument['visualization'] | undefined;
    private _filterLocation: IFqlToken | undefined;
    private _limitLocation: IFqlToken | undefined;
    private _visualizationLocation: IFqlToken | undefined;
    private _index = 0;

    // #endregion

    // #region Ctor

    public constructor(tokens: ReadonlyArray<IFqlToken>) {
        this._tokens = tokens;
    }

    // #endregion

    // #region Methods

    public parse(): IParsedFql {
        try {
            this.expectKeyword('FQL');
            const version = this.expectKind('NUMBER', 'Expected the FQL version.');
            if (version.text !== '1') {
                this.fail('FQL_VERSION', 'Only FQL version 1 is supported.', version);
            }
            this.expectSymbol(';');
        } catch (error: unknown) {
            this.record(error);
            return this.result(null);
        }
        while (!this.isAtEnd()) {
            try {
                this.readClause();
            } catch (error: unknown) {
                this.record(error);
                this.synchronize();
            }
        }
        if (this._visualization === undefined) {
            this._diagnostics.push(this.diagnostic('FQL_SEMANTIC', 'VISUALIZE is required.', this.current()));
        }
        if (this._diagnostics.length > 0 || this._visualization === undefined) {
            return this.result(null);
        }
        return this.result({
            kind: 'QUERY',
            version: 1,
            sources: this._sources,
            joins: this._joins,
            ...(this._filter === undefined ? {} : { filter: this._filter }),
            dimensions: this._dimensions,
            measures: this._measures,
            sort: this._sort,
            ...(this._limit === undefined ? {} : { limit: this._limit }),
            visualization: this._visualization,
        });
    }

    private readClause(): void {
        const start = this.current();
        if (this.matchKeyword('SOURCE')) {
            this._sources.push(this.readSource());
            this._sourceLocations.push(start);
        } else if (this.matchKeyword('JOIN')) {
            this._joins.push(this.readJoin());
            this._joinLocations.push(start);
        } else if (this.matchKeyword('FILTER')) {
            if (this._filter !== undefined) {
                this.fail('FQL_SEMANTIC', 'FILTER can appear only once.', start);
            }
            this._filter = this.readFilter();
            this._filterLocation = start;
        } else if (this.matchKeyword('DIMENSION')) {
            this._dimensions.push(this.readDimension());
            this._dimensionLocations.push(start);
        } else if (this.matchKeyword('MEASURE')) {
            this._measures.push(this.readMeasure());
            this._measureLocations.push(start);
        } else if (this.matchKeyword('SORT')) {
            this._sort.push(this.readSort());
            this._sortLocations.push(start);
        } else if (this.matchKeyword('LIMIT')) {
            if (this._limit !== undefined) {
                this.fail('FQL_SEMANTIC', 'LIMIT can appear only once.', start);
            }
            this._limit = this.readLimit();
            this._limitLocation = start;
        } else if (this.matchKeyword('VISUALIZE')) {
            if (this._visualization !== undefined) {
                this.fail('FQL_SEMANTIC', 'VISUALIZE can appear only once.', start);
            }
            this._visualization = this.readVisualization();
            this._visualizationLocation = start;
        } else {
            this.fail('FQL_SYNTAX', 'Expected a SOURCE, JOIN, FILTER, DIMENSION, MEASURE, SORT, LIMIT, or VISUALIZE clause.', start);
        }
    }

    private readSource(): FqlDocument['sources'][number] {
        this.expectKeyword('SOURCE');
        const dataset = this.readIdentifier();
        this.expectKeyword('AS');
        const alias = this.readIdentifier();
        const name = this.readOptionalName();
        this.expectSymbol(';');
        return { dataset, alias, ...(name === undefined ? {} : { name }) };
    }

    private readJoin(): FqlDocument['joins'][number] {
        this.expectKeyword('JOIN');
        const kind = this.readChoice(['INNER', 'LEFT'] as const, 'Expected INNER or LEFT.');
        const left = this.readReference();
        this.expectSymbol('=');
        const right = this.readReference();
        this.expectSymbol(';');
        return { kind, left, right };
    }

    private readFilter(): FilterNode {
        this.expectKeyword('FILTER');
        const node = this.readFilterNode(0);
        this.expectSymbol(';');
        return node;
    }

    private readFilterNode(depth: number): FilterNode {
        if (depth > 3) {
            this.fail('FQL_LIMIT', 'FILTER groups may be nested at most three levels.', this.current());
        }
        if ((this.matchKeyword('AND') || this.matchKeyword('OR')) && this.current(1).text === '(') {
            const combinator = this.readChoice(['AND', 'OR'] as const, 'Expected AND or OR.');
            this.expectSymbol('(');
            const children: FilterNode[] = [];
            if (!this.matchSymbol(')')) {
                do {
                    children.push(this.readFilterNode(depth + 1));
                } while (this.takeSymbol(','));
            }
            this.expectSymbol(')');
            return { kind: 'GROUP', combinator, children };
        }
        const field = this.readReference();
        let operator: Extract<FilterNode, { kind: 'RULE' }>['operator'];
        const symbol = this.current().text;
        if (symbol === '=' || symbol === '!=' || symbol === '>' || symbol === '>=' || symbol === '<' || symbol === '<=') {
            this.advance();
            const operators = { '=': 'EQ', '!=': 'NE', '>': 'GT', '>=': 'GTE', '<': 'LT', '<=': 'LTE' } as const;
            operator = operators[symbol as keyof typeof operators];
        } else if (this.takeKeyword('CONTAINS')) {
            operator = 'CONTAINS';
        } else if (this.takeKeyword('IS')) {
            operator = this.takeKeyword('NOT') ? 'IS_NOT_NULL' : 'IS_NULL';
            this.expectKeyword('NULL');
            return { kind: 'RULE', field, operator };
        } else if (this.takeKeyword('IN')) {
            return { kind: 'PERIOD', field, period: this.readPeriod() };
        } else {
            this.fail('FQL_SYNTAX', 'Expected a comparison operator.', this.current());
        }
        return { kind: 'RULE', field, operator, value: this.readValue() };
    }

    private readPeriod(): Period {
        const position = this.readChoice(['THIS', 'PREVIOUS', 'LAST', 'NEXT'] as const, 'Expected THIS, PREVIOUS, LAST, or NEXT.');
        if (position === 'THIS' || position === 'PREVIOUS') {
            return { position, unit: this.readChoice(timeUnits, 'Expected DAY, WEEK, MONTH, QUARTER, or YEAR.') };
        }
        const count = this.readCount(1000, `${position} requires a whole number between 1 and 1000.`);
        const unit = this.readChoice(
            ['DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR', 'DAYS', 'WEEKS', 'MONTHS', 'QUARTERS', 'YEARS'] as const,
            'Expected DAYS, WEEKS, MONTHS, QUARTERS, or YEARS.',
        );
        return { position, count, unit: unit.replace(/S$/u, '') as TimeUnit };
    }

    private readDimension(): FqlDocument['dimensions'][number] {
        this.expectKeyword('DIMENSION');
        let bucket: TimeUnit | undefined;
        let field: Reference;
        if (timeUnits.some((unit) => this.matchKeyword(unit)) && this.current(1).text === '(') {
            bucket = this.readChoice(timeUnits, 'Expected a time bucket.');
            this.expectSymbol('(');
            field = this.readReference();
            this.expectSymbol(')');
        } else {
            field = this.readReference();
        }
        this.expectKeyword('AS');
        const id = this.readIdentifier();
        const name = this.readOptionalName();
        this.expectSymbol(';');
        return { id, field, ...(bucket === undefined ? {} : { bucket }), ...(name === undefined ? {} : { name }) };
    }

    private readMeasure(): FqlDocument['measures'][number] {
        this.expectKeyword('MEASURE');
        const operation = this.readChoice(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'] as const, 'Expected a measure operation.');
        this.expectSymbol('(');
        const source = this.readIdentifier();
        let field: string | undefined;
        if (operation !== 'COUNT') {
            this.expectSymbol('.');
            field = this.readIdentifier();
        }
        this.expectSymbol(')');
        this.expectKeyword('AS');
        const id = this.readIdentifier();
        const name = this.readOptionalName();
        this.expectSymbol(';');
        return {
            operation,
            source,
            id,
            ...(field === undefined ? {} : { field }),
            ...(name === undefined ? {} : { name }),
        };
    }

    private readSort(): FqlDocument['sort'][number] {
        this.expectKeyword('SORT');
        const column = this.readIdentifier();
        const direction = this.readChoice(['ASC', 'DESC'] as const, 'Expected ASC or DESC.');
        this.expectSymbol(';');
        return { column, direction };
    }

    private readLimit(): number {
        this.expectKeyword('LIMIT');
        const limit = this.readCount(500, 'LIMIT requires a whole number between 1 and 500.');
        this.expectSymbol(';');
        return limit;
    }

    private readVisualization(): FqlDocument['visualization'] {
        this.expectKeyword('VISUALIZE');
        const kind = this.readChoice(
            ['TABLE', 'BAR', 'LINE', 'AREA', 'PIE', 'DONUT', 'POLAR_AREA', 'RADIAL_BAR', 'RADAR', 'TREEMAP', 'SCATTER', 'HEATMAP', 'KPI'] as const,
            'Expected a visualization kind.',
        );
        let horizontal = false;
        let stacked = false;
        while (this.matchKeyword('HORIZONTAL') || this.matchKeyword('STACKED')) {
            const token = this.current();
            const modifier = this.readChoice(['HORIZONTAL', 'STACKED'] as const, 'Expected HORIZONTAL or STACKED.');
            if (modifier === 'HORIZONTAL' ? horizontal : stacked) {
                this.fail('FQL_SYNTAX', `${modifier} can appear only once.`, token);
            }
            horizontal ||= modifier === 'HORIZONTAL';
            stacked ||= modifier === 'STACKED';
        }
        let category: string | undefined;
        let value: string | undefined;
        const additionalValues: string[] = [];
        let series: string | undefined;
        while (this.matchKeyword('CATEGORY') || this.matchKeyword('VALUE') || this.matchKeyword('SERIES')) {
            if (this.takeKeyword('CATEGORY')) {
                if (category !== undefined) {
                    this.fail('FQL_SYNTAX', 'CATEGORY can appear only once.', this.current());
                }
                category = this.readIdentifier();
            } else if (this.takeKeyword('VALUE')) {
                if (value !== undefined) {
                    this.fail('FQL_SYNTAX', 'VALUE can appear only once.', this.current());
                }
                value = this.readIdentifier();
                while (this.takeSymbol(',')) {
                    additionalValues.push(this.readIdentifier());
                }
            } else {
                this.expectKeyword('SERIES');
                if (series !== undefined) {
                    this.fail('FQL_SYNTAX', 'SERIES can appear only once.', this.current());
                }
                series = this.readIdentifier();
            }
        }
        this.expectSymbol(';');
        return {
            kind,
            ...(horizontal ? { horizontal } : {}),
            ...(stacked ? { stacked } : {}),
            ...(category === undefined ? {} : { category }),
            ...(value === undefined ? {} : { value }),
            ...(additionalValues.length === 0 ? {} : { additionalValues }),
            ...(series === undefined ? {} : { series }),
        };
    }

    private readReference(): Reference {
        const source = this.readIdentifier();
        this.expectSymbol('.');
        return { source, field: this.readIdentifier() };
    }

    private readValue(): string | number | boolean {
        const token = this.current();
        if (token.kind === 'STRING' && typeof token.value === 'string') {
            this.advance();
            return token.value;
        }
        if (token.kind === 'NUMBER' && typeof token.value === 'number') {
            this.advance();
            return token.value;
        }
        if (this.takeKeyword('TRUE')) {
            return true;
        }
        if (this.takeKeyword('FALSE')) {
            return false;
        }
        this.fail('FQL_SYNTAX', 'Expected a string, number, TRUE, or FALSE.', token);
    }

    private readCount(maximum: number, message: string): number {
        const token = this.current();
        const count = token.kind === 'NUMBER' && /^\d+$/u.test(token.text) ? Number(token.text) : 0;
        if (count < 1 || count > maximum) {
            this.fail('FQL_SYNTAX', message, token);
        }
        this.advance();
        return count;
    }

    private readOptionalName(): string | undefined {
        if (!this.takeKeyword('NAME')) {
            return undefined;
        }
        const token = this.expectKind('STRING', 'Expected a quoted display name.');
        if (typeof token.value !== 'string') {
            this.fail('FQL_SYNTAX', 'Expected a quoted display name.', token);
        }
        return token.value;
    }

    private readIdentifier(): string {
        const token = this.current();
        if (token.kind !== 'IDENTIFIER' && token.kind !== 'KEYWORD') {
            this.fail('FQL_SYNTAX', 'Expected an identifier.', token);
        }
        this.advance();
        if (typeof token.value !== 'string') {
            this.fail('FQL_SYNTAX', 'Expected an identifier.', token);
        }
        return token.value;
    }

    private readChoice<const T extends ReadonlyArray<string>>(choices: T, message: string): T[number] {
        const token = this.current();
        if (token.kind === 'KEYWORD' && choices.includes(token.text.toUpperCase())) {
            this.advance();
            return token.text.toUpperCase() as T[number];
        }
        this.fail('FQL_SYNTAX', message, token);
    }

    private expectKeyword(value: string): IFqlToken {
        const token = this.current();
        if (this.matchKeyword(value)) {
            this.advance();
            return token;
        }
        this.fail('FQL_SYNTAX', `Expected ${value}.`, token);
    }

    private expectSymbol(value: string): IFqlToken {
        const token = this.current();
        if (this.matchSymbol(value)) {
            this.advance();
            return token;
        }
        this.fail('FQL_SYNTAX', `Expected '${value}'.`, token);
    }

    private expectKind(kind: IFqlToken['kind'], message: string): IFqlToken {
        const token = this.current();
        if (token.kind === kind) {
            this.advance();
            return token;
        }
        this.fail('FQL_SYNTAX', message, token);
    }

    private takeKeyword(value: string): boolean {
        if (!this.matchKeyword(value)) {
            return false;
        }
        this.advance();
        return true;
    }

    private takeSymbol(value: string): boolean {
        if (!this.matchSymbol(value)) {
            return false;
        }
        this.advance();
        return true;
    }

    private matchKeyword(value: string): boolean {
        const token = this.current();
        return token.kind === 'KEYWORD' && token.text.toUpperCase() === value;
    }

    private matchSymbol(value: string): boolean {
        const token = this.current();
        return token.kind === 'SYMBOL' && token.text === value;
    }

    private current(distance = 0): IFqlToken {
        return this._tokens[Math.min(this._index + distance, this._tokens.length - 1)] as IFqlToken;
    }

    private advance(): void {
        if (!this.isAtEnd()) {
            this._index += 1;
        }
    }

    private isAtEnd(): boolean {
        return this.current().kind === 'EOF';
    }

    private synchronize(): void {
        while (!this.isAtEnd() && !this.matchSymbol(';')) {
            this.advance();
        }
        this.takeSymbol(';');
    }

    private record(error: unknown): void {
        if (error instanceof ParseFault) {
            this._diagnostics.push(error.diagnostic);
            return;
        }
        throw error;
    }

    private diagnostic(code: IFqlDiagnostic['code'], message: string, token: IFqlToken): IFqlDiagnostic {
        return { code, message, start: token.start, end: token.end, line: token.line, column: token.column };
    }

    private fail(code: IFqlDiagnostic['code'], message: string, token: IFqlToken): never {
        throw new ParseFault(this.diagnostic(code, message, token));
    }

    private result(document: FqlDocument | null): IParsedFql {
        return {
            document,
            diagnostics: this._diagnostics,
            locations: {
                sources: this._sourceLocations,
                joins: this._joinLocations,
                dimensions: this._dimensionLocations,
                measures: this._measureLocations,
                sort: this._sortLocations,
                ...(this._filterLocation === undefined ? {} : { filter: this._filterLocation }),
                ...(this._limitLocation === undefined ? {} : { limit: this._limitLocation }),
                ...(this._visualizationLocation === undefined ? {} : { visualization: this._visualizationLocation }),
            },
        };
    }

    // #endregion
}
