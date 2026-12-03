// #region Imports

import { z } from 'zod';

// #endregion

const AliasSchema = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/u);
const ReferenceSchema = z.strictObject({
    source: AliasSchema,
    field: z.string().min(1).max(64),
});

type FilterNode =
    | {
          readonly kind: 'RULE';
          readonly field: z.output<typeof ReferenceSchema>;
          readonly operator: 'EQ' | 'NE' | 'GT' | 'GTE' | 'LT' | 'LTE' | 'CONTAINS' | 'IS_NULL' | 'IS_NOT_NULL';
          readonly value?: string | number | boolean;
      }
    | { readonly kind: 'GROUP'; readonly combinator: 'AND' | 'OR'; readonly children: ReadonlyArray<FilterNode> };

const FilterNodeSchema: z.ZodType<FilterNode> = z.lazy(() =>
    z.union([
        z.strictObject({
            kind: z.literal('RULE'),
            field: ReferenceSchema,
            operator: z.enum(['EQ', 'NE', 'GT', 'GTE', 'LT', 'LTE', 'CONTAINS', 'IS_NULL', 'IS_NOT_NULL']),
            value: z.union([z.string(), z.number().finite(), z.boolean()]).optional(),
        }),
        z.strictObject({
            kind: z.literal('GROUP'),
            combinator: z.enum(['AND', 'OR']),
            children: z.array(FilterNodeSchema).min(1).max(20),
        }),
    ]),
);

export const DocumentSchema = z.strictObject({
    kind: z.literal('QUERY'),
    version: z.literal(1),
    sources: z
        .array(
            z.strictObject({
                dataset: z.string().min(1).max(64),
                alias: AliasSchema,
                name: z.string().trim().min(1).max(80).optional(),
            }),
        )
        .min(1)
        .max(4),
    joins: z
        .array(
            z.strictObject({
                kind: z.enum(['INNER', 'LEFT']),
                left: ReferenceSchema,
                right: ReferenceSchema,
            }),
        )
        .max(3),
    filter: FilterNodeSchema.optional(),
    dimensions: z
        .array(
            z.strictObject({
                id: AliasSchema,
                field: ReferenceSchema,
                name: z.string().trim().min(1).max(80).optional(),
                bucket: z.enum(['DAY', 'MONTH', 'YEAR']).optional(),
            }),
        )
        .max(2),
    measures: z
        .array(
            z.strictObject({
                id: AliasSchema,
                source: AliasSchema,
                name: z.string().trim().min(1).max(80).optional(),
                field: z.string().min(1).max(64).optional(),
                operation: z.enum(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']),
            }),
        )
        .min(1)
        .max(4),
    sort: z.array(z.strictObject({ column: AliasSchema, direction: z.enum(['ASC', 'DESC']) })).max(3),
    visualization: z.strictObject({
        kind: z.enum(['TABLE', 'BAR', 'LINE', 'AREA', 'PIE', 'DONUT', 'POLAR_AREA', 'RADIAL_BAR', 'RADAR', 'TREEMAP', 'SCATTER', 'HEATMAP', 'KPI']),
        category: AliasSchema.optional(),
        value: AliasSchema.optional(),
        series: AliasSchema.optional(),
    }),
});
