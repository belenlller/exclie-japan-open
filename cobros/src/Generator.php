<?php

declare(strict_types=1);

namespace Billing;

/** Invents a clinic and a month of work. Same seed, same month. No real client, patient or price. */
final class Generator
{
    public const PRICES = ['chest_xray' => 3400, 'abdominal_ultrasound' => 7300, 'knee_mri' => 18600, 'chest_ct' => 14500, 'mammography' => 6100, 'bone_density' => 4700, 'ecg' => 1900, 'thyroid_ultrasound' => 5900];

    /** client, moment, payer, weight: how often it appears in the invented month */
    private const MIX = [
        [null, 'at_visit', 'patient', 45], ['T-1', 'monthly', 'client', 14], ['T-2', 'monthly', 'client', 10], ['T-3', 'monthly', 'client', 8],
        ['A-1', 'at_visit', 'both', 6], ['A-2', 'at_visit', 'both', 3], ['A-2', 'monthly', 'client', 4], ['B-1', 'monthly', 'client', 4], ['B-2', 'monthly', 'client', 3], ['B-2', 'at_visit', 'client', 3],
    ];

    public static function clinic(Db $db): void
    {
        $db->tx(function () use ($db): void {
            foreach ([['T-1', 'tender', 'Public body T1', 0], ['T-2', 'tender', 'Public body T2', 0], ['T-3', 'tender', 'Public body T3', 0], ['A-1', 'insurer', 'Insurer A1', 25],
                ['A-2', 'insurer', 'Insurer A2', 35], ['B-1', 'company', 'Company B1', 0], ['B-2', 'company', 'Company B2', 0]] as $i => [$id, $type, $name, $pct]) {
                $db->insert('customers', ['id' => $id, 'type' => $type, 'name' => $name.' (fictional)', 'code' => sprintf('FX-%04d', 1001 + $i), 'patient_pct' => $pct]);
            }
            foreach (range(1, 400) as $n) {
                $db->insert('customers', ['id' => sprintf('P-%03d', $n), 'type' => 'patient', 'name' => sprintf('Sample Patient %03d', $n)]);
            }
            foreach (self::PRICES as $procedure => $price) {
                $db->insert('tariffs', ['procedure' => $procedure, 'valid_from' => '2026-01-01', 'price' => $price]);
            }
        });
    }

    /** New prices from one day on: 7 % more, in whole yen. */
    public static function newTariff(Db $db, string $from): void
    {
        foreach (self::PRICES as $procedure => $price) {
            $db->insert('tariffs', ['procedure' => $procedure, 'valid_from' => $from, 'price' => intdiv($price * 107, 100)]);
        }
    }

    /**
     * Studies go through the same Desk::book() as at the counter. The invoices already issued during the month are copied
     * straight into the simulator's file, instead of making tens of thousands of HTTP calls: the close is what is measured.
     */
    public static function month(Db $db, string $simulatorFile, string $month, int $studies, int $seed = 20261226): void
    {
        $dice = new \Random\Randomizer(new \Random\Engine\Mt19937($seed));
        $desk = new Desk($db, new Tariffs($db), DecisionTable::load());
        $bag = array_merge(...array_map(fn (array $m): array => array_fill(0, $m[3], $m), self::MIX));
        $days = (int) new \DateTimeImmutable($month.'-01')->format('t');
        $names = array_keys(self::PRICES);

        for ($done = 0; $done < $studies; $done += 2000) {
            $db->tx(function () use ($db, $desk, $dice, $bag, $days, $names, $month, $studies, $done): void {
                for ($i = $done; $i < min($studies, $done + 2000); $i++) {
                    [$client, $moment, $payer] = $bag[$dice->getInt(0, count($bag) - 1)];
                    $procedures = array_map(fn (int $k): string => $names[$k], $dice->pickArrayKeys($names, $dice->getInt(1, 10) > 7 ? $dice->getInt(2, 3) : 1));
                    $id = $desk->order(sprintf('P-%03d', $dice->getInt(1, 400)), $client, $moment, $payer, sprintf('%s-%02d', $month, 1 + intdiv($i * $days, $studies)), $procedures);
                    $desk->book($id, $dice->getInt(0, 1) ? 'cash' : 'card');
                }
            });
        }

        $db->run('ATTACH DATABASE ? AS sim', [$simulatorFile]);
        $db->tx(function () use ($db): void {
            $db->run("INSERT INTO sim.documents (id, idempotency_key, reference, kind, month, customer, code, total)
                SELECT d.id, 'demo-' || d.reference, d.reference, d.kind, d.month, c.name, c.code, d.total FROM main.documents d JOIN main.customers c ON c.id = d.customer_id WHERE d.status = 'new'");
            $db->run("UPDATE main.documents SET status = 'issued', attempts = 1, folio = 'F-' || id WHERE status = 'new'");
        });
        $db->run('DETACH DATABASE sim');
    }
}
