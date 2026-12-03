// #region Imports

import { requestGitHub } from './github/requestGitHub.mjs';
import { resolveReleaseRepository } from './github/resolveReleaseRepository.mjs';

// #endregion

const identity = await resolveReleaseRepository(
    {
        repository: process.env.GITHUB_REPOSITORY,
        repositoryId: process.env.GITHUB_REPOSITORY_ID,
        defaultBranch: 'main',
    },
    requestGitHub,
);

if (!identity || process.env.GITHUB_REF !== 'refs/heads/main') {
    process.stderr.write('This operation requires the public FQL repository on main.\n');
    process.exitCode = 1;
} else {
    process.stdout.write('Verified the immutable public FQL repository on main.\n');
}
