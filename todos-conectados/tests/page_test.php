<?php

// Every state of the page exists in the recording, in three languages, and what it says is what was measured. php tests/page_test.php
use TodosConectados\State;

// The page is a plain script, so each state is rendered in its own process.
if (($argv[1] ?? '') === 'render') {
    $_GET = json_decode($argv[2], true);
    require __DIR__.'/../web/public/index.php';
    exit;
}
require __DIR__.'/../web/State.php';

$run = json_decode((string) file_get_contents(__DIR__.'/../recorded/recording.json'), true, 512, JSON_THROW_ON_ERROR);
$bad = 0;
$must = function (bool $ok, string $what) use (&$bad): void { if (! $ok) { $bad++; echo "FAIL: {$what}\n"; } };

$states = 0;
foreach ([null, '1'] as $new) {
    foreach ([null, 'a', 'b', 'c', 'd', 'e'] as $off) {
        foreach ($off === null ? [null] : [null, '1'] as $back) {
            $query = array_filter(['nueva' => $new, 'apagada' => $off, 'vuelve' => $back]);
            $s = State::of($run, $query);
            $name = json_encode($query);
            $states++;
            foreach (['ja', 'en', 'es'] as $language) {
                $html = (string) shell_exec(escapeshellarg(PHP_BINARY).' '.escapeshellarg(__FILE__).' render '.escapeshellarg((string) json_encode($query + ['lang' => $language])).' 2>&1');
                $must(str_contains($html, '</html>') && ! preg_match('/Warning|Deprecated|Fatal|Notice/', $html), "{$name} {$language} renders clean");
                $must(! preg_match('#<script|https?://|:[a-z_]{4,}(?=[^;{}<]*</p>)#', $html), "{$name} {$language} has no scripts, no outside addresses and no unfilled value");
                $must(str_contains($html, 'data-prueba="'.$s['moment'].'"'), "{$name} {$language} says the moment");
            }
            if ($s['moment'] !== 'apagada') {
                $must($s['photo']['score'] === ['expected' => $s['delivered'], 'lost' => 0, 'repeated' => 0, 'strange' => 0] && $s['waiting'] === 0, "{$name}: everything arrived, once");
            } else {
                foreach ($s['photo']['links'] as $l) {
                    $must($l['waiting'] === 0 || $l['to'] === $off, "{$name}: only what is for the one that is off waits");
                }
            }
        }
    }
}
// Anything not in the list counts as not chosen.
$must(State::of($run, ['apagada' => 'z', 'nueva' => ['1'], 'vuelve' => '<script>', 'archivo' => 'x'])['moment'] === 'todas', 'odd values are ignored');
echo $bad ? "{$bad} problems\n" : "ok: {$states} states in three languages\n";
exit($bad ? 1 : 0);
