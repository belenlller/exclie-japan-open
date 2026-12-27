<?php

declare(strict_types=1);

namespace Billing;

/** Time ran out, the line was cut or the service failed. It is NOT a "no": the invoice may exist. */
final class NoAnswer extends \RuntimeException {}
