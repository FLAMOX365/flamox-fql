// #region Imports

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { firstReleaseVersion } from './releaseRepository.mjs';

// #endregion

const tagPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

/**
 * Derives the next version from the existing version tags.
 *
 * @param specifier - The patch, minor or major increment selected by the release workflow.
 * @param tags - Every tag of the repository.
 * @param headTags - Tags of the source revision. An already tagged revision keeps its version, so a run can be resumed.
 * @returns The version without the tag prefix.
 * @throws An Error for an unsupported increment.
 *
 * @internal
 */
export function resolveReleaseVersion(specifier, tags, headTags = []) {
    if (!['patch', 'minor', 'major'].includes(specifier)) throw new Error('Select patch, minor or major for the release.');
    const tagged = latestVersion(headTags);
    if (tagged) return tagged.join('.');
    const latest = latestVersion(tags);
    if (!latest) return firstReleaseVersion;
    const [major, minor, patch] = latest;
    if (specifier === 'major') return `${major + 1}.0.0`;
    return specifier === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

function latestVersion(tags) {
    return tags
        .map((tag) => tagPattern.exec(tag)?.slice(1).map(Number))
        .filter(Boolean)
        .sort((left, right) => right[0] - left[0] || right[1] - left[1] || right[2] - left[2])[0];
}

function readTags(...args) {
    return execFileSync('git', ['tag', '--list', 'v*', ...args], { encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024 })
        .split('\n')
        .filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const version = resolveReleaseVersion(process.env.RELEASE_SPECIFIER || 'patch', readTags(), readTags('--points-at', 'HEAD'));
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`, 'utf8');
        process.stdout.write(`Selected release version ${version}.\n`);
    } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : 'Release version selection failed.'}\n`);
        process.exitCode = 1;
    }
}
