<?php

declare(strict_types=1);

// The page, served by PHP's own web server on this machine: php -S 127.0.0.1:31860 -t web/public
require __DIR__.'/../State.php';
use TodosConectados\State;

const LANGUAGES = ['ja' => '日本語', 'en' => 'English', 'es' => 'Español'];

function e(string|int $text): string
{
    return htmlspecialchars((string) $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

$language = is_string($_GET['lang'] ?? null) && isset(LANGUAGES[$_GET['lang']]) ? $_GET['lang'] : 'en';
$texts = require __DIR__."/../lang/{$language}.php";
$find = fn (string $key): mixed => array_reduce(explode('.', $key), fn (mixed $at, string $step): mixed => $at[$step], $texts);
$t = fn (string $key, array $values = []): string => strtr($find($key), array_combine(array_map(fn (string $k): string => ':'.$k, array_keys($values)), array_map(strval(...), $values)));
$list = $find;
$url = fn (array $query): string => '?'.http_build_query($query + ['lang' => $language]);

header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
$file = is_file(__DIR__.'/../../run/recording.json') ? __DIR__.'/../../run/recording.json' : __DIR__.'/../../recorded/recording.json';
$run = json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
$d = ['run' => $run, 'state' => State::of($run, $_GET)];
?>
<!DOCTYPE html>
<html lang="<?= $language ?>">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= e($t('titulo')) ?></title>
<style>
    :root { color-scheme: light dark; --fondo: #f7f7f5; --hoja: #fff; --texto: #1c1f23; --suave: #5a6068; --linea: #dcdfe3; --acento: #0b6b57; }
    @media (prefers-color-scheme: dark) { :root { --fondo: #12161a; --hoja: #1a2026; --texto: #e8ebee; --suave: #a5adb6; --linea: #333b43; --acento: #7fd9c0; } }
    * { box-sizing: border-box; } body { margin: 0; background: var(--fondo); color: var(--texto); font: 16px/1.75 "Hiragino Sans", "Yu Gothic", "Noto Sans JP", system-ui, sans-serif; }
    main { max-width: 1080px; margin: 0 auto; padding: 28px 20px 64px; } h1 { font-size: 1.6rem; line-height: 1.4; margin: 12px 0 20px; } h2 { font-size: 1.2rem; margin: 0 0 8px; } p, li { margin: 4px 0; } ul { margin: 0; padding-left: 1.2em; } a { color: var(--acento); }
    section { background: var(--hoja); border: 1px solid var(--linea); border-radius: 12px; padding: 18px 20px; margin: 0 0 14px; } nav { display: flex; gap: 16px; }
    .tabla { width: 100%; border-collapse: collapse; font-size: .92rem; } .tabla th, .tabla td { text-align: left; vertical-align: top; padding: 8px 10px; border-bottom: 1px solid var(--linea); } .tabla .num { text-align: right; }
    h1 { word-break: auto-phrase; }
    @media (max-width: 720px) {
        .tabla, .tabla tbody { display: block; } .tabla thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
        .tabla tr { display: grid; grid-template-columns: repeat(6, 1fr); gap: 4px 12px; border: 1px solid var(--linea); border-radius: 10px; padding: 8px 12px; margin: 0 0 10px; }
        .tabla td { display: block; grid-column: span 3; border: 0; padding: 0; line-height: 1.45; overflow-wrap: anywhere; } .tabla .num { grid-column: span 2; text-align: left; } .tabla .ancha { grid-column: 1 / -1; }
        .tabla td::before { content: attr(data-t); display: block; color: var(--suave); font-size: .75rem; }
    }
<?php require __DIR__.'/../style.php'; ?>
</style>
</head>
<body><main>
<nav><?php foreach (LANGUAGES as $code => $name) { ?><a lang="<?= $code ?>" href="<?= e('?'.http_build_query(['lang' => $code] + $d['state']['query'])) ?>"><?= e($name) ?></a><?php } ?></nav>
<h1><?= e($t('titulo')) ?></h1>
<?php require __DIR__.'/../body.php'; ?>
</main></body>
</html>
