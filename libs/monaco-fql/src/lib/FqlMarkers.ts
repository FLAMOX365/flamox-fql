// #region Imports

import { FqlLanguage } from '@flamox365/fql-language';
import type * as Monaco from 'monaco-editor';
import { fqlLanguageId } from './fqlLanguageId.js';
import type { IMonacoFqlOptions } from './IMonacoFqlOptions.js';

// #endregion

/** Keeps the error markers of every open FQL document current. */
export class FqlMarkers {
    // #region Fields

    private readonly _monaco: typeof Monaco;
    private readonly _options: () => IMonacoFqlOptions;
    private readonly _language = new FqlLanguage();
    private readonly _subscriptions: Monaco.IDisposable[] = [];
    private readonly _models = new Map<Monaco.editor.ITextModel, { timer?: ReturnType<typeof setTimeout>; readonly subscription: Monaco.IDisposable }>();

    // #endregion

    // #region Ctor

    public constructor(monaco: typeof Monaco, options: () => IMonacoFqlOptions) {
        this._monaco = monaco;
        this._options = options;
        this._subscriptions.push(
            monaco.editor.onDidCreateModel((model) => this.attach(model)),
            monaco.editor.onWillDisposeModel((model) => this.detach(model)),
            monaco.editor.onDidChangeModelLanguage(({ model }) => {
                this.detach(model);
                this.attach(model);
            }),
        );
        monaco.editor.getModels().forEach((model) => this.attach(model));
    }

    // #endregion

    // #region Methods

    public refresh(): void {
        for (const model of this._models.keys()) {
            this.validate(model);
        }
    }

    public dispose(): void {
        this._subscriptions.splice(0).forEach((subscription) => subscription.dispose());
        for (const model of [...this._models.keys()]) {
            this.detach(model);
        }
    }

    private attach(model: Monaco.editor.ITextModel): void {
        if (model.getLanguageId() !== fqlLanguageId || this._models.has(model)) {
            return;
        }
        const subscription = model.onDidChangeContent(() => {
            const entry = this._models.get(model);
            if (entry) {
                clearTimeout(entry.timer);
                entry.timer = setTimeout(() => this.validate(model), 300);
            }
        });
        this._models.set(model, { subscription });
        this.validate(model);
    }

    private detach(model: Monaco.editor.ITextModel): void {
        const entry = this._models.get(model);
        if (!entry) {
            return;
        }
        clearTimeout(entry.timer);
        entry.subscription.dispose();
        this._models.delete(model);
        this._monaco.editor.setModelMarkers(model, fqlLanguageId, []);
    }

    private validate(model: Monaco.editor.ITextModel): void {
        const diagnostics = this._options().diagnostics === false ? [] : this._language.parse(model.getValue()).diagnostics;
        this._monaco.editor.setModelMarkers(
            model,
            fqlLanguageId,
            diagnostics.map((diagnostic) => {
                const start = model.getPositionAt(diagnostic.start);
                const end = model.getPositionAt(diagnostic.end);
                return {
                    severity: this._monaco.MarkerSeverity.Error,
                    source: fqlLanguageId,
                    code: diagnostic.code,
                    message: diagnostic.message,
                    startLineNumber: start.lineNumber,
                    startColumn: start.column,
                    endLineNumber: end.lineNumber,
                    endColumn: end.column,
                };
            }),
        );
    }

    // #endregion
}
