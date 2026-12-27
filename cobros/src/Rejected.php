<?php

declare(strict_types=1);

namespace Billing;

/** The service answered that it did not issue the document. The message is its error code. */
final class Rejected extends \RuntimeException {}
