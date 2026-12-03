import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releasePackageRoots, releaseRepository, releaseScope } from './releaseRepository.mjs';
import { verifyReleaseCandidate } from './verifyReleaseCandidate.mjs';

const originalDirectory = process.cwd();
const directories = [];
function fixture(manifestChange = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'fql-candidate-git-'));
    directories.push(directory);
    const repository = join(directory, 'repository');
    const artifact = join(directory, 'artifact');
    mkdirSync(repository);
    mkdirSync(artifact);
    const globalConfig = join(directory, 'empty.gitconfig');
    writeFileSync(globalConfig, '');
    const env = {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: globalConfig,
        GIT_AUTHOR_NAME: 'Release Fixture',
        GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
        GIT_COMMITTER_NAME: 'Release Fixture',
        GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    };
    const git = (...args) =>
        execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: repository, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '--initial-branch=main');
    // Keep LF fixture writes consistent across isolated Git and the verifier's native Git calls.
    git('config', 'core.autocrlf', 'false');
    const packages = releasePackageRoots.map((sourceRoot) => {
        const name = `${releaseScope}/${sourceRoot.slice('libs/'.length)}`;
        const bytes = Buffer.from(`fixture archive ${name}`);
        const filename = `${name.slice(1).replace('/', '-')}-0.1.24.tgz`;
        mkdirSync(join(repository, sourceRoot), { recursive: true });
        writeFileSync(join(repository, sourceRoot, 'package.json'), JSON.stringify({ name, version: '0.0.0', ...manifestChange }));
        writeFileSync(join(artifact, filename), bytes);
        return { name, sourceRoot, version: '0.1.24', filename, integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}` };
    });
    git('add', '.');
    git('commit', '-m', 'Initial source');
    const sourceCommit = git('rev-parse', 'HEAD');
    const candidate = {
        schemaVersion: 1,
        repositoryId: releaseRepository.id,
        repository: releaseRepository.fullName,
        sourceCommit,
        version: '0.1.24',
        tag: 'v0.1.24',
        packages,
    };
    writeFileSync(join(artifact, 'release-candidate.json'), JSON.stringify(candidate));
    process.chdir(repository);
    return { repository, artifact, sourceCommit, candidate, git };
}
afterEach(() => {
    process.chdir(originalDirectory);
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

// These integration fixtures perform real Git operations.
describe('verifyReleaseCandidate', { timeout: 30_000 }, () => {
    it('accepts tarballs that belong to the checked-out source revision', () => {
        // Arrange
        const value = fixture();
        // Act
        const candidate = verifyReleaseCandidate(value.artifact, { sourceCommit: value.sourceCommit });
        // Assert
        expect(candidate).toEqual(value.candidate);
    });
    it('rejects a release of another source revision', () => {
        const value = fixture();
        expect(() => verifyReleaseCandidate(value.artifact, { sourceCommit: 'f'.repeat(40) })).toThrow('different source revision');
    });
    it('rejects a checkout that moved beyond the released revision', () => {
        const value = fixture();
        value.git('commit', '--allow-empty', '-m', 'Newer source');
        expect(() => verifyReleaseCandidate(value.artifact, { sourceCommit: value.sourceCommit })).toThrow('not the released source');
    });
    it('rejects local changes next to the released revision', () => {
        const value = fixture();
        writeFileSync(join(value.repository, 'unexpected.txt'), 'local change');
        expect(() => verifyReleaseCandidate(value.artifact, { sourceCommit: value.sourceCommit })).toThrow('not clean');
    });
    it('rejects a package that its source marks as private', () => {
        const value = fixture({ private: true });
        expect(() => verifyReleaseCandidate(value.artifact, { sourceCommit: value.sourceCommit })).toThrow('does not match its source');
    });
    it('rejects extra files inside the release artifact', () => {
        const value = fixture();
        writeFileSync(join(value.artifact, 'extra.tgz'), 'unexpected');
        expect(() => verifyReleaseCandidate(value.artifact, { sourceCommit: value.sourceCommit })).toThrow('extra files');
    });
    it('detects modified tarball bytes before any publisher operation', () => {
        const value = fixture();
        writeFileSync(join(value.artifact, value.candidate.packages[0].filename), 'changed archive');
        expect(() => verifyReleaseCandidate(value.artifact, { sourceCommit: value.sourceCommit })).toThrow('tarball bytes differ');
    });
});
