<?php

/* php tests/run.php [part of a name]: every scenario, against the simulated service over real HTTP. */

declare(strict_types=1);

require __DIR__.'/lib.php';

use Billing\DecisionTable;
use Billing\Invoicer;
use Billing\Money;
use Billing\Simulator;

const MONTH = '2026-11';
$private = fn ($c, string $day = '2026-11-10', array $procedures = ['chest_xray']) => $c->desk->order('P-001', null, 'at_visit', 'patient', $day, $procedures);
$tender = fn ($c, string $day = '2026-11-10', array $procedures = ['chest_ct']) => $c->desk->order('P-002', 'T-1', 'monthly', 'client', $day, $procedures);
$document = fn ($c, string $reference): array => $c->db->row('SELECT * FROM documents WHERE reference = ?', [$reference]);
$events = fn ($c, int $study): array => array_column($c->db->all('SELECT event FROM chart WHERE study_id = ? ORDER BY id', [$study]), 'event');

$tests = [];

// --- Money and decision table -------------------------------------------------------------------------------------------------

$tests['allocate: never loses or invents a yen'] = function (): void {
    same([34, 33, 33], Money::allocate(100, [1, 1, 1]), '100 in three');
    same([1, 0, 0], Money::allocate(1, [5, 5, 5]), 'one yen in three');
    same([2, 2, 1], Money::allocate(5, [0, 0, 0]), 'no weights: equal parts');
    same([2750, 8251], Money::allocate(11001, [25, 75]), '25 % and 75 %');
    $dice = new Random\Randomizer(new Random\Engine\Mt19937(7));
    for ($i = 0; $i < 20000; $i++) {
        $weights = array_map(fn () => $dice->getInt(0, 30000), range(1, $dice->getInt(1, 9)));
        $amount = $dice->getInt(0, 2_000_000);
        $parts = Money::allocate($amount, $weights);
        same($amount, array_sum($parts), "{$amount} in ".json_encode($weights));
        $sum = array_sum($weights) ?: null;
        foreach ($sum ? $parts : [] as $k => $p) {
            same(true, abs($p * $sum - $amount * $weights[$k]) < $sum, 'each part is less than one yen away from its exact share');
        }
    }
    refuses('Cannot allocate', fn () => Money::allocate(-1, [1]));
    refuses('Cannot allocate', fn () => Money::allocate(1, []));
};

// One test per combination, generated from the table: those with a rule must move the money it says, the rest must stop the close.
$table = DecisionTable::load();
foreach ($table->table['dimensions']['client_type'] as $type) {
    foreach ($table->table['dimensions']['moment'] as $moment) {
        foreach ($table->table['dimensions']['payer'] as $payer) {
            $rule = $table->find($type, $moment, $payer);
            $tests['table: '.($rule['id'] ?? 'no rule')." | {$type} | {$moment} | {$payer}"] = function () use ($table, $type, $moment, $payer, $rule): void {
                [$c, $sim] = clinic();
                ['total' => $total, 'patient_pct' => $pct] = $table->table['example'];
                $c->db->insert('tariffs', ['procedure' => 'example', 'valid_from' => '2026-01-01', 'price' => $total - 1000]); // 10001 + 10 % = 11001
                $client = $type === 'private' ? null : ['tender' => 'T-1', 'insurer' => 'A-1', 'company' => 'B-1'][$type];
                $client && $c->db->run('UPDATE customers SET patient_pct = ? WHERE id = ?', [$pct, $client]);
                $c->desk->finish($id = $c->desk->order('P-001', $client, $moment, $payer, '2026-11-10', ['example']));
                $names = ['patient' => 'Sample Patient 001', 'client' => $client ? $c->db->value('SELECT name FROM customers WHERE id = ?', [$client]) : null];
                $now = $sim->live();
                $closed = $c->close->run(MONTH);
                if ($rule === null) {
                    same('stopped', $closed['status'], 'the close');
                    same([['study' => $id, 'client_type' => $type, 'moment' => $moment, 'payer' => $payer]], $closed['without_rule'], 'the reason');
                    same([], $sim->live(), 'nothing invoiced by guessing');

                    return;
                }
                $expect = $rule['expect'];
                same($total, $expect['now'] + $expect['monthly'], 'the row adds up');
                same($expect['now'] ? [[$names[$expect['invoiced_now']], $expect['now']]] : [], array_map(fn ($d) => [$d['customer'], $d['total']], $now), 'invoiced at the visit');
                same('closed', $closed['status'], 'the close');
                same($expect['monthly'] ? [[$names['client'], $expect['monthly']]] : [], array_map(fn ($d) => [$d['customer'], $d['total']], $sim->live('month:%')), 'invoiced at month end');
            };
        }
    }
}

