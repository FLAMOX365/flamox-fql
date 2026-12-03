import type { Diagnostic } from '@codemirror/lint';
import { FqlLanguage } from '@flamox365/fql-language';

const language = new FqlLanguage();

/**
 * Maps authoritative FQL diagnostics to CodeMirror's UTF-16 ranges.
 *
 * @param source - Complete FQL source text.
 * @returns CodeMirror diagnostics, empty when the document is valid.
 * @public
 */
export function fqlDiagnostics(source: string): ReadonlyArray<Diagnostic> {
    return language.parse(source).diagnostics.map((diagnostic) => ({
        from: Math.min(diagnostic.start, source.length),
        to: Math.min(diagnostic.end, source.length),
        severity: 'error' as const,
        source: diagnostic.code,
        message: diagnostic.message,
    }));
}
