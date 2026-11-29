<?php
declare(strict_types=1);
namespace Jana;

/**
 * Service Jana : licences (activation par compte, vérification quotidienne, révocation), mises à jour signées,
 * espace de sauvegarde par client. `traiter()` ne touche ni à l'environnement web ni à `exit` : testable en ligne de commande.
 * Réponse : [code HTTP, en-têtes, corps] — le corps est un tableau (JSON), une chaîne (octets) ou un chemin de fichier via 'fichier'.
 */
final class Service
{
    private const TENTATIVES_MAX = 8;
    private const FENETRE = 900;

    /**
     * Complète les en-têtes avec l'Authorization quand `getallheaders()` ne la rapporte pas (PHP-FPM/FastCGI courant
     * sur l'hébergement mutualisé : l'en-tête n'est pas transmise par défaut à PHP, même si le navigateur l'envoie
     * bien). Sans ce repli, toute route protégée par un jeton (mises à jour, sauvegarde Internet) refuse tout le
     * monde avec « Licence inconnue », même une licence valide.
     */
    public static function entetesCompletes(array $entetes, array $serveur): array
    {
        foreach ($entetes as $k => $v) { if (strcasecmp($k, 'Authorization') === 0 && $v !== '') return $entetes; }
        $auth = $serveur['HTTP_AUTHORIZATION'] ?? $serveur['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if ($auth !== '') $entetes['Authorization'] = $auth;
        return $entetes;
    }

    public static function traiter(string $methode, string $chemin, array $query, array $entetes, string $corps, string $ip = '0.0.0.0'): array
    {
        $e = array_change_key_case($entetes, CASE_LOWER);
        try {
            $route = '/' . trim($chemin, '/');
            if ($route === '/licence/activer' && $methode === 'POST') return self::json(self::activer(self::lire($corps), $ip));
            if ($route === '/licence/verifier' && $methode === 'POST') return self::json(self::verifier(self::lire($corps), $ip));
            if ($route === '/maj' && $methode === 'GET') return self::json(self::maj($query, $e));
            if ($route === '/maj/telecharger' && $methode === 'GET') return self::telechargerMaj($query, $e);
            if (str_starts_with($route, '/sauvegarde/')) return self::sauvegarde(substr($route, 12), $methode, $query, $e, $corps);
            if (str_starts_with($route, '/admin/')) return Admin::traiter(substr($route, 7), $methode, $query, $e, $corps, $ip);
            return self::json(['erreur' => 'Route inconnue'], 404);
        } catch (ErreurService $x) {
            return self::json(['erreur' => $x->getMessage()], $x->getCode());
        }
    }

    public static function json(array $o, int $code = 200): array { return [$code, ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'no-store'], $o]; }
    public static function lire(string $corps): array { $d = json_decode($corps, true); return is_array($d) ? $d : []; }
    public static function maintenant(): string { return gmdate('Y-m-d\TH:i:s\Z'); }

    // ------------------------------------------------------------------ anti force brute
    private static function limiter(string $cle): void
    {
        Db::exec('DELETE FROM tentatives WHERE quand < ?', [time() - self::FENETRE]);
        $n = (int) (Db::un('SELECT COUNT(*) AS n FROM tentatives WHERE cle = ?', [$cle])['n'] ?? 0);
        if ($n >= self::TENTATIVES_MAX) throw new ErreurService('Trop d\'essais : réessayez dans quelques minutes', 429);
    }
    private static function echec(string $cle): void { Db::exec('INSERT INTO tentatives (cle, quand) VALUES (?,?)', [$cle, time()]); }

    // ------------------------------------------------------------------ licences
    /** Charge de jeton d'une licence liée à un PC. */
    public static function charge(array $l, string $client, string $machine): array
    {
        return ['id' => 'L-' . $l['id'], 'client' => $client, 'places' => (int) $l['places'], 'expire' => $l['expire'], 'machine' => $machine,
            'tolerance_j' => (int) $l['tolerance_j'], 'canal' => $l['canal'], 'emis' => self::maintenant()];
    }

