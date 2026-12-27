<?php

/*
 * SIMULATED invoicing service: a small HTTP API with its own database. It issues nothing real and copies no real provider.
 * Started by src/Simulator.php on 127.0.0.1 only. The /simulator/* addresses exist so that tests can cause failures.
 */

declare(strict_types=1);

require __DIR__.'/../src/autoload.php';

use Billing\Db;

$db = new Db((string) getenv('SIMULATOR_DB'), __DIR__.'/schema.sql');
$path = (string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$route = $_SERVER['REQUEST_METHOD'].' '.$path;
$input = json_decode((string) file_get_contents('php://input'), true) ?: [];

function answer(int $status, array $data): never
{
    http_response_code($status);
    header('Content-Type: application/json');
    exit(json_encode($data));
}

$show = fn (array $d): array => ['folio' => 'F-'.$d['id'], 'reference' => $d['reference'], 'total' => $d['total'], 'status' => $d['status']];

if ($route === 'GET /up') {
    answer(200, ['up' => true]);
}

if ($route === 'GET /documents') {
    $found = $db->row("SELECT * FROM documents WHERE reference = ? ORDER BY status = 'live' DESC, id LIMIT 1", [(string) ($_GET['reference'] ?? '')]);
    answer(200, ['document' => $found === null ? null : $show($found)]);
}

if ($route === 'POST /documents') {
    $reference = (string) ($input['reference'] ?? '');
    // Each planned failure happens once.
    $fault = $db->tx(fn () => $db->value('DELETE FROM faults WHERE reference = ? RETURNING fault', [$reference]));
    if ($fault === 'down') {
        answer(503, ['error' => 'service_down']);
    }
    if ($fault === 'slow') {
        usleep((int) getenv('SIMULATOR_SILENCE_MS') * 1000); // the client gives up BEFORE we issue
    }
    $key = $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? null;
    $row = ['reference' => $reference, 'kind' => (string) ($input['kind'] ?? ''), 'month' => (string) ($input['month'] ?? ''),
        'customer' => trim((string) ($input['customer_name'] ?? '')), 'code' => $input['customer_code'] ?? null, 'total' => $input['total'] ?? 0];

    [$status, $data] = $db->tx(function () use ($db, $key, $row, $input, $show): array {
        $before = $key === null ? null : $db->row('SELECT * FROM documents WHERE idempotency_key = ?', [$key]);
        if ($before !== null) {
            return array_intersect_key($before, $row) == $row ? [200, ['document' => $show($before)]] : [409, ['error' => 'key_used_with_other_data']];
        }
        $error = match (true) {
            $row['reference'] === '' || ! in_array($row['kind'], ['invoice', 'credit'], true) || ! preg_match('/^\d{4}-\d{2}$/', $row['month']) => 'malformed_request',
            ! is_int($row['total']) || $row['total'] <= 0 => 'total_invalid',
            $row['customer'] === '' => 'customer_name_missing',
            ($input['customer_kind'] ?? '') === 'organization' && ! preg_match('/^FX-\d{4}$/', (string) $row['code']) => 'customer_code_invalid',
            default => null,
        };
        if ($error !== null) {
            return [422, ['error' => $error]];
        }
        $id = $db->insert('documents', $row + ['idempotency_key' => $key]);

        return [201, ['document' => $show(['id' => $id, 'status' => 'live'] + $row)]];
    });
    if ($fault === 'silent') {
        usleep((int) getenv('SIMULATOR_SILENCE_MS') * 1000); // already issued, but the client never hears about it
    }
    answer($status, $data);
}

if (preg_match('#^POST /documents/F-(\d+)/cancel$#', $route, $m)) {
    $db->run("UPDATE documents SET status = 'cancelled' WHERE id = ?", [(int) $m[1]]);
    $row = $db->row('SELECT * FROM documents WHERE id = ?', [(int) $m[1]]);
    answer($row === null ? 404 : 200, $row === null ? ['error' => 'not_found'] : ['document' => $show($row)]);
}

if ($route === 'GET /totals') {
    answer(200, $db->row("SELECT COUNT(*) AS documents, COALESCE(SUM(CASE kind WHEN 'credit' THEN -total ELSE total END), 0) AS total FROM documents WHERE month = ? AND status = 'live'", [(string) ($_GET['month'] ?? '')]));
}

if ($route === 'POST /simulator/fault') {
    $db->run('INSERT OR REPLACE INTO faults (reference, fault) VALUES (?, ?)', [$input['reference'], $input['fault']]);
    answer(200, ['ok' => true]);
}

if ($route === 'POST /simulator/expire-keys') {
    $db->run('UPDATE documents SET idempotency_key = NULL');
    answer(200, ['ok' => true]);
}

answer(404, ['error' => 'not_found']);
