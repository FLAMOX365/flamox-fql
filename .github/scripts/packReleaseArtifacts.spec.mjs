import { describe, expect, it } from 'vitest';
import { stampReleaseVersion } from './packReleaseArtifacts.mjs';

const names = new Set(['@flamox365/fql-language', '@flamox365/codemirror-lang-fql']);

describe('stampReleaseVersion', () => {
    it('replaces the placeholder version and internal workspace references', () => {
        const manifest = {
            name: '@flamox365/codemirror-lang-fql',
            version: '0.0.0',
            dependencies: { '@flamox365/fql-language': 'workspace:^', '@lezer/lr': '^1.4.12' },
            devDependencies: { '@lezer/generator': '^1.8.1' },
        };

        expect(stampReleaseVersion(manifest, '1.2.3', names)).toEqual({
            name: '@flamox365/codemirror-lang-fql',
            version: '1.2.3',
            dependencies: { '@flamox365/fql-language': '^1.2.3', '@lezer/lr': '^1.4.12' },
        });
        expect(manifest.version).toBe('0.0.0');
    });

    it('refuses a workspace reference that no registry could resolve', () => {
        const manifest = { version: '0.0.0', dependencies: { internal: 'workspace:^' } };

        expect(() => stampReleaseVersion(manifest, '1.2.3', names)).toThrow('unpublished workspace internal');
    });
});
