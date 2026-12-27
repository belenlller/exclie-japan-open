<?php

declare(strict_types=1);

namespace Billing;

/** Amounts are whole yen in integers. There is no float anywhere in this project. */
final class Money
{
    /** Tax rounded half up. The rate is sample data, not a rule of any country. */
    public static function tax(int $net, int $ratePercent): int
    {
        return intdiv($net * $ratePercent + 50, 100);
    }

    /**
     * Splits an amount in proportion to the weights. The parts ALWAYS add up to the amount: each one is rounded down and the
     * yen left over go, one by one, to the largest remainders (ties: the first one listed).
     *
     * @param  list<int>  $weights  zero or more; if all are zero, equal parts
     * @return list<int>
     */
    public static function allocate(int $amount, array $weights): array
    {
        if ($amount < 0 || $weights === [] || min($weights) < 0) {
            throw new \InvalidArgumentException('Cannot allocate: negative amount, negative weight or nobody to receive it.');
        }
        $sum = array_sum($weights);
        if ($sum === 0) {
            $weights = array_fill(0, count($weights), 1);
            $sum = count($weights);
        }
        $parts = array_map(fn (int $w): int => intdiv($amount * $w, $sum), $weights);
        $remainders = array_map(fn (int $w): int => $amount * $w % $sum, $weights);
        arsort($remainders); // stable since PHP 8.0
        foreach (array_slice(array_keys($remainders), 0, $amount - array_sum($parts)) as $i) {
            $parts[$i]++; // [protection: no-yen-lost]
        }

        return $parts;
    }
}