    /** Connexion d'un client avec son identifiant et son mot de passe ; `demo` / `demo` ouvre la démonstration. */
    private static function activer(array $d, string $ip): array
    {
        $id = trim((string) ($d['identifiant'] ?? '')); $mdp = (string) ($d['mdp'] ?? ''); $machine = substr((string) ($d['machine'] ?? ''), 0, 64);
        if ($id === '' || $machine === '') throw new ErreurService('Identifiant et machine obligatoires', 400);
        $cle = 'activer|' . $ip . '|' . strtolower($id); self::limiter($cle);
        if (strtolower($id) === 'demo') {
            if ($mdp !== 'demo' || Db::reglage('demo_actif', '1') !== '1') { self::echec($cle); throw new ErreurService('Identifiant ou mot de passe incorrect', 401); }
            $duree = max(1, (int) Db::reglage('demo_duree_min', '20'));
            return ['jeton' => Jeton::signer(['id' => 'DEMO', 'client' => 'Démonstration', 'demo' => true, 'duree_demo_min' => $duree, 'places' => 1, 'machine' => $machine, 'expire' => gmdate('Y-m-d', time() + 86400), 'tolerance_j' => 1, 'canal' => 'stable', 'emis' => self::maintenant()]), 'demo' => true, 'duree_demo_min' => $duree];
        }
        $c = Db::un('SELECT * FROM clients WHERE identifiant = ? AND actif = 1', [$id]);
        if (!$c || !password_verify($mdp, $c['mdp_hash'])) { self::echec($cle); throw new ErreurService('Identifiant ou mot de passe incorrect', 401); }
        $l = Db::un('SELECT * FROM licences WHERE client_id = ? AND revoquee = 0 ORDER BY expire DESC, id DESC LIMIT 1', [$c['id']]);
        if (!$l) throw new ErreurService('Aucune licence active pour ce compte : contactez JawlaDev', 403);
        if ($l['expire'] < gmdate('Y-m-d')) throw new ErreurService('Licence expirée le ' . $l['expire'] . ' : renouvelez votre abonnement', 403);
        if (!empty($l['machine']) && $l['machine'] !== $machine) throw new ErreurService('Cette licence est déjà activée sur un autre PC : demandez sa réactivation à JawlaDev', 409);
        if (empty($l['machine'])) Db::exec('UPDATE licences SET machine = ? WHERE id = ?', [$machine, $l['id']]);
        self::noter($l['id'], $machine, (string) ($d['nom_pc'] ?? ''), $ip, (string) ($d['version'] ?? ''), null);
        return ['jeton' => Jeton::signer(self::charge($l, $c['nom'], $machine)), 'client' => $c['nom'], 'places' => (int) $l['places'], 'expire' => $l['expire']];
    }

    /** Vérification quotidienne : renouvelle le jeton, ou annonce une révocation. Reçoit seulement id, machine, version, nombre de postes. */
    private static function verifier(array $d, string $ip): array
    {
        $idLic = (int) preg_replace('/\D/', '', (string) ($d['id'] ?? '')); $machine = (string) ($d['machine'] ?? '');
        $l = Db::un('SELECT l.*, c.nom AS client_nom, c.actif AS client_actif FROM licences l JOIN clients c ON c.id = l.client_id WHERE l.id = ?', [$idLic]);
        if (!$l) throw new ErreurService('Licence inconnue', 404);
        if ($l['revoquee'] || !$l['client_actif']) return ['revoquee' => true];
        if (!empty($l['machine']) && $l['machine'] !== $machine) throw new ErreurService('Licence liée à un autre PC', 409);
        self::noter($l['id'], $machine, '', $ip, (string) ($d['version'] ?? ''), isset($d['postes']) ? (int) $d['postes'] : null);
        return ['jeton' => Jeton::signer(self::charge($l, $l['client_nom'], $machine))];
    }

