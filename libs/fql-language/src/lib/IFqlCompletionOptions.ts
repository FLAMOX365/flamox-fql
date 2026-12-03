// #region Imports

import type { FqlCatalog } from './FqlCatalog.js';

// #endregion

/**
 * Controls one completion request.
 *
 * @public
 */
export interface IFqlCompletionOptions {
    /** Sources and fields to suggest. */
    readonly catalog?: FqlCatalog;
    /** Whether the user asked for suggestions, so they also appear without a started word. */
    readonly explicit?: boolean;
}
