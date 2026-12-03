// #region Imports

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { open, readdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { parseArgs } from 'node:util';
import { releasePackageRoots, releaseRepository, releaseScope } from '../.github/scripts/releaseRepository.mjs';

// #endregion

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const registry = 'https://npm.pkg.github.com';
const repository = releaseRepository.fullName.toLowerCase();
const repositoryId = releaseRepository.id;
const organization = releaseScope.slice(1);
const execute = promisify(execFile);
const versionPattern = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/u;
const commitPattern = /^[a-f0-9]{40}$/u;
const jsonBudget = 4 * 1024 * 1024;
const archiveBudget = 64 * 1024 * 1024;
const archiveRedirectStatuses = new Set([301, 302, 303, 307, 308]);
const archiveRedirectFailure = 'archive redirect rejected';

/**
 * Resolves the fixed package family of the source tree without loading Nx or installing dependencies.
 *
 * @param options Existing workspace root.
 * @returns Validated source package identities.
 * @throws When the package inventory or its publication metadata cannot be verified.
 * @internal
 */
export async function collectReleasePackages({ root = workspaceRoot } = {}) {
    const canonicalRoot = await realpath(root);
    const roots = (await readdir(join(canonicalRoot, 'libs'), { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => `libs/${entry.name}`)
        .sort();
    if (JSON.stringify(roots) !== JSON.stringify(releasePackageRoots)) throw new Error('The release package family differs from its canonical inventory.');

    const packages = [];
    for (const sourceRoot of roots) {
        const manifestPath = await realpath(join(canonicalRoot, sourceRoot, 'package.json'));
        if (!inside(canonicalRoot, manifestPath)) throw new Error('Release manifests must remain inside the workspace.');
        const manifest = await readJson(manifestPath);
        if (
            manifest.private === true ||
            manifest.name !== `${releaseScope}/${sourceRoot.slice('libs/'.length)}` ||
            manifest.publishConfig?.registry !== registry ||
            manifest.publishConfig?.access !== 'public' ||
            !expectedRepository(manifest.repository) ||
            manifest.repository?.directory !== sourceRoot
        ) {
            throw new Error(`Release package ${sourceRoot} has inconsistent publication metadata.`);
        }
        packages.push({ name: manifest.name, sourceRoot });
    }
    return packages;
}

/**
 * Proves the public registry versions and exact published archive bytes of a packed release.
 *
 * @param options The packed release manifest and, optionally, its local artifact directory.
 * @returns Completion only after every selected package satisfies the publication contract.
 * @throws Safe errors for invalid local metadata, authentication or remote publication evidence.
 * @remarks Read-only: never installs, publishes, changes credentials or changes package visibility.
 * @internal
 */
export async function verifyPublishedPackages({ expectedManifest, artifactsDir, root = workspaceRoot } = {}) {
    if (!expectedManifest) throw new Error('Published package verification requires the packed release manifest.');
    const candidate = await readJson(resolve(expectedManifest));
    validateCandidate(candidate, await collectReleasePackages({ root }));
    const packages = candidate.packages;

    if (artifactsDir) {
        const directory = await realpath(artifactsDir);
        for (const pkg of candidate.packages) {
            const archive = await realpath(join(directory, pkg.filename));
            if (!inside(directory, archive)) throw new Error('Candidate archives must remain inside their artifact directory.');
            const bytes = await readBytes(archive, archiveBudget);
            if (integrity(bytes) !== pkg.integrity) throw new Error(`Local archive integrity differs for ${pkg.name}.`);
        }
    }

    let token = await authentication();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180_000);
    const results = [];
    try {
        results.push(...(await Promise.all(packages.map((pkg) => verifyPackage(pkg, token, controller.signal)))));
        if (controller.signal.aborted) throw new Error('Published package verification exceeded its three-minute network budget.');
    } finally {
        clearTimeout(timer);
        controller.abort();
        token = '';
    }
    for (const result of results) {
        process.stdout.write(
            `${result.name}@${result.version}: version=${result.published ? 'present' : 'missing'}, latest=${result.latest}, visibility=${result.visibility}, source=${result.source}, archive=${result.archive}${result.failure ? `, ${result.failure}` : ''}\n`,
        );
    }
    const failures = results.filter((result) => !result.ok);
    if (failures.length) {
        throw new Error(
            `Published package verification failed for ${failures.length} of ${packages.length} packages: expected exact versions, latest tags, public visibility, repository ${repositoryId} association, matching source metadata when exposed, and verified archive integrity.`,
        );
    }
    process.stdout.write(`Verified ${packages.length} public FQL packages against their release manifests and archive bytes.\n`);
}

function validateCandidate(candidate, packages) {
    if (
        candidate.schemaVersion !== 1 ||
        candidate.repositoryId !== repositoryId ||
        candidate.repository !== releaseRepository.fullName ||
        !commitPattern.test(candidate.sourceCommit) ||
        !Array.isArray(candidate.packages) ||
        candidate.packages.length !== packages.length
    )
        throw new Error('The prepared release candidate has an invalid repository, revision or package inventory.');
    if (!validVersion(candidate.version) || candidate.tag !== `v${candidate.version}`) {
        throw new Error('The prepared release candidate has an invalid version or tag.');
    }
    const seen = new Set();
    for (const pkg of candidate.packages) {
        const local = packages.find((entry) => entry.name === pkg?.name);
        if (
            !local ||
            seen.has(pkg.name) ||
            pkg.version !== candidate.version ||
            pkg.sourceRoot !== local.sourceRoot ||
            pkg.filename !== `${local.name.slice(1).replace('/', '-')}-${candidate.version}.tgz` ||
            !validIntegrity(pkg.integrity)
        )
            throw new Error('The prepared release candidate has inconsistent package or archive identities.');
        seen.add(pkg.name);
    }
}

async function verifyPackage(pkg, token, signal) {
    const slug = pkg.name.slice(`${releaseScope}/`.length);
    const [registryResult, visibilityResult] = await Promise.all([
        fetchValue(`${registry}/${pkg.name.replace('/', '%2f')}`, token, signal),
        fetchValue(`https://api.github.com/orgs/${organization}/packages/npm/${encodeURIComponent(slug)}`, token, signal),
    ]);
    const metadata = registryResult.ok ? record(registryResult.value) : undefined;
    const version = record(record(metadata?.versions)?.[pkg.version]);
    const latest = validVersion(record(metadata?.['dist-tags'])?.latest) ? metadata['dist-tags'].latest : 'missing';
    const published = version?.name === pkg.name && version?.version === pkg.version;
    const visibilityMetadata = visibilityResult.ok ? record(visibilityResult.value) : undefined;
    const owned =
        visibilityMetadata?.name === slug &&
        visibilityMetadata.package_type === 'npm' &&
        typeof record(visibilityMetadata.owner)?.login === 'string' &&
        visibilityMetadata.owner.login.toLowerCase() === organization;
    const visibility = owned && ['public', 'private', 'internal'].includes(visibilityMetadata.visibility) ? visibilityMetadata.visibility : 'unknown';
    const association = record(visibilityMetadata?.repository);
    const associated =
        association?.id === repositoryId &&
        typeof association.full_name === 'string' &&
        association.full_name.toLowerCase() === repository &&
        association.private === false;
    const source = version?.repository === undefined ? 'not-exposed' : expectedRepository(version.repository) ? 'expected' : 'mismatch';
    const dist = record(version?.dist);
    const checksum = dist?.integrity;
    let archive = 'unverified';
    let archiveFailure;

    if (published && checksum === pkg.integrity && validArchiveUrl(dist?.tarball)) {
        const download = await fetchValue(dist.tarball, token, signal, true);
        if (download.ok) archive = integrity(download.value) === checksum ? 'verified' : 'mismatch';
        else archiveFailure = download.failure;
    }
    return {
        ...pkg,
        published,
        latest,
        visibility,
        source: associated ? source : 'association-mismatch',
        archive,
        ok: published && latest === pkg.version && visibility === 'public' && associated && source !== 'mismatch' && archive === 'verified',
        failure: [
            ...(!registryResult.ok ? [`registry ${registryResult.failure}`] : []),
            ...(!visibilityResult.ok ? [`visibility ${visibilityResult.failure}`] : []),
            ...(archiveFailure ? [`archive ${archiveFailure}`] : []),
        ].join('; '),
    };
}

async function authentication() {
    for (const name of ['NODE_AUTH_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN']) {
        const value = process.env[name]?.trim();
        if (value) return checkedToken(value);
    }
    try {
        const result = await execute('gh', ['auth', 'token', '--hostname', 'github.com'], {
            encoding: 'utf8',
            timeout: 5000,
            killSignal: 'SIGKILL',
            maxBuffer: 16 * 1024,
            windowsHide: true,
        });
        return checkedToken(result.stdout.trim());
    } catch {
        throw new Error(
            'Package authentication is unavailable. Supply an existing NODE_AUTH_TOKEN, GH_TOKEN or GITHUB_TOKEN with package-read access, or use the active GitHub CLI account.',
        );
    }
}

function checkedToken(value) {
    if (!/^[\x21-\x7e]{1,4096}$/u.test(value)) throw new Error('The existing package authentication value is invalid.');
    return value;
}

async function fetchValue(url, token, signal, archive = false) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, 15_000);
    let reader;
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    try {
        const rest = new URL(url).hostname === 'api.github.com';
        const response = archive
            ? await fetchArchiveResponse(url, token, controller.signal)
            : await fetch(url, {
                  headers: {
                      Authorization: `Bearer ${token}`,
                      Accept: rest ? 'application/vnd.github+json' : 'application/json',
                      'User-Agent': 'FQL-release-verification',
                      ...(rest ? { 'X-GitHub-Api-Version': '2026-03-10' } : {}),
                  },
                  redirect: 'error',
                  signal: controller.signal,
              });
        if (!response.ok) return { ok: false, failure: `HTTP ${response.status}` };
        const budget = archive ? archiveBudget : jsonBudget;
        if (!response.body || Number(response.headers.get('content-length')) > budget)
            return { ok: false, failure: 'response exceeds its byte budget or is empty' };
        reader = response.body.getReader();
        const chunks = [];
        let length = 0;
        while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            length += chunk.value.byteLength;
            if (length > budget) return { ok: false, failure: 'response exceeds its byte budget' };
            chunks.push(chunk.value);
        }
        const bytes = Buffer.concat(chunks, length);
        return { ok: true, value: archive ? bytes : JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
    } catch (error) {
        return {
            ok: false,
            failure: controller.signal.aborted
                ? 'timed out or cancelled'
                : archive && error instanceof Error && error.message === archiveRedirectFailure
                  ? archiveRedirectFailure
                  : 'request or JSON validation failed',
        };
    } finally {
        clearTimeout(timer);
        controller.abort();
        reader?.releaseLock();
        signal.removeEventListener('abort', abort);
    }
}

