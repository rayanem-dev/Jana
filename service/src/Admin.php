<?php
declare(strict_types=1);
namespace Jana;

/** Administration (réservée au propriétaire) : clients, licences, offres, activations, versions, réglages de la démonstration. */
final class Admin
{
    public static function traiter(string $route, string $methode, array $q, array $e, string $corps, string $ip): array
    {
        $d = Service::lire($corps);
        if ($route === 'login' && $methode === 'POST') return self::login($d, $ip);
        // Publication automatique (atelier GitHub Actions) : jeton dédié, jamais le mot de passe administrateur ; voir publierCi().
        if ($route === 'versions/publier-ci' && $methode === 'POST') return self::publierCi($q, $e, $corps);
        self::exiger($e);

        switch (true) {
            case $route === 'tableau':
                return Service::json([
                    'clients' => (int) Db::un('SELECT COUNT(*) AS n FROM clients')['n'],
                    'licences_actives' => (int) Db::un('SELECT COUNT(*) AS n FROM licences WHERE revoquee = 0 AND expire >= ?', [gmdate('Y-m-d')])['n'],
                    'expirent_30j' => (int) Db::un('SELECT COUNT(*) AS n FROM licences WHERE revoquee = 0 AND expire BETWEEN ? AND ?', [gmdate('Y-m-d'), gmdate('Y-m-d', time() + 30 * 86400)])['n'],
                    'stockage_mo' => round((int) Db::un('SELECT COALESCE(SUM(taille),0) AS s FROM sauvegardes')['s'] / 1048576, 1),
                    'dernieres_activations' => Db::tout('SELECT a.derniere, a.version, a.postes, a.nom_pc, c.nom AS client, a.licence_id FROM activations a JOIN licences l ON l.id = a.licence_id JOIN clients c ON c.id = l.client_id ORDER BY a.derniere DESC LIMIT 15'),
                    'versions' => Db::tout('SELECT version, canal, actif, publie_le FROM versions ORDER BY id DESC LIMIT 5'),
                    'cle_publique' => Jeton::clePubliqueEnPem(),
                ]);
            case $route === 'offres' && $methode === 'GET': return Service::json(Db::tout('SELECT * FROM offres ORDER BY places'));
            case $route === 'offres' && $methode === 'POST': return self::offre($d);
            case $route === 'clients' && $methode === 'GET': return Service::json(self::clients());
            case $route === 'clients' && $methode === 'POST': return self::client($d);
            case $route === 'clients/mdp' && $methode === 'POST': return self::mdp($d);
            case $route === 'licences' && $methode === 'GET': return Service::json(self::licences());
            case $route === 'licences' && $methode === 'POST': return self::licence($d);
            case $route === 'licences/revoquer' && $methode === 'POST': Db::exec('UPDATE licences SET revoquee = ? WHERE id = ?', [empty($d['revoquee']) ? 0 : 1, (int) ($d['id'] ?? 0)]); return Service::json(['ok' => true]);
            case $route === 'licences/liberer-pc' && $methode === 'POST': Db::exec('UPDATE licences SET machine = NULL WHERE id = ?', [(int) ($d['id'] ?? 0)]); return Service::json(['ok' => true]);
            case $route === 'licences/prolonger' && $methode === 'POST': return self::prolonger($d);
            case $route === 'sauvegarde/telecharger' && $methode === 'GET': return self::telechargerSauvegarde((int) ($q['licence'] ?? 0));
            case $route === 'sauvegarde/cle' && $methode === 'GET': return self::cleSauvegarde((int) ($q['licence'] ?? 0));
            case $route === 'activations' && $methode === 'GET': return Service::json(Db::tout('SELECT * FROM activations WHERE licence_id = ? ORDER BY derniere DESC', [(int) ($q['licence_id'] ?? 0)]));
            case $route === 'fictif' && $methode === 'POST': return self::fictif();
            case $route === 'versions' && $methode === 'GET': return Service::json(Db::tout('SELECT id, version, canal, notes, sha256, taille, actif, publie_le FROM versions ORDER BY id DESC'));
            case $route === 'versions/televerser' && $methode === 'POST': return self::publier($q, $corps);
            case $route === 'versions/activer' && $methode === 'POST': Db::exec('UPDATE versions SET actif = ? WHERE id = ?', [empty($d['actif']) ? 0 : 1, (int) ($d['id'] ?? 0)]); return Service::json(['ok' => true]);
            case $route === 'versions/canal' && $methode === 'POST': return self::changerCanal($d);
            case $route === 'versions/supprimer' && $methode === 'POST': return self::supprimerVersion((int) ($d['id'] ?? 0));
            case $route === 'versions/nettoyer' && $methode === 'POST': return self::nettoyerVersions((int) ($d['garder'] ?? 3));
            case $route === 'versions/telecharger' && $methode === 'GET': return self::telechargerVersion((int) ($q['id'] ?? 0));
            case $route === 'reglages' && $methode === 'GET': return Service::json(['demo_actif' => Db::reglage('demo_actif', '1'), 'demo_duree_min' => Db::reglage('demo_duree_min', '20')]);
            case $route === 'reglages' && $methode === 'POST': return self::reglages($d);
        }
        throw new ErreurService('Route inconnue', 404);
    }

