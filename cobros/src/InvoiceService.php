<?php

declare(strict_types=1);

namespace Billing;

/** The outside service that issues invoices. Replace HttpInvoiceService to connect a real one. */
interface InvoiceService
{
    /** Looks for a live document by OUR reference. */
    public function find(string $reference): ?array;

    /**
     * @param  array<string, mixed>  $document
     * @return array{folio: string, total: int}
     *
     * @throws Rejected  it answered no: nothing was issued
     * @throws NoAnswer  we do not know whether it was issued
     */
    public function issue(string $idempotencyKey, array $document): array;

    /** Cancelling twice is the same as cancelling once. */
    public function cancel(string $folio): void;

    /** @return array{documents: int, total: int} what the service has for that month: invoices minus credit notes */
    public function totals(string $month): array;
}
