import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { construire, serialiser } from '../outils/nouveautes.mjs';

// Sous Windows, git peut convertir les fins de ligne : on compare toujours en « \n ».
const lire = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('nouveautés de la vitrine : le fichier publié est généré depuis le journal des versions, sans détail technique', () => {
  const attendu = construire(lire('docs/CHANGELOG.md'));
  assert.equal(lire('service/public/nouveautes.json'), serialiser(attendu), 'lancer « node outils/nouveautes.mjs » après avoir modifié docs/CHANGELOG.md');
  const { versions } = attendu;
  assert.ok(versions.length >= 10 && versions.length <= 20);
  assert.deepEqual(JSON.parse(lire('service/public/version.json')), { version: JSON.parse(lire('package.json')).version }, 'version.json égal à package.json');
  const version = JSON.parse(lire('package.json')).version;
  assert.equal(versions[0].version, version, 'la version courante figure en tête des nouveautés (ajouter ses lignes « Vitrine » au journal)');
  for (const v of versions) {
    assert.match(v.version, /^\d+\.\d+\.\d+$/); assert.match(v.date, /^\d{4}-\d{2}-\d{2}$/);
    for (const l of ['fr', 'en', 'ar']) assert.ok(Array.isArray(v[l]) && v[l].length >= 1 && v[l].every((x) => x.length > 10 && x.length < 260), `${v.version} (${l})`);
    const tout = JSON.stringify(v);
    assert.ok(!/github|githubusercontent|npm|\bsql\b|migration|jeton|token|\bapi\b|cors|sha-?256|\bftp|https?:|htaccess|\.php|\.js\b/i.test(tout), `détail technique dans ${v.version}`);
  }
  const dates = versions.map((v) => v.date);
  assert.deepEqual([...dates].sort().reverse(), dates, 'plus récentes d\'abord');
});

test('vitrine : nouveautes.json et icon-512.png sont servis avec l\'en-tête CORS de jawladev.com, sans cache, et rien d\'interne n\'est public', () => {
  const h = lire('service/.htaccess');
  assert.match(h, /RewriteRule \^nouveautes\\\.json\$ public\/nouveautes\.json/); assert.match(h, /RewriteRule \^icon-512\\\.png\$ public\/icon-512\.png/);
  assert.match(h, /FilesMatch "\^\(version\\\.json\|nouveautes\\\.json\|icon-512\\\.png\)\$"/);
  assert.match(h, /Access-Control-Allow-Origin "https:\/\/jawladev\.com"/); assert.match(h, /Cache-Control "no-cache"/);
  assert.ok(!/Allow-Origin "\*"/.test(h), 'jamais de CORS ouvert à tous');
  assert.match(h, /\^\(src\|stockage\|tests\|config\\\.php\|\.\*\\\.sql\)\(\/\|\$\) - \[F,L\]/, 'dossiers internes fermés');
  assert.match(h, /RewriteCond %\{HTTPS\} off/, 'HTTPS obligatoire');
  assert.match(lire('service/stockage/.htaccess'), /denied|deny/i, 'le stockage (copies de sauvegarde, installateurs, licences) est fermé');
  assert.match(lire('service/src/.htaccess'), /denied|deny/i);
  // la racine publique ne contient que l'administration, l'API et les deux fichiers de la vitrine
  assert.deepEqual(fs.readdirSync(new URL('../service/public', import.meta.url)).sort(), ['admin', 'api', 'icon-512.png', 'nouveautes.json', 'version.json']);
  assert.ok(Buffer.compare(fs.readFileSync(new URL('../service/public/icon-512.png', import.meta.url)), fs.readFileSync(new URL('../public/icon-512.png', import.meta.url))) === 0, 'icône identique à public/icon-512.png');
});
