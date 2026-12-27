<?php

declare(strict_types=1);

// The two views, served by PHP's own web server on this machine: php -S 127.0.0.1:31714 -t web/public
require __DIR__.'/../Cohort.php';
use DatosUnidos\Cohort;

const LANGUAGES = ['ja' => '日本語', 'en' => 'English', 'es' => 'Español'];

function e(string|int $text): string
{
    return htmlspecialchars((string) $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

$language = is_string($_GET['lang'] ?? null) && isset(LANGUAGES[$_GET['lang']]) ? $_GET['lang'] : 'en';
$texts = require __DIR__."/../lang/{$language}.php";
$t = function (string $key, array $values = []) use ($texts): string {
    [$group, $name] = explode('.', $key, 2) + [1 => null];
    $text = $name === null ? $texts[$group] : $texts[$group][$name];

    return strtr($text, array_combine(array_map(fn (string $k): string => ':'.$k, array_keys($values)), array_map(strval(...), $values)));
};
$url = fn (array $query): string => '?'.http_build_query($query + ['lang' => $language]);

$file = (getenv('DATOS_RUN') ?: __DIR__.'/../../run').'/result.json';
header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
if (! is_file($file)) {
    http_response_code(503);
    exit('Nothing to show yet: run ./run.sh first.');
}
$run = json_decode(file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
$criteria = Cohort::criteria($_GET);
$d = ['view' => ($_GET['view'] ?? '') === 'embudo' ? 'embudo' : 'error', 'criteria' => $criteria, 'options' => Cohort::OPTIONS, 'hidden' => ['lang' => $language], 'run' => $run,
    'people' => Cohort::funnel($run['people'], $criteria), 'numbers' => Cohort::funnel($run['by_number'], $criteria), 'sample_from' => Cohort::SAMPLE_FROM];
?>
<!DOCTYPE html>
<html lang="<?= $language ?>">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= e($t('titulo')) ?></title>
<style>
    :root { color-scheme: light dark; --fondo: #f7f7f5; --hoja: #fff; --texto: #1c1f23; --suave: #5a6068; --linea: #dcdfe3; --acento: #0b6b57; }
    @media (prefers-color-scheme: dark) { :root { --fondo: #12161a; --hoja: #1a2026; --texto: #e8ebee; --suave: #a5adb6; --linea: #333b43; --acento: #7fd9c0; } }
    * { box-sizing: border-box; } body { margin: 0; background: var(--fondo); color: var(--texto); font: 16px/1.7 "Hiragino Sans", "Yu Gothic", "Noto Sans JP", system-ui, sans-serif; }
    main { max-width: 1080px; margin: 0 auto; padding: 24px 20px 60px; } h1 { font-size: 1.7rem; margin: 8px 0; } h2 { font-size: 1.05rem; margin: 0 0 8px; } p { margin: 4px 0; } a { color: var(--acento); }
    section { background: var(--hoja); border: 1px solid var(--linea); border-radius: 12px; padding: 18px 20px; margin: 0 0 14px; } nav { display: flex; gap: 14px; flex-wrap: wrap; }
    .pestanas a { border: 1px solid var(--linea); background: var(--hoja); border-radius: 999px; padding: 6px 14px; text-decoration: none; } .pestanas [aria-current] { background: var(--acento); color: var(--hoja); }
    .boton { font: inherit; font-weight: 600; background: var(--acento); color: var(--hoja); border: 0; border-radius: 8px; padding: 9px 18px; cursor: pointer; }
<?php require __DIR__.'/../style.php'; ?>
</style>
</head>
<body><main>
<nav><?php foreach (LANGUAGES as $code => $name) { ?><a lang="<?= $code ?>" href="<?= e('?'.http_build_query(['lang' => $code, 'view' => $d['view']] + $criteria)) ?>"><?= e($name) ?></a><?php } ?></nav>
<h1><?= e($t('titulo')) ?></h1>
<?php require __DIR__.'/../body.php'; ?>
</main></body>
</html>
