<?php

declare(strict_types=1);

namespace Billing;

/** SQLite with the few helpers this project needs. Every write goes in a short transaction that takes the lock from the start. */
final class Db
{
    public readonly \PDO $pdo;

    /** @var array<string, \PDOStatement> */
    private array $prepared = [];

    public function __construct(string $file, string $schemaFile)
    {
        $this->pdo = new \PDO('sqlite:'.$file, options: [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC, \PDO::ATTR_TIMEOUT => 20]);
        $this->pdo->exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
        $this->pdo->exec((string) file_get_contents($schemaFile));
    }

    /** @param list<int|string|null> $values */
    public function run(string $sql, array $values = []): \PDOStatement
    {
        $statement = $this->prepared[$sql] ??= $this->pdo->prepare($sql);
        $statement->execute($values);

        return $statement;
    }

    /** @return list<array<string, mixed>> */
    public function all(string $sql, array $values = []): array
    {
        return $this->run($sql, $values)->fetchAll();
    }

    /** @return ?array<string, mixed> */
    public function row(string $sql, array $values = []): ?array
    {
        return $this->all($sql, $values)[0] ?? null;
    }

    public function value(string $sql, array $values = []): int|string|null
    {
        $row = $this->row($sql, $values);

        return $row === null ? null : array_values($row)[0];
    }

    /** @param array<string, int|string|null> $data */
    public function insert(string $table, array $data): int
    {
        $this->run("INSERT INTO {$table} (".implode(', ', array_keys($data)).') VALUES ('.implode(', ', array_fill(0, count($data), '?')).')', array_values($data));

        return (int) $this->pdo->lastInsertId();
    }

    /** All or nothing. IMMEDIATE takes the write lock first, so what is read inside cannot change before the commit. */
    public function tx(\Closure $work): mixed
    {
        $this->pdo->exec('BEGIN IMMEDIATE');
        try {
            $result = $work();
            $this->pdo->exec('COMMIT');

            return $result;
        } catch (\Throwable $e) {
            $this->pdo->exec('ROLLBACK');
            throw $e;
        }
    }
}
