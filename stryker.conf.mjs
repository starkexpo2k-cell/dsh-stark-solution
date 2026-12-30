export default {
  packageManager: 'npm',
  testRunner: 'command',
  commandRunner: {
    command: 'node --test tests/verdict.test.mjs tests/verdict-branches.test.mjs tests/property.test.mjs',
  },
  mutate: ['lib/core/verdict.js'],
  coverageAnalysis: 'off',
  thresholds: { high: 80, low: 60, break: 60 },
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  timeoutMS: 20000,
  tempDirName: '.stryker-tmp',
  cleanTempDir: true,
}
