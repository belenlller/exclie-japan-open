<?php

declare(strict_types=1);

namespace Billing;

/**
 * Who is billed, and when. Client type + moment of payment + payer select one rule of rules/decision-table.json.
 * A combination without a rule returns null: the study is kept, and the month cannot be closed until a person decides.
 */
final readonly class DecisionTable
{
    public const ACTIONS = ['patient_now', 'client_now', 'client_monthly', 'split'];

    /** @var array<string, array<string, mixed>> */
    private array $rules;

    /** @param array<string, mixed> $table */
    public function __construct(public array $table)
    {
        $rules = [];
        foreach ($table['rules'] as $rule) {
            foreach ($table['dimensions'] as $name => $values) {
                in_array($rule[$name], $values, true) || throw new \DomainException("{$rule['id']}: unknown {$name}.");
            }
            in_array($rule['action'], self::ACTIONS, true) || throw new \DomainException("{$rule['id']}: unknown action.");
            $key = self::key($rule['client_type'], $rule['moment'], $rule['payer']);
            isset($rules[$key]) && throw new \DomainException("{$rule['id']} repeats {$key}: two rules cannot answer the same case.");
            $rules[$key] = $rule;
        }
        $this->rules = $rules;
    }

    public static function load(?string $file = null): self
    {
        return new self(json_decode((string) file_get_contents($file ?? __DIR__.'/../rules/decision-table.json'), true, flags: JSON_THROW_ON_ERROR));
    }

    /** @return ?array<string, mixed> */
    public function find(string $clientType, string $moment, string $payer): ?array
    {
        return $this->rules[self::key($clientType, $moment, $payer)] ?? null;
    }

    /** @return array{int, int} [invoiced now, left for the monthly list]; the two always add up to the total */
    public static function shares(string $action, int $total, int $patientPct): array
    {
        return match ($action) {
            'patient_now', 'client_now' => [$total, 0],
            'client_monthly' => [0, $total],
            'split' => Money::allocate($total, [$patientPct, 100 - $patientPct]),
        };
    }

    private static function key(string ...$parts): string
    {
        return implode(' | ', $parts);
    }
}
