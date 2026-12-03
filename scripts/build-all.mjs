// Builds the web app (dist/) and the single-file offline version, copied into dist/ for download.
import { execSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';

const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
run('vite build --mode standalone');
run('vite build');
copyFileSync('dist-standalone/index.html', 'dist/globe-map-editor-offline.html');
console.log('✓ dist/globe-map-editor-offline.html (versión de un solo archivo)');
