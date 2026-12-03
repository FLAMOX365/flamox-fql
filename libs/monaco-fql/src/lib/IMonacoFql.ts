// #region Imports

import type { IDisposable } from 'monaco-editor';
import type { IMonacoFqlOptions } from './IMonacoFqlOptions.js';

// #endregion

/**
 * Controls the active FQL language support.
 *
 * @public
 */
export interface IMonacoFql extends IDisposable {
    /** Replaces the options and checks every open FQL document again. */
    update(options: IMonacoFqlOptions): void;
}
