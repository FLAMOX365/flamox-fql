// #region Imports

import type { FqlDocumentInput } from './FqlDocument.js';
import { FqlError } from './FqlError.js';
import { FqlLexer } from './FqlLexer.js';
import { FqlParser } from './FqlParser.js';
import { FqlPrinter } from './FqlPrinter.js';
import { FqlValidator } from './FqlValidator.js';
import type { IFqlParseResult } from './IFqlParseResult.js';

// #endregion

/**
 * Provides the pure FQL lexer, parser, intrinsic validator, and canonical printer.
 * Dataset metadata, permissions, and SQL compilation are intentionally outside this boundary.
 *
 * @public
 */
export class FqlLanguage {
    // #region Fields

    private readonly _validator = new FqlValidator();
    private readonly _printer = new FqlPrinter();

    // #endregion

    // #region Methods

    /**
     * Parses a complete query without executing it or consulting a dataset catalog.
     * Invalid text returns source-positioned diagnostics and no document.
     *
     * @param source - FQL source text, limited to 32 KiB.
     * @returns Parsed document and tokens, or diagnostics when invalid.
     * @public
     */
    public parse(source: string): IFqlParseResult {
        if (source.length > 32768) {
            return {
                document: null,
                tokens: [],
                diagnostics: [
                    {
                        code: 'FQL_LIMIT',
                        message: 'FQL source exceeds 32 KiB.',
                        start: 0,
                        end: 0,
                        line: 1,
                        column: 1,
                    },
                ],
            };
        }
        const scan = new FqlLexer(source).scan();
        if (scan.diagnostics.length > 0) {
            return { document: null, diagnostics: scan.diagnostics, tokens: scan.tokens };
        }
        const parsed = new FqlParser(scan.tokens).parse();
        if (parsed.document === null) {
            return { document: null, diagnostics: parsed.diagnostics, tokens: scan.tokens };
        }
        const validated = this._validator.validate(parsed.document, parsed.locations);
        return { document: validated.document, diagnostics: validated.diagnostics, tokens: scan.tokens };
    }

    /**
     * Prints a canonical FQL query from a structurally and intrinsically valid document.
     * Invalid documents fail explicitly instead of emitting misleading source text.
     *
     * @param document - Query document to serialize.
     * @returns Canonical FQL text.
     * @public
     */
    public format(document: FqlDocumentInput): string {
        const validated = this._validator.validate(document);
        if (validated.document === null) {
            throw new FqlError(validated.diagnostics);
        }
        const text = this._printer.print(validated.document);
        if (text.length > 32768) {
            throw new FqlError([
                {
                    code: 'FQL_LIMIT',
                    message: 'FQL source exceeds 32 KiB.',
                    start: 0,
                    end: 0,
                    line: 1,
                    column: 1,
                },
            ]);
        }
        return text;
    }

    // #endregion
}
