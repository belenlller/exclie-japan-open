<?php

declare(strict_types=1);

require_once __DIR__.'/../src/autoload.php';

use Billing\Clinic;
use Billing\Generator;
use Billing\Simulator;

final class Failed extends Exception {}

function same(mixed $expected, mixed $actual, string $what): void
{
    if ($expected !== $actual) {
        throw new Failed("{$what}: expected ".json_encode($expected).', got '.json_encode($actual));
    }
}

function refuses(string $part, Closure $work): void
{
    try {
        $work();
    } catch (Exception $e) {
        str_contains($e->getMessage(), $part) || throw new Failed("refused, but with: {$e->getMessage()}");

        return;
    }
    throw new Failed("should have been refused: {$part}");
}

/** A folder of its own for each test, inside run/. */
function folder(): string
{
    static $n = 0;
    $dir = dirname(__DIR__).'/run/'.getmypid().'-'.++$n;
    mkdir($dir, 0700, true);
    register_shutdown_function(function () use ($dir): void {
        array_map(unlink(...), glob($dir.'/*'));
        @rmdir($dir);
    });

    return $dir;
}

/** @return array{Clinic, Simulator} a clinic with invented clients and prices, and its simulated service */
function clinic(?Closure $probe = null, float $timeout = Simulator::CLIENT_TIMEOUT): array
{
    $dir = folder();
    $simulator = new Simulator($dir.'/service.sqlite');
    $clinic = new Clinic($dir.'/clinic.sqlite', $simulator->client($timeout), $probe);
    Generator::clinic($clinic->db);

    return [$clinic, $simulator];
}

/** Runs one of the bin/ programs and returns [exit code or signal, decoded output]. */
function program(string ...$arguments): array
{
    $p = proc_open([PHP_BINARY, dirname(__DIR__).'/bin/'.array_shift($arguments), ...$arguments], [1 => ['pipe', 'w']], $pipes);
    $output = stream_get_contents($pipes[1]);
    do {
        $status = proc_get_status($p);
        $status['running'] && usleep(5000);
    } while ($status['running']);
    proc_close($p);

    return [$status['signaled'] ? 'signal '.$status['termsig'] : $status['exitcode'], json_decode((string) $output, true)];
}

function path(Clinic $c): string
{
    return $c->db->value("SELECT file FROM pragma_database_list WHERE name = 'main'");
}
