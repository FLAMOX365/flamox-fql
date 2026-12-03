// #region Imports

import type { IFqlDiagnostic } from './IFqlDiagnostic.js';
import type { IFqlToken } from './IFqlToken.js';
import { keywords } from './keywords.js';

// #endregion

export interface IScanResult {
    readonly tokens: ReadonlyArray<IFqlToken>;
    readonly diagnostics: ReadonlyArray<IFqlDiagnostic>;
    /** Whether the text ends inside a comment, string or quoted identifier. */
    readonly open: boolean;
}

interface IPosition {
    readonly start: number;
    readonly line: number;
    readonly column: number;
}

export class FqlLexer {
    // #region Fields

    private readonly _source: string;
    private readonly _tokens: IFqlToken[] = [];
    private readonly _diagnostics: IFqlDiagnostic[] = [];
    private _offset = 0;
    private _line = 1;
    private _column = 1;
    private _open = false;

    // #endregion

    // #region Ctor

    public constructor(source: string) {
        this._source = source;
    }

    // #endregion

    // #region Methods

    public scan(): IScanResult {
        while (this._offset < this._source.length) {
            if (this._tokens.length >= 4096) {
                this.addDiagnostic('FQL_LIMIT', 'FQL contains too many tokens.', this.position());
                break;
            }
            const character = this.peek();
            if (/\s/u.test(character)) {
                this.advance();
            } else if (character === '-' && this.peek(1) === '-') {
                this.readLineComment();
            } else if (character === '/' && this.peek(1) === '*') {
                this.readBlockComment();
            } else if (character === '"') {
                this.readString();
            } else if (character === '`') {
                this.readQuotedIdentifier();
            } else if (this.isIdentifierStart(character)) {
                this.readIdentifier();
            } else if (this.isDigit(character) || (character === '-' && this.isDigit(this.peek(1)))) {
                this.readNumber();
            } else {
                this.readSymbol();
            }
        }
        this._tokens.push({
            kind: 'EOF',
            text: '',
            start: this._offset,
            end: this._offset,
            line: this._line,
            column: this._column,
        });
        return { tokens: this._tokens, diagnostics: this._diagnostics, open: this._open };
    }

    private readLineComment(): void {
        while (this._offset < this._source.length && this.peek() !== '\n' && this.peek() !== '\r' && this.peek() !== '\u2028' && this.peek() !== '\u2029') {
            this.advance();
        }
        this._open = this._offset >= this._source.length;
    }

    private readBlockComment(): void {
        const position = this.position();
        this.advance();
        this.advance();
        while (this._offset < this._source.length) {
            if (this.peek() === '*' && this.peek(1) === '/') {
                this.advance();
                this.advance();
                return;
            }
            this.advance();
        }
        this._open = true;
        this.addDiagnostic('FQL_LEX', 'Unterminated block comment.', position);
    }

    private readString(): void {
        const position = this.position();
        this.advance();
        let value = '';
        while (this._offset < this._source.length) {
            const character = this.advance();
            if (character === '"') {
                this.addToken('STRING', position, value);
                return;
            }
            if (character === '\n' || character === '\u2028' || character === '\u2029') {
                this.addDiagnostic('FQL_LEX', 'A string cannot contain an unescaped newline.', position);
                return;
            }
            if (character !== '\\') {
                value += character;
                continue;
            }
            const escaped = this.readEscape(position);
            if (escaped === null) {
                return;
            }
            value += escaped;
        }
        this._open = true;
        this.addDiagnostic('FQL_LEX', 'Unterminated string.', position);
    }

    private readQuotedIdentifier(): void {
        const position = this.position();
        this.advance();
        let value = '';
        while (this._offset < this._source.length) {
            const character = this.advance();
            if (character === '`') {
                if (this.peek() === '`') {
                    this.advance();
                    value += '`';
                    continue;
                }
                if (value.length === 0) {
                    this.addDiagnostic('FQL_LEX', 'An identifier cannot be empty.', position);
                    return;
                }
                this.addToken('IDENTIFIER', position, value);
                return;
            }
            if (character === '\n' || character === '\u2028' || character === '\u2029') {
                this.addDiagnostic('FQL_LEX', 'An identifier cannot contain a newline.', position);
                return;
            }
            if (character === '\\') {
                const escaped = this.readEscape(position);
                if (escaped === null) {
                    return;
                }
                value += escaped;
                continue;
            }
            value += character;
        }
        this._open = true;
        this.addDiagnostic('FQL_LEX', 'Unterminated quoted identifier.', position);
    }