/** Follows only registry/CDN archive redirects under the caller's existing deadline and byte budget. */
async function fetchArchiveResponse(value, token, signal) {
    let target = new URL(value);
    let retainAuthentication = true;
    for (let redirects = 0; ; redirects++) {
        const response = await fetch(target.href, {
            headers: {
                ...(retainAuthentication && target.origin === registry ? { Authorization: `Bearer ${token}` } : {}),
                Accept: 'application/octet-stream',
                'User-Agent': 'FQL-release-verification',
            },
            redirect: 'manual',
            signal,
        });
        if (!archiveRedirectStatuses.has(response.status)) return response;
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (redirects >= 3 || typeof location !== 'string' || location.length === 0 || location.length > 8192) {
            throw new Error(archiveRedirectFailure);
        }
        let next;
        try {
            next = new URL(location, target);
        } catch {
            throw new Error(archiveRedirectFailure);
        }
        if (
            next.protocol !== 'https:' ||
            !['npm.pkg.github.com', 'pkg-npm.githubusercontent.com'].includes(next.hostname) ||
            next.port ||
            next.username ||
            next.password ||
            next.hash
        )
            throw new Error(archiveRedirectFailure);
        // Once a request crosses origins, even a redirect back to the registry stays unauthenticated.
        if (next.origin !== target.origin) retainAuthentication = false;
        target = next;
    }
}

