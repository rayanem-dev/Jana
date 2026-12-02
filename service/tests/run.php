<?php
declare(strict_types=1);
// Tests du service Jana, sans serveur web : php service/tests/run.php  (variables : LICENCE_CLE_SECRETE, DB_DSN sqlite)
require __DIR__ . '/../src/Config.php'; require __DIR__ . '/../src/Db.php'; require __DIR__ . '/../src/Jeton.php'; require __DIR__ . '/../src/Service.php'; require __DIR__ . '/../src/Admin.php';
use Jana\{Config, Db, Jeton, Service};

$ok = 0; $ko = 0;
function verifier(string $nom, bool $cond, string $detail = ''): void { global $ok, $ko; if ($cond) { $ok++; echo "  ok  $nom\n"; } else { $ko++; echo "  ÉCHEC  $nom $detail\n"; } }
function appel(string $m, string $c, array $q = [], array $h = [], $corps = '', string $ip = '10.0.0.1'): array { $b = is_array($corps) ? json_encode($corps) : $corps; [$code, $en, $r] = Service::traiter($m, $c, $q, $h, $b, $ip); return ['code' => $code, 'corps' => $r, 'en' => $en]; }

$stock = sys_get_temp_dir() . '/jana-service-' . bin2hex(random_bytes(4)); mkdir($stock);
Config::charger(['DB_DSN' => 'sqlite::memory:', 'LICENCE_CLE_SECRETE' => getenv('LICENCE_CLE_SECRETE'), 'ADMIN_HASH' => password_hash('admin-secret', PASSWORD_DEFAULT), 'PUBLICATION_JETON' => 'jeton-ci-test', 'STOCKAGE' => $stock, 'URL_PUBLIQUE' => 'https://jana.test']);
Db::migrer();
echo "Administration\n";
verifier('route admin sans session refusée', appel('GET', '/admin/clients')['code'] === 401);
verifier('mauvais mot de passe admin', appel('POST', '/admin/login', [], [], ['mdp' => 'faux'])['code'] === 401);
$tok = appel('POST', '/admin/login', [], [], ['mdp' => 'admin-secret'])['corps']['jeton'] ?? '';
$A = ['X-Admin' => $tok];
verifier('connexion admin', strlen($tok) === 48);
verifier('clé publique exposée (PEM)', str_contains(appel('GET', '/admin/tableau', [], $A)['corps']['cle_publique'], 'BEGIN PUBLIC KEY'));
$cl = appel('POST', '/admin/clients', [], $A, ['identifiant' => 'nour', 'mdp' => 'motdepasse1', 'nom' => 'Supérette Nour']);
verifier('client créé', $cl['code'] === 200);
verifier('identifiant « demo » réservé', appel('POST', '/admin/clients', [], $A, ['identifiant' => 'demo', 'mdp' => 'motdepasse1', 'nom' => 'x'])['code'] === 400);
verifier('mot de passe trop court refusé', appel('POST', '/admin/clients', [], $A, ['identifiant' => 'court', 'mdp' => '123', 'nom' => 'x'])['code'] === 400);
$offre = Db::un("SELECT * FROM offres WHERE nom = 'Standard'");
$lic = appel('POST', '/admin/licences', [], $A, ['client_id' => $cl['corps']['id'], 'offre_id' => $offre['id']]);
verifier('licence créée depuis une offre (5 postes)', $lic['code'] === 200 && (int) Db::un('SELECT places FROM licences WHERE id = ?', [$lic['corps']['id']])['places'] === 5);

echo "Activation par compte\n";
$m1 = 'machine-aaaa';
$r = appel('POST', '/licence/activer', [], [], ['identifiant' => 'nour', 'mdp' => 'faux', 'machine' => $m1]);
verifier('mauvais mot de passe client', $r['code'] === 401);
$r = appel('POST', '/licence/activer', [], [], ['identifiant' => 'nour', 'mdp' => 'motdepasse1', 'machine' => $m1, 'nom_pc' => 'CAISSE-1', 'version' => '0.4.0']);
verifier('activation réussie', $r['code'] === 200 && !empty($r['corps']['jeton']));
$charge = Jeton::verifier($r['corps']['jeton']);
verifier('jeton signé : places, client, machine', $charge['places'] === 5 && $charge['client'] === 'Supérette Nour' && $charge['machine'] === $m1 && $charge['id'] === 'L-' . $lic['corps']['id']);
$sortie = getenv('JANA_SORTIE') ?: $stock; @mkdir($sortie, 0777, true);
file_put_contents("$sortie/jeton.txt", $r['corps']['jeton']); file_put_contents("$sortie/pub.pem", Jeton::clePubliqueEnPem());
$jeton = $r['corps']['jeton'];
$autre = appel('POST', '/licence/activer', [], [], ['identifiant' => 'nour', 'mdp' => 'motdepasse1', 'machine' => 'machine-bbbb']);
verifier('même licence sur un autre PC refusée', $autre['code'] === 409);
appel('POST', '/admin/licences/liberer-pc', [], $A, ['id' => $lic['corps']['id']]);
verifier('après libération, le nouveau PC est accepté', appel('POST', '/licence/activer', [], [], ['identifiant' => 'nour', 'mdp' => 'motdepasse1', 'machine' => 'machine-bbbb'])['code'] === 200);
appel('POST', '/admin/licences/liberer-pc', [], $A, ['id' => $lic['corps']['id']]);
appel('POST', '/licence/activer', [], [], ['identifiant' => 'nour', 'mdp' => 'motdepasse1', 'machine' => $m1]);

