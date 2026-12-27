<?php

// PHP and Python must answer the same on every combination of criteria. php tests/cohort_test.php <run folder>
require __DIR__.'/../web/Cohort.php';
use DatosUnidos\Cohort;

$read = fn (string $f) => json_decode(file_get_contents($argv[1].'/'.$f), true, 512, JSON_THROW_ON_ERROR);
$result = $read('result.json');
$checks = $read('checks.json');
$bad = 0;
foreach ($checks as $check) {
    foreach (['people', 'by_number'] as $rows) {
        $f = Cohort::funnel($result[$rows], $check['criteria']);
        unset($f['sample']);
        $bad += $f == $check[$rows] ? 0 : 1;
    }
}
$bad += count($checks) === array_product(array_map(count(...), Cohort::OPTIONS)) ? 0 : 1;
$bad += Cohort::funnel($result['people'], Cohort::DEFAULTS)['sample'] == $result['default']['people']['sample'] ? 0 : 1;
$bad += Cohort::criteria(['tumour' => ['x'], 'before' => '31', 'after' => '365', 'outcome' => '<script>']) === ['tumour' => 'lung', 'before' => 60, 'after' => 365, 'outcome' => 'known'] ? 0 : 1;
echo $bad ? "FAIL: {$bad} differences between PHP and Python\n" : 'ok: PHP and Python agree on '.count($checks)." combinations of criteria\n";
exit($bad ? 1 : 0);