$tests['table: two rules for the same case are refused'] = function () use ($table): void {
    $twice = $table->table;
    $twice['rules'][] = ['id' => 'R9', 'action' => 'client_now'] + $twice['rules'][0];
    refuses('R9 repeats', fn () => new DecisionTable($twice));
    $twice['rules'] = [['payer' => 'nobody'] + $table->table['rules'][0]];
    refuses('unknown payer', fn () => new DecisionTable($twice));
};

// --- Typed only once ----------------------------------------------------------------------------------------------------------

$tests['capture: the study creates charge, payment and invoice, and the answer reaches the record'] = function () use ($private, $tender, $document, $events): void {
    [$c, $sim] = clinic();
    $c->desk->finish($p = $private($c, procedures: ['chest_xray', 'ecg']));
    $c->desk->finish($t = $tender($c));
    same([5830], array_column($sim->live(), 'total'), 'only the private patient is invoiced today: (3400 + 1900) + 10 %');
    $d = $document($c, "charge:{$p}:now");
    same(['issued', 'F-1', 1], [$d['status'], $d['folio'], $d['attempts']], 'the document');
    same(['charged', 'issued'], $events($c, $p), 'record of the private patient');
    same(['charged', 'monthly_list'], $events($c, $t), 'record of the tender patient');
    same([3740, 2090], array_column($c->db->all('SELECT amount FROM charge_items ORDER BY rowid LIMIT 2'), 'amount'), 'by procedure');
};
$tests['capture: a double click makes one charge'] = function () use ($private): void {
    [$c, $sim] = clinic();
    $study = $private($c);
    same($c->desk->finish($study), $c->desk->finish($study), 'the same charge');
    same([1, 1], [count($sim->live()), $c->db->value('SELECT COUNT(*) FROM payments')], 'one invoice, one payment');
};
$tests['capture: the database refuses a second charge or a second line for the same study'] = function () use ($tender): void {
    [$c] = clinic();
    $id = $c->desk->finish($s = $tender($c));
    $charge = ['study_id' => $s, 'month' => MONTH, 'rule' => 'R2', 'net' => 1, 'total' => 1, 'due_now' => 0, 'due_monthly' => 1];
    refuses('UNIQUE', fn () => $c->db->insert('charges', $charge));
    $line = ['charge_id' => $id, 'month' => MONTH, 'client_id' => 'T-1', 'amount' => 1];
    $c->db->insert('statement_lines', $line);
    refuses('UNIQUE', fn () => $c->db->insert('statement_lines', $line));
};
$tests['capture: impossible days and empty studies are refused'] = function () use ($private): void {
    [$c] = clinic();
    refuses('valid day', fn () => $private($c, '2026-11-31'));
    refuses('valid day', fn () => $private($c, procedures: []));
    refuses('No price', fn () => $c->desk->finish($private($c, procedures: ['unknown'])));
    same(0, $c->db->value('SELECT COUNT(*) FROM charges'), 'nothing half saved');
};

// --- The service does not answer ----------------------------------------------------------------------------------------------