    private static function login(array $d, string $ip): array
    {
        Db::exec('DELETE FROM tentatives WHERE quand < ?', [time() - 900]);
        $cle = 'admin|' . $ip;
        if ((int) Db::un('SELECT COUNT(*) AS n FROM tentatives WHERE cle = ?', [$cle])['n'] >= 8) throw new ErreurService('Trop d\'essais : réessayez dans quelques minutes', 429);
        $hash = Config::get('ADMIN_HASH');
        if (!$hash || !password_verify((string) ($d['mdp'] ?? ''), $hash)) { Db::exec('INSERT INTO tentatives (cle, quand) VALUES (?,?)', [$cle, time()]); throw new ErreurService('Mot de passe incorrect', 401); }
        $j = bin2hex(random_bytes(24));
        Db::exec('DELETE FROM sessions_admin WHERE expire < ?', [time()]);
        Db::exec('INSERT INTO sessions_admin (jeton, expire) VALUES (?,?)', [$j, time() + 8 * 3600]);
        return Service::json(['jeton' => $j]);
    }
    private static function exiger(array $e): void
    {
        $j = (string) ($e['x-admin'] ?? '');
        if ($j === '' || !Db::un('SELECT 1 AS x FROM sessions_admin WHERE jeton = ? AND expire >= ?', [$j, time()])) throw new ErreurService('Session administrateur requise', 401);
    }

    private static function offre(array $d): array
    {
        $v = [(string) ($d['nom'] ?? ''), (int) ($d['places'] ?? 1), (int) ($d['quota_mo'] ?? 200), (int) ($d['copies_max'] ?? 30), (int) ($d['taille_max_mo'] ?? 50), (int) ($d['duree_jours'] ?? 365)];
        if ($v[0] === '' || $v[1] < 1) throw new ErreurService('Nom et nombre de postes obligatoires', 400);
        if (!empty($d['id'])) Db::exec('UPDATE offres SET nom = ?, places = ?, quota_mo = ?, copies_max = ?, taille_max_mo = ?, duree_jours = ? WHERE id = ?', [...$v, (int) $d['id']]);
        else Db::exec('INSERT INTO offres (nom, places, quota_mo, copies_max, taille_max_mo, duree_jours) VALUES (?,?,?,?,?,?)', $v);
        return Service::json(['ok' => true]);
    }
    private static function clients(): array
    {
        return Db::tout('SELECT c.id, c.identifiant, c.nom, c.email, c.tel, c.actif, c.cree_le, (SELECT COUNT(*) FROM licences l WHERE l.client_id = c.id) AS licences FROM clients c ORDER BY c.id DESC');
    }
    private static function client(array $d): array
    {
        $id = trim((string) ($d['identifiant'] ?? '')); $mdp = (string) ($d['mdp'] ?? ''); $nom = trim((string) ($d['nom'] ?? ''));
        if (strlen($id) < 3 || strtolower($id) === 'demo') throw new ErreurService('Identifiant invalide (3 caractères, et « demo » est réservé)', 400);
        if (strlen($mdp) < 8) throw new ErreurService('Mot de passe : 8 caractères au moins', 400);
        if ($nom === '') throw new ErreurService('Nom obligatoire', 400);
        if (Db::un('SELECT 1 AS x FROM clients WHERE identifiant = ?', [$id])) throw new ErreurService('Cet identifiant existe déjà', 409);
        $n = Db::insert('INSERT INTO clients (identifiant, mdp_hash, nom, email, tel, cree_le) VALUES (?,?,?,?,?,?)', [$id, password_hash($mdp, PASSWORD_DEFAULT), $nom, $d['email'] ?? null, $d['tel'] ?? null, Service::maintenant()]);
        return Service::json(['id' => $n]);
    }
    private static function mdp(array $d): array
    {
        if (strlen((string) ($d['mdp'] ?? '')) < 8) throw new ErreurService('Mot de passe : 8 caractères au moins', 400);
        Db::exec('UPDATE clients SET mdp_hash = ? WHERE id = ?', [password_hash((string) $d['mdp'], PASSWORD_DEFAULT), (int) ($d['id'] ?? 0)]);
        return Service::json(['ok' => true]);
    }
    /** Copie chiffrée de la licence (assistance : le client peut aussi la télécharger lui-même, déchiffrée, depuis Jana). */
    private static function telechargerSauvegarde(int $id): array
    {
        $x = Db::un('SELECT nom FROM sauvegardes WHERE licence_id = ? ORDER BY id DESC', [$id]);
        $f = $x ? Config::stockage() . '/sauvegardes/' . $id . '/' . basename($x['nom']) : '';
        if (!$x || !is_file($f)) throw new ErreurService('Aucune sauvegarde pour cette licence', 404);
        return [200, ['Content-Type' => 'application/octet-stream', 'Content-Length' => (string) filesize($f), 'Content-Disposition' => 'attachment; filename="' . basename($x['nom']) . '"'], ['fichier' => $f]];
    }

