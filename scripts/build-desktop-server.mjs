/** Bundle the room server (server/lan.ts and the game rules it runs) into one ES module for the
 * Windows client. Its main process hosts Steam rooms with it on this machine, on the loopback
 * interface only; guests reach it through Steam (desktop/steam.cjs). The map, navigation grid and
 * simulation kernel are inlined, so the client ships a single file. */
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const outfile = process.argv[2] ?? `${root}.cache/windows-server/lan.mjs`;
await build({
  entryPoints: [`${root}server/lan.ts`],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  legalComments: 'none',
  logLevel: 'warning',
});
console.log(`Desktop room server: ${outfile}`);
