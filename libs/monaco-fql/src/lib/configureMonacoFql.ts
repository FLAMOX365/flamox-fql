// #region Imports

import type * as Monaco from 'monaco-editor';
import { createCompletionProvider } from './createCompletionProvider.js';
import { fqlLanguageConfiguration } from './fqlLanguageConfiguration.js';
import { fqlLanguageId } from './fqlLanguageId.js';
import { FqlMarkers } from './FqlMarkers.js';
import { fqlMonarchLanguage } from './fqlMonarchLanguage.js';
import type { IMonacoFql } from './IMonacoFql.js';
import type { IMonacoFqlOptions } from './IMonacoFqlOptions.js';

// #endregion

/**
 * Adds FQL to Monaco Editor. Call it once and dispose the result to remove every feature again.
 *
 * @param monaco - The Monaco instance of the application.
 * @param options - Optional catalog and feature switches.
 * @returns A handle to update or remove the language support.
 * @public
 */
export function configureMonacoFql(monaco: typeof Monaco, options: IMonacoFqlOptions = {}): IMonacoFql {
    let current = options;
    if (!monaco.languages.getLanguages().some((language) => language.id === fqlLanguageId)) {
        monaco.languages.register({ id: fqlLanguageId, aliases: ['FQL', 'Flamox Query Language'], extensions: ['.fql'] });
    }
    const markers = new FqlMarkers(monaco, () => current);
    const features = [
        monaco.languages.setLanguageConfiguration(fqlLanguageId, fqlLanguageConfiguration),
        monaco.languages.setMonarchTokensProvider(fqlLanguageId, fqlMonarchLanguage),
        monaco.languages.registerCompletionItemProvider(
            fqlLanguageId,
            createCompletionProvider(monaco, () => current),
        ),
        markers,
    ];
    return {
        update(next) {
            current = next;
            markers.refresh();
        },
        dispose() {
            features.splice(0).forEach((feature) => feature.dispose());
        },
    };
}
