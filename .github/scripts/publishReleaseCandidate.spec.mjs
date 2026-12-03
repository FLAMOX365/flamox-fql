import { afterEach, describe, expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { publishReleaseCandidate } from './publishReleaseCandidate.mjs';
import { releaseRepository } from './releaseRepository.mjs';

const sourceCommit = 'a'.repeat(40);
const context = { repository: releaseRepository.fullName, repositoryId: releaseRepository.id, defaultBranch: 'main', ref: 'refs/heads/main', sourceCommit };
function controlled({ tagged = undefined, main = sourceCommit, existing = undefined } = {}) {
    const candidate = {
        sourceCommit,
        version: '0.1.24',
        tag: 'v0.1.24',
        packages: [{ name: '@flamox365/fql-language', version: '0.1.24', filename: 'language.tgz', integrity: 'sha512-verified' }],
    };
    let tag = tagged;
    const git = vi.fn((args) => {
        if (args[0] === 'remote') return `https://github.com/${releaseRepository.fullName}.git`;
        if (args[0] === 'ls-remote') return [`${main}\trefs/heads/main`, ...(tag ? [`${tag}\trefs/tags/v0.1.24`] : [])].join('\n');
        throw new Error('Unexpected Git boundary.');
    });
    const request = vi.fn(async (method, endpoint, body) => {
        if (endpoint === `repositories/${releaseRepository.id}`)
            return { ...releaseRepository, full_name: releaseRepository.fullName, default_branch: 'main', fork: false, private: false, visibility: 'public' };
        if (method === 'GET' && endpoint.includes('/releases?')) return existing ? [existing] : [];
        if (method === 'POST' && endpoint.endsWith('/git/refs')) {
            tag = body.sha;
            return body;
        }
        if (method === 'POST') return { ...body, draft: false, prerelease: false };
        throw new Error('Unexpected REST boundary.');
    });
    return {
        context,
        request,
        git,
        verify: vi.fn().mockReturnValue(candidate),
        registry: vi.fn().mockResolvedValue(undefined),
        publish: vi.fn(),
        candidate,
    };
}
function writes(boundary) {
    return boundary.request.mock.calls.filter(([method]) => method === 'POST');
}

describe('publishReleaseCandidate', () => {
    it('preflights a fresh main without performing any durable write', async () => {
        // Arrange
        const boundary = controlled();
        // Act
        const result = await publishReleaseCandidate('preflight', '/artifact', boundary);
        // Assert
        expect(result).toEqual({ status: 'ready', needsTag: true });
        expect(writes(boundary)).toEqual([]);
        expect(boundary.publish).not.toHaveBeenCalled();
    });
    it('tags exactly the verified source revision', async () => {
        // Arrange
        const boundary = controlled();
        // Act
        const result = await publishReleaseCandidate('tag', '/artifact', boundary);
        // Assert
        expect(result.status).toBe('tagged');
        expect(writes(boundary)).toEqual([['POST', `repos/${releaseRepository.fullName}/git/refs`, { ref: 'refs/tags/v0.1.24', sha: sourceCommit }]]);
    });
    it('resumes an already tagged revision even after main moved on', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit, main: 'd'.repeat(40) });
        // Act
        const result = await publishReleaseCandidate('tag', '/artifact', boundary);
        // Assert
        expect(result.status).toBe('tagged');
        expect(writes(boundary)).toEqual([]);
    });
    it('rejects a newer main before any durable write', async () => {
        // Arrange
        const boundary = controlled({ main: 'd'.repeat(40) });
        // Act / Assert
        await expect(publishReleaseCandidate('tag', '/artifact', boundary)).rejects.toThrow('Main changed');
        expect(writes(boundary)).toEqual([]);
    });
    it('rejects a version tag that belongs to another revision', async () => {
        // Arrange
        const boundary = controlled({ tagged: 'd'.repeat(40) });
        // Act / Assert
        await expect(publishReleaseCandidate('packages', '/artifact', boundary)).rejects.toThrow('different source revision');
        expect(boundary.publish).not.toHaveBeenCalled();
    });
    it('requires the durable tag before attempting registry writes', async () => {
        // Arrange
        const boundary = controlled();
        // Act / Assert
        await expect(publishReleaseCandidate('packages', '/artifact', boundary)).rejects.toThrow('durable release tag');
        expect(boundary.registry).not.toHaveBeenCalled();
        expect(boundary.publish).not.toHaveBeenCalled();
    });
    it('publishes each absent verified tarball exactly once', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        // Act
        const result = await publishReleaseCandidate('packages', '/artifact', boundary);
        // Assert
        expect(result).toEqual({ status: 'packages-published', uploaded: 1 });
        expect(boundary.publish).toHaveBeenCalledExactlyOnceWith(join('/artifact', 'language.tgz'));
    });
    it('skips immutable versions only when their integrity matches the verified candidate', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        boundary.registry.mockResolvedValue({ ...boundary.candidate.packages[0], dist: { integrity: 'sha512-verified' } });
        // Act
        const result = await publishReleaseCandidate('packages', '/artifact', boundary);
        // Assert
        expect(result.uploaded).toBe(0);
        expect(boundary.publish).not.toHaveBeenCalled();
    });
    it('fails before any upload if an existing version has different bytes', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        boundary.registry.mockResolvedValue({ ...boundary.candidate.packages[0], dist: { integrity: 'sha512-tampered' } });
        // Act / Assert
        await expect(publishReleaseCandidate('packages', '/artifact', boundary)).rejects.toThrow('differs');
        expect(boundary.publish).not.toHaveBeenCalled();
    });
    it('announces one release for the tagged revision', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        // Act
        const result = await publishReleaseCandidate('release', '/artifact', boundary);
        // Assert
        expect(result.status).toBe('release-published');
        expect(writes(boundary).map(([, , body]) => [body.tag_name, body.target_commitish])).toEqual([['v0.1.24', sourceCommit]]);
    });
    it('keeps an existing announcement unchanged', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit, existing: { tag_name: 'v0.1.24', draft: false, prerelease: false } });
        // Act
        await publishReleaseCandidate('release', '/artifact', boundary);
        // Assert
        expect(writes(boundary)).toEqual([]);
    });
    it('fails closed before opening artifacts for a foreign repository', async () => {
        // Arrange
        const boundary = controlled();
        boundary.context = { ...context, repository: 'former-owner/flamox-fql' };
        // Act / Assert
        await expect(publishReleaseCandidate('tag', '/artifact', boundary)).rejects.toThrow('immutable public');
        expect(boundary.verify).not.toHaveBeenCalled();
        expect(boundary.git).not.toHaveBeenCalled();
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

function registryResponse(chunks, { declaredLength = null, status = 200 } = {}) {
    const read = vi.fn();
    for (const value of chunks) read.mockResolvedValueOnce({ done: false, value });
    read.mockResolvedValue({ done: true });
    const releaseLock = vi.fn();
    const reader = { read, releaseLock };
    const getReader = vi.fn().mockReturnValue(reader);
    return {
        status,
        ok: status >= 200 && status < 300,
        headers: new Headers(declaredLength === null ? {} : { 'content-length': declaredLength }),
        body: { getReader },
        reader,
    };
}

describe('publishReleaseCandidate registry response boundary', () => {
    it('reads the existing version through the bounded stream and leaves its immutable bytes unchanged', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        delete boundary.registry;
        const item = boundary.candidate.packages[0];
        const metadata = { name: item.name, versions: { [item.version]: { name: item.name, version: item.version, dist: { integrity: item.integrity } } } };
        const response = registryResponse([Buffer.from(JSON.stringify(metadata))]);
        const fetch = vi.fn().mockResolvedValue(response);
        vi.stubGlobal('fetch', fetch);
        vi.stubEnv('NODE_AUTH_TOKEN', 'synthetic-registry-token');
        // Act
        const result = await publishReleaseCandidate('packages', '/artifact', boundary);
        // Assert
        expect(result.uploaded).toBe(0);
        expect(boundary.publish).not.toHaveBeenCalled();
        expect(response.reader.releaseLock).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer synthetic-registry-token' } });
        expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    });

    it('stops reading at the chunk budget before parsing or uploading any package', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        delete boundary.registry;
        const response = registryResponse([Buffer.alloc(4 * 1024 * 1024), Buffer.from('x'), Buffer.from('must not be consumed')]);
        const fetch = vi.fn().mockResolvedValue(response);
        vi.stubGlobal('fetch', fetch);
        vi.stubEnv('NODE_AUTH_TOKEN', 'synthetic-registry-token');
        // Act
        const result = publishReleaseCandidate('packages', '/artifact', boundary);
        // Assert
        await expect(result).rejects.toThrow('Could not inspect bounded registry metadata');
        expect(response.reader.read).toHaveBeenCalledTimes(2);
        expect(response.reader.releaseLock).toHaveBeenCalledTimes(1);
        expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
        expect(boundary.publish).not.toHaveBeenCalled();
    });

    it('rejects an oversized declared length before acquiring a response reader', async () => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        delete boundary.registry;
        const response = registryResponse([], { declaredLength: String(4 * 1024 * 1024 + 1) });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
        vi.stubEnv('NODE_AUTH_TOKEN', 'synthetic-registry-token');
        // Act
        const result = publishReleaseCandidate('packages', '/artifact', boundary);
        // Assert
        await expect(result).rejects.toThrow('Could not inspect bounded registry metadata');
        expect(response.body.getReader).not.toHaveBeenCalled();
        expect(boundary.publish).not.toHaveBeenCalled();
    });

    it.each([
        '{"private-fixture":"synthetic-registry-response-secret", invalid}',
        '{"name":"another-package","versions":{}}',
        '{"name":"@flamox365/fql-language","versions":{"0.1.24":false}}',
    ])('normalizes malformed JSON and version metadata without exposing response content', async (body) => {
        // Arrange
        const boundary = controlled({ tagged: sourceCommit });
        delete boundary.registry;
        const response = registryResponse([Buffer.from(body)]);
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
        vi.stubEnv('NODE_AUTH_TOKEN', 'synthetic-registry-token');
        // Act
        const result = publishReleaseCandidate('packages', '/artifact', boundary);
        // Assert
        await expect(result).rejects.toThrow('Could not inspect bounded registry metadata before publication.');
        await expect(result).rejects.not.toThrow('synthetic-registry-response-secret');
        expect(response.reader.releaseLock).toHaveBeenCalledTimes(1);
        expect(boundary.publish).not.toHaveBeenCalled();
    });
});
