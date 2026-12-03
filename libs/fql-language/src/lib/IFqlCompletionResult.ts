// #region Imports

import type { IFqlCompletion } from './IFqlCompletion.js';

// #endregion

/**
 * Suggestions that replace the text between `from` and the requested offset.
 * Offsets are UTF-16 code-unit offsets.
 *
 * @public
 */
export interface IFqlCompletionResult {
    readonly from: number;
    readonly items: ReadonlyArray<IFqlCompletion>;
}
