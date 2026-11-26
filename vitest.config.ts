import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: process.env.QA_TEST_POSTGRES === '1' ? 120000 : 5000, hookTimeout: process.env.QA_TEST_POSTGRES === '1' ? 120000 : 10000 } })
