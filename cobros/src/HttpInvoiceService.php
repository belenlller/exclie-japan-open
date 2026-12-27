<?php

declare(strict_types=1);

namespace Billing;

final readonly class HttpInvoiceService implements InvoiceService
{
    public function __construct(private string $url, private float $timeout = 5.0) {}

    public function find(string $reference): ?array
    {
        return $this->call('GET', '/documents?reference='.rawurlencode($reference))['document'] ?? null;
    }

    public function issue(string $idempotencyKey, array $document): array
    {
        return $this->call('POST', '/documents', $document, $idempotencyKey)['document'] ?? throw new NoAnswer('Incomplete answer');
    }

    public function cancel(string $folio): void
    {
        $this->call('POST', '/documents/'.rawurlencode($folio).'/cancel');
    }

    public function totals(string $month): array
    {
        return $this->call('GET', '/totals?month='.rawurlencode($month));
    }

    /** @return array<string, mixed> */
    public function call(string $method, string $path, ?array $body = null, ?string $key = null): array
    {
        $headers = ['Content-Type: application/json', 'Connection: close', ...($key === null ? [] : ['Idempotency-Key: '.$key])];
        $answer = @file_get_contents($this->url.$path, false, stream_context_create(['http' => [
            'method' => $method, 'header' => $headers, 'content' => $body === null ? '' : json_encode($body, JSON_THROW_ON_ERROR),
            'timeout' => $this->timeout, 'ignore_errors' => true,
        ]]));
        $status = (int) (explode(' ', (http_get_last_response_headers() ?? [])[0] ?? '')[1] ?? 0);
        $data = $answer === false ? null : json_decode($answer, true);
        if ($status === 0 || $status >= 500 || ! is_array($data)) {
            throw new NoAnswer("{$method} {$path}: no usable answer");
        }
        if ($status >= 400) {
            throw new Rejected((string) ($data['error'] ?? 'unknown'));
        }

        return $data;
    }
}
