// #region Imports

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readReleaseCandidate } from './readReleaseCandidate.mjs';

// #endregion

/**
 * Verifies that a packed release belongs to the checked-out source and contains exactly the declared tarball bytes.
 *
 * @param directory - The artifact directory containing release-candidate.json and every tarball.
 * @param options - The expected source revision.
 * @returns Validated candidate metadata.
 * @remarks Does not access credentials, invoke package scripts or change remote refs.
 *
 * @internal
 */
export function verifyReleaseCandidate(directory, { sourceCommit }) {
    const candidate = readReleaseCandidate(join(directory, 'release-candidate.json'));
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim();
    if (candidate.sourceCommit !== sourceCommit) throw new Error('Release artifact belongs to a different source revision.');
    if (git('rev-parse', 'HEAD') !== sourceCommit) throw new Error('Checkout is not the released source revision.');
    if (git('status', '--porcelain')) throw new Error('Release checkout is not clean.');
    for (const item of candidate.packages) {
        const manifest = JSON.parse(git('show', `${sourceCommit}:${item.sourceRoot}/package.json`));
        if (manifest.name !== item.name || manifest.private === true) throw new Error('Release package metadata does not match its source revision.');
    }
    const expectedFiles = new Set(['release-candidate.json', ...candidate.packages.map((item) => item.filename)]);
    if (readdirSync(directory).some((name) => !expectedFiles.delete(name)) || expectedFiles.size !== 0)
        throw new Error('Release artifact file set is incomplete or contains extra files.');
    for (const item of candidate.packages) {
        const filename = join(directory, item.filename);
        const stat = lstatSync(filename);
        if (!stat.isFile() || stat.size < 1 || stat.size > 128 * 1024 * 1024) throw new Error('Release tarball is not a bounded regular file.');
        const integrity = `sha512-${createHash('sha512').update(readFileSync(filename)).digest('base64')}`;
        if (integrity !== item.integrity) throw new Error('Release tarball bytes differ from the verified artifact.');
    }
    return candidate;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const { values } = parseArgs({ options: { directory: { type: 'string' } } });
        const candidate = verifyReleaseCandidate(values.directory, { sourceCommit: process.env.GITHUB_SHA });
        process.stdout.write(`Verified release ${candidate.version} of ${candidate.sourceCommit}.\n`);
    } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : 'Release candidate verification failed.'}\n`);
        process.exitCode = 1;
    }
}
