<?php
declare(strict_types=1);
namespace Jana;

/** Réglages du service : fichier config.php (écrit au déploiement, refusé par le serveur web) ou variables d'environnement. */
final class Config
{
    private static ?array $c = null;

    public static function charger(?array $surcharge = null): void
    {
        $fichier = __DIR__ . '/../config.php';
        self::$c = $surcharge ?? (is_file($fichier) ? (require $fichier) : []);
    }
    public static function get(string $cle, ?string $defaut = null): ?string
    {
        if (self::$c === null) self::charger();
        $v = self::$c[$cle] ?? getenv($cle);
        return ($v === false || $v === null || $v === '') ? $defaut : (string) $v;
    }
    public static function stockage(): string
    {
        $d = self::get('STOCKAGE', __DIR__ . '/../stockage');
        if (!is_dir($d)) mkdir($d, 0700, true);
        return rtrim($d, '/');
    }
}
