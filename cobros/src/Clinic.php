<?php

declare(strict_types=1);

namespace Billing;

/** Puts the pieces together over one database file and one invoicing service. */
final readonly class Clinic
{
    public Db $db;

    public Tariffs $tariffs;

    public Invoicer $invoicer;

    public Desk $desk;

    public MonthClose $close;

    public function __construct(string $file, public InvoiceService $service, ?\Closure $probe = null)
    {
        $this->db = new Db($file, __DIR__.'/schema.sql');
        $this->tariffs = new Tariffs($this->db);
        $this->invoicer = new Invoicer($this->db, $service, $probe);
        $this->desk = new Desk($this->db, $this->tariffs, DecisionTable::load(), $this->invoicer);
        $this->close = new MonthClose($this->db, $this->tariffs, $service, $this->invoicer, $probe);
    }
}
