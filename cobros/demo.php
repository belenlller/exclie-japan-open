<?php

/*
 * php demo.php [--quick]: tells the whole story against the simulated service, measures the month end on THIS computer and
 * writes run/run.json. With --record it writes recording/run.json, which is what the web page shows. --quick skips the larger months and records nothing.
 */

declare(strict_types=1);

require __DIR__.'/tests/lib.php';

use Billing\DecisionTable;
use Billing\Generator;

const MONTH = '2026-11';
const RUNS = 9;
$quick = in_array('--quick', $argv, true);
$say = fn (string $line = '') => print $line."\n";
$yen = fn (int $n): string => ($n < 0 ? '-' : '').'¥'.number_format(abs($n));
$steps = fn ($c, int $study): array => $c->db->all('SELECT event, detail FROM chart WHERE study_id = ? ORDER BY id', [$study]);
$tell = function (string $title, array $s) use ($say): void {
    $say("\n  {$title}");
    foreach ($s['steps'] as $e) {
        $say(sprintf('    %-13s %s', $e['event'], $e['detail']));
    }
    isset($s['live']) && $say("    live invoices at the service: {$s['live']}");
};

$say('1. Typed only once: one clinic, one day, two ways to be paid');
[$c, $sim] = clinic();
$order = fn (string $patient, ?string $client, string $moment, string $payer, array $what): int => $c->desk->order($patient, $client, $moment, $payer, '2026-11-10', $what);
$total = fn (int $study): int => $c->db->value('SELECT total FROM charges WHERE study_id = ?', [$study]);
$story = [];

$c->desk->finish($a = $order('P-001', null, 'at_visit', 'patient', ['abdominal_ultrasound']));
$c->desk->finish($b = $order('P-002', 'T-1', 'monthly', 'client', ['chest_ct']));
$story['private'] = ['total' => $total($a), 'steps' => $steps($c, $a)];
$story['tender'] = ['total' => $total($b), 'steps' => $steps($c, $b)];
$tell('Private patient, pays now: '.$yen($total($a)), $story['private']);
$tell('Tender patient, on the monthly list: '.$yen($total($b)), $story['tender']);

$say("\n2. When something fails");
$study = $order('P-003', null, 'at_visit', 'patient', ['chest_xray']);
$sim->fail("charge:{$study}:now", 'silent');
$charge = $c->desk->finish($study);
$sim->expireKeys();
$c->desk->settle($charge);
$story['silent'] = ['total' => $total($study), 'steps' => $steps($c, $study), 'live' => count($sim->live("charge:{$study}:now"))];
$tell('The service invoiced, but did not answer', $story['silent']);

$c->db->run("UPDATE customers SET code = 'FX-12' WHERE id = 'B-2'");
$c->desk->finish($study = $order('P-004', 'B-2', 'at_visit', 'client', ['ecg']));
$task = $c->db->row('SELECT * FROM tasks ORDER BY id DESC LIMIT 1');
$c->invoicer->correct($task['id'], $task['role'], 'FX-1007');
$story['rejected'] = ['total' => $total($study), 'role' => $task['role'], 'steps' => $steps($c, $study), 'live' => count($sim->live("charge:{$study}:now"))];
$tell('Rejected: the client has a wrong code', $story['rejected']);

$c->desk->finish($study = $order('P-005', null, 'at_visit', 'patient', ['mammography']));
$c->desk->cancel($study);
$story['cancelled'] = ['total' => $total($study), 'steps' => $steps($c, $study), 'live' => count($sim->live("charge:{$study}:now"))];
$tell('Cancelled after it was invoiced', $story['cancelled']);

$say("\n3. The month end, rehearsed (".MONTH.')');
$c->desk->finish($odd = $order('P-006', 'T-2', 'at_visit', 'patient', ['ecg']));
$stopped = $c->close->run(MONTH);
$say("  A combination without a rule: {$stopped['status']}, ".json_encode($stopped['without_rule']));
$c->desk->reclassify($odd, 'monthly', 'client');
$fixed = $c->close->run(MONTH);
$say("  A person decides, and it runs again: {$fixed['status']}");
$story['without_rule'] = ['stopped' => $stopped['without_rule'][0], 'after' => $fixed['status']];
$sim->stop();

