// #region Imports

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { verifyPackedFileList } from '../../tools/verify-esm-packages.mjs';
import { collectReleasePackages } from '../../tools/verify-published-packages.mjs';
import { readReleaseCandidate } from './readReleaseCandidate.mjs';
import { releaseRepository } from './releaseRepository.mjs';

// #endregion

/**
 * Packs each verified build once and binds the publisher's exact tarball bytes to the source revision.
 *
 * @param options - The release version, its source revision and an empty CI output directory.
 * @returns Complete metadata including every tarball's immutable SHA-512 identity.
 * @remarks Source manifests keep a placeholder version. Only the built manifests receive the release version, so a release never changes the source tree.
 *
 * @internal
 */
export async function packReleaseArtifacts({ version, sourceCommit, directory }) {
    const packages = await collectReleasePackages();
    mkdirSync(directory, { recursive: true });
    if (readdirSync(directory).length !== 0) throw new Error('Release package output directory must be empty.');
    const candidate = {
        schemaVersion: 1,
        repositoryId: releaseRepository.id,
        repository: releaseRepository.fullName,
        sourceCommit,
        version,
        tag: `v${version}`,
        packages: packages.map((item) => ({ ...item, version })),
    };
    const names = new Set(packages.map((item) => item.name));
    for (const item of candidate.packages) {
        const packageRoot = resolve('dist', item.sourceRoot);
        const manifestFile = join(packageRoot, 'package.json');
        const manifest = stampReleaseVersion(JSON.parse(readFileSync(manifestFile, 'utf8')), version, names);
        if (manifest.name !== item.name) throw new Error('Built package does not match its source package.');
        writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
        const output = JSON.parse(
            execFileSync('npm', ['pack', packageRoot, '--ignore-scripts', '--json', '--pack-destination', resolve(directory)], {
                encoding: 'utf8',
                maxBuffer: 8 * 1024 * 1024,
                timeout: 120_000,
            }),
        );
        if (!Array.isArray(output) || output.length !== 1 || output[0].name !== item.name || output[0].version !== version)
            throw new Error('npm pack did not confirm the expected package.');
        const packed = output[0];
        const expectedFilename = `${item.name.slice(1).replaceAll('/', '-')}-${version}.tgz`;
        if (packed.filename !== expectedFilename || !Array.isArray(packed.files)) throw new Error('Unexpected packed filename or file inventory.');
        verifyPackedFileList(
            manifest,
            packed.files.map((file) => file.path),
        );
        const filename = join(directory, packed.filename);
        if (!lstatSync(filename).isFile()) throw new Error('Packed output is not a regular file.');
        const integrity = `sha512-${createHash('sha512').update(readFileSync(filename)).digest('base64')}`;
        if (integrity !== packed.integrity) throw new Error('Packed bytes do not match npm integrity metadata.');
        item.filename = packed.filename;
        item.integrity = integrity;
    }
    const filename = join(directory, 'release-candidate.json');
    writeFileSync(filename, `${JSON.stringify(candidate, null, 2)}\n`);
    return readReleaseCandidate(filename);
}

/**
 * Writes the release version into a built manifest, including references between the released packages.
 *
 * @param manifest - The built manifest with its placeholder version.
 * @param version - The release version.
 * @param names - Every package of the release.
 * @returns A manifest without development dependencies and workspace references.
 * @throws An Error when a workspace reference points outside the release.
 *
 * @internal
 */
export function stampReleaseVersion(manifest, version, names) {
    const stamped = structuredClone(manifest);
    stamped.version = version;
    delete stamped.devDependencies;
    for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        for (const [name, range] of Object.entries(stamped[section] ?? {})) {
            if (names.has(name)) stamped[section][name] = `^${version}`;
            else if (range.startsWith('workspace:')) throw new Error(`A published package references the unpublished workspace ${name}.`);
        }
    }
    return stamped;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const { values } = parseArgs({ options: { version: { type: 'string' }, 'output-dir': { type: 'string' } } });
        const candidate = await packReleaseArtifacts({ version: values.version, sourceCommit: process.env.GITHUB_SHA, directory: values['output-dir'] });
        process.stdout.write(`Packed and verified all ${candidate.packages.length} release artifacts.\n`);
    } catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : 'Release packing failed.'}\n`);
        process.exitCode = 1;
    }
}
