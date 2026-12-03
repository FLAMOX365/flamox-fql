// #region Imports

import type { FqlDocument } from './FqlDocument.js';
import type { IFqlDiagnostic } from './IFqlDiagnostic.js';
import type { IFqlToken } from './IFqlToken.js';

// #endregion

/**
 * Returns a document only when every lexical, syntax, and intrinsic semantic check passes.
 * Tokens remain available for editor tooling when the text is invalid.
 *
 * @public
 */
export interface IFqlParseResult {
    readonly document: FqlDocument | null;
    readonly diagnostics: ReadonlyArray<IFqlDiagnostic>;
    readonly tokens: ReadonlyArray<IFqlToken>;
}