    private static function noter(int|string $licence, string $machine, string $nomPc, string $ip, string $version, ?int $postes): void
    {
        $a = Db::un('SELECT id FROM activations WHERE licence_id = ? AND machine = ?', [$licence, $machine]);
        $maint = self::maintenant();
        if ($a) Db::exec('UPDATE activations SET derniere = ?, ip = ?, version = ?, postes = COALESCE(?, postes), nom_pc = COALESCE(NULLIF(?, \'\'), nom_pc) WHERE id = ?', [$maint, $ip, $version, $postes, $nomPc, $a['id']]);
        else Db::exec('INSERT INTO activations (licence_id, machine, nom_pc, ip, version, postes, premiere, derniere) VALUES (?,?,?,?,?,?,?,?)', [$licence, $machine, $nomPc, $ip, $version, $postes, $maint, $maint]);
    }

    /** Licence d'après le jeton Bearer (signature vérifiée, licence non révoquée). Les démos n'ont ni mise à jour ni sauvegarde. */
    public static function licenceDuJeton(array $e): array
    {
        $j = preg_replace('/^Bearer\s+/i', '', $e['authorization'] ?? '');
        $c = $j ? Jeton::verifier($j) : null;
        if (!$c || !empty($c['demo'])) throw new ErreurService('Licence inconnue', 401);
        $l = Db::un('SELECT l.*, c.nom AS client_nom FROM licences l JOIN clients c ON c.id = l.client_id WHERE l.id = ?', [(int) preg_replace('/\D/', '', (string) $c['id'])]);
        if (!$l || $l['revoquee']) throw new ErreurService('Licence désactivée', 403);
        return $l;
    }
    private static function actuelle(array $l): bool { return $l['expire'] >= gmdate('Y-m-d'); }

    // ------------------------------------------------------------------ mises à jour
    private static function maj(array $q, array $e): array
    {
        $l = self::licenceDuJeton($e);
        $canal = ($q['canal'] ?? $l['canal']) === 'pilote' && $l['canal'] === 'pilote' ? 'pilote' : 'stable';       // un client « stable » ne reçoit jamais le canal pilote
        $v = Db::tout("SELECT * FROM versions WHERE actif = 1 AND (canal = 'stable' OR canal = ?) ORDER BY id DESC", [$canal]);
        $courante = (string) ($q['version'] ?? '0.0.0');
        foreach ($v as $x) {
            if (version_compare($x['version'], $courante, '>')) {
                return ['version' => $x['version'], 'notes' => (string) $x['notes'], 'url' => Config::get('URL_PUBLIQUE', 'https://jana.jawladev.com') . '/api/maj/telecharger?v=' . urlencode($x['version']),
                    'sha256' => $x['sha256'], 'taille' => (int) $x['taille'], 'signature' => $x['signature']];
            }
        }
        return [];
    }
    private static function telechargerMaj(array $q, array $e): array
    {
        self::licenceDuJeton($e);        // une licence expirée peut toujours télécharger les corrections
        $x = Db::un('SELECT * FROM versions WHERE version = ? AND actif = 1', [(string) ($q['v'] ?? '')]);
        $f = $x ? Config::stockage() . '/versions/' . basename($x['fichier']) : '';
        if (!$x || !is_file($f)) throw new ErreurService('Version introuvable', 404);
        return [200, ['Content-Type' => 'application/octet-stream', 'Content-Length' => (string) filesize($f)], ['fichier' => $f]];
    }

    // ------------------------------------------------------------------ sauvegardes (espace du client)
    private static function dossier(array $l): string { $d = Config::stockage() . '/sauvegardes/' . (int) $l['id']; if (!is_dir($d)) mkdir($d, 0700, true); return $d; }
    private static function nomValide(string $n): bool { return (bool) preg_match('/^jana-[\w.-]+\.jbk$/', $n); }
    private static function utilise(array $l): int { return (int) (Db::un('SELECT COALESCE(SUM(taille),0) AS s FROM sauvegardes WHERE licence_id = ?', [$l['id']])['s'] ?? 0); }