    /** Fait passer une version publiée d'un canal à l'autre (ex. « pilote » → « stable », après test sur un Windows réel). */
    private static function changerCanal(array $d): array
    {
        $canal = ($d['canal'] ?? '') === 'stable' ? 'stable' : (($d['canal'] ?? '') === 'pilote' ? 'pilote' : null);
        if (!$canal) throw new ErreurService('Canal invalide (stable ou pilote)', 400);
        $id = (int) ($d['id'] ?? 0);
        if (!Db::un('SELECT id FROM versions WHERE id = ?', [$id])) throw new ErreurService('Version introuvable', 404);
        Db::exec('UPDATE versions SET canal = ? WHERE id = ?', [$canal, $id]);
        return Service::json(['ok' => true, 'canal' => $canal]);
    }

    /** Téléchargement de l'installateur depuis l'administration (pour le test sur un Windows réel avant de passer en stable). */
    private static function telechargerVersion(int $id): array
    {
        $x = Db::un('SELECT fichier FROM versions WHERE id = ?', [$id]);
        $f = $x ? Config::stockage() . '/versions/' . basename($x['fichier']) : '';
        if (!$x || !is_file($f)) throw new ErreurService('Installateur introuvable', 404);
        return [200, ['Content-Type' => 'application/octet-stream', 'Content-Length' => (string) filesize($f), 'Content-Disposition' => 'attachment; filename="' . basename($x['fichier']) . '"'], ['fichier' => $f]];
    }
    /** Clé de chiffrement de la licence, pour l'assistance (outils/dechiffrer-sauvegarde.mjs). Jamais affichée dans les listes. */
    private static function cleSauvegarde(int $id): array
    {
        $l = Db::un('SELECT cle_sauvegarde FROM licences WHERE id = ?', [$id]);
        if (!$l) throw new ErreurService('Licence introuvable', 404);
        return Service::json(['cle' => $l['cle_sauvegarde'] ?: null]);
    }

