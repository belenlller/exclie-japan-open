<?php

declare(strict_types=1);

namespace Billing;

/** Starts and stops the simulated service (PHP's own web server) on a free local port between 31200 and 31299. */
final class Simulator
{
    public const SILENCE_MS = 900;

    /** How long this project waits in tests and in the demo; shorter than the silence, so the timeouts are real. */
    public const CLIENT_TIMEOUT = 0.4;

    public readonly string $url;

    /** @var resource|null */
    private $process;

    public function __construct(public readonly string $file)
    {
        $port = null;
        foreach (range(31200, 31299) as $candidate) {
            if ($socket = @stream_socket_server("tcp://127.0.0.1:{$candidate}")) {
                fclose($socket);
                $port = $candidate;
                break;
            }
        }
        $port ?? throw new \RuntimeException('No free port between 31200 and 31299.');
        $this->url = "http://127.0.0.1:{$port}";
        $quiet = ['file', '/dev/null', 'a'];
        $this->process = proc_open([PHP_BINARY, '-S', "127.0.0.1:{$port}", __DIR__.'/../simulator/index.php'], [['file', '/dev/null', 'r'], $quiet, $quiet], $pipes, null,
            ['SIMULATOR_DB' => $file, 'SIMULATOR_SILENCE_MS' => (string) self::SILENCE_MS, 'PHP_CLI_SERVER_WORKERS' => '6'] + getenv());
        register_shutdown_function($this->stop(...));
        for ($i = 0; $i < 100; $i++) {
            try {
                $this->client()->call('GET', '/up');

                return;
            } catch (NoAnswer) {
                usleep(50_000);
            }
        }
        throw new \RuntimeException('The simulated service did not start.');
    }

    public function client(float $timeout = 5.0): HttpInvoiceService
    {
        return new HttpInvoiceService($this->url, $timeout);
    }

    /** @param 'silent'|'slow'|'down' $fault silent: issues and does not answer; slow: we give up before it issues; down: 503 */
    public function fail(string $reference, string $fault): void
    {
        $this->client()->call('POST', '/simulator/fault', ['reference' => $reference, 'fault' => $fault]);
    }

    public function expireKeys(): void
    {
        $this->client()->call('POST', '/simulator/expire-keys');
    }

    /** @return list<array<string, mixed>> live documents, read straight from the service's own database */
    public function live(string $referenceLike = '%'): array
    {
        return new Db($this->file, __DIR__.'/../simulator/schema.sql')->all("SELECT * FROM documents WHERE status = 'live' AND reference LIKE ? ORDER BY id", [$referenceLike]);
    }

    public function stop(): void
    {
        if ($this->process === null) {
            return;
        }
        // The web server leaves its workers running if only the parent is stopped.
        $pid = proc_get_status($this->process)['pid'];
        exec('pkill -TERM -P '.$pid);
        proc_terminate($this->process);
        proc_close($this->process);
        $this->process = null;
    }
}
