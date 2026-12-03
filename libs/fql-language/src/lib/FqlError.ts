// #region Imports

import type { IFqlDiagnostic } from './IFqlDiagnostic.js';

// #endregion

/**
 * Reports an invalid document supplied to the FQL printer.
 *
 * @public
 */
export class FqlError extends Error {
    // #region Fields

    public readonly diagnostics: ReadonlyArray<IFqlDiagnostic>;

    // #endregion

    // #region Ctor

    /**
     * Creates an error with stable, source-oriented diagnostics.
     *
     * @param diagnostics - Validation failures for the supplied document.
     * @public
     */
    public constructor(diagnostics: ReadonlyArray<IFqlDiagnostic>) {
        super(diagnostics[0]?.message ?? 'Invalid FQL document.');
        this.name = 'FqlError';
        this.diagnostics = diagnostics;
    }

    // #endregion
}
