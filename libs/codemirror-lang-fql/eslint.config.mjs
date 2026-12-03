import baseConfig from '../../eslint.config.mjs';

export default [
    ...baseConfig,
    { ignores: ['src/lib/parser.ts', 'src/lib/parser.terms.ts'] },
    {
        files: ['**/*.json'],
        rules: {
            '@nx/dependency-checks': [
                'error',
                {
                    ignoredFiles: ['{projectRoot}/eslint.config.mjs', '{projectRoot}/vitest.config.mjs', '{projectRoot}/**/*.spec.ts'],
                },
            ],
        },
        languageOptions: {
            parser: await import('jsonc-eslint-parser'),
        },
    },
];
