/**
 * One editor suggestion. `label` is the decoded name; `insertText` is quoted and escaped when required.
 *
 * @public
 */
export interface IFqlCompletion {
    readonly kind: 'SOURCE' | 'FIELD' | 'ALIAS' | 'KEYWORD';
    readonly label: string;
    readonly insertText: string;
    readonly detail?: string;
}
