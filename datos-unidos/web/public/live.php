<?php

declare(strict_types=1);
// Live feed while the hospitals send. The receiver says what arrived, never about whom.
$feed = 'http://127.0.0.1:31711';
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src {$feed}; frame-ancestors 'none'; base-uri 'none'");
?>
<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Live: three systems, one format</title>
<style>
    :root { color-scheme: light dark; --hoja: #fff; --fondo: #f7f7f5; --texto: #1c1f23; --suave: #5a6068; --linea: #dcdfe3; --kept: #0a8068; --wait: #c77700; --lost: #8b939b; }
    @media (prefers-color-scheme: dark) { :root { --hoja: #1a2026; --fondo: #12161a; --texto: #e8ebee; --suave: #a5adb6; --linea: #333b43; --kept: #2fa287; --wait: #c98500; } }
    * { box-sizing: border-box; } body { margin: 0; background: var(--fondo); color: var(--texto); font: 17px/1.6 system-ui, "Hiragino Sans", sans-serif; } main { max-width: 1080px; margin: 0 auto; padding: 28px 20px; }
    .systems { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); } section { background: var(--hoja); border: 1px solid var(--linea); border-radius: 12px; padding: 16px 20px; } h2 { font-size: 1.05rem; margin: 0; }
    .n { font-size: 3rem; font-weight: 700; line-height: 1.2; color: var(--kept); font-variant-numeric: tabular-nums; } small { color: var(--suave); } ol { list-style: none; padding: 0; margin: 16px 0; } li { border-left: 5px solid var(--c); background: var(--hoja); padding: 7px 14px; margin: 6px 0; border-radius: 4px; }
    .stored { --c: var(--kept); } .duplicate { --c: var(--lost); } .set_aside { --c: var(--wait); }
</style></head>
<body><main>
<h1>Three systems, one format</h1>
<div class="systems">
<?php foreach (['hospital-a' => 'HL7 v2, the way of hospital A', 'hospital-b' => 'HL7 v2, the way of hospital B', 'registry-c' => 'CSV file'] as $system => $name) { ?>
    <section data-system="<?= $system ?>"><h2><?= $name ?></h2><div class="n">0</div><small><b data-n="duplicate">0</b> repeated · <b data-n="set_aside">0</b> set aside</small></section>
<?php } ?>
</div>
<ol id="last"></ol>
<p><a href="/">See the result</a></p>
</main><script src="/live.js" data-feed="<?= $feed ?>/events"></script></body>
</html>
