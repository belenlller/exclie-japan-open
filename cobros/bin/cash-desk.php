<?php

/*
 * php bin/cash-desk.php <database> <service url> <day> <stop file>
 * A cash desk that does not stop: private patients, one after another, until the stop file appears. Prints when each one
 * started and ended: charge, payment and invoice with its folio.
 */

declare(strict_types=1);

require __DIR__.'/../src/autoload.php';

[, $file, $url, $day, $stop] = $argv;
$clinic = new Billing\Clinic($file, new Billing\HttpInvoiceService($url));
$saves = [];
$n = 0;
while (! file_exists($stop) && $n < 20000) {
    $start = hrtime(true);
    $study = $clinic->desk->order(sprintf('P-%03d', 1 + $n++ % 400), null, 'at_visit', 'patient', $day, ['ecg']);
    $clinic->desk->finish($study);
    $saves[] = [$start, hrtime(true)];
    $n === 1 && touch($stop.'.started');
}
echo json_encode($saves), "\n";
