<?php
declare(strict_types=1);
namespace Jana;

/**
 * Jetons de licence et signatures de mises à jour : Ed25519 (libsodium), au format lu par l'application Jana
 * (base64url(JSON) + "." + base64url(signature)). La clé secrète (PEM PKCS#8 produit par outils/licence-cles.mjs) reste sur ce serveur.
 */
final class Jeton
{
    private static function b64(string $x): string { return rtrim(strtr(base64_encode($x), '+/', '-_'), '='); }
    private static function deb64(string $x): string { return (string) base64_decode(strtr($x, '-_', '+/')); }

    /** Clé secrète de 64 octets (graine + clé publique) tirée du PEM PKCS#8. */
    private static function cle(): string
    {
        $pem = Config::get('LICENCE_CLE_SECRETE');
        if (!$pem) throw new \RuntimeException('Clé de licence absente');
        $der = base64_decode(preg_replace('/-----[^-]+-----|\s+/', '', $pem));
        $graine = substr($der, -32);
        return sodium_crypto_sign_secretkey(sodium_crypto_sign_seed_keypair($graine));
    }
    public static function clePublique(): string { return sodium_crypto_sign_publickey_from_secretkey(self::cle()); }
    /** Clé publique au format PEM (SPKI), à coller dans core/cle-publique.js de l'application. */
    public static function clePubliqueEnPem(): string
    {
        $der = hex2bin('302a300506032b6570032100') . self::clePublique();
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    public static function signer(array $charge): string
    {
        $corps = self::b64(json_encode(['v' => 1] + $charge, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        return $corps . '.' . self::b64(sodium_crypto_sign_detached($corps, self::cle()));
    }
    /** Charge d'un jeton valide, ou null. */
    public static function verifier(string $jeton): ?array
    {
        [$corps, $sig] = array_pad(explode('.', $jeton, 2), 2, '');
        if ($corps === '' || $sig === '') return null;
        $sb = self::deb64($sig);
        if (strlen($sb) !== SODIUM_CRYPTO_SIGN_BYTES || !sodium_crypto_sign_verify_detached($sb, $corps, self::clePublique())) return null;
        $c = json_decode(self::deb64($corps), true);
        return is_array($c) ? $c : null;
    }
    /** Signature d'une mise à jour : « jana-maj|version|sha256 ». */
    public static function signerMaj(string $version, string $sha256): string
    {
        return self::b64(sodium_crypto_sign_detached("jana-maj|$version|$sha256", self::cle()));
    }
}
