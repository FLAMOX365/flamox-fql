import { keywords } from './keywords.js';

/**
 * Prints one FQL identifier without changing its decoded value.
 *
 * @param value - Decoded identifier.
 * @returns The plain identifier, or a backtick-quoted and escaped one when required.
 * @public
 */
export function formatIdentifier(value: string): string {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/u.test(value) && !keywords.has(value.toUpperCase())) {
        return value;
    }
    const escaped = Array.from(value, (character) => {
        if (character === '`') {
            return '``';
        }
        if (character === '\\') {
            return '\\\\';
        }
        if (character === '\n') {
            return '\\n';
        }
        if (character === '\r') {
            return '\\r';
        }
        if (character === '\t') {
            return '\\t';
        }
        const code = character.charCodeAt(0);
        return code <= 31 || code === 127 || code === 0x2028 || code === 0x2029 ? `\\u${code.toString(16).padStart(4, '0')}` : character;
    }).join('');
    return `\`${escaped}\``;
}
