import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

const dist = resolve(process.argv[2] ?? 'apps/client/dist');
const indexPath = join(dist, 'index.html');
const tag = /\n    <meta name="drift-build" content="[0-9a-f]{64}">/g;
const sourceIndex = (await readFile(indexPath, 'utf8')).replace(tag, '');
if (!sourceIndex.includes('</head>')) throw new Error('Expected a Vite HTML entry');
const hash = createHash('sha256');

async function addFile(name, bytes) {
  hash.update(JSON.stringify([name, bytes.byteLength]));
  hash.update('\0');
  hash.update(bytes);
}

async function addAssets(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await addAssets(path);
    else if (entry.isFile()) await addFile(relative(dist, path).split(sep).join('/'), await readFile(path));
  }
}

await addFile('index.html', Buffer.from(sourceIndex));
await addAssets(join(dist, 'assets'));
const buildId = hash.digest('hex');
await writeFile(indexPath, sourceIndex.replace('</head>', `\n    <meta name="drift-build" content="${buildId}"></head>`));
await writeFile(join(dist, 'build-version.json'), JSON.stringify({ buildId }) + '\n');
