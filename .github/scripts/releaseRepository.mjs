/** The immutable public repository and branch allowed to publish FQL. */
export const releaseRepository = Object.freeze({
    id: 1481759696,
    fullName: 'FLAMOX365/flamox-fql',
    name: 'flamox-fql',
    defaultBranch: 'main',
});

/** The npm scope of every published package. GitHub Packages requires the lowercase repository owner. */
export const releaseScope = '@flamox365';

/** The fixed package family; every release publishes all of these at one version. */
export const releasePackageRoots = Object.freeze(['libs/codemirror-lang-fql', 'libs/fql-language', 'libs/monaco-fql']);

/** The version of the very first release, before any version tag exists. */
export const firstReleaseVersion = '0.1.0';