    /** Versions qu'on ne supprime jamais : la plus récente (tous canaux) et celle que reçoivent les vrais clients (stable, active). */
    private static function versionsProtegees(): array
    {
        $toutes = Db::tout('SELECT id, version, canal, actif FROM versions');
        usort($toutes, fn ($a, $b) => version_compare($b['version'], $a['version']));
        $p = [];
        if ($toutes) $p[] = (int) $toutes[0]['id'];
        foreach ($toutes as $x) if ($x['canal'] === 'stable' && (int) $x['actif'] === 1) { $p[] = (int) $x['id']; break; }
        return array_values(array_unique($p));
    }
    /** Efface la ligne et l'installateur stocké ; renvoie l'espace libéré en octets. */
    private static function effacerVersion(array $x): int
    {
        $f = Config::stockage() . '/versions/' . basename((string) $x['fichier']);
        $t = is_file($f) ? (int) filesize($f) : 0;
        if (is_file($f)) @unlink($f);
        Db::exec('DELETE FROM versions WHERE id = ?', [(int) $x['id']]);
        return $t;
    }
    /** Supprime une version dépassée (définitif : « Retirer » la masque sans l'effacer). */
    private static function supprimerVersion(int $id): array
    {
        $x = Db::un('SELECT * FROM versions WHERE id = ?', [$id]);
        if (!$x) throw new ErreurService('Version introuvable', 404);
        if (in_array($id, self::versionsProtegees(), true)) throw new ErreurService('La version ' . $x['version'] . ' est la plus récente ou celle que reçoivent les vrais clients : elle ne peut pas être supprimée (utilisez « Retirer » pour la masquer).', 409);
        $t = self::effacerVersion($x);
        return Service::json(['ok' => true, 'version' => $x['version'], 'libere_mo' => round($t / 1048576, 1)]);
    }
    /** Garde les N versions les plus récentes (au moins 1) plus les versions protégées ; supprime toutes les autres. */
    private static function nettoyerVersions(int $garder): array
    {
        $garder = max(1, $garder);
        $toutes = Db::tout('SELECT * FROM versions');
        usort($toutes, fn ($a, $b) => version_compare($b['version'], $a['version']));
        $gardees = array_merge(self::versionsProtegees(), array_map(fn ($x) => (int) $x['id'], array_slice($toutes, 0, $garder)));
        $n = 0; $libere = 0;
        foreach ($toutes as $x) { if (in_array((int) $x['id'], $gardees, true)) continue; $libere += self::effacerVersion($x); $n++; }
        return Service::json(['ok' => true, 'supprimees' => $n, 'libere_mo' => round($libere / 1048576, 1)]);
    }