$tests['no answer: invoiced but silent, the key already expired: the retry asks first and does not invoice twice'] = function () use ($private, $document, $events): void {
    [$c, $sim] = clinic();
    $study = $private($c);
    $sim->fail("charge:{$study}:now", 'silent');
    $charge = $c->desk->finish($study);
    same('sending', $document($c, "charge:{$study}:now")['status'], 'we do not know');
    same(1, count($sim->live()), 'but the service did issue it');
    $sim->expireKeys(); // the retry comes days later: the key no longer protects
    $c->desk->settle($charge);
    same(['issued', 'F-1', 1], array_values(array_intersect_key($document($c, "charge:{$study}:now"), ['status' => 0, 'folio' => 0, 'attempts' => 0])), 'adopted, without sending again');
    same(1, count($sim->live()), 'invoices');
    same(['charged', 'no_answer', 'found'], $events($c, $study), 'the record tells it');
};
$tests['no answer: the first attempt is still on its way: the same key stops the second invoice'] = function () use ($private, $document): void {
    [$c, $sim] = clinic();
    $study = $private($c);
    $sim->fail("charge:{$study}:now", 'slow');
    $charge = $c->desk->finish($study);
    same(0, count($sim->live()), 'asking now says "there is none"');
    $c->desk->settle($charge);
    same('issued', $document($c, "charge:{$study}:now")['status'], 'the retry goes through');
    usleep((Simulator::SILENCE_MS + 300) * 1000); // and now the first one arrives
    same(1, count($sim->live()), 'invoices');
};
$tests['no answer: service down, nothing is lost'] = function () use ($private, $document): void {
    [$c, $sim] = clinic();
    $study = $private($c);
    $sim->fail("charge:{$study}:now", 'down');
    $charge = $c->desk->finish($study);
    same([0, 'sending'], [count($sim->live()), $document($c, "charge:{$study}:now")['status']], 'pending');
    $c->desk->settle($charge);
    same([1, 'issued'], [count($sim->live()), $document($c, "charge:{$study}:now")['status']], 'after the retry');
};
$tests['no answer: our own program dies after the service issued: the attempt was written down first'] = function () use ($private): void {
    [$c, $sim] = clinic(function (string $point): void {
        throw new Error('cut at '.$point);
    });
    $study = $private($c);
    try {
        $c->desk->finish($study);
        throw new Failed('it should have been cut');
    } catch (Error) {
    }
    $sim->expireKeys();
    new Billing\Clinic(path($c), $c->service)->desk->settle(1);
    same(1, count($sim->live()), 'invoices');
};
$tests['no answer: an invoice found with another amount is not taken as ours'] = function () use ($private, $document): void {
    [$c, $sim] = clinic();
    $study = $private($c);
    $sim->fail("charge:{$study}:now", 'silent');
    $charge = $c->desk->finish($study);
    new Billing\Db($sim->file, __DIR__.'/../simulator/schema.sql')->run('UPDATE documents SET total = total + 1');
    $c->desk->settle($charge);
    same(['rejected', 'amount_differs'], [($d = $document($c, "charge:{$study}:now"))['status'], $d['error']], 'the document');
    same('supervisor', $c->db->value('SELECT role FROM tasks'), 'who looks at it');
};

// --- Rejected -----------------------------------------------------------------------------------------------------------------

$tests['rejected: goes back to whoever can fix it, and only that person can'] = function () use ($private, $document, $events): void {
    [$c, $sim] = clinic();
    $c->db->run("UPDATE customers SET name = '' WHERE id = 'P-001'");
    $c->db->run("UPDATE customers SET code = 'FX-12' WHERE id = 'B-2'");
    $c->desk->finish($p = $private($c));
    $c->desk->finish($b = $c->desk->order('P-002', 'B-2', 'at_visit', 'client', '2026-11-10', ['ecg']));
    same([['reception', 'customer_name_missing'], ['contracts', 'customer_code_invalid']], array_map(array_values(...), $c->db->all('SELECT role, error FROM tasks ORDER BY id')), 'tasks');
    same(0, count($sim->live()), 'nothing issued');
    refuses('belongs to contracts', fn () => $c->invoicer->correct(2, 'reception', 'FX-1007'));
    refuses('Empty', fn () => $c->invoicer->correct(1, 'reception', '  '));
    same('issued', $c->invoicer->correct(1, 'reception', 'Sample Patient 001'), 'after reception');
    same('rejected', $c->invoicer->correct(2, 'contracts', 'FX-99'), 'still wrong');
    refuses('No such pending', fn () => $c->invoicer->correct(2, 'contracts', 'FX-1007'));
    same('issued', $c->invoicer->correct(3, 'contracts', 'FX-1007'), 'now right');
    same(['charged', 'rejected', 'corrected', 'issued'], $events($c, $p), 'the record');
    same(2, count($sim->live()), 'one invoice each');
};
$tests['rejected: an unknown reason goes to the supervisor'] = function () use ($private): void {
    [$c] = clinic();
    $c->desk->finish($private($c));
    same(null, Invoicer::FIXES['total_invalid'] ?? null, 'not in the list');
    $c->db->insert('tasks', ['document_id' => 1, 'role' => 'supervisor', 'error' => 'total_invalid']);
    refuses('not fixed by editing', fn () => $c->invoicer->correct(1, 'supervisor', 'x'));
};