    private readIdentifier(): void {
        const position = this.position();
        this.advance();
        while (this.isIdentifierPart(this.peek())) {
            this.advance();
        }
        const value = this._source.slice(position.start, this._offset);
        this.addToken(keywords.has(value.toUpperCase()) ? 'KEYWORD' : 'IDENTIFIER', position, value);
    }

    private readEscape(position: IPosition): string | null {
        const escaped = this.peek();
        if (escaped === '') {
            this._open = true;
            this.addDiagnostic('FQL_LEX', 'Unterminated escape sequence.', position);
            return null;
        }
        this.advance();
        if (escaped === 'u') {
            const hex = this._source.slice(this._offset, this._offset + 4);
            if (!/^[0-9a-fA-F]{4}$/u.test(hex)) {
                this.addDiagnostic('FQL_LEX', 'Invalid Unicode escape.', position);
                return null;
            }
            for (let index = 0; index < 4; index += 1) {
                this.advance();
            }
            return String.fromCharCode(Number.parseInt(hex, 16));
        }
        const escapes: Readonly<Record<string, string>> = {
            '"': '"',
            '`': '`',
            '\\': '\\',
            '/': '/',
            b: '\b',
            f: '\f',
            n: '\n',
            r: '\r',
            t: '\t',
        };
        if (Object.prototype.hasOwnProperty.call(escapes, escaped)) {
            return escapes[escaped];
        }
        this.addDiagnostic('FQL_LEX', 'Invalid escape sequence.', position);
        return null;
    }

    private readNumber(): void {
        const position = this.position();
        if (this.peek() === '-') {
            this.advance();
        }
        while (this.isDigit(this.peek())) {
            this.advance();
        }
        if (this.peek() === '.' && this.isDigit(this.peek(1))) {
            this.advance();
            while (this.isDigit(this.peek())) {
                this.advance();
            }
        }
        if (this.peek().toLowerCase() === 'e') {
            this.advance();
            if (this.peek() === '+' || this.peek() === '-') {
                this.advance();
            }
            if (!this.isDigit(this.peek())) {
                this.addDiagnostic('FQL_LEX', 'Invalid number exponent.', position);
                return;
            }
            while (this.isDigit(this.peek())) {
                this.advance();
            }
        }
        const value = Number(this._source.slice(position.start, this._offset));
        if (!Number.isFinite(value)) {
            this.addDiagnostic('FQL_LEX', 'Number must be finite.', position);
            return;
        }
        this.addToken('NUMBER', position, value);
    }

    private readSymbol(): void {
        const position = this.position();
        const pair = this.peek() + this.peek(1);
        if (pair === '!=' || pair === '<=' || pair === '>=') {
            this.advance();
            this.advance();
            this.addToken('SYMBOL', position);
        } else if ('().,;=<>'.includes(this.peek())) {
            this.advance();
            this.addToken('SYMBOL', position);
        } else {
            this.advance();
            this.addDiagnostic('FQL_LEX', 'Unexpected character.', position);
        }
    }

    private addToken(kind: IFqlToken['kind'], position: IPosition, value?: string | number): void {
        this._tokens.push({
            kind,
            text: this._source.slice(position.start, this._offset),
            ...(value === undefined ? {} : { value }),
            start: position.start,
            end: this._offset,
            line: position.line,
            column: position.column,
        });
    }

    private addDiagnostic(code: IFqlDiagnostic['code'], message: string, position: IPosition): void {
        this._diagnostics.push({
            code,
            message,
            start: position.start,
            end: this._offset,
            line: position.line,
            column: position.column,
        });
    }

    private position(): IPosition {
        return { start: this._offset, line: this._line, column: this._column };
    }

    private peek(distance = 0): string {
        return this._source[this._offset + distance] ?? '';
    }

    private advance(): string {
        const character = this.peek();
        this._offset += 1;
        if (character === '\r') {
            if (this.peek() === '\n') {
                this._offset += 1;
            }
            this._line += 1;
            this._column = 1;
            return '\n';
        }
        if (character === '\n' || character === '\u2028' || character === '\u2029') {
            this._line += 1;
            this._column = 1;
        } else {
            this._column += 1;
        }
        return character;
    }

    private isIdentifierStart(character: string): boolean {
        return /^[A-Za-z_]$/u.test(character);
    }

    private isIdentifierPart(character: string): boolean {
        return /^[A-Za-z0-9_]$/u.test(character);
    }

    private isDigit(character: string): boolean {
        return /^[0-9]$/u.test(character);
    }

    // #endregion
}
