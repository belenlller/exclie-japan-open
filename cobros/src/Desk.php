<?php

declare(strict_types=1);

namespace Billing;

/** What the staff does: order a study, finish it, cancel it. Charge, payment and invoice are derived; nobody types them again. */
final readonly class Desk
{
    public function __construct(private Db $db, private Tariffs $tariffs, private DecisionTable $rules, private ?Invoicer $invoicer = null) {}

    /** @param list<string> $procedures */
    public function order(string $patient, ?string $client, string $moment, string $payer, string $day, array $procedures): int
    {
        if ($procedures === [] || \DateTimeImmutable::createFromFormat('!Y-m-d', $day)?->format('Y-m-d') !== $day) {
            throw new \DomainException('A study needs a valid day and at least one procedure.');
        }

        return $this->db->insert('studies', ['patient_id' => $patient, 'client_id' => $client, 'moment' => $moment, 'payer' => $payer, 'done_on' => $day, 'procedures' => json_encode($procedures)]);
    }

    /** Finishing the study creates its charge and sends the invoice, if one is due now. Returns the charge id. */
    public function finish(int $study, string $method = 'cash'): int
    {
        $charge = $this->db->tx(fn (): int => $this->book($study, $method));
        $this->settle($charge);

        return $charge;
    }

    /** Inside a transaction. Finishing twice (a double click) returns the same charge. */
    public function book(int $study, string $method): int
    {
        $s = $this->study($study);
        if ($s['status'] !== 'ordered') { // [protection: one-charge]
            return $this->db->value('SELECT id FROM charges WHERE study_id = ?', [$study]) ?? throw new \DomainException('The study was cancelled.');
        }
        $procedures = json_decode($s['procedures'], true);
        $quote = $this->tariffs->quote($procedures, $s['done_on']);
        $terms = $this->terms($s, $quote['total']);
        $charge = $this->db->insert('charges', ['study_id' => $study, 'month' => $this->openMonth($s['done_on']), 'net' => $quote['net'], 'total' => $quote['total']]
            + array_diff_key($terms, ['action' => 0]));
        foreach (Money::allocate($quote['total'], $quote['prices']) as $i => $amount) {
            $this->db->insert('charge_items', ['charge_id' => $charge, 'procedure' => $procedures[$i], 'amount' => $amount]);
        }
        $this->db->run("UPDATE studies SET status = 'finished' WHERE id = ?", [$study]);
        $this->bill($charge, $s, $terms, $method);

        return $charge;
    }

    /** A person decides how to bill a study whose combination had no rule. */
    public function reclassify(int $study, string $moment, string $payer, string $method = 'cash'): void
    {
        $charge = $this->db->tx(function () use ($study, $moment, $payer, $method): int {
            $c = $this->db->row('SELECT * FROM charges WHERE study_id = ? AND rule IS NULL AND voided = 0', [$study]) ?? throw new \DomainException('That study already has a rule.');
            $this->db->run('UPDATE studies SET moment = ?, payer = ? WHERE id = ?', [$moment, $payer, $study]);
            $s = $this->study($study);
            $terms = $this->terms($s, $c['total']);
            $terms['rule'] ?? throw new \DomainException('That combination has no rule either.');
            $this->db->run('UPDATE charges SET rule = ?, due_now = ?, due_monthly = ? WHERE id = ?', [$terms['rule'], $terms['due_now'], $terms['due_monthly'], $c['id']]);
            $this->bill($c['id'], $s, $terms, $method);

            return $c['id'];
        });
        $this->settle($charge);
    }

    /** Before the close, the charge is voided. Once the close has started, that month stays as it is and a credit note goes to the next one. */
    public function cancel(int $study): void
    {
        $charge = $this->db->tx(function () use ($study): ?int {
            $s = $this->study($study);
            $c = $this->db->row('SELECT * FROM charges WHERE study_id = ?', [$study]);
            $this->db->run("UPDATE studies SET status = 'cancelled' WHERE id = ?", [$study]);
            if ($s['status'] === 'cancelled' || $c === null) {
                return $c['id'] ?? null;
            }
            $this->chart($study, 'cancelled', '');
            $month = $this->openMonth($c['month'].'-01');
            if ($month === $c['month']) { // [protection: closed-stays]
                $this->db->run('UPDATE charges SET voided = 1 WHERE id = ?', [$c['id']]);
                // "sending" may exist over there: it is not void until the service says so.
                $this->db->run("UPDATE documents SET status = CASE WHEN status IN ('new', 'rejected') THEN 'void' ELSE 'voiding' END WHERE charge_id = ?", [$c['id']]); // [protection: void-unknown]
            } else {
                $now = $this->db->value("SELECT customer_id FROM documents WHERE charge_id = ? AND kind = 'invoice'", [$c['id']]);
                foreach (['now' => [$c['due_now'], $now], 'monthly' => [$c['due_monthly'], $s['client_id']]] as $part => [$amount, $customer]) {
                    $amount > 0 && $this->document("credit:{$study}:{$part}", 'credit', $c['id'], $customer, $month, $amount);
                }
            }
            $paid = $this->db->row('SELECT method, SUM(amount) AS amount FROM payments WHERE charge_id = ?', [$c['id']]);
            if ($paid['amount'] > 0) {
                $this->db->insert('payments', ['charge_id' => $c['id'], 'month' => $month, 'method' => $paid['method'], 'amount' => -$paid['amount']]);
                $this->chart($study, 'refund', (string) $paid['amount']);
            }

            return $c['id'];
        });
        $charge === null || $this->settle($charge);
    }

    /** Sends whatever is pending for a charge. Safe to repeat. */
    public function settle(int $charge): void
    {
        foreach ($this->db->all("SELECT id FROM documents WHERE charge_id = ? AND status IN ('new', 'sending', 'voiding')", [$charge]) as $d) {
            $this->invoicer?->settle($d['id']);
        }
    }

    /** @return array{action: ?string, rule: ?string, due_now: int, due_monthly: int} */
    private function terms(array $s, int $total): array
    {
        $client = $s['client_id'] === null ? null : $this->db->row('SELECT type, patient_pct FROM customers WHERE id = ?', [$s['client_id']]);
        $rule = $this->rules->find($client['type'] ?? 'private', $s['moment'], $s['payer']); // [protection: no-guessing]
        [$now, $monthly] = $rule === null ? [0, 0] : DecisionTable::shares($rule['action'], $total, $client['patient_pct'] ?? 0);

        return ['action' => $rule['action'] ?? null, 'rule' => $rule['id'] ?? null, 'due_now' => $now, 'due_monthly' => $monthly];
    }

    private function bill(int $charge, array $s, array $terms, string $method): void
    {
        if ($terms['due_now'] > 0) {
            $month = $this->db->value('SELECT month FROM charges WHERE id = ?', [$charge]);
            $this->db->insert('payments', ['charge_id' => $charge, 'month' => $month, 'method' => $method, 'amount' => $terms['due_now']]);
            $this->document("charge:{$s['id']}:now", 'invoice', $charge, $terms['action'] === 'client_now' ? $s['client_id'] : $s['patient_id'], $month, $terms['due_now']);
        }
        $this->chart($s['id'], $terms['rule'] === null ? 'no_rule' : 'charged', $terms['rule'] ?? "{$s['moment']} + {$s['payer']}");
        $terms['due_monthly'] > 0 && $this->chart($s['id'], 'monthly_list', (string) $terms['due_monthly']);
    }

    /** The accounting month: the month of the study or, if its close has already started, the next open one. */
    private function openMonth(string $day): string
    {
        $month = substr($day, 0, 7);
        while ($this->db->value('SELECT 1 FROM closings WHERE month = ?', [$month]) !== null) { // [protection: late-goes-next]
            $month = new \DateTimeImmutable($month.'-01')->modify('+1 month')->format('Y-m');
        }

        return $month;
    }

    private function study(int $id): array
    {
        return $this->db->row('SELECT * FROM studies WHERE id = ?', [$id]) ?? throw new \DomainException('No such study.');
    }

    private function document(string $reference, string $kind, int $charge, string $customer, string $month, int $total): void
    {
        $this->db->insert('documents', ['reference' => $reference, 'kind' => $kind, 'charge_id' => $charge, 'customer_id' => $customer, 'month' => $month, 'total' => $total]);
    }

    private function chart(int $study, string $event, string $detail): void
    {
        $this->db->insert('chart', ['study_id' => $study, 'event' => $event, 'detail' => $detail]);
    }
}
