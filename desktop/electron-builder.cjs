const { version } = require('../package.json');

module.exports = {
  appId: 'io.github.rivers0ft.rouge',
  extraMetadata: { version },
  artifactName: 'ROUGE-' + version + '-Windows-x64.${ext}',
  directories: { output: '../artifacts/windows' },
  files: ['main.cjs', 'steam.cjs', 'tunnel.cjs'],
  // steamworks.js loads its native addon and steam_api64.dll from disk, not from the archive.
  asarUnpack: ['**/node_modules/steamworks.js/**'],
  extraResources: [
    { from: '../.cache/windows-game', to: 'game' },
    // The room server the client hosts Steam rooms with (scripts/build-desktop-server.mjs).
    { from: '../.cache/windows-server', to: 'server' },
  ],
  npmRebuild: false,
};
