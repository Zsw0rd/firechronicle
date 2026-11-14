import { copyFile, mkdir } from 'node:fs/promises';

const source = new URL('../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url);
const publicDir = new URL('../public/', import.meta.url);
await mkdir(publicDir, { recursive: true });
await copyFile(source, new URL('maplibre-worker.mjs', publicDir));
