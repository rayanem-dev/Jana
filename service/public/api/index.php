<?php
declare(strict_types=1);
// Point d'entrée de l'API : /api/<route>. Toute la logique est dans src/Service.php.
require __DIR__ . '/../../src/Config.php';
require __DIR__ . '/../../src/Db.php';
require __DIR__ . '/../../src/Jeton.php';
require __DIR__ . '/../../src/Service.php';
require __DIR__ . '/../../src/Admin.php';

use Jana\{Db, Service};

header('X-Content-Type-Options: nosniff');
$chemin = preg_replace('#^.*?/api/#', '/', parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
// getallheaders() ne rapporte pas toujours l'Authorization selon l'hébergement (PHP-FPM/FastCGI) : repli sur $_SERVER.
$entetes = Service::entetesCompletes(function_exists('getallheaders') ? getallheaders() : [], $_SERVER);
// Un fichier envoyé en formulaire (multipart, champ « fichier ») passe le pare-feu de l'hébergeur même au-delà
// de quelques Mo ; un corps brut (--data-binary, body: f) y est bloqué par une limite de sécurité standard (~1 Mo).
// On lit donc le fichier réellement reçu quand il y en a un, et on revient au corps brut sinon (JSON, etc.).
$corps = file_get_contents('php://input') ?: '';
if (!empty($_FILES['fichier']['tmp_name']) && is_uploaded_file($_FILES['fichier']['tmp_name'])) {
    $corps = file_get_contents($_FILES['fichier']['tmp_name']) ?: '';
}
try { Db::migrer(); [$code, $h, $corps] = Service::traiter($_SERVER['REQUEST_METHOD'] ?? 'GET', $chemin, $_GET, $entetes, $corps, $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'); }
catch (Throwable $e) {
    error_log('[jana] ' . $e->getMessage());
    // Code technique seul (jamais le message : il pourrait contenir identifiant ou adresse de la base).
    $diag = $e instanceof \PDOException ? 'base ' . (string) ($e->errorInfo[1] ?? $e->getCode()) : (new \ReflectionClass($e))->getShortName();
    [$code, $h, $corps] = Service::json(['erreur' => 'Erreur interne du service (' . $diag . ')'], 500);
}
http_response_code($code);
foreach ($h as $k => $v) header("$k: $v");
if (is_array($corps) && isset($corps['fichier'])) { readfile($corps['fichier']); } elseif (is_array($corps)) { echo json_encode($corps, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); } else { echo $corps; }
