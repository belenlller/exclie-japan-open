<?php

declare(strict_types=1);

// The page, served by PHP's own web server on this machine: php -S 127.0.0.1:31660 -t web/public
require __DIR__.'/../Rewards.php';
use LlenarBien\Rewards;

const LANGUAGES = ['ja' => '日本語', 'en' => 'English', 'es' => 'Español'];

function e(string|int $text): string
{
    return htmlspecialchars((string) $text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

$language = is_string($_GET['lang'] ?? null) && isset(LANGUAGES[$_GET['lang']]) ? $_GET['lang'] : 'en';
$texts = require __DIR__."/../lang/{$language}.php";
$t = fn (string $key, array $values = []): string => strtr(array_reduce(explode('.', $key), fn (array $at, string $k): array|string => $at[$k], $texts), array_combine(array_map(fn (string $k): string => ':'.$k, array_keys($values)), array_map(strval(...), $values)));
$url = fn (array $query): string => '?'.http_build_query($query + ['lang' => $language]);
$number = fn (string $k, int $low, int $high, int $usual): int => is_string($_GET[$k] ?? null) && ctype_digit($_GET[$k]) && strlen($_GET[$k]) < 5 && (int) $_GET[$k] >= $low && (int) $_GET[$k] <= $high ? (int) $_GET[$k] : $usual;

$file = __DIR__.'/../../run/measure.json';
$rule = in_array($_GET['quitar'] ?? null, Rewards::RULES, true) ? $_GET['quitar'] : null;
$filled = $number('llenados', ...[...Rewards::FILLED, 140]);
$right = $number('bien', 0, Rewards::REVIEWED, 8);
$json = fn (string $f): array => json_decode(file_get_contents($f), true, 512, JSON_THROW_ON_ERROR);
$d = ['view' => ($_GET['vista'] ?? '') === 'ganan' ? 'ganan' : 'probar', 'run' => $json($file), 'cases' => $json(__DIR__.'/../cases.json'), 'texts' => $texts, 'hidden' => ['lang' => $language],
    'filled' => $filled, 'right' => $right, 'rule' => $rule, 'month' => Rewards::month($filled, $right, $rule)];
$textos = $texts['js'];

header('Content-Type: text/html; charset=utf-8');
header("Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
?>
<!DOCTYPE html>
<html lang="<?= $language ?>">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
<title><?= e($t('titulo')) ?></title>
<style>
    :root { color-scheme: light dark; --fondo: #f7f7f5; --hoja: #fff; --texto: #1c1f23; --suave: #5a6068; --linea: #dcdfe3; --acento: #0b6b57; --mal: #a3260f; --bien: #0b6b57; }
    @media (prefers-color-scheme: dark) { :root { --fondo: #12161a; --hoja: #1a2026; --texto: #e8ebee; --suave: #a5adb6; --linea: #333b43; --acento: #7fd9c0; --mal: #ffb4a0; --bien: #7fd9c0; } }
    * { box-sizing: border-box; } body { margin: 0; background: var(--fondo); color: var(--texto); font: 16px/1.75 "Hiragino Sans", "Yu Gothic", Meiryo, "Noto Sans JP", system-ui, sans-serif; }
    main { max-width: 1080px; margin: 0 auto; padding: 28px 20px 64px; } h1 { font-size: 1.6rem; line-height: 1.4; } h2 { font-size: 1.2rem; margin: 0 0 8px; } a { color: var(--acento); } p { margin: 4px 0; } ul { padding-left: 1.2em; margin: 0; } li { margin: 4px 0; }
    section { background: var(--hoja); border: 1px solid var(--linea); border-radius: 12px; padding: 18px 20px; margin: 0 0 14px; } .idiomas { display: flex; gap: 16px; }
    .boton { font: inherit; font-weight: 600; background: var(--acento); color: var(--hoja); border: 1px solid var(--acento); border-radius: 8px; padding: 8px 18px; cursor: pointer; } .mal { color: var(--mal); font-weight: 600; } .bien { color: var(--bien); font-weight: 600; }
    .tabla { width: 100%; border-collapse: collapse; font-size: .92rem; } .tabla th, .tabla td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--linea); }
<?php require __DIR__.'/../style.php'; ?>
</style>
<script type="module" src="app/ui.js?v=<?= substr(md5(file_get_contents(__DIR__.'/app/ui.js').file_get_contents(__DIR__.'/app/core.js')), 0, 10) ?>"></script>
</head>
<body><main>
<nav class="idiomas"><?php foreach (LANGUAGES as $code => $name) { ?><a href="<?= e('?'.http_build_query(['lang' => $code] + ($d['view'] === 'ganan' ? ['vista' => 'ganan'] : []))) ?>" lang="<?= $code ?>"<?= $code === $language ? ' aria-current="page"' : '' ?>><?= $name ?></a><?php } ?></nav>
<h1><?= e($t('titulo')) ?></h1>
<?php require __DIR__.'/../body.php'; ?>
</main></body>
</html>
