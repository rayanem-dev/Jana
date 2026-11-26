<?php
declare(strict_types=1);
namespace Jana;

/** Base MySQL en production, SQLite pour les tests ; le même code SQL sert aux deux. */
final class Db
{
    private static ?\PDO $pdo = null;

    public static function pdo(): \PDO
    {
        if (self::$pdo) return self::$pdo;
        $dsn = Config::get('DB_DSN');
        if (!$dsn) $dsn = 'mysql:host=' . Config::get('DB_HOST', 'localhost') . ';dbname=' . Config::get('DB_NAME', 'jana') . ';charset=utf8mb4';
        self::$pdo = new \PDO($dsn, Config::get('DB_USER'), Config::get('DB_PASSWORD'), [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC]);
        return self::$pdo;
    }
    public static function reinitialiser(): void { self::$pdo = null; }
    public static function sqlite(): bool { return self::pdo()->getAttribute(\PDO::ATTR_DRIVER_NAME) === 'sqlite'; }

    public static function tout(string $sql, array $p = []): array { $s = self::pdo()->prepare($sql); $s->execute($p); return $s->fetchAll(); }
    public static function un(string $sql, array $p = []): ?array { $s = self::pdo()->prepare($sql); $s->execute($p); $r = $s->fetch(); return $r === false ? null : $r; }
    public static function exec(string $sql, array $p = []): int { $s = self::pdo()->prepare($sql); $s->execute($p); return $s->rowCount(); }
    public static function insert(string $sql, array $p = []): int { self::exec($sql, $p); return (int) self::pdo()->lastInsertId(); }

    public static function colonne(string $table, string $col): bool
    {
        if (self::sqlite()) { foreach (self::tout("PRAGMA table_info($table)") as $c) if ($c['name'] === $col) return true; return false; }
        return (bool) self::un('SHOW COLUMNS FROM ' . $table . ' LIKE ?', [$col]);
    }

    /** Crée les tables si elles n'existent pas (idempotent). */
    public static function migrer(): void
    {
        $pk = self::sqlite() ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT AUTO_INCREMENT PRIMARY KEY';
        $txt = self::sqlite() ? 'TEXT' : 'VARCHAR(255)';
        $ddl = [
            "CREATE TABLE IF NOT EXISTS offres (id $pk, nom $txt NOT NULL, places INT NOT NULL DEFAULT 1, quota_mo INT NOT NULL DEFAULT 200, copies_max INT NOT NULL DEFAULT 30, taille_max_mo INT NOT NULL DEFAULT 50, duree_jours INT NOT NULL DEFAULT 365)",
            "CREATE TABLE IF NOT EXISTS clients (id $pk, identifiant $txt NOT NULL UNIQUE, mdp_hash $txt NOT NULL, nom $txt NOT NULL, email $txt NULL, tel $txt NULL, actif INT NOT NULL DEFAULT 1, cree_le $txt NOT NULL)",
            "CREATE TABLE IF NOT EXISTS licences (id $pk, client_id INT NOT NULL, offre_id INT NULL, places INT NOT NULL, quota_mo INT NOT NULL, copies_max INT NOT NULL, taille_max_mo INT NOT NULL, expire $txt NOT NULL, revoquee INT NOT NULL DEFAULT 0, machine $txt NULL, tolerance_j INT NOT NULL DEFAULT 7, canal $txt NOT NULL DEFAULT 'stable', fictive INT NOT NULL DEFAULT 0, cree_le $txt NOT NULL, cle_sauvegarde $txt NULL)",
            "CREATE TABLE IF NOT EXISTS activations (id $pk, licence_id INT NOT NULL, machine $txt NOT NULL, nom_pc $txt NULL, ip $txt NULL, version $txt NULL, postes INT NULL, premiere $txt NOT NULL, derniere $txt NOT NULL)",
            "CREATE TABLE IF NOT EXISTS sauvegardes (id $pk, licence_id INT NOT NULL, nom $txt NOT NULL, taille INT NOT NULL, quand $txt NOT NULL)",
            "CREATE TABLE IF NOT EXISTS versions (id $pk, version $txt NOT NULL, canal $txt NOT NULL DEFAULT 'stable', notes TEXT NULL, fichier $txt NOT NULL, sha256 $txt NOT NULL, taille INT NOT NULL, signature TEXT NOT NULL, actif INT NOT NULL DEFAULT 1, publie_le $txt NOT NULL)",
            "CREATE TABLE IF NOT EXISTS reglages (cle $txt NOT NULL PRIMARY KEY, valeur TEXT NOT NULL)",
            "CREATE TABLE IF NOT EXISTS tentatives (id $pk, cle $txt NOT NULL, quand INT NOT NULL)",
            "CREATE TABLE IF NOT EXISTS sessions_admin (jeton $txt NOT NULL PRIMARY KEY, expire INT NOT NULL)",
        ];
        foreach ($ddl as $q) self::exec($q);
        // Bases créées avant l'ajout de la clé de sauvegarde par licence : colonne ajoutée une seule fois.
        if (!self::colonne('licences', 'cle_sauvegarde')) self::exec('ALTER TABLE licences ADD COLUMN cle_sauvegarde ' . $txt . ' NULL');
        if (!self::un('SELECT 1 AS x FROM offres LIMIT 1')) {
            foreach ([['Essentiel', 2, 200, 15, 30, 365], ['Standard', 5, 1000, 30, 100, 365], ['Pro', 10, 5000, 60, 300, 365]] as $o) {
                self::exec('INSERT INTO offres (nom, places, quota_mo, copies_max, taille_max_mo, duree_jours) VALUES (?,?,?,?,?,?)', $o);
            }
        }
        foreach (['demo_actif' => '1', 'demo_duree_min' => '20'] as $k => $v) {
            if (!self::un('SELECT 1 AS x FROM reglages WHERE cle = ?', [$k])) self::exec('INSERT INTO reglages (cle, valeur) VALUES (?,?)', [$k, $v]);
        }
    }
    public static function reglage(string $cle, string $defaut = ''): string { return self::un('SELECT valeur FROM reglages WHERE cle = ?', [$cle])['valeur'] ?? $defaut; }
}
