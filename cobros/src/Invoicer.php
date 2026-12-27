<?php

declare(strict_types=1);

namespace Billing;

/**
 * Sends documents to the invoicing service without ever billing twice. It can be called again at any time, by anybody:
 *  1. the attempt is written down BEFORE calling, so a crash leaves a trace;
 *  2. if an earlier attempt had no answer, it ASKS the service before sending again;
 *  3. every attempt carries the same idempotency key, in case the first one is still on its way.
 */
final readonly class Invoicer
{
    /** Who can fix each rejection, and which customer field. Anything else goes to the supervisor. */
    public const FIXES = [
        'customer_name_missing' => ['role' => 'reception', 'field' => 'name'],
        'customer_code_invalid' => ['role' => 'contracts', 'field' => 'code'],
    ];

    /** @param ?\Closure(string): void $probe called at the points where the tests cut the process */
    public function __construct(private Db $db, private InvoiceService $service, private ?\Closure $probe = null) {}

    /** Takes a document as far as it can go. Returns its status. */
    public function settle(int $id): string
    {
        $d = $this->document($id);
        try {
            match ($d['status']) {
                'new', 'sending' => $this->send($d),
                'voiding' => $this->void($d),
                default => null,
            };
        } catch (NoAnswer) {
            $this->chart($d, 'no_answer', $d['reference']);
        } catch (Rejected $e) {
            $this->reject($d, $e->getMessage());
        }

        return $this->document($id)['status'];
    }

    /** The person whose job it is corrects the customer's data, and the same document goes out again. */
    public function correct(int $taskId, string $role, string $value): string
    {
        $task = $this->db->row('SELECT t.*, d.customer_id FROM tasks t JOIN documents d ON d.id = t.document_id WHERE t.id = ? AND t.done = 0', [$taskId]) ?? throw new \DomainException('No such pending task.');
        if ($task['role'] !== $role) { // [protection: right-person]
            throw new \DomainException("This correction belongs to {$task['role']}, not to {$role}.");
        }
        $field = self::FIXES[$task['error']]['field'] ?? throw new \DomainException('This error is not fixed by editing the customer.');
        $value = trim($value);
        if ($value === '' || mb_strlen($value) > 100) {
            throw new \DomainException('Empty or too long.');
        }
        $this->db->tx(function () use ($task, $field, $value): void {
            $this->db->run("UPDATE customers SET {$field} = ? WHERE id = ?", [$value, $task['customer_id']]);
            $this->db->run("UPDATE documents SET status = 'new', error = NULL WHERE id = ? AND status = 'rejected'", [$task['document_id']]);
            $this->db->run('UPDATE tasks SET done = 1 WHERE id = ?', [$task['id']]);
            $this->chart($this->document($task['document_id']), 'corrected', $field);
        });

        return $this->settle($task['document_id']);
    }

    private function send(array $d): void
    {
        $found = $d['status'] === 'sending' ? $this->service->find($d['reference']) : null; // [protection: ask-first]
        if ($found !== null) {
            $this->accept($d, $found, 'found');

            return;
        }
        $this->db->run("UPDATE documents SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status IN ('new', 'sending')", [$d['id']]); // [protection: write-first]
        $reply = $this->service->issue($this->key($d), $this->payload($d));
        $this->probe && ($this->probe)('issued');
        $this->accept($d, $reply, 'issued');
    }

    private function accept(array $d, array $reply, string $event): void
    {
        if ($reply['total'] !== $d['total']) { // [protection: same-amount]
            $this->reject($d, 'amount_differs');

            return;
        }
        $this->db->tx(function () use ($d, $reply, $event): void {
            // If somebody cancelled the study meanwhile, the status is "voiding" and stays so: void() will find this document.
            if ($this->db->run("UPDATE documents SET status = 'issued', folio = ? WHERE id = ? AND status IN ('new', 'sending')", [$reply['folio'], $d['id']])->rowCount() === 1) {
                $this->chart($d, $event, $reply['folio']);
            }
        });
    }

    private function reject(array $d, string $error): void
    {
        $this->db->tx(function () use ($d, $error): void {
            if ($d['status'] === 'voiding') { // never issued: nothing to cancel over there
                $this->db->run("UPDATE documents SET status = 'void' WHERE id = ?", [$d['id']]);
                $this->chart($d, 'void', '');

                return;
            }
            if ($this->db->run("UPDATE documents SET status = 'rejected', error = ? WHERE id = ? AND status IN ('new', 'sending')", [$error, $d['id']])->rowCount() === 1) {
                $role = self::FIXES[$error]['role'] ?? 'supervisor';
                $this->db->insert('tasks', ['document_id' => $d['id'], 'role' => $role, 'error' => $error]);
                $this->chart($d, 'rejected', "{$error} > {$role}");
            }
        });
    }

    private function void(array $d): void
    {
        // An attempt without answer may have been issued, or may be about to be. Pin it down with the same key, then cancel it.
        $there = $this->service->find($d['reference']) ?? $this->service->issue($this->key($d), $this->payload($d));
        $this->service->cancel($there['folio']);
        $this->db->tx(function () use ($d, $there): void {
            $this->db->run("UPDATE documents SET status = 'void', folio = ? WHERE id = ?", [$there['folio'], $d['id']]);
            $this->chart($d, 'void', $there['folio']);
        });
    }

    private function key(array $d): string
    {
        return 'demo-'.$d['reference']; // [protection: same-key]
    }

    private function payload(array $d): array
    {
        $c = $this->db->row('SELECT * FROM customers WHERE id = ?', [$d['customer_id']]);

        return ['reference' => $d['reference'], 'kind' => $d['kind'], 'month' => $d['month'], 'total' => $d['total'],
            'customer_kind' => $c['type'] === 'patient' ? 'person' : 'organization', 'customer_name' => $c['name'], 'customer_code' => $c['code']];
    }

    private function document(int $id): array
    {
        return $this->db->row('SELECT * FROM documents WHERE id = ?', [$id]) ?? throw new \DomainException('No such document.');
    }

    /** The answer goes back to the medical record of the study. Monthly invoices belong to no single study. */
    private function chart(array $d, string $event, string $detail): void
    {
        if ($d['charge_id'] !== null) {
            $this->db->run('INSERT INTO chart (study_id, event, detail) SELECT study_id, ?, ? FROM charges WHERE id = ?', [$event, $detail, $d['charge_id']]);
        }
    }
}
