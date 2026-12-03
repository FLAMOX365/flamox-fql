import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        tsconfigPaths: true,
    },
    root: import.meta.dirname,
    test: {
        environment: 'node',
        include: ['src/**/*.spec.ts'],
        coverage: {
            reporter: ['text', 'json', 'html'],
        },
    },
});
