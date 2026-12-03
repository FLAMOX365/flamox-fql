export default {
    version: '0.2',
    language: 'en,en-GB',
    languageId: 'javascript,typescript,json,md,yaml',
    dictionaryDefinitions: [
        {
            name: 'cspell.words',
            path: './cspell.words.txt',
            addWords: true,
        },
    ],
    dictionaries: ['cspell.words'],
    ignorePaths: ['node_modules', '/cspell.words.txt', '/cspell.config.mjs', '/libs/codemirror-lang-fql/src/lib/parser*.ts', '/yarn.lock'],
};
