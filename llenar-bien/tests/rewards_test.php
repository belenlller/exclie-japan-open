<?php

declare(strict_types=1);

// The incentive example, the texts and the page. No framework: php tests/rewards_test.php
require __DIR__.'/../web/Rewards.php';
use LlenarBien\Rewards;

$checks = 0;
$is = function (mixed $expected, mixed $got, string $what) use (&$checks): void {
    $checks++;
    if ($expected !== $got) {
        fwrite(STDERR, "FAIL {$what}: expected ".json_encode($expected).', got '.json_encode($got)."\n");
        exit(1);
    }
};
$points = fn (string $who, mixed ...$how): ?int => Rewards::month(...$how)['people'][$who]['points'];

foreach ([20, 140, 400] as $filled) {
    $is(8, $points('hurry', $filled, 8), 'filling more moves nothing');
}
$is(['hurry', 'careful'], [Rewards::month()['by_quantity'], Rewards::month()['first']], 'quantity rewards the one in a hurry');
$is('hurry', Rewards::month(140, 20)['first'], 'and doing it well takes nothing away from anybody');
$is(null, $points('not_joined'), 'who did not join is not counted');
$is(['points' => 46, 'reviewed' => 60], Rewards::month()['team'], 'team');
$is($points('hurry', 140, 8, 'checked'), 140, 'without the check, quantity again');
$is(18, $points('not_joined', 140, 8, 'voluntary'), 'compulsory');
$is(-4, $points('hurry', 140, 8, 'no_penalty'), 'punished');
$is([19, 16], [$points('reports'), $points('reports', 140, 8, 'own_errors')], 'reporting costs');
foreach ([[-5, 0], [99, 20]] as [$right, $counted]) {
    $is($counted, $points('hurry', 140, $right), 'never more than reviewed');
}

$texts = array_map(fn (string $l): array => require __DIR__."/../web/lang/{$l}.php", ['es' => 'es', 'en' => 'en', 'ja' => 'ja']);
$flat = function (array $a, string $at = '') use (&$flat): array {
    $out = [];
    foreach ($a as $k => $v) {
        $out += is_array($v) ? $flat($v, "{$at}{$k}.") : [$at.$k => $v];
    }

    return $out;
};
$es = $flat($texts['es']);
foreach (['en', 'ja'] as $l) {
    $other = $flat($texts[$l]);
    $is(array_keys($es), array_keys($other), "{$l}: same keys");
    foreach ($es as $k => $text) {
        $vars = function (string $s): array {
            preg_match_all('/\{\w+\}|(?<!\w):[a-z]+/', $s, $m);
            sort($m[0]);

            return $m[0];
        };
        $is($vars($text), $vars($other[$k]), "{$l}.{$k}: same variables");
    }
}
foreach ($texts as $l => $t) {
    $is(0, preg_match('/準拠|対応|認証|適合|あなた|規則|cumple|certifi|compl(y|ies|iant)|—/iu', implode("\n", $flat($t))), "{$l}: promises nothing");
}

foreach (['es', 'en', 'ja'] as $l) {
    foreach ([[], ['vista' => 'ganan'], ...array_map(fn (string $r): array => ['vista' => 'ganan', 'quitar' => $r], Rewards::RULES), ['vista' => ['x'], 'quitar' => '<script>', 'llenados' => '1e9', 'bien' => '-1']] as $q) {
        $html = shell_exec(PHP_BINARY.' -d display_errors=1 -r '.escapeshellarg('$_GET = '.var_export(['lang' => $l] + $q, true).'; require '.var_export(__DIR__.'/../web/public/index.php', true).';'));
        $is(0, preg_match('/(Warning|Notice|Fatal error|Deprecated): /', $html), 'clean page');
        $is(1, substr_count($html, '<script'), 'one script, from this site');
        $is(0, preg_match('/(?<![\w-]):[a-z_]{4,}\b(?=[^;{}<]*<\/)/', $html), 'no variable left over');
    }
}
echo "php: {$checks} checks ok\n";
