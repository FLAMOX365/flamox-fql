// #region Imports

import type { FqlCatalog } from '@flamox365/fql-language';

// #endregion

/**
 * Selects the editor features of the FQL language support. Completion and diagnostics are on by default.
 *
 * @public
 */
export interface IMonacoFqlOptions {
    readonly catalog?: FqlCatalog;
    readonly diagnostics?: boolean;
    readonly completions?: boolean;
}
