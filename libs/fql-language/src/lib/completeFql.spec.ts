// #region Imports

import { describe, expect, it } from 'vitest';
import { completeFql } from './completeFql.js';
import type { FqlCatalog } from './FqlCatalog.js';

// #endregion

const catalog: FqlCatalog = {
    sources: [
        { id: 'orders', label: 'Orders', fields: [{ id: 'amount', label: 'Amount' }, 'createdAt', 'line\nbreak'] },
        { id: 'order items', fields: ['quantity'] },
    ],
};
function complete(source: string, explicit = true) {
    return completeFql(source, source.length, { catalog, explicit });
}
function labels(source: string) {
    return complete(source)?.items.map((item) => item.label);
}

describe('FQL completion', () => {
    it('suggests statements at the start of a statement', () => {
        expect(labels('FQL 1;\nSO')).toEqual(['SOURCE', 'JOIN', 'FILTER', 'DIMENSION', 'MEASURE', 'SORT', 'LIMIT', 'VISUALIZE']);
    });

    it('suggests sources with their labels and quotes special names', () => {
        expect(complete('FQL 1;\nSOURCE ord')).toEqual({
            from: 14,
            items: [
                { kind: 'SOURCE', label: 'orders', insertText: 'orders', detail: 'Orders' },
                { kind: 'SOURCE', label: 'order items', insertText: '`order items`' },
            ],
        });
    });

    it('suggests the fields of the referenced source and escapes control characters', () => {
        expect(complete('SOURCE orders AS o;\nFILTER o.')?.items).toEqual([
            { kind: 'FIELD', label: 'amount', insertText: 'amount', detail: 'Amount' },
            { kind: 'FIELD', label: 'createdAt', insertText: 'createdAt' },
            { kind: 'FIELD', label: 'line\nbreak', insertText: '`line\\nbreak`' },
        ]);
    });

    it('resolves quoted names including their escapes', () => {
        expect(labels('SOURCE `order\\u0020items` AS `o`;\r\nFILTER `o`.')).toEqual(['quantity']);
    });

    it('suggests declared aliases for a filter', () => {
        expect(labels('SOURCE orders AS o; SOURCE `order items` AS i; FILTER AND(')).toEqual(['o', 'i']);
    });

    it.each(['SOURCE orders AS o NAME "com', 'SOURCE `ord', '-- SOURCE ord', '/* SOURCE ord', 'SOURCE orders AS o NAME "a\\'])(
        'offers nothing inside literals and comments: %s',
        (source) => {
            expect(complete(source)).toBeNull();
        },
    );

    it('continues after closed literals and finished comments', () => {
        expect(labels('-- SOURCE orders AS fake;\nSO')).toContain('SOURCE');
        expect(labels('SOURCE orders AS o NAME "x" ')).toContain('NAME');
        expect(complete('-- SOURCE orders AS fake;\nFILTER fake.')).toBeNull();
    });

    it('stays quiet without a started word unless the user asks', () => {
        expect(complete('FQL 1; ', false)).toBeNull();
        expect(complete('FQL 1; S', false)?.items).toHaveLength(8);
    });
});