// --- Cancelled after invoicing ------------------------------------------------------------------------------------------------

$tests['cancelled: already invoiced, same month: invoice cancelled and money returned'] = function () use ($private, $document, $events): void {
    [$c, $sim] = clinic();
    $c->desk->finish($study = $private($c));
    $c->desk->cancel($study);
    $c->desk->cancel($study);
    same([0, 'void', 0], [count($sim->live()), $document($c, "charge:{$study}:now")['status'], $c->db->value('SELECT SUM(amount) FROM payments')], 'invoice, document, cash');
    same(['charged', 'issued', 'cancelled', 'refund', 'void'], $events($c, $study), 'the record');
    refuses('was cancelled', fn () => $c->desk->finish($c->db->value("INSERT INTO studies (patient_id, moment, payer, done_on, procedures, status) VALUES ('P-001', 'at_visit', 'patient', '2026-11-10', '[\"ecg\"]', 'cancelled') RETURNING id")));
    same('closed', $c->close->run(MONTH)['status'], 'the month');
};
$tests['cancelled: the invoice never got an answer: it is found and cancelled, not forgotten'] = function () use ($private, $document): void {
    foreach (['silent', 'slow'] as $fault) {
        [$c, $sim] = clinic();
        $study = $private($c);
        $sim->fail("charge:{$study}:now", $fault);
        $c->desk->finish($study);
        $c->desk->cancel($study);
        usleep((Simulator::SILENCE_MS + 300) * 1000);
        same([0, 'void'], [count($sim->live()), $document($c, "charge:{$study}:now")['status']], "live invoices ({$fault})");
        same('closed', $c->close->run(MONTH)['status'], 'the month');
    }
};
$tests['cancelled: after the close, the closed month stays and the credit goes to the next one'] = function () use ($private, $tender): void {
    [$c, $sim] = clinic();
    $c->desk->finish($p = $private($c));
    $c->desk->finish($t = $tender($c));
    $c->desk->finish($a = $c->desk->order('P-003', 'A-1', 'at_visit', 'both', '2026-11-12', ['chest_xray']));
    $november = $c->close->run(MONTH);
    same(['closed', 3740 + 15950 + 3740], [$november['status'], $november['invoiced']], 'november');
    array_map($c->desk->cancel(...), [$p, $t, $a]);
    same($november['invoiced'], $c->service->totals(MONTH)['total'], 'november does not move');
    same([3740, 15950, 935, 2805], array_column($sim->live('credit:%'), 'total'), 'credit notes: patient, tender, and insurer with its two parts');
    $c->desk->finish($private($c, '2026-12-01'));
    $december = $c->close->run('2026-12');
    same(['closed', 3740, 23430, 3740 - 23430], [$december['status'], $december['charged'], $december['credits'], $december['invoiced']], 'december');
};

// --- Month end ----------------------------------------------------------------------------------------------------------------

