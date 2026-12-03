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
