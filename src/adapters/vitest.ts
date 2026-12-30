import { jsJsonAdapter } from './json-reporter.js'

export const vitestAdapter = jsJsonAdapter({
  id: 'vitest-json-v1',
  runnerName: 'vitest',
  ranges: ['>=1'],
  builtInProfiles: ['vitest'],
  infrastructureFiles: [
    'vitest.config.ts',
    'vitest.config.js',
    'vitest.config.mts',
    'vitest.config.mjs',
    'vite.config.ts',
    'vite.config.js',
    'test/setup.ts',
    'test/setup.js',
  ],
  executable: 'vitest',
  argv: (files) => ['run', '--reporter=json', '--outputFile={REPORT_FILE}', '--retry=0', ...files],
})