echo "Démonstration\n";
$d = appel('POST', '/licence/activer', [], [], ['identifiant' => 'demo', 'mdp' => 'demo', 'machine' => $m1]);
$cd = Jeton::verifier($d['corps']['jeton'] ?? '');
verifier('demo / demo : jeton de démonstration de 20 min', $d['code'] === 200 && $cd['demo'] === true && $cd['duree_demo_min'] === 20);
appel('POST', '/admin/reglages', [], $A, ['demo_duree_min' => 45]);
verifier('durée de la démo réglable (45 min)', Jeton::verifier(appel('POST', '/licence/activer', [], [], ['identifiant' => 'demo', 'mdp' => 'demo', 'machine' => $m1])['corps']['jeton'])['duree_demo_min'] === 45);
verifier('durée hors limites refusée', appel('POST', '/admin/reglages', [], $A, ['demo_duree_min' => 9999])['code'] === 400);
verifier('mauvais mot de passe demo refusé', appel('POST', '/licence/activer', [], [], ['identifiant' => 'demo', 'mdp' => 'x', 'machine' => $m1], '10.0.0.9')['code'] === 401);
appel('POST', '/admin/reglages', [], $A, ['demo_actif' => false]);
verifier('démo désactivable', appel('POST', '/licence/activer', [], [], ['identifiant' => 'demo', 'mdp' => 'demo', 'machine' => $m1], '10.0.0.8')['code'] === 401);
appel('POST', '/admin/reglages', [], $A, ['demo_actif' => true, 'demo_duree_min' => 20]);
verifier('une démo ne peut ni sauvegarder ni mettre à jour', appel('GET', '/sauvegarde/etat', [], ['Authorization' => 'Bearer ' . $d['corps']['jeton']])['code'] === 401);

echo "Vérification quotidienne et révocation\n";
$v = appel('POST', '/licence/verifier', [], [], ['id' => $charge['id'], 'machine' => $m1, 'version' => '0.4.0', 'postes' => 3]);
verifier('renouvellement du jeton', $v['code'] === 200 && Jeton::verifier($v['corps']['jeton'])['places'] === 5);
verifier('nombre de postes noté', (int) Db::un('SELECT postes FROM activations WHERE licence_id = ?', [$lic['corps']['id']])['postes'] === 3);
verifier('mauvais PC : refusé', appel('POST', '/licence/verifier', [], [], ['id' => $charge['id'], 'machine' => 'autre'])['code'] === 409);
appel('POST', '/admin/licences/prolonger', [], $A, ['id' => $lic['corps']['id'], 'expire' => '2031-01-01']);
verifier('prolongation visible dans le jeton renouvelé', Jeton::verifier(appel('POST', '/licence/verifier', [], [], ['id' => $charge['id'], 'machine' => $m1])['corps']['jeton'])['expire'] === '2031-01-01');

