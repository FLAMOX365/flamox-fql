// #region Imports

import type { FqlDocument } from './FqlDocument.js';
import type { IClauseLocations } from './FqlParser.js';
import type { IFqlDiagnostic } from './IFqlDiagnostic.js';
import type { IFqlToken } from './IFqlToken.js';
import { DocumentSchema } from './schema.js';

// #endregion

type FilterNode = NonNullable<FqlDocument['filter']>;

export interface IValidationResult {
    readonly document: FqlDocument | null;
    readonly diagnostics: ReadonlyArray<IFqlDiagnostic>;
}

export class FqlValidator {
    // #region Methods

    public validate(input: unknown, locations?: IClauseLocations): IValidationResult {
        const filterLimit = this.checkFilterDepth(input, locations?.filter);
        if (filterLimit !== null) {
            return { document: null, diagnostics: [filterLimit] };
        }
        const parsed = DocumentSchema.safeParse(input);
        if (!parsed.success) {
            return {
                document: null,
                diagnostics: parsed.error.issues.map((issue) => this.diagnostic(issue.message, this.location(locations, issue.path[0], issue.path[1]))),
            };
        }
        const document = parsed.data;
        const diagnostics: IFqlDiagnostic[] = [];
        const aliases = new Set<string>();
        for (const [index, source] of document.sources.entries()) {
            if (aliases.has(source.alias)) {
                diagnostics.push(this.diagnostic('Dataset aliases must be unique.', locations?.sources[index]));
            }
            aliases.add(source.alias);
        }
        if (document.joins.length !== document.sources.length - 1) {
            diagnostics.push(this.diagnostic('Every additional dataset requires one connected JOIN.', locations?.joins[0]));
        }
        const visited = new Set([document.sources[0]?.alias]);
        for (const [index, join] of document.joins.entries()) {
            const location = locations?.joins[index];
            if (!aliases.has(join.left.source) || !aliases.has(join.right.source)) {
                diagnostics.push(this.diagnostic('JOIN references an undeclared dataset alias.', location));
            }
            if (join.right.source !== document.sources[index + 1]?.alias || !visited.has(join.left.source)) {
                diagnostics.push(this.diagnostic('JOIN must connect the next dataset to an earlier dataset.', location));
            }
            visited.add(join.right.source);
        }
        if (document.filter !== undefined) {
            this.validateFilter(document.filter, aliases, 0, locations?.filter, diagnostics);
        }
        for (const [index, dimension] of document.dimensions.entries()) {
            if (!aliases.has(dimension.field.source)) {
                diagnostics.push(this.diagnostic('DIMENSION references an undeclared dataset alias.', locations?.dimensions[index]));
            }
        }
        for (const [index, measure] of document.measures.entries()) {
            const location = locations?.measures[index];
            if (!aliases.has(measure.source)) {
                diagnostics.push(this.diagnostic('MEASURE references an undeclared dataset alias.', location));
            }
            if (measure.operation === 'COUNT' && measure.field !== undefined) {
                diagnostics.push(this.diagnostic('COUNT applies to a dataset, not a field.', location));
            }
            if (measure.operation !== 'COUNT' && measure.field === undefined) {
                diagnostics.push(this.diagnostic('This measure requires a field.', location));
            }
        }
        const outputs = [...document.dimensions.map((item) => item.id), ...document.measures.map((item) => item.id)];
        if (new Set(outputs).size !== outputs.length) {
            diagnostics.push(this.diagnostic('Output aliases must be unique.', locations?.dimensions[0] ?? locations?.measures[0]));
        }
        for (const [index, sort] of document.sort.entries()) {
            if (!outputs.includes(sort.column)) {
                diagnostics.push(this.diagnostic('SORT must reference an output alias.', locations?.sort[index]));
            }
        }
        if (document.limit !== undefined && document.sort.length === 0) {
            diagnostics.push(this.diagnostic('LIMIT requires a SORT.', locations?.limit));
        }
        if (document.limit !== undefined && document.visualization.series !== undefined) {
            diagnostics.push(this.diagnostic('LIMIT cannot be combined with SERIES.', locations?.limit));
        }
        const view = document.visualization;
        const dimensions = new Set(document.dimensions.map((item) => item.id));
        const measures = new Set(document.measures.map((item) => item.id));
        const values = [view.value, ...(view.additionalValues ?? [])];
        if (view.horizontal && view.kind !== 'BAR') {
            diagnostics.push(this.diagnostic('HORIZONTAL applies only to BAR.', locations?.visualization));
        }
        if (view.stacked && view.kind !== 'BAR' && view.kind !== 'AREA') {
            diagnostics.push(this.diagnostic('STACKED applies only to BAR and AREA.', locations?.visualization));
        }
        if (view.stacked && view.series === undefined && values.length === 1) {
            diagnostics.push(this.diagnostic('STACKED requires a SERIES or several values.', locations?.visualization));
        }
        if (view.additionalValues !== undefined) {
            if (!['BAR', 'LINE', 'AREA', 'RADAR'].includes(view.kind)) {
                diagnostics.push(this.diagnostic('Several values are supported only by BAR, LINE, AREA, and RADAR.', locations?.visualization));
            }
            if (view.series !== undefined) {
                diagnostics.push(this.diagnostic('Several values cannot be combined with SERIES.', locations?.visualization));
            }
            if (new Set(values).size !== values.length) {
                diagnostics.push(this.diagnostic('A chart can show each VALUE only once.', locations?.visualization));
            }
        }
        if (view.kind !== 'TABLE') {
            if (values.some((value) => value === undefined || !measures.has(value))) {
                diagnostics.push(this.diagnostic('A chart VALUE must reference a measure.', locations?.visualization));
            }
            if (view.kind !== 'KPI' && (view.category === undefined || !dimensions.has(view.category))) {
                diagnostics.push(this.diagnostic('A chart CATEGORY must reference a dimension.', locations?.visualization));
            }
            if (view.series !== undefined && !dimensions.has(view.series)) {
                diagnostics.push(this.diagnostic('A chart SERIES must reference a dimension.', locations?.visualization));
            }
            if (['PIE', 'DONUT', 'POLAR_AREA', 'RADIAL_BAR'].includes(view.kind) && (document.dimensions.length !== 1 || view.series !== undefined)) {
                diagnostics.push(this.diagnostic('Circular charts require exactly one dimension and no series.', locations?.visualization));
            }
            if (view.kind === 'HEATMAP' && (document.dimensions.length !== 2 || view.series === undefined || view.series === view.category)) {
                diagnostics.push(this.diagnostic('HEATMAP requires two distinct dimensions for CATEGORY and SERIES.', locations?.visualization));
            }
            if (view.kind === 'RADIAL_BAR' && document.measures.find((item) => item.id === view.value)?.operation !== 'COUNT') {
                diagnostics.push(this.diagnostic('RADIAL_BAR requires a COUNT measure.', locations?.visualization));
            }
        }
        return { document: diagnostics.length === 0 ? document : null, diagnostics };
    }

