import type { KnipConfig } from 'knip'

const config: KnipConfig = {
  entry: [
    'electron.vite.config.ts',
    'ladle.vite.config.ts',
    'src/main/index.ts',
    'src/main/workers/agent-worker.ts',
    'src/preload/index.ts',
    'src/renderer/src/main.tsx',
    'scripts/**/*.{js,mjs,ts}',
    'evals/**/*.ts',
  ],
  ignore: [],
  ignoreDependencies: [],
  ignoreExportsUsedInFile: true,
  project: [
    'electron.vite.config.ts',
    'ladle.vite.config.ts',
    'src/**/*.{ts,tsx}',
    'scripts/**/*.{js,mjs,ts}',
    'evals/**/*.ts',
  ],
}

export default config