$tests['close: a study without a rule stops it before touching anything; a person decides and it closes'] = function () use ($tender, $private): void {
    [$c, $sim] = clinic();
    $c->desk->finish($tender($c));
    $c->desk->finish($odd = $c->desk->order('P-004', 'T-2', 'at_visit', 'patient', '2026-11-20', ['ecg']));
    same([$odd], array_column($c->close->run(MONTH)['without_rule'], 'study'), 'which one');
    same([0, 0], [count($sim->live()), $c->db->value('SELECT COUNT(*) FROM closings')], 'invoices, closings');
    refuses('no rule either', fn () => $c->desk->reclassify($odd, 'monthly', 'both'));
    $c->desk->reclassify($odd, 'monthly', 'client');
    same(['closed', 2], [($r = $c->close->run(MONTH))['status'], $r['clients']], 'afterwards');
    refuses('already has a rule', fn () => $c->desk->reclassify($odd, 'monthly', 'client'));
};
$tests['close: a client with wrong data leaves it waiting; corrected, it goes on'] = function () use ($tender): void {
    [$c, $sim] = clinic();
    $c->db->run("UPDATE customers SET code = NULL WHERE id = 'T-1'");
    $c->desk->finish($tender($c));
    $r = $c->close->run(MONTH);
    same(['waiting', 'month:2026-11:T-1', 'customer_code_invalid'], [$r['status'], $r['pending'][0]['reference'], $r['pending'][0]['error']], 'the first time');
    same('issued', $c->invoicer->correct(1, 'contracts', 'FX-1001'), 'the correction');
    same(['closed', 15950], [($r = $c->close->run(MONTH))['status'], $r['invoiced']], 'afterwards');
    same($r, $c->close->run(MONTH), 'closing twice gives the same report');
    same(1, count($sim->live()), 'invoices');
};
$tests['close: an invoice nobody asked for makes it not balance'] = function () use ($tender, $private): void {
    [$c, $sim] = clinic();
    $c->desk->finish($tender($c));
    $c->service->issue('typed-by-hand', ['reference' => 'by-hand', 'kind' => 'invoice', 'month' => MONTH, 'total' => 12300, 'customer_kind' => 'person', 'customer_name' => 'Typed by hand']);
    $r = $c->close->run(MONTH);
    same(['unbalanced', ['invoiced_equals_charged', 'same_documents']], [$r['status'], array_keys($r['checks'], false, true)], 'the close');
    same('closing', $c->db->value('SELECT status FROM closings'), 'it is not marked as closed');
    $c->service->cancel('F-1');
    same('closed', $c->close->run(MONTH)['status'], 'once that invoice is cancelled');
};
$tests['close: what the cash desk saves after it starts belongs to the next month'] = function () use ($private, $tender): void {
    $late = null;
    [$c, $sim] = clinic(function (string $point) use (&$late): void {
        $point === 'issued' && $late && [$late, $late = null][0]();
    });
    $c->desk->finish($private($c));
    $c->desk->finish($tender($c));
    $late = fn () => $c->desk->finish($private($c, '2026-11-30')); // a study of november, typed while november closes
    $r = $c->close->run(MONTH);
    same(['closed', 2, 3740 + 15950], [$r['status'], $r['studies'], $r['invoiced']], 'november');
    same(['2026-12', '2026-11-30'], array_values($c->db->row('SELECT c.month, s.done_on FROM charges c JOIN studies s ON s.id = c.study_id ORDER BY c.id DESC LIMIT 1')), 'the late one keeps its day and changes month');
    same(['closed', 3740], [($d = $c->close->run('2026-12'))['status'], $d['invoiced']], 'december');
};
$tests['close: new prices in mid-month apply by the day of the study, even if typed late'] = function () use ($private): void {
    [$c] = clinic();
    Billing\Generator::newTariff($c->db, '2026-11-16');
    foreach (['2026-11-16', '2026-11-15', '2026-11-30', '2026-11-01'] as $day) {
        $c->desk->finish($private($c, $day));
    }
    same([4002, 3740, 4002, 3740], array_column($c->db->all('SELECT total FROM charges ORDER BY id'), 'total'), '3400 until the 15th, 3638 from the 16th, + 10 %');
    same(['closed', 15484], [($r = $c->close->run(MONTH))['status'], $r['charged']], 'the month');
};
$tests['close: a price changed behind the back of the system makes it not balance'] = function () use ($tender): void {
    [$c] = clinic();
    $c->desk->finish($tender($c));
    $c->db->run('UPDATE charges SET total = total - 100, due_monthly = due_monthly - 100');
    $r = $c->close->run(MONTH);
    same(['unbalanced', 100], [$r['status'], $r['done'] - $r['charged']], 'the close');
};

