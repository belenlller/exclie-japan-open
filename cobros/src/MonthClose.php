<?php

declare(strict_types=1);

namespace Billing;

/**
 * Closes a month: freeze it, build the monthly lists in small batches, invoice each client once and compare three independent
 * totals. It can be cut at any point and run again: it goes on from the last batch saved. The cash desk keeps working meanwhile.
 */
final readonly class MonthClose
{
    public const BATCH = 500;

    /** Between batches the database is left free for a moment; without it, the cash desk hardly gets a turn. */
    public const BREATHER_US = 8000;

    /** @param ?\Closure(string): void $probe called at the points where the tests cut the process */
    public function __construct(private Db $db, private Tariffs $tariffs, private InvoiceService $service, private Invoicer $invoicer, private ?\Closure $probe = null) {}

    /** @return array<string, mixed> status: stopped (nothing was touched), waiting, unbalanced or closed */
    public function run(string $month): array
    {
        $before = $this->db->row('SELECT * FROM closings WHERE month = ?', [$month]);
        if ($before !== null && $before['status'] === 'closed') {
            return json_decode($before['report'], true);
        }
        $withoutRule = $this->freeze($month);
        if ($withoutRule !== []) {
            return ['status' => 'stopped', 'month' => $month, 'without_rule' => $withoutRule];
        }
        while ($this->batch($month) > 0) {
            usleep(self::BREATHER_US);
        }
        $this->invoice($month);

        $pending = $this->db->all("SELECT reference, status, error FROM documents WHERE month = ? AND status NOT IN ('issued', 'void') ORDER BY id LIMIT 20", [$month]);
        if ($pending !== []) { // [protection: all-settled]
            return ['status' => 'waiting', 'month' => $month, 'pending' => $pending];
        }
        $report = ['month' => $month, 'resumed' => $before !== null] + $this->balance($month);
        if (in_array(false, $report['checks'], true)) { // [protection: must-balance]
            return ['status' => 'unbalanced'] + $report;
        }
        $report = ['status' => 'closed'] + $report;
        $this->db->run("UPDATE closings SET status = 'closed', report = ? WHERE month = ?", [json_encode($report), $month]);

        return $report;
    }

    /** From here on, anything the cash desk saves belongs to the next month. With a study without a rule, nothing starts. */
    private function freeze(string $month): array
    {
        return $this->db->tx(function () use ($month): array {
            $withoutRule = $this->db->all('SELECT s.id AS study, COALESCE(k.type, \'private\') AS client_type, s.moment, s.payer FROM charges c JOIN studies s ON s.id = c.study_id
                LEFT JOIN customers k ON k.id = s.client_id WHERE c.month = ? AND c.rule IS NULL AND c.voided = 0 ORDER BY c.id LIMIT 20', [$month]); // [protection: stop-without-rule]
            if ($withoutRule === []) {
                $this->db->run("INSERT OR IGNORE INTO closings (month, status) VALUES (?, 'closing')", [$month]);
            }

            return $withoutRule;
        });
    }

    /** One short transaction: the lines and the position are saved together, or not at all. */
    private function batch(string $month): int
    {
        return $this->db->tx(fn (): int => $this->take($month)); // [protection: together]
    }

    private function take(string $month): int
    {
        $cursor = $this->db->value('SELECT cursor FROM closings WHERE month = ?', [$month]);
        $rows = $this->db->all('SELECT c.id, c.due_monthly, s.client_id, s.procedures, s.done_on FROM charges c JOIN studies s ON s.id = c.study_id
            WHERE c.month = ? AND c.id > ? AND c.voided = 0 ORDER BY c.id LIMIT '.self::BATCH, [$month, $cursor]);
        $repriced = 0;
        foreach ($rows as $r) {
            $repriced += $this->tariffs->quote(json_decode($r['procedures'], true), $r['done_on'])['total'];
            if ($r['due_monthly'] > 0) {
                $this->db->insert('statement_lines', ['charge_id' => $r['id'], 'month' => $month, 'client_id' => $r['client_id'], 'amount' => $r['due_monthly']]);
            }
        }
        $this->probe && $rows !== [] && ($this->probe)('batch');
        if ($rows !== []) {
            $this->db->run('UPDATE closings SET cursor = ?, counted = counted + ?, repriced = repriced + ? WHERE month = ?', [end($rows)['id'], count($rows), $repriced, $month]);
        }

        return count($rows);
    }

    /** One invoice per client, plus whatever the cash desk left without an answer. */
    private function invoice(string $month): void
    {
        $this->db->run("INSERT OR IGNORE INTO documents (reference, kind, customer_id, month, total)
            SELECT 'month:' || month || ':' || client_id, 'invoice', client_id, month, SUM(amount) FROM statement_lines WHERE month = ? GROUP BY client_id ORDER BY client_id", [$month]);
        foreach ($this->db->all("SELECT id FROM documents WHERE month = ? AND status IN ('new', 'sending', 'voiding') ORDER BY id", [$month]) as $d) {
            $this->invoicer->settle($d['id']);
        }
    }

    /** What was done (studies at their dated price) = what was charged = what the service invoiced. To the yen. */
    private function balance(string $month): array
    {
        $c = $this->db->row('SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(due_now), 0) AS now, COALESCE(SUM(due_monthly), 0) AS monthly FROM charges WHERE month = ? AND voided = 0', [$month]);
        $lines = $this->db->row('SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n, COUNT(DISTINCT client_id) AS clients FROM statement_lines WHERE month = ?', [$month]);
        $closing = $this->db->row('SELECT counted, repriced FROM closings WHERE month = ?', [$month]);
        $items = $this->db->value('SELECT COALESCE(SUM(i.amount), 0) FROM charge_items i JOIN charges c ON c.id = i.charge_id WHERE c.month = ? AND c.voided = 0', [$month]);
        $paid = $this->db->value('SELECT COALESCE(SUM(amount), 0) FROM payments WHERE month = ?', [$month]);
        $credits = $this->db->row("SELECT COALESCE(SUM(total), 0) AS total, COALESCE(SUM(CASE WHEN reference LIKE '%:now' THEN total END), 0) AS now FROM documents WHERE month = ? AND kind = 'credit' AND status = 'issued'", [$month]);
        $documents = $this->db->value("SELECT COUNT(*) FROM documents WHERE month = ? AND status = 'issued'", [$month]);
        $service = $this->service->totals($month);

        return [
            'studies' => $c['n'], 'done' => $closing['repriced'], 'charged' => $c['total'], 'invoiced' => $service['total'], 'credits' => $credits['total'],
            'paid_now' => $c['now'], 'monthly' => $lines['total'], 'monthly_studies' => $lines['n'], 'clients' => $lines['clients'], 'documents' => $service['documents'],
            'checks' => [
                'every_study_counted_once' => $closing['counted'] === $c['n'],
                'done_equals_charged' => $closing['repriced'] === $c['total'],
                'now_plus_monthly_equals_charged' => $c['now'] + $lines['total'] === $c['total'],
                'procedures_add_up' => $items === $c['total'],
                'cash_desk_matches' => $paid === $c['now'] - $credits['now'],
                'invoiced_equals_charged' => $service['total'] === $c['total'] - $credits['total'],
                'same_documents' => $service['documents'] === $documents,
            ],
        ];
    }
}
