<?php

declare(strict_types=1);

namespace Billing;

/** Price list with dates. The price is the one in force on the day of the study, not on the day somebody types it. */
final readonly class Tariffs
{
    public function __construct(private Db $db, public int $taxRate = 10) {}

    public function price(string $procedure, string $day): int
    {
        return $this->db->value('SELECT price FROM tariffs WHERE procedure = ? AND valid_from <= ? ORDER BY valid_from DESC LIMIT 1', [$procedure, $day]) // [protection: dated-price]
            ?? throw new \DomainException("No price for {$procedure} on {$day}.");
    }

    /**
     * @param  list<string>  $procedures
     * @return array{net: int, total: int, prices: list<int>}
     */
    public function quote(array $procedures, string $day): array
    {
        $prices = array_map(fn (string $p): int => $this->price($p, $day), $procedures);
        $net = array_sum($prices);

        return ['net' => $net, 'total' => $net + Money::tax($net, $this->taxRate), 'prices' => $prices];
    }
}