/** A month ready to close, made once and copied for each run. */
$prepare = function (int $studies, bool $newTariff = false): array {
    $dir = folder();
    $clinic = new Billing\Db($dir.'/clinic.sqlite', __DIR__.'/src/schema.sql');
    Generator::clinic($clinic);
    $newTariff && Generator::newTariff($clinic, MONTH.'-16');
    new Billing\Db($dir.'/service.sqlite', __DIR__.'/simulator/schema.sql');
    Generator::month($clinic, $dir.'/service.sqlite', MONTH, $studies);
    foreach (['clinic', 'service'] as $f) {
        new PDO("sqlite:{$dir}/{$f}.sqlite")->exec('PRAGMA wal_checkpoint(TRUNCATE)');
    }

    return ['dir' => $dir];
};
$open = function (array $month): array {
    $dir = folder();
    foreach (['clinic', 'service'] as $f) {
        copy("{$month['dir']}/{$f}.sqlite", "{$dir}/{$f}.sqlite");
        fsync(fopen("{$dir}/{$f}.sqlite", 'r+')); // otherwise the close would also pay for writing this copy to disk
    }

    return [$dir.'/clinic.sqlite', new Billing\Simulator($dir.'/service.sqlite')];
};
/** What was closed, without how long it took. */
$result = fn (array $r): array => array_diff_key($r, ['start' => 0, 'end' => 0, 'ms' => 0, 'peak_mb' => 0]);
$median = function (array $values): float {
    sort($values);

    return $values[intdiv(count($values), 2)];
};
$measure = function (array $month) use ($open, $result, $median): array {
    $ms = $mb = [];
    for ($i = -1; $i < RUNS; $i++) { // the first one warms up and does not count
        [$file, $sim] = $open($month);
        [, $r] = program('close-month.php', $file, $sim->url, MONTH);
        $sim->stop();
        $r['status'] === 'closed' || throw new Failed(json_encode($r));
        if ($i >= 0) {
            $ms[] = $r['ms'];
            $mb[] = $r['peak_mb'];
        }
    }

    return $result($r) + ['ms' => $median($ms), 'ms_max' => max($ms), 'peak_mb' => $median($mb), 'peak_mb_max' => max($mb), 'runs' => RUNS];
};
$line = fn (string $name, array $r) => $say(sprintf('  %-26s %6s studies  %6.0f ms (worst %.0f)  %5.1f MB  charged %s = invoiced %s  %s', $name, number_format($r['studies']), $r['ms'], $r['ms_max'], $r['peak_mb'], $yen($r['charged']), $yen($r['invoiced']), $r['status']));

$sizes = $quick ? ['normal' => 500] : ['normal' => 5000, 'ten_times' => 50000];
$months = $made = [];
foreach ($sizes as $name => $size) {
    $made[$name] = $prepare($size);
    $line($name, $months[$name] = $measure($made[$name]));
}
$line('new prices from the 16th', $months['new_prices'] = $measure($prepare($sizes['normal'], true)));

// Cut: the process kills itself halfway, with no chance to clean up, and the close is run again.
$largest = $made[array_key_last($made)];
[$file, $sim] = $open($largest);
$batches = (int) ceil(end($sizes) / Billing\MonthClose::BATCH);
[$signal] = program('close-month.php', $file, $sim->url, MONTH, '--die-at=batch:'.(intdiv($batches, 2) + 1));
$db = new Billing\Db($file, __DIR__.'/src/schema.sql');
$saved = $db->value('SELECT counted FROM closings');
[, $r] = program('close-month.php', $file, $sim->url, MONTH);
$same = array_diff_key($result($r), ['resumed' => 0]) == array_intersect_key($months[array_key_last($made)], array_diff_key($result($r), ['resumed' => 0]));
$months['cut'] = $result($r) + ['killed_with' => $signal, 'saved_before_cut' => $saved, 'ms_to_resume' => $r['ms'], 'monthly_invoices' => count($sim->live('month:%')), 'same_as_without_cut' => $same];
$sim->stop();
$say(sprintf('  cut halfway (%s): %s of %s studies were saved; resumed in %.0f ms; same result: %s', $signal, number_format($saved), number_format($r['studies']), $r['ms'], $same ? 'yes' : 'NO'));