    private static function licences(): array
    {
        $rows = Db::tout('SELECT l.*, c.nom AS client, c.identifiant, (SELECT MAX(derniere) FROM activations a WHERE a.licence_id = l.id) AS derniere_verif, (SELECT COALESCE(SUM(taille),0) FROM sauvegardes s WHERE s.licence_id = l.id) AS utilise, (SELECT MAX(quand) FROM sauvegardes s2 WHERE s2.licence_id = l.id) AS derniere_sauvegarde FROM licences l JOIN clients c ON c.id = l.client_id ORDER BY l.id DESC');
        foreach ($rows as &$r) unset($r['cle_sauvegarde']);        // la clé de chiffrement ne circule jamais dans les listes
        return $rows;
    }
    /** Nouvelle licence pour un client : d'après une offre (places, espace, durée), avec réglages possibles. */
    private static function licence(array $d): array
    {
        $o = !empty($d['offre_id']) ? Db::un('SELECT * FROM offres WHERE id = ?', [(int) $d['offre_id']]) : null;
        if (!Db::un('SELECT 1 AS x FROM clients WHERE id = ?', [(int) ($d['client_id'] ?? 0)])) throw new ErreurService('Client introuvable', 404);
        $places = (int) ($d['places'] ?? ($o['places'] ?? 0)); if ($places < 1) throw new ErreurService('Nombre de postes obligatoire', 400);
        $expire = (string) ($d['expire'] ?? gmdate('Y-m-d', time() + (int) ($o['duree_jours'] ?? 365) * 86400));
        $canal = ($d['canal'] ?? 'stable') === 'pilote' ? 'pilote' : 'stable';
        $n = Db::insert('INSERT INTO licences (client_id, offre_id, places, quota_mo, copies_max, taille_max_mo, expire, tolerance_j, canal, fictive, cree_le) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [(int) $d['client_id'], $o['id'] ?? null, $places, (int) ($d['quota_mo'] ?? ($o['quota_mo'] ?? 200)), (int) ($d['copies_max'] ?? ($o['copies_max'] ?? 30)), (int) ($d['taille_max_mo'] ?? ($o['taille_max_mo'] ?? 50)), $expire, (int) ($d['tolerance_j'] ?? 7), $canal, empty($d['fictive']) ? 0 : 1, Service::maintenant()]);
        return Service::json(['id' => $n, 'expire' => $expire]);
    }
    private static function prolonger(array $d): array
    {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($d['expire'] ?? ''))) throw new ErreurService('Date invalide (AAAA-MM-JJ)', 400);
        Db::exec('UPDATE licences SET expire = ? WHERE id = ?', [$d['expire'], (int) ($d['id'] ?? 0)]);
        return Service::json(['ok' => true]);
    }
    /** Compte et licence « client fictif » pour essayer toutes les fonctions (offre Pro, 1 an, canal pilote). */
    private static function fictif(): array
    {
        $c = Db::un("SELECT id FROM clients WHERE identifiant = 'essai-complet'");
        $mdp = null;
        if (!$c) {
            $mdp = bin2hex(random_bytes(6));
            $cid = Db::insert('INSERT INTO clients (identifiant, mdp_hash, nom, cree_le) VALUES (?,?,?,?)', ['essai-complet', password_hash($mdp, PASSWORD_DEFAULT), 'Client fictif (essai complet)', Service::maintenant()]);
        } else $cid = (int) $c['id'];
        if (!Db::un('SELECT 1 AS x FROM licences WHERE client_id = ? AND fictive = 1', [$cid])) {
            $o = Db::un('SELECT * FROM offres ORDER BY places DESC LIMIT 1');
            Db::exec('INSERT INTO licences (client_id, offre_id, places, quota_mo, copies_max, taille_max_mo, expire, tolerance_j, canal, fictive, cree_le) VALUES (?,?,?,?,?,?,?,?,?,1,?)', [$cid, $o['id'], $o['places'], $o['quota_mo'], $o['copies_max'], $o['taille_max_mo'], gmdate('Y-m-d', time() + 365 * 86400), 30, 'pilote', Service::maintenant()]);
        }
        return Service::json(['identifiant' => 'essai-complet', 'mdp' => $mdp, 'note' => $mdp ? 'Notez ce mot de passe : il ne sera plus affiché.' : 'Compte déjà créé (mot de passe inchangé : modifiez-le dans Clients).']);
    }
    /** Publication d'une version depuis l'administration (humain, session X-Admin) : le propriétaire choisit le canal. */
    private static function publier(array $q, string $corps): array { return self::enregistrerVersion($q, $corps, null); }

    /**
     * Publication automatique depuis l'atelier GitHub Actions, après un installateur fabriqué et testé sur Windows
     * (voir .github/workflows/build-windows.yml). Authentification par un jeton dédié (réglage PUBLICATION_JETON),
     * jamais le mot de passe administrateur. Le canal est **toujours forcé à « pilote »** : un client « stable »
     * (donc tout vrai client, sauf ceux volontairement mis au pilote) ne reçoit jamais une version publiée ainsi ;
     * le propriétaire reste seul à décider, dans l'administration, quand une version passe en stable.
     */
    private static function publierCi(array $q, array $e, string $corps): array
    {
        $jeton = (string) Config::get('PUBLICATION_JETON', '');
        $recu = (string) ($e['x-publication'] ?? '');
        if ($jeton === '' || $recu === '' || !hash_equals($jeton, $recu)) throw new ErreurService('Jeton de publication invalide', 401);
        return self::enregistrerVersion($q, $corps, 'pilote');
    }

    /** Commun aux deux publications ci-dessus : installateur reçu, empreinte calculée, puis signée avec la clé secrète. */
    private static function enregistrerVersion(array $q, string $corps, ?string $canalForce): array
    {
        $v = (string) ($q['version'] ?? '');
        if (!preg_match('/^\d+\.\d+\.\d+$/', $v)) throw new ErreurService('Version invalide (ex. 0.5.0)', 400);
        if ($corps === '') throw new ErreurService('Fichier vide', 400);
        $canal = $canalForce ?? (($q['canal'] ?? 'stable') === 'pilote' ? 'pilote' : 'stable');
        $dir = Config::stockage() . '/versions'; if (!is_dir($dir)) mkdir($dir, 0700, true);
        $nom = "Jana-Setup-$v.exe"; file_put_contents("$dir/$nom", $corps, LOCK_EX);
        $sha = hash('sha256', $corps);
        Db::exec('DELETE FROM versions WHERE version = ?', [$v]);
        Db::exec('INSERT INTO versions (version, canal, notes, fichier, sha256, taille, signature, actif, publie_le) VALUES (?,?,?,?,?,?,?,1,?)', [$v, $canal, (string) ($q['notes'] ?? ''), $nom, $sha, strlen($corps), Jeton::signerMaj($v, $sha), Service::maintenant()]);
        return Service::json(['version' => $v, 'sha256' => $sha, 'canal' => $canal]);
    }
    private static function reglages(array $d): array
    {
        if (isset($d['demo_duree_min'])) { $m = (int) $d['demo_duree_min']; if ($m < 1 || $m > 240) throw new ErreurService('Durée de la démonstration : 1 à 240 minutes', 400); Db::exec('UPDATE reglages SET valeur = ? WHERE cle = ?', [(string) $m, 'demo_duree_min']); }
        if (isset($d['demo_actif'])) Db::exec('UPDATE reglages SET valeur = ? WHERE cle = ?', [$d['demo_actif'] ? '1' : '0', 'demo_actif']);
        return Service::json(['ok' => true]);
    }
}
