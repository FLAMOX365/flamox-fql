// #region Imports

import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { requestGitHub } from './github/requestGitHub.mjs';
import { resolveReleaseRepository } from './github/resolveReleaseRepository.mjs';
import { verifyReleaseCandidate } from './verifyReleaseCandidate.mjs';

// #endregion

/**
 * Publishes one verified candidate with explicit, repeatable durable stages.
 *
 * @param action - preflight, tag, packages or release.
 * @param directory - The current run's fully verified release artifact.
 * @param dependencies - Optional Git, REST, registry and npm boundaries for offline verification.
 * @returns Stage completion and whether the version tag is still missing.
 * @remarks Every stage can be repeated. A partial registry upload resumes the same version without replacing anything.
 *
 * @internal
 */
export async function publishReleaseCandidate(action, directory, dependencies = {}) {
    if (!['preflight', 'tag', 'packages', 'release'].includes(action)) throw new Error('Unsupported release publication stage.');
    const context = dependencies.context ?? {
        repository: process.env.GITHUB_REPOSITORY,
        repositoryId: process.env.GITHUB_REPOSITORY_ID,
        defaultBranch: 'main',
        ref: process.env.GITHUB_REF,
        sourceCommit: process.env.GITHUB_SHA,
    };
    const request = dependencies.request ?? requestGitHub;
    const identity = await resolveReleaseRepository(context, request);
    if (!identity || context.ref !== 'refs/heads/main') throw new Error('Publication requires the immutable public repository on main.');
    const candidate = (dependencies.verify ?? verifyReleaseCandidate)(directory, { sourceCommit: context.sourceCommit });
    const git = dependencies.git ?? runGit;
    const expectedOrigin = `https://github.com/${identity.fullName}`;
    if (![expectedOrigin, `${expectedOrigin}.git`].includes(git(['remote', 'get-url', 'origin'])))
        throw new Error('Release origin does not match the canonical repository.');
    const { needsTag } = inspectRemote(candidate, git);
    if (action === 'preflight') return { status: 'ready', needsTag };

    if (action === 'tag') {
        if (needsTag) {
            const result = await request('POST', `${identity.path}/git/refs`, { ref: `refs/tags/${candidate.tag}`, sha: candidate.sourceCommit });
            if (result?.ref !== `refs/tags/${candidate.tag}` || inspectRemote(candidate, git).needsTag)
                throw new Error('GitHub did not confirm the release tag.');
        }
        return { status: 'tagged', needsTag: false };
    }
    if (needsTag) throw new Error('Packages and the announcement require the durable release tag.');

    if (action === 'packages') {
        const registry = dependencies.registry ?? readRegistryVersion;
        const publish = dependencies.publish ?? publishTarball;
        const pending = [];
        for (const item of candidate.packages) {
            const existing = await registry(item);
            if (!existing) pending.push(item);
            else if (existing.name !== item.name || existing.version !== item.version || existing.dist?.integrity !== item.integrity)
                throw new Error('An existing package version differs from the verified release artifact.');
        }
        for (const item of pending) await publish(join(directory, item.filename));
        return { status: 'packages-published', uploaded: pending.length };
    }

    const existing = await releaseForTag(request, identity.path, candidate.tag);
    if (existing) {
        if (existing.draft !== false || existing.prerelease !== false) throw new Error('An existing GitHub Release does not match the verified candidate.');
        return { status: 'release-published' };
    }
    const result = await request('POST', `${identity.path}/releases`, {
        tag_name: candidate.tag,
        target_commitish: candidate.sourceCommit,
        name: `FQL ${candidate.version}`,
        generate_release_notes: true,
        draft: false,
        prerelease: false,
        make_latest: 'true',
    });
    if (result?.tag_name !== candidate.tag || result?.draft !== false || result?.prerelease !== false)
        throw new Error('GitHub did not confirm the release announcement.');
    return { status: 'release-published' };
}

function inspectRemote(candidate, git) {
    const name = `refs/tags/${candidate.tag}`;
    const refs = new Map(
        git(['ls-remote', 'origin', 'refs/heads/main', name])
            .split('\n')
            .filter(Boolean)
            .map((line) => {
                const [sha, ref] = line.split(/\s+/u);
                return [ref, sha];
            }),
    );
    if (refs.has(name)) {
        if (refs.get(name) !== candidate.sourceCommit) throw new Error('The release tag belongs to a different source revision.');
        return { needsTag: false };
    }
    if (refs.get('refs/heads/main') !== candidate.sourceCommit) throw new Error('Main changed; a newer release owns publication.');
    return { needsTag: true };
}

async function releaseForTag(request, repositoryPath, tag) {
    for (let page = 1; page <= 10; page++) {
        const releases = await request('GET', `${repositoryPath}/releases?per_page=100&page=${page}`);
        if (!Array.isArray(releases) || releases.length > 100) throw new Error('Invalid release pagination.');
        const found = releases.find((release) => release.tag_name === tag);
        if (found) return found;
        if (releases.length < 100) return undefined;
    }
    throw new Error('Release metadata exceeded its pagination budget.');
}

function runGit(args) {
    try {
        return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    } catch {
        throw new Error('A release Git operation failed; inspect repository refs before retrying.');
    }
}

async function readRegistryVersion(item) {
    const token = process.env.NODE_AUTH_TOKEN;
    if (!token) throw new Error('The native package publishing token is required.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const budget = 4 * 1024 * 1024;
    let reader;
    try {
        const response = await fetch(`https://npm.pkg.github.com/${item.name.replace('/', '%2f')}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
            redirect: 'error',
            signal: controller.signal,
        });
        if (response.status === 404) return undefined;
        const declaredLength = response.headers.get('content-length');
        if (!response.ok || !response.body || (declaredLength !== null && (!/^\d+$/u.test(declaredLength) || Number(declaredLength) > budget)))
            throw new Error('Invalid registry response.');
        reader = response.body.getReader();
        const chunks = [];
        let length = 0;
        while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            length += chunk.value.byteLength;
            if (length > budget) throw new Error('Registry response exceeded its byte budget.');
            chunks.push(chunk.value);
        }
        const metadata = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length)));
        if (metadata?.name !== item.name || typeof metadata.versions !== 'object' || metadata.versions === null || Array.isArray(metadata.versions))
            throw new Error('Invalid registry metadata.');
        if (!Object.hasOwn(metadata.versions, item.version)) return undefined;
        const existing = metadata.versions[item.version];
        if (typeof existing !== 'object' || existing === null || Array.isArray(existing)) throw new Error('Invalid registry version.');
        return existing;
    } catch {
        throw new Error('Could not inspect bounded registry metadata before publication.');
    } finally {
        clearTimeout(timer);
        controller.abort();
        reader?.releaseLock();
    }
}

function publishTarball(filename) {
    try {
        const env = { ...process.env };
        delete env.GH_TOKEN;
        execFileSync('npm', ['publish', filename, '--ignore-scripts', '--registry=https://npm.pkg.github.com'], {
            env,
            encoding: 'utf8',
            maxBuffer: 4 * 1024 * 1024,
            timeout: 120_000,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
    } catch {
        throw new Error('Registry publication failed; resume the same verified candidate after checking package permissions.');
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const { values, positionals } = parseArgs({ allowPositionals: true, options: { directory: { type: 'string' } } });
        if (positionals.length !== 1) throw new Error('Select exactly one release publication stage.');
        const result = await publishReleaseCandidate(positionals[0], values.directory);
        process.stdout.write(`${JSON.stringify(result)}\n`);
    } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : 'Release publication failed.'}\n`);
        process.exitCode = 1;
    }
}
