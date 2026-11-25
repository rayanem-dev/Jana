// Fabrique l'installateur d'ESSAI (Jana Essai) : autre nom, autre dossier de données, base remise à zéro toutes les 20 minutes.
// Usage : node scripts/build-essai.mjs   (le mode normal est restauré à la fin)
import { spawnSync } from 'node:child_process';
const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' }); if (r.status) { spawnSync('node', ['scripts/mode.mjs', 'normal'], { stdio: 'inherit' }); process.exit(r.status); } };
run('node', ['scripts/mode.mjs', 'essai']);
run('npm', ['run', 'build']);
run('node', ['scripts/integrite.mjs']);
run('npx', ['electron-builder', '--win', '--x64', '--publish', 'never',
  '-c.appId=com.jawladev.jana.essai', '-c.productName=Jana Essai', '-c.nsis.artifactName=Jana-Essai-Setup-${version}.${ext}', '-c.nsis.shortcutName=Jana Essai', '-c.directories.output=release-essai']);
run('node', ['scripts/mode.mjs', 'normal']);
