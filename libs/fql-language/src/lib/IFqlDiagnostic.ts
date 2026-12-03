/**
 * Locates a lexical, syntactic, or semantic error in FQL source text.
 * Offsets are UTF-16 code-unit offsets and `end` is exclusive.
 *
 * @public
 */
export interface IFqlDiagnostic {
    readonly code: 'FQL_LIMIT' | 'FQL_LEX' | 'FQL_SYNTAX' | 'FQL_VERSION' | 'FQL_SEMANTIC';
    readonly message: string;
    readonly start: number;
    readonly end: number;
    readonly line: number;
    readonly column: number;
}
