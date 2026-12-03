/**
 * Describes one source token for diagnostics and future editor tooling.
 * Offsets are UTF-16 code-unit offsets and `end` is exclusive.
 *
 * @public
 */
export interface IFqlToken {
    readonly kind: 'KEYWORD' | 'IDENTIFIER' | 'STRING' | 'NUMBER' | 'SYMBOL' | 'EOF';
    readonly text: string;
    readonly value?: string | number;
    readonly start: number;
    readonly end: number;
    readonly line: number;
    readonly column: number;
}
