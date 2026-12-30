import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'Stark Solution',
  description: 'StarkProof: local-first regression proof for coding agents and DeepSeek Harness',
  base: '/dsh-stark-solution/',
  cleanUrls: true,
  ignoreDeadLinks: true,
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/getting-started' },
      { text: 'CLI', link: '/cli' },
      { text: 'DSH', link: '/dsh' },
      { text: 'Adapters', link: '/adapters' },
      { text: 'Schema', link: '/schema' },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/getting-started' },
          { text: 'CLI reference', link: '/cli' },
          { text: 'DSH plugin', link: '/dsh' },
          { text: 'Adapters', link: '/adapters' },
          { text: 'Configuration', link: '/config' },
          { text: 'Report schema', link: '/schema' },
          { text: 'Reason codes', link: '/reason-codes' },
          { text: 'Threat model', link: '/threat-model' },
          { text: 'Troubleshooting', link: '/troubleshooting' },
          { text: 'Compatibility matrix', link: '/compatibility-matrix' },
          { text: 'Contributing', link: '/contributing' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/starkexpo2k-cell/dsh-stark-solution' }],
  },
})
