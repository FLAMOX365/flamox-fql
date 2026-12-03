// #region Imports

import type { z } from 'zod';
import { DocumentSchema } from './schema.js';

// #endregion

/**
 * Canonical, executable-query-neutral representation of an FQL query.
 * Dataset availability and field permissions remain the consuming application's responsibility.
 *
 * @public
 */
export type FqlDocument = z.output<typeof DocumentSchema>;

/**
 * Read-only input accepted by the canonical printer without weakening its document contract.
 *
 * @public
 */
export type FqlDocumentInput = DeepReadonly<FqlDocument>;

type DeepReadonly<T> =
    T extends ReadonlyArray<infer Item> ? ReadonlyArray<DeepReadonly<Item>> : T extends object ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> } : T;
