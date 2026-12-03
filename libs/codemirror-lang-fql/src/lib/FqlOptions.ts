import type { FqlCatalog } from '@flamox365/fql-language';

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