function expectedRepository(value) {
    const source = typeof value === 'string' ? value : record(value)?.url;
    if (typeof source !== 'string') return false;
    try {
        const url = new URL(source.replace(/^git\+/u, '').replace(/^git@github\.com:/u, 'https://github.com/'));
        return (
            ['https:', 'ssh:'].includes(url.protocol) &&
            url.hostname.toLowerCase() === 'github.com' &&
            !url.port &&
            !url.password &&
            (!url.username || (url.protocol === 'ssh:' && url.username === 'git')) &&
            !url.search &&
            !url.hash &&
            url.pathname
                .replace(/\.git\/?$/u, '')
                .replace(/\/$/u, '')
                .toLowerCase() === `/${repository}`
        );
    } catch {
        return false;
    }
}

function validArchiveUrl(value) {
    if (typeof value !== 'string') return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.hostname === 'npm.pkg.github.com' && !url.port && !url.username && !url.password && !url.hash;
    } catch {
        return false;
    }
}

function validVersion(value) {
    return typeof value === 'string' && value.length <= 128 && versionPattern.test(value);
}
function validIntegrity(value) {
    if (typeof value !== 'string' || !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(value)) return false;
    return Buffer.from(value.slice(7), 'base64').length === 64;
}
function integrity(bytes) {
    return `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
}
function record(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined;
}
function inside(root, file) {
    const local = relative(root, file);
    return Boolean(local) && local !== '..' && !local.startsWith(`..${sep}`) && !isAbsolute(local);
}
async function readBytes(file, budget) {
    const handle = await open(file, 'r');
    try {
        const metadata = await handle.stat();
        if (!metadata.isFile() || metadata.size > budget) throw new Error('Release input exceeds its byte budget or is not a regular file.');
        const bytes = new Uint8Array(metadata.size + 1);
        let length = 0;
        while (length < bytes.length) {
            const result = await handle.read(bytes, length, bytes.length - length, null);
            if (!result.bytesRead) break;
            length += result.bytesRead;
        }
        if (length > metadata.size) throw new Error('Release input changed while reading.');
        return Buffer.from(bytes.subarray(0, length));
    } finally {
        await handle.close();
    }
}
async function readJson(file) {
    try {
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(file, 1024 * 1024)));
    } catch {
        throw new Error('Cannot read bounded JSON release metadata.');
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const { values } = parseArgs({ options: { 'expected-manifest': { type: 'string' }, 'artifacts-dir': { type: 'string' } } });
        await verifyPublishedPackages({ expectedManifest: values['expected-manifest'], artifactsDir: values['artifacts-dir'] });
    } catch (cause) {
        process.stderr.write(`${cause instanceof Error ? cause.message : 'Published package verification failed.'}\n`);
        process.exitCode = 1;
    }
}