echo "Espace de sauvegarde\n";
$H = ['Authorization' => 'Bearer ' . $jeton];
verifier('sans jeton valide : refusé', appel('GET', '/sauvegarde/etat', [], ['Authorization' => 'Bearer n.importe'])['code'] === 401);
$etat = appel('GET', '/sauvegarde/etat', [], $H)['corps'];
verifier('le pack dit ce qui est permis', $etat['copies_max'] === 30 && $etat['taille_max_mo'] === 100 && $etat['quota_mo'] === 1000);
verifier('dépôt d\'une copie', appel('POST', '/sauvegarde/depot', ['nom' => 'jana-2026-11-26.jbk'], $H, str_repeat('A', 5000))['code'] === 200);
verifier('nom invalide (traversée de dossier) refusé', appel('POST', '/sauvegarde/depot', ['nom' => '../evil.jbk'], $H, 'x')['code'] === 400);
verifier('liste', count(appel('GET', '/sauvegarde/liste', [], $H)['corps']) === 1);
$cle1 = appel('GET', '/sauvegarde/cle', [], $H);
verifier('clé de chiffrement générée pour la licence (43 caractères), jamais à saisir', $cle1['code'] === 200 && strlen($cle1['corps']['cle']) === 43);
verifier('la clé est stable : même clé à chaque demande', appel('GET', '/sauvegarde/cle', [], $H)['corps']['cle'] === $cle1['corps']['cle']);
verifier('sans licence : pas de clé', appel('GET', '/sauvegarde/cle', [], ['Authorization' => 'Bearer n.importe'])['code'] === 401);
verifier('une seconde copie remplace la première (une seule copie en ligne)', appel('POST', '/sauvegarde/depot', ['nom' => 'jana-2026-11-27.jbk'], $H, str_repeat('C', 4000))['code'] === 200
    && count(appel('GET', '/sauvegarde/liste', [], $H)['corps']) === 1 && appel('GET', '/sauvegarde/liste', [], $H)['corps'][0]['nom'] === 'jana-2026-11-27.jbk' && appel('GET', '/sauvegarde/telecharger', ['nom' => 'jana-2026-11-26.jbk'], $H)['code'] === 404);
$ladm = appel('GET', '/admin/licences', [], $A)['corps'];
verifier('l\'administration voit la date de la copie, jamais la clé dans la liste', !empty($ladm[0]['derniere_sauvegarde']) && !array_key_exists('cle_sauvegarde', $ladm[0]));
verifier('l\'administration peut télécharger la copie chiffrée', appel('GET', '/admin/sauvegarde/telecharger', ['licence' => $lic['corps']['id']], $A)['code'] === 200);
verifier('et retrouver la clé pour l\'assistance', appel('GET', '/admin/sauvegarde/cle', ['licence' => $lic['corps']['id']], $A)['corps']['cle'] === $cle1['corps']['cle']);
appel('POST', '/sauvegarde/depot', ['nom' => 'jana-2026-11-26.jbk'], $H, str_repeat('A', 5000));   // retour à l'état attendu par les contrôles suivants
$t = appel('GET', '/sauvegarde/telecharger', ['nom' => 'jana-2026-11-26.jbk'], $H);
verifier('téléchargement', $t['code'] === 200 && filesize($t['corps']['fichier']) === 5000);
Db::exec('UPDATE licences SET taille_max_mo = 1 WHERE id = ?', [$lic['corps']['id']]);
verifier('copie trop grosse refusée', appel('POST', '/sauvegarde/depot', ['nom' => 'jana-gros.jbk'], $H, str_repeat('B', 2 * 1048576))['code'] === 413);
Db::exec('UPDATE licences SET taille_max_mo = 100, quota_mo = 0 WHERE id = ?', [$lic['corps']['id']]);
verifier('quota dépassé refusé', appel('POST', '/sauvegarde/depot', ['nom' => 'jana-2026-11-27.jbk'], $H, 'x')['code'] === 413);
Db::exec('UPDATE licences SET quota_mo = 1000, expire = ? WHERE id = ?', ['2020-01-01', $lic['corps']['id']]);
verifier('licence expirée : dépôt suspendu (402)', appel('POST', '/sauvegarde/depot', ['nom' => 'jana-2026-11-28.jbk'], $H, 'x')['code'] === 402);
verifier('licence expirée : copies toujours téléchargeables', appel('GET', '/sauvegarde/telecharger', ['nom' => 'jana-2026-11-26.jbk'], $H)['code'] === 200);
Db::exec('UPDATE licences SET expire = ? WHERE id = ?', ['2031-01-01', $lic['corps']['id']]);
verifier('suppression', appel('DELETE', '/sauvegarde/supprimer', ['nom' => 'jana-2026-11-26.jbk'], $H)['code'] === 200 && count(appel('GET', '/sauvegarde/liste', [], $H)['corps']) === 0);