// Cash desk: another process charges without pause before, during and after the close.
[$file, $sim] = $open($largest);
$stop = dirname($file).'/stop';
$alone = [];
for ($i = 0; $i < 20; $i++) { // the same charge with nobody else working, to compare
    $start = hrtime(true);
    $quiet = $quiet ?? new Billing\Clinic($file, $sim->client());
    $quiet->desk->finish($quiet->desk->order('P-001', null, 'at_visit', 'patient', '2026-12-01', ['ecg']));
    $alone[] = (hrtime(true) - $start) / 1e6;
}
$desk = proc_open([PHP_BINARY, __DIR__.'/bin/cash-desk.php', $file, $sim->url, '2026-11-30', $stop], [1 => ['pipe', 'w']], $pipes);
for ($i = 0; $i < 400 && ! file_exists($stop.'.started'); $i++) {
    usleep(10_000);
}
[, $r] = program('close-month.php', $file, $sim->url, MONTH);
touch($stop);
$saves = json_decode(stream_get_contents($pipes[1]), true);
proc_close($desk);
$during = array_filter($saves, fn (array $s): bool => $s[1] >= $r['start'] && $s[0] <= $r['end']);
$took = array_map(fn (array $s): float => ($s[1] - $s[0]) / 1e6, array_values($during));
$next = new Billing\Clinic($file, $sim->client())->close->run('2026-12');
$months['cash_desk'] = $result($r) + ['ms' => $r['ms'], 'charged_during' => count($during), 'typical_ms' => round($median($took)), 'longest_ms' => round(max($took)),
    // next_month counts everything dated after the close began, and also the charges made alone, to compare, before it.
    'next_month' => $next['studies'], 'next_status' => $next['status'], 'nobody_lost' => $r['studies'] + $next['studies'] === end($sizes) + count($saves) + count($alone), 'alone_ms' => round($median($alone))];
$sim->stop();
$say(sprintf('  cash desk working meanwhile: close in %.0f ms (%s); %d charges during it, each takes %.0f ms, the slowest %.0f ms (%.0f ms without a close); %s + %s studies = all of them: %s', $r['ms'], $r['status'], count($during),
    $months['cash_desk']['typical_ms'], $months['cash_desk']['longest_ms'], $months['cash_desk']['alone_ms'], number_format($r['studies']), number_format($next['studies']), $months['cash_desk']['nobody_lost'] ? 'yes' : 'NO'));

$mac = PHP_OS_FAMILY === 'Darwin';
$where = ['computer' => $mac ? trim((string) shell_exec('sysctl -n machdep.cpu.brand_string')) : php_uname('m'), 'memory_gb' => $mac ? intdiv((int) shell_exec('sysctl -n hw.memsize'), 1 << 30) : null,
    'system' => PHP_OS_FAMILY, 'php' => PHP_VERSION, 'sqlite' => $c->db->value('SELECT sqlite_version()'), 'load' => round(sys_getloadavg()[0], 1), 'date' => date('Y-m-d')];
$say("\n  Measured on ".implode(', ', array_map(fn ($k, $v) => "{$k} {$v}", array_keys($where), $where)).'. Other computers will give other numbers.');
if (! $quick) {
    // The published recording (recording/run.json) only changes with --record.
    $to = in_array('--record', $argv, true) ? 'recording' : 'run';
    @mkdir(__DIR__.'/'.$to);
    file_put_contents(__DIR__."/{$to}/run.json", json_encode(['measured_on' => $where, 'table' => DecisionTable::load()->table, 'capture' => $story, 'months' => $months], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n");
    $say("  Recorded in {$to}/run.json");
}