    private static function sauvegarde(string $action, string $methode, array $q, array $e, string $corps): array
    {
        $l = self::licenceDuJeton($e);
        $nom = (string) ($q['nom'] ?? '');
        // Clé de chiffrement propre à la licence : le client n'a rien à saisir ni à retenir ; elle suit son compte.
        if ($action === 'cle') {
            if (empty($l['cle_sauvegarde'])) { $k = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '='); Db::exec('UPDATE licences SET cle_sauvegarde = ? WHERE id = ? AND (cle_sauvegarde IS NULL OR cle_sauvegarde = ?)', [$k, $l['id'], '']); $l = Db::un('SELECT * FROM licences WHERE id = ?', [$l['id']]); }
            return self::json(['cle' => $l['cle_sauvegarde']]);
        }
        if ($action === 'etat') return self::json(['quota_mo' => (int) $l['quota_mo'], 'utilise_mo' => round(self::utilise($l) / 1048576, 1), 'copies_max' => (int) $l['copies_max'], 'taille_max_mo' => (int) $l['taille_max_mo']]);
        if ($action === 'liste') return self::json(array_map(fn ($x) => ['nom' => $x['nom'], 'taille' => (int) $x['taille'], 'quand' => $x['quand']], Db::tout('SELECT nom, taille, quand FROM sauvegardes WHERE licence_id = ? ORDER BY nom DESC', [$l['id']])));
        if (!self::nomValide($nom)) throw new ErreurService('Nom de fichier invalide', 400);
        $f = self::dossier($l) . '/' . $nom;
        if ($action === 'depot' && $methode === 'POST') {
            if (!self::actuelle($l)) throw new ErreurService('Licence expirée : le dépôt est suspendu (vos copies restent téléchargeables)', 402);
            $t = strlen($corps);
            if ($t === 0) throw new ErreurService('Fichier vide', 400);
            if ($t > $l['taille_max_mo'] * 1048576) throw new ErreurService('Cette copie dépasse la taille permise par votre offre (' . $l['taille_max_mo'] . ' Mo)', 413);
            // Une seule copie en ligne par client : la nouvelle remplace l'ancienne (espace limité). On ne compte donc que la nouvelle.
            if ($t > $l['quota_mo'] * 1048576) throw new ErreurService('Espace de sauvegarde plein pour votre offre (' . $l['quota_mo'] . ' Mo)', 413);
            $tmp = $f . '.part';
            file_put_contents($tmp, $corps, LOCK_EX);
            foreach (Db::tout('SELECT nom FROM sauvegardes WHERE licence_id = ?', [$l['id']]) as $x) { $g = self::dossier($l) . '/' . basename($x['nom']); if ($g !== $f && is_file($g)) @unlink($g); }
            rename($tmp, $f);
            Db::exec('DELETE FROM sauvegardes WHERE licence_id = ?', [$l['id']]);
            Db::exec('INSERT INTO sauvegardes (licence_id, nom, taille, quand) VALUES (?,?,?,?)', [$l['id'], $nom, $t, self::maintenant()]);
            return self::json(['ok' => true]);
        }
        if ($action === 'telecharger') {
            if (!is_file($f)) throw new ErreurService('Copie introuvable', 404);
            return [200, ['Content-Type' => 'application/octet-stream', 'Content-Length' => (string) filesize($f)], ['fichier' => $f]];
        }
        if ($action === 'supprimer' && $methode === 'DELETE') { @unlink($f); Db::exec('DELETE FROM sauvegardes WHERE licence_id = ? AND nom = ?', [$l['id'], $nom]); return self::json(['ok' => true]); }
        throw new ErreurService('Route inconnue', 404);
    }
}

final class ErreurService extends \RuntimeException
{
    public function __construct(string $message, int $code = 400) { parent::__construct($message, $code); }
}
