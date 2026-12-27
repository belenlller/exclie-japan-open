# Se captura una sola vez y el fin de mes se ensaya antes

En un mismo centro y el mismo día, un paciente privado paga en caja y otro, atendido por licitación, pasa a una lista que se cobra
cada mes. Cuando la factura se vuelve a escribir en otro programa, deja de coincidir. Aquí nace del estudio ya registrado, y el fin
de mes se ensaya con un mes inventado.

    php demo.php                # toda la historia y las mediciones en tu equipo (--quick: un mes pequeño)
    php tests/run.php           # 49 pruebas, 24 generadas desde la tabla de decisión
    php tests/protections.php   # quita 18 protecciones, una por una, y comprueba que su prueba falla

Pide PHP 8.4 o más nuevo con `pdo_sqlite`. Sin framework ni paquetes. El servicio de facturación es **simulado** y solo escucha en
127.0.0.1.

## Cómo evita facturar dos veces (`src/Invoicer.php`)

1. Anota el intento antes de llamar.
2. Si un intento anterior no tuvo respuesta, pregunta al servicio antes de volver a enviar. Así cubre una llave que ya caducó.
3. Todos los intentos llevan la misma llave de idempotencia. Así cubre un primer intento que todavía va en camino.

Un rechazo vuelve a la persona que puede corregirlo, y solo ese rol puede. Un estudio cancelado cancela su factura; si el mes ya cerró,
ese mes no cambia y la nota de crédito va al siguiente.

## A quién se le cobra y cuándo (`rules/decision-table.json`)

El tipo de cliente, el momento de pago y quién paga eligen una regla. Seis de las 24 combinaciones tienen una. Las demás detienen el
cierre.

## El fin de mes (`src/MonthClose.php`)

Congela el mes, arma las listas en lotes de 500, factura una vez a cada cliente y compara tres totales: los estudios al precio de su
día, los cargos y lo que el servicio dice que facturó. Si difieren en un yen, el mes no se cierra.

Esto comprueba el cierre, no un registro externo: los dos primeros totales usan la misma tabla de precios. Las facturas emitidas
durante el mes se cargaron antes en el servicio simulado. El cierre emite las 7 mensuales.

Medido en un Apple M1 Max de 32 GB, macOS, PHP 8.5.12 y SQLite 3.54.1, el 2026-12-26, con otros trabajos en el equipo. Mediana de 9
corridas (`recording/run.json`):

| Estudios | Tiempo | El peor | Memoria |
|---|---|---|---|
| 5,000 | 1.7 s | 1.9 s | 29.0 MB |
| 50,000 | 3.7 s | 5.2 s | 29.5 MB |

Los dos meses cerraron sin diferencia.

Cortado con SIGKILL tras 25,000 de 50,000 estudios, siguió desde ahí y dio el mismo resultado. Con una caja cobrando sin pausa, se
completaron 26 cobros durante el cierre, de 0.16 s cada uno (el peor, 0.49 s; sin cierre, 0.09 s), y ninguno se perdió ni se repitió.
Los tiempos cambian mucho según lo que esté haciendo el equipo.

## Lo que NO hace

- No emite facturas reales ni se conecta a un proveedor real.
- No trae las reglas del seguro público japonés ni de ningún impuesto. La tasa de 10 % es un dato de ejemplo.
- No tiene pantallas, usuarios ni contraseñas: el rol es un parámetro. Un sistema real debe tomarlo de la sesión.
- SQLite deja escribir a un solo proceso a la vez. Está aquí para que puedas probarlo solo, no como recomendación para un hospital.
- Se probó matar el proceso; no un corte de luz ni un disco dañado.

Pacientes, clientes, precios y códigos son inventados. Apache 2.0; ver `NOTICE`.
