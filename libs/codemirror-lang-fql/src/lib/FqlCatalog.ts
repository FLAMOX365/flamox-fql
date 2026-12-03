/**
 * Optional, already-authorized metadata used only for editor suggestions.
 *
 * @public
 */
export interface FqlCatalog {
    readonly sources: ReadonlyArray<{
        readonly id: string;
        readonly label?: string;
        readonly fields: ReadonlyArray<string | { readonly id: string; readonly label?: string }>;
    }>;
}

/**
 * Selects the editor features of the FQL language support. Completion and diagnostics are on by default.
 *
 * @public
 */
export interface FqlOptions {
    readonly catalog?: FqlCatalog;
    readonly diagnostics?: boolean;
    readonly completions?: boolean;
}
