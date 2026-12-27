<?php

/*
 * php tests/protections.php: removes each protection from a copy of the code and checks that ITS test fails.
 * A protection whose removal nobody notices is not proven, so that counts as a failure here.
 */

declare(strict_types=1);

$root = dirname(__DIR__);
// name => [file, code to replace (must appear exactly once), replacement, test that has to fail]
$protections = [
    'no yen is lost when splitting' => ['src/Money.php', '$parts[$i]++;', '', 'never loses or invents'],
    'a case without a rule is not guessed' => ['src/Desk.php', "\$s['moment'], \$s['payer']); // [protection: no-guessing]", "\$s['moment'], \$s['payer']) ?? \$this->rules->find('private', 'at_visit', 'patient');", 'table: no rule | tender | at_visit | patient'],
    'a study without a rule stops the close' => ['src/MonthClose.php', 'AND c.rule IS NULL AND', 'AND 0 AND', 'a study without a rule stops it'],
    'a double click makes one charge' => ['src/Desk.php', "if (\$s['status'] !== 'ordered') {", 'if (false) {', 'a double click'],
    'the database refuses a second charge' => ['src/schema.sql', 'study_id INTEGER NOT NULL UNIQUE', 'study_id INTEGER NOT NULL', 'the database refuses'],
    'the database refuses a second line' => ['src/schema.sql', 'charge_id INTEGER NOT NULL UNIQUE', 'charge_id INTEGER NOT NULL', 'the database refuses'],
    'the retry asks before sending again' => ['src/Invoicer.php', "\$d['status'] === 'sending' ? ", 'false ? ', 'invoiced but silent'],
    'every attempt carries the same key' => ['src/Invoicer.php', "return 'demo-'.\$d['reference'];", 'return bin2hex(random_bytes(8));', 'still on its way'],
    'the attempt is written down before calling' => ['src/Invoicer.php', "\$this->db->run(\"UPDATE documents SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status IN ('new', 'sending')\", [\$d['id']]);", '', 'our own program dies'],
    'another amount is not taken as ours' => ['src/Invoicer.php', "if (\$reply['total'] !== \$d['total']) {", 'if (false) {', 'with another amount'],
    'only the right person corrects' => ['src/Invoicer.php', "if (\$task['role'] !== \$role) {", 'if (false) {', 'only that person can'],
    'an invoice without answer is not taken as void' => ['src/Desk.php', "ELSE 'voiding' END", "ELSE 'void' END", 'found and cancelled, not forgotten'],
    'a closed month does not change' => ['src/Desk.php', "if (\$month === \$c['month']) {", 'if (true) {', 'the closed month stays'],
    'what is typed during the close goes to the next month' => ['src/Desk.php', "[\$month]) !== null) {", '[$month]) !== null && false) {', 'saves after it starts'],
    'the price is that of the day of the study' => ['src/Tariffs.php', 'valid_from <= ? ORDER', '? IS NOT NULL ORDER', 'new prices in mid-month'],
    'lines and position are saved together' => ['src/MonthClose.php', '$this->db->tx(fn (): int => $this->take($month));', '$this->take($month);', 'killed with SIGKILL'],
    'with something unanswered, it waits' => ['src/MonthClose.php', 'if ($pending !== []) {', 'if (false) {', 'leaves it waiting'],
    'if it does not balance, it does not close' => ['src/MonthClose.php', "if (in_array(false, \$report['checks'], true)) {", 'if (false) {', 'nobody asked for'],
];

$bad = 0;
foreach ($protections as $name => [$file, $code, $replacement, $test]) {
    $copy = "{$root}/run/without-".getmypid();
    exec('rm -rf '.escapeshellarg($copy).' && mkdir -p '.escapeshellarg($copy).' && cd '.escapeshellarg($root).' && cp -R src simulator rules bin tests '.escapeshellarg($copy));
    $source = (string) file_get_contents("{$copy}/{$file}");
    $found = substr_count($source, $code);
    file_put_contents("{$copy}/{$file}", str_replace($code, $replacement, $source));
    str_ends_with($file, '.php') && exec(escapeshellarg(PHP_BINARY).' -l '.escapeshellarg("{$copy}/{$file}").' 2>&1', $ignored, $syntax);
    $output = [];
    exec(escapeshellarg(PHP_BINARY).' '.escapeshellarg("{$copy}/tests/run.php").' '.escapeshellarg($test).' 2>&1', $output, $code);
    $reason = trim(implode(' ', array_slice(preg_grep('/^      /', $output) ?: ['?'], 0, 1)));
    $proven = $found === 1 && ($syntax ?? 0) === 0 && $code === 1 && str_contains(implode("\n", $output), 'FAIL  ');
    $bad += $proven ? 0 : 1;
    echo $proven ? 'ok    ' : 'FAIL  ', "without \"{$name}\", its test fails\n      ", $proven ? mb_strimwidth($reason, 0, 170, '…') : "found {$found} times, exit {$code}, output: ".implode(' / ', $output), "\n";
    exec('rm -rf '.escapeshellarg($copy));
}
echo "\n", count($protections), " protections, {$bad} not proven\n";
exit($bad ? 1 : 0);