echo "Mises à jour signées\n";
$install = random_bytes(3000);
$p = appel('POST', '/admin/versions/televerser', ['version' => '0.5.0', 'canal' => 'stable', 'notes' => 'Vérificateur de prix'], $A, $install);
verifier('version publiée, empreinte calculée', $p['code'] === 200 && $p['corps']['sha256'] === hash('sha256', $install));
$v6 = appel('POST', '/admin/versions/televerser', ['version' => '0.6.0', 'canal' => 'pilote', 'notes' => 'Bêta'], $A, random_bytes(500));
$lv = appel('GET', '/admin/versions', [], $A)['corps'];
$id6 = $lv[array_search('0.6.0', array_column($lv, 'version'))]['id'];
verifier('téléchargement depuis l\'administration : contenu exact', hash('sha256', file_get_contents(appel('GET', '/admin/versions/telecharger', ['id' => $id6], $A)['corps']['fichier'])) === $v6['corps']['sha256']);
verifier('téléchargement sans session admin : refusé', appel('GET', '/admin/versions/telecharger', ['id' => $id6])['code'] === 401);
verifier('canal invalide : refusé', appel('POST', '/admin/versions/canal', [], $A, ['id' => $id6, 'canal' => 'n-importe-quoi'])['code'] === 400);
verifier('passage en stable', appel('POST', '/admin/versions/canal', [], $A, ['id' => $id6, 'canal' => 'stable'])['corps']['canal'] === 'stable');
verifier('la 0.6.0 est maintenant proposée aux clients stables', appel('GET', '/maj', ['version' => '0.4.0'], $H)['corps']['version'] === '0.6.0');
appel('POST', '/admin/versions/canal', [], $A, ['id' => $id6, 'canal' => 'pilote']);   // on la repasse en pilote pour la suite des tests
$mj = appel('GET', '/maj', ['version' => '0.4.0'], $H)['corps'];
verifier('un client stable reçoit la 0.5.0 (pas la bêta)', $mj['version'] === '0.5.0' && $mj['sha256'] === hash('sha256', $install));
file_put_contents("$sortie/maj.json", json_encode($mj));
verifier('déjà à jour : rien', appel('GET', '/maj', ['version' => '0.5.0'], $H)['corps'] === []);
$dl = appel('GET', '/maj/telecharger', ['v' => '0.5.0'], $H);
verifier('téléchargement de l\'installateur', $dl['code'] === 200 && hash_file('sha256', $dl['corps']['fichier']) === $mj['sha256']);
verifier('téléchargement sans licence refusé', appel('GET', '/maj/telecharger', ['v' => '0.5.0'])['code'] === 401);
$pil = appel('POST', '/admin/licences', [], $A, ['client_id' => $cl['corps']['id'], 'places' => 2, 'canal' => 'pilote', 'expire' => '2031-01-01']);
$tp = Jeton::signer(Service::charge(Db::un('SELECT * FROM licences WHERE id = ?', [$pil['corps']['id']]), 'Pilote', $m1));
verifier('un client pilote reçoit la bêta', appel('GET', '/maj', ['version' => '0.5.0', 'canal' => 'pilote'], ['Authorization' => 'Bearer ' . $tp])['corps']['version'] === '0.6.0');
echo "Publication automatique (atelier GitHub Actions)\n";
$installCi = random_bytes(800);
verifier('sans jeton : refusé', appel('POST', '/admin/versions/publier-ci', ['version' => '0.7.0'], [], $installCi)['code'] === 401);
verifier('mauvais jeton : refusé', appel('POST', '/admin/versions/publier-ci', ['version' => '0.7.0'], ['X-Publication' => 'faux'], $installCi)['code'] === 401);
$pci = appel('POST', '/admin/versions/publier-ci', ['version' => '0.7.0', 'canal' => 'stable', 'notes' => 'CI'], ['X-Publication' => 'jeton-ci-test'], $installCi);
verifier('bon jeton : publiée', $pci['code'] === 200 && $pci['corps']['sha256'] === hash('sha256', $installCi));
verifier('canal toujours forcé à pilote, même si « stable » demandé', $pci['corps']['canal'] === 'pilote');
verifier('un client stable ne reçoit jamais une version publiée par ce chemin', appel('GET', '/maj', ['version' => '0.6.0'], $H)['corps'] === []);

$f = appel('POST', '/admin/fictif', [], $A);
verifier('client fictif « essai complet » créé (offre la plus grande, canal pilote)', $f['code'] === 200 && strlen($f['corps']['mdp'] ?? '') === 12);
$fa = appel('POST', '/licence/activer', [], [], ['identifiant' => 'essai-complet', 'mdp' => $f['corps']['mdp'], 'machine' => 'm-fictif']);
verifier('et il s\'active comme un vrai client', $fa['code'] === 200 && Jeton::verifier($fa['corps']['jeton'])['places'] === 10);