    private checkFilterDepth(input: unknown, location: IFqlToken | undefined): IFqlDiagnostic | null {
        if (input === null || typeof input !== 'object' || !('filter' in input)) {
            return null;
        }
        const pending: { node: unknown; depth: number }[] = [{ node: input.filter, depth: 0 }];
        while (pending.length > 0) {
            const current = pending.pop();
            if (current === undefined) {
                break;
            }
            if (current.depth > 3) {
                return this.diagnostic('FILTER groups may be nested at most three levels.', location);
            }
            if (
                current.node !== null &&
                typeof current.node === 'object' &&
                'kind' in current.node &&
                current.node.kind === 'GROUP' &&
                'children' in current.node &&
                Array.isArray(current.node.children)
            ) {
                if (current.node.children.length > 20) {
                    return this.diagnostic('FILTER groups may contain at most 20 children.', location);
                }
                for (const child of current.node.children) {
                    pending.push({ node: child, depth: current.depth + 1 });
                }
            }
        }
        return null;
    }

    private validateFilter(
        node: FilterNode,
        aliases: ReadonlySet<string>,
        depth: number,
        location: IFqlToken | undefined,
        diagnostics: IFqlDiagnostic[],
    ): void {
        if (depth > 3) {
            diagnostics.push(this.diagnostic('FILTER groups may be nested at most three levels.', location));
            return;
        }
        if (node.kind === 'GROUP') {
            for (const child of node.children) {
                this.validateFilter(child, aliases, depth + 1, location, diagnostics);
            }
            return;
        }
        if (!aliases.has(node.field.source)) {
            diagnostics.push(this.diagnostic('FILTER references an undeclared dataset alias.', location));
        }
        if (node.kind === 'PERIOD') {
            return;
        }
        const isNullCheck = node.operator === 'IS_NULL' || node.operator === 'IS_NOT_NULL';
        if (isNullCheck && node.value !== undefined) {
            diagnostics.push(this.diagnostic('A NULL comparison cannot have a value.', location));
        }
        if (!isNullCheck && node.value === undefined) {
            diagnostics.push(this.diagnostic('This comparison requires a value.', location));
        }
        if (node.operator === 'CONTAINS' && typeof node.value !== 'string') {
            diagnostics.push(this.diagnostic('CONTAINS requires a text value.', location));
        }
    }

    private location(locations: IClauseLocations | undefined, section: PropertyKey | undefined, index: PropertyKey | undefined): IFqlToken | undefined {
        if (section === 'filter' || section === 'limit' || section === 'visualization') {
            return locations?.[section];
        }
        if (section === 'sources' || section === 'joins' || section === 'dimensions' || section === 'measures' || section === 'sort') {
            return locations?.[section][typeof index === 'number' ? index : 0];
        }
        return undefined;
    }

    private diagnostic(message: string, location: IFqlToken | undefined): IFqlDiagnostic {
        return {
            code: 'FQL_SEMANTIC',
            message,
            start: location?.start ?? 0,
            end: location?.end ?? 0,
            line: location?.line ?? 1,
            column: location?.column ?? 1,
        };
    }

    // #endregion
}
