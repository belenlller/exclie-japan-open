<?php

declare(strict_types=1);

spl_autoload_register(function (string $class): void {
    if (str_starts_with($class, 'Billing\\')) {
        require __DIR__.'/'.substr($class, 8).'.php';
    }
});
