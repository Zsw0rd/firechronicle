import type { NextConfig } from 'next';

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
  outputFileTracingIncludes: {
    '/*': ['./data/firechronicle.json', './data/hotspot-archive/index.json'],
    '/api/*': ['./data/hotspot-archive/**/*'],
  },
};

export default config;
