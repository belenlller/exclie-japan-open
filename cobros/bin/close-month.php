<?php

/*
 * php bin/close-month.php <database> <service url> <month> [--die-at=batch:5 | --die-at=issued:2]
 * Closes a month in its own process and prints the report with the time and memory it took. --die-at makes the process kill
 * itself with SIGKILL the Nth time it reaches that point: no cleanup, no warning, like a power cut to the program.
 */

declare(strict_types=1);

require __DIR__.'/../src/autoload.php';

[, $file, $url, $month] = $argv;
[$point, $times] = explode(':', substr($argv[4] ?? '--die-at=never:0', 9));
$probe = function (string $reached) use ($point, &$times): void {
    if ($reached === $point && --$times <= 0) {
        exec('kill -9 '.getmypid());
    }
};

$start = hrtime(true);
$clinic = new Billing\Clinic($file, new Billing\HttpInvoiceService($url), $probe);
$report = $clinic->close->run($month);
$end = hrtime(true);
$rss = getrusage()['ru_maxrss'];
echo json_encode($report + ['ms' => round(($end - $start) / 1e6, 1), 'peak_mb' => round($rss / (PHP_OS_FAMILY === 'Darwin' ? 1048576 : 1024), 1), 'start' => $start, 'end' => $end]), "\n";
