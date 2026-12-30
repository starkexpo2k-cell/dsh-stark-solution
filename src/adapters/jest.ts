import { jsJsonAdapter } from './json-reporter.js'

export const jestAdapter = jsJsonAdapter({
  id: 'jest-json-v1',
  runnerName: 'jest',
  ranges: ['>=29'],
  builtInProfiles: ['jest'],
  infrastructureFiles: [
    'jest.config.js',
    'jest.config.ts',
    'jest.config.mjs',
    'jest.config.cjs',
    'jest.setup.js',
    'jest.setup.ts',
  ],
  executable: 'jest',
  argv: (files) => ['--ci', '--json', '--outputFile={REPORT_FILE}', ...files],
})