echo "Nettoyage des versions\n";
foreach (['0.1.0', '0.2.0', '0.3.0'] as $vx) appel('POST', '/admin/versions/televerser', ['version' => $vx, 'canal' => 'stable', 'notes' => 'ancienne'], $A, random_bytes(400));
$ids = []; foreach (appel('GET', '/admin/versions', [], $A)['corps'] as $x) $ids[$x['version']] = $x['id'];
$dossierV = Config::stockage() . '/versions';
verifier('les installateurs sont stockés sur le serveur', is_file("$dossierV/Jana-Setup-0.1.0.exe"));
verifier('la version la plus récente ne se supprime pas', appel('POST', '/admin/versions/supprimer', [], $A, ['id' => $ids['0.7.0']])['code'] === 409);
verifier('celle que reçoivent les vrais clients (stable la plus récente) ne se supprime pas', appel('POST', '/admin/versions/supprimer', [], $A, ['id' => $ids['0.5.0']])['code'] === 409);
$sup = appel('POST', '/admin/versions/supprimer', [], $A, ['id' => $ids['0.1.0']]);
verifier('une version dépassée se supprime, avec son installateur', $sup['code'] === 200 && !is_file("$dossierV/Jana-Setup-0.1.0.exe") && !array_key_exists('0.1.0', array_column(appel('GET', '/admin/versions', [], $A)['corps'], 'id', 'version')));
verifier('version inconnue : 404', appel('POST', '/admin/versions/supprimer', [], $A, ['id' => 99999])['code'] === 404);
verifier('suppression sans session administrateur refusée', appel('POST', '/admin/versions/supprimer', [], [], ['id' => $ids['0.2.0']])['code'] === 401);
$net = appel('POST', '/admin/versions/nettoyer', [], $A, ['garder' => 1]);
$restantes = array_column(appel('GET', '/admin/versions', [], $A)['corps'], 'version');
sort($restantes);
verifier('nettoyage : seules restent la plus récente et la stable des clients', $net['code'] === 200 && $net['corps']['supprimees'] === 3 && $restantes === ['0.5.0', '0.7.0']);
verifier('et leurs installateurs sont effacés du serveur', !is_file("$dossierV/Jana-Setup-0.2.0.exe") && !is_file("$dossierV/Jana-Setup-0.3.0.exe") && is_file("$dossierV/Jana-Setup-0.7.0.exe") && !is_file("$dossierV/Jana-Setup-0.6.0.exe"));

echo "Révocation et limites\n";
appel('POST', '/admin/licences/revoquer', [], $A, ['id' => $lic['corps']['id'], 'revoquee' => true]);
verifier('licence révoquée : vérification → revoquee', (appel('POST', '/licence/verifier', [], [], ['id' => $charge['id'], 'machine' => $m1])['corps']['revoquee'] ?? false) === true);
verifier('licence révoquée : jeton refusé', appel('GET', '/sauvegarde/etat', [], $H)['code'] === 403);
for ($i = 0; $i < 9; $i++) appel('POST', '/licence/activer', [], [], ['identifiant' => 'nour', 'mdp' => 'mauvais' . $i, 'machine' => 'x'], '10.9.9.9');
verifier('force brute : bloqué après 8 essais', appel('POST', '/licence/activer', [], [], ['identifiant' => 'nour', 'mdp' => 'motdepasse1', 'machine' => 'x'], '10.9.9.9')['code'] === 429);
verifier('route inconnue', appel('GET', '/nimporte')['code'] === 404);

echo "En-têtes (hébergement sans getallheaders(Authorization))\n";
verifier('Authorization déjà présente : inchangée', Service::entetesCompletes(['Authorization' => 'Bearer X'], []) === ['Authorization' => 'Bearer X']);
verifier('absente de getallheaders(), reprise depuis HTTP_AUTHORIZATION', Service::entetesCompletes([], ['HTTP_AUTHORIZATION' => 'Bearer Y'])['Authorization'] === 'Bearer Y');
verifier('absente de getallheaders(), reprise depuis REDIRECT_HTTP_AUTHORIZATION (mod_rewrite)', Service::entetesCompletes([], ['REDIRECT_HTTP_AUTHORIZATION' => 'Bearer Z'])['Authorization'] === 'Bearer Z');
verifier('aucune des deux : en-têtes inchangés', Service::entetesCompletes(['X-Machine' => 'm'], []) === ['X-Machine' => 'm']);
verifier('la route /maj profite du repli : jeton valide malgré getallheaders() muet', appel('GET', '/maj', ['version' => '0.6.0'], Service::entetesCompletes([], ['HTTP_AUTHORIZATION' => 'Bearer ' . $fa['corps']['jeton']]))['code'] === 200);

echo "\n$ok réussis, $ko échec(s)\n";
exit($ko ? 1 : 0);
