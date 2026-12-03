import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readReleaseCandidate } from './readReleaseCandidate.mjs';
import { releasePackageRoots, releaseRepository, releaseScope } from './releaseRepository.mjs';

const directories = [];
function fixture() {
    return {
        schemaVersion: 1,
        repositoryId: releaseRepository.id,
        repository: releaseRepository.fullName,
        sourceCommit: 'a'.repeat(40),
        version: '0.1.24',
        tag: 'v0.1.24',
        packages: releasePackageRoots.map((sourceRoot) => {
            const name = `${releaseScope}/${sourceRoot.slice('libs/'.length)}`;
            return {
                name,
                sourceRoot,
                version: '0.1.24',
                filename: `${name.slice(1).replace('/', '-')}-0.1.24.tgz`,
                integrity: `sha512-${Buffer.alloc(64, 1).toString('base64')}`,
            };
        }),
    };
}
function file(candidate) {
    const directory = mkdtempSync(join(tmpdir(), 'fql-release-metadata-'));
    directories.push(directory);
    const filename = join(directory, 'release-candidate.json');
    writeFileSync(filename, JSON.stringify(candidate));
    return filename;
}
afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('readReleaseCandidate', () => {
    it('accepts the complete package family with its tarball identities', () => {
        // Arrange
        const candidate = fixture();
        const filename = file(candidate);
        // Act
        const result = readReleaseCandidate(filename);
        // Assert
        expect(result).toEqual(candidate);
    });
    it.each([
        ['wrong repository ID', (value) => value.repositoryId++],
        ['foreign owner', (value) => (value.repository = 'former-owner/flamox-fql')],
        ['missing source identity', (value) => (value.sourceCommit = 'main')],
        ['incomplete family', (value) => value.packages.pop()],
        ['duplicate package', (value) => (value.packages[1] = value.packages[0])],
        ['path traversal', (value) => (value.packages[0].sourceRoot = '../source')],
        ['foreign package scope', (value) => (value.packages[0].name = '@someone/package')],
        ['divergent version', (value) => (value.packages[0].version = '0.1.25')],
        ['mismatching tag', (value) => (value.tag = 'v0.1.25')],
        ['shell version', (value) => (value.version = '$(secret)')],
        ['escaping tarball name', (value) => (value.packages[0].filename = '../package.tgz')],
        ['missing pack evidence', (value) => delete value.packages[0].integrity],
    ])('rejects %s', (_name, mutate) => {
        // Arrange
        const candidate = fixture();
        mutate(candidate);
        const filename = file(candidate);
        // Act / Assert
        expect(() => readReleaseCandidate(filename)).toThrow();
    });
});
