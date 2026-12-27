# Se captura una sola vez y el fin de mes se ensaya antes

En un mismo centro y el mismo día, un paciente privado paga en caja y otro, atendido por licitación, pasa a una lista que se cobra
cada mes. Cuando la factura se vuelve a escribir en otro programa, deja de coincidir. Aquí nace del estudio ya registrado, y el fin
de mes se ensaya con un mes inventado.

    php demo.php                # toda la historia y las mediciones en tu equipo (--quick: un mes pequeño)
    php tests/run.php           # 49 pruebas, 24 generadas desde la tabla de decisión
    php tests/protections.php   # quita 18 protecciones, una por una, y comprueba que su prueba falla

Pide PHP 8.4 o más nuevo con `pdo_sqlite`. Sin framework ni paquetes. El servicio de facturación es **simulado** y solo escucha en
127.0.0.1.

- **No factura dos veces:** anota el intento antes de llamar, pregunta antes de reintentar y usa siempre la misma llave.
- **Tabla de decisión:** tipo de cliente, momento de pago y quién paga. Una combinación sin regla detiene el cierre.
- **Fin de mes:** compara lo realizado, lo cargado y lo facturado. Si difieren en un yen, el mes no se cierra.

Medido en un Apple M1 Max de 32 GB, PHP 8.5.12 y SQLite 3.54.1, el 2026-12-26, mediana de 9 corridas y con otros trabajos en el
equipo: 5,000 estudios, 1.7 s y 29.0 MB; 50,000 estudios, 3.7 s y 29.5 MB.

## Lo que NO hace

- No emite facturas reales ni se conecta a un proveedor real.
- No trae las reglas del seguro público japonés ni de ningún impuesto. La tasa de 10 % es un dato de ejemplo.
- No tiene pantallas, usuarios ni contraseñas: el rol es un parámetro. Un sistema real debe tomarlo de la sesión.
- Se probó matar el proceso; no un corte de luz ni un disco dañado.

Pacientes, clientes, precios y códigos son inventados. Apache 2.0; ver `NOTICE`.
