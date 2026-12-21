// #region Imports

import type { FqlDocument } from './FqlDocument.js';
import { formatIdentifier } from './formatIdentifier.js';

// #endregion

type FilterNode = NonNullable<FqlDocument['filter']>;
type Reference = FqlDocument['dimensions'][number]['field'];

export class FqlPrinter {
    // #region Methods

    public print(document: FqlDocument): string {
        const lines: string[] = ['FQL 1;'];
        for (const source of document.sources) {
            lines.push(`SOURCE ${formatIdentifier(source.dataset)} AS ${formatIdentifier(source.alias)}${this.name(source.name)};`);
        }
        for (const join of document.joins) {
            lines.push(`JOIN ${join.kind} ${this.reference(join.left)} = ${this.reference(join.right)};`);
        }
        if (document.filter !== undefined) {
            lines.push(`FILTER ${this.filter(document.filter, 0)};`);
        }
        for (const dimension of document.dimensions) {
            const expression = dimension.bucket === undefined ? this.reference(dimension.field) : `${dimension.bucket}(${this.reference(dimension.field)})`;
            lines.push(`DIMENSION ${expression} AS ${formatIdentifier(dimension.id)}${this.name(dimension.name)};`);
        }
        for (const measure of document.measures) {
            const expression =
                measure.operation === 'COUNT' ? formatIdentifier(measure.source) : this.reference({ source: measure.source, field: measure.field as string });
            lines.push(`MEASURE ${measure.operation}(${expression}) AS ${formatIdentifier(measure.id)}${this.name(measure.name)};`);
        }
        for (const sort of document.sort) {
            lines.push(`SORT ${formatIdentifier(sort.column)} ${sort.direction};`);
        }
        if (document.limit !== undefined) {
            lines.push(`LIMIT ${document.limit};`);
        }
        const view = document.visualization;
        let visualization = `VISUALIZE ${view.kind}${view.horizontal ? ' HORIZONTAL' : ''}${view.stacked ? ' STACKED' : ''}`;
        if (view.category !== undefined) {
            visualization += ` CATEGORY ${formatIdentifier(view.category)}`;
        }
        if (view.value !== undefined) {
            visualization += ` VALUE ${[view.value, ...(view.additionalValues ?? [])].map((value) => formatIdentifier(value)).join(', ')}`;
        }
        if (view.series !== undefined) {
            visualization += ` SERIES ${formatIdentifier(view.series)}`;
        }
        lines.push(`${visualization};`);
        return `${lines.join('\n')}\n`;
    }

    private filter(node: FilterNode, depth: number): string {
        if (node.kind === 'GROUP') {
            const indentation = '    '.repeat(depth + 1);
            const closing = '    '.repeat(depth);
            const children = node.children.map((child) => `${indentation}${this.filter(child, depth + 1)}`);
            return `${node.combinator}(\n${children.join(',\n')}\n${closing})`;
        }
        const field = this.reference(node.field);
        if (node.kind === 'PERIOD') {
            const { period } = node;
            return 'count' in period
                ? `${field} IN ${period.position} ${period.count} ${period.unit}${period.count === 1 ? '' : 'S'}`
                : `${field} IN ${period.position} ${period.unit}`;
        }
        if (node.operator === 'IS_NULL') {
            return `${field} IS NULL`;
        }
        if (node.operator === 'IS_NOT_NULL') {
            return `${field} IS NOT NULL`;
        }
        const operators = {
            EQ: '=',
            NE: '!=',
            GT: '>',
            GTE: '>=',
            LT: '<',
            LTE: '<=',
            CONTAINS: 'CONTAINS',
        } as const;
        const value =
            typeof node.value === 'string'
                ? this.string(node.value)
                : typeof node.value === 'boolean'
                  ? node.value
                      ? 'TRUE'
                      : 'FALSE'
                  : Object.is(node.value, -0)
                    ? '-0'
                    : String(node.value);
        return `${field} ${operators[node.operator]} ${value}`;
    }

    private reference(reference: Reference): string {
        return `${formatIdentifier(reference.source)}.${formatIdentifier(reference.field)}`;
    }

    private name(value: string | undefined): string {
        return value === undefined ? '' : ` NAME ${this.string(value)}`;
    }

    private string(value: string): string {
        return JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
    }

    // #endregion
}
