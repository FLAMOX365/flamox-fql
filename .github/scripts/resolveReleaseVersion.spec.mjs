import { describe, expect, it } from 'vitest';
import { resolveReleaseVersion } from './resolveReleaseVersion.mjs';

describe('resolveReleaseVersion', () => {
    it('starts at the declared first version when no version tag exists', () => {
        expect(resolveReleaseVersion('patch', ['unrelated', 'v1'])).toBe('0.1.0');
    });

    it.each([
        ['patch', '0.10.3'],
        ['minor', '0.11.0'],
        ['major', '1.0.0'],
    ])('increments the numerically latest version by %s', (specifier, expected) => {
        expect(resolveReleaseVersion(specifier, ['v0.9.9', 'v0.10.2', 'v0.2.0', 'v0.11.0-beta.1'])).toBe(expected);
    });

    it('keeps the version of an already tagged revision so a failed run can resume', () => {
        expect(resolveReleaseVersion('patch', ['v0.1.0', 'v0.1.1'], ['v0.1.1'])).toBe('0.1.1');
    });

    it('rejects an unsupported increment', () => {
        expect(() => resolveReleaseVersion('prerelease', [])).toThrow('Select patch, minor or major');
    });
});