/** A generated month and its uncut result, to compare with. */
$generated = function (int $studies): array {
    [$c, $sim] = clinic(timeout: 5.0);
    Billing\Generator::month($c->db, $sim->file, MONTH, $studies);

    return [$c, $sim];
};
$tests['close: killed with SIGKILL and run again, the result is the same as without the cut'] = function () use ($generated): void {
    [$whole, $simWhole] = $generated(1800);
    [, $expected] = program('close-month.php', path($whole), $simWhole->url, MONTH);
    $summary = fn (array $r): array => array_intersect_key($r, array_flip(['status', 'studies', 'charged', 'invoiced', 'monthly', 'clients', 'documents', 'checks']));
    foreach (['batch:1', 'batch:3', 'issued:1', 'issued:4'] as $cut) {
        [$c, $sim] = $generated(1800);
        same('signal 9', program('close-month.php', path($c), $sim->url, MONTH, "--die-at={$cut}")[0], "killed at {$cut}");
        str_starts_with($cut, 'issued') && $sim->expireKeys();
        [, $r] = program('close-month.php', path($c), $sim->url, MONTH);
        same($summary($expected), $summary($r), "resumed after {$cut}");
        same(true, $r['resumed'], 'it knows it was resumed');
        same($r['clients'], count($sim->live('month:%')), 'one monthly invoice per client');
    }
};
$tests['close: the cash desk keeps charging meanwhile and every charge ends up in exactly one month'] = function () use ($generated): void {
    [$c, $sim] = $generated(3000);
    $stop = dirname(path($c)).'/stop';
    $desk = proc_open([PHP_BINARY, __DIR__.'/../bin/cash-desk.php', path($c), $sim->url, '2026-11-30', $stop], [1 => ['pipe', 'w']], $pipes);
    for ($i = 0; $i < 400 && ! file_exists($stop.'.started'); $i++) {
        usleep(10_000);
    }
    [, $r] = program('close-month.php', path($c), $sim->url, MONTH);
    touch($stop);
    $saves = json_decode(stream_get_contents($pipes[1]), true);
    proc_close($desk);
    same('closed', $r['status'], 'november');
    $next = $c->close->run('2026-12');
    same(['closed', 3000 + count($saves)], [$next['status'], $r['studies'] + $next['studies']], 'nobody lost, nobody twice');
    same(true, $next['studies'] > 0, 'some were charged during the close');
};
$tests['close: two people close the same month at once: one invoice per client'] = function () use ($generated): void {
    [$c, $sim] = $generated(3000);
    $run = fn () => proc_open([PHP_BINARY, __DIR__.'/../bin/close-month.php', path($c), $sim->url, MONTH], [1 => ['pipe', 'w']], $GLOBALS['pipes'][]);
    $both = [$run(), $run()];
    foreach ($GLOBALS['pipes'] as $p) {
        same('closed', json_decode(stream_get_contents($p[1]), true)['status'] ?? null, 'each one');
    }
    array_map(proc_close(...), $both);
    $r = $c->close->run(MONTH);
    same([$r['clients'], 3000], [count($sim->live('month:%')), $r['studies']], 'invoices and studies');
};

// --- Runner -------------------------------------------------------------------------------------------------------------------

$filter = $argv[1] ?? '';
$failed = $ran = 0;
foreach ($tests as $name => $test) {
    if ($filter !== '' && ! str_contains($name, $filter)) {
        continue;
    }
    $ran++;
    try {
        $test();
        echo "ok    {$name}\n";
    } catch (Throwable $e) {
        $failed++;
        echo "FAIL  {$name}\n      ".get_class($e).": {$e->getMessage()}\n";
    }
}
echo "\n{$ran} tests, {$failed} failed\n";
exit($failed || ! $ran ? 1 : 0);
