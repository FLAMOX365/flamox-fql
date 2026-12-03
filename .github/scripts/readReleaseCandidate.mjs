// #region Imports

import { lstatSync, readFileSync } from 'node:fs';
import { releasePackageRoots, releaseRepository, releaseScope } from './releaseRepository.mjs';

// #endregion

const sha = /^[a-f0-9]{40}$/u;
const version = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u;

/**
 * Reads the bounded, source-bound metadata for the fixed package family.
 *
 * @param filename - The candidate JSON file.
 * @returns Validated release metadata with every package, its exact tarball name and SHA-512.
 * @throws An Error for a foreign repository, invalid paths, duplicate or missing packages.
 *
 * @internal
 */
export function readReleaseCandidate(filename) {
    const stat = lstatSync(filename);
    if (!stat.isFile() || stat.size > 256 * 1024) throw new Error('Invalid release candidate metadata file.');
    const candidate = JSON.parse(readFileSync(filename, 'utf8'));
    if (
        candidate?.schemaVersion !== 1 ||
        candidate.repositoryId !== releaseRepository.id ||
        candidate.repository !== releaseRepository.fullName ||
        !sha.test(candidate.sourceCommit ?? '') ||
        !Array.isArray(candidate.packages) ||
        candidate.packages.length !== releasePackageRoots.length
    )
        throw new Error('Invalid source-bound release candidate identity.');
    if (!version.test(candidate.version ?? '') || candidate.tag !== `v${candidate.version}`) throw new Error('Invalid release version or tag.');

    const roots = new Set();
    for (const item of candidate.packages) {
        if (
            !releasePackageRoots.includes(item?.sourceRoot) ||
            roots.has(item.sourceRoot) ||
            item.name !== `${releaseScope}/${item.sourceRoot.slice('libs/'.length)}` ||
            item.version !== candidate.version
        )
            throw new Error('Invalid or duplicate release package.');
        if (item.filename !== `${item.name.slice(1).replace('/', '-')}-${item.version}.tgz` || !/^sha512-[A-Za-z0-9+/]{86}==$/u.test(item.integrity ?? ''))
            throw new Error('Invalid packed release package identity.');
        roots.add(item.sourceRoot);
    }
    return candidate;
}
