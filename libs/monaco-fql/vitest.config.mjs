import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        tsconfigPaths: true,
    },
    root: import.meta.dirname,
    test: {
        environment: 'jsdom',
        setupFiles: ['./vitest.setup.mjs'],
        server: { deps: { inline: ['monaco-editor'] } },
        include: ['src/**/*.spec.ts'],
        coverage: {
            reporter: ['text', 'json', 'html'],
        },
    },
});
