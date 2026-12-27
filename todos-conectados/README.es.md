# Todos conectados

[English](README.md) · [日本語](README.ja.md)

> **Solo simulación.** Empresas, pacientes, cobros y avisos son inventados. No sirve para uso clínico.

La recepción habla HL7. Cobros exporta CSV en Shift_JIS con fechas de era. Los monitores hablan JSON. Lo común es unirlos con un sistema
en medio del que todos dependen. Aquí cada empresa conserva su sistema y agrega **un solo archivo** que dice dónde está cada dato. No hay
servidor central: cada una corre un programa pequeño junto a su sistema y habla directo con las demás.

```
./run.sh          # el día completo, de verdad: empresas prendidas, apagadas, congeladas y cortadas al azar
./run.sh page     # la página: http://127.0.0.1:31860
./run.sh check examples/company-e.json examples/company-e-sample.json
```

Pide Node.js 22.6 o más nuevo, y PHP 8.4 o más nuevo para la página. No instala nada.

| Lo que se midió (corrida grabada, una sola computadora) | |
|---|---|
| Un día con 5 empresas: entregas, perdidas, repetidas | 33, 0, 0 |
| El mismo día, apagando cada una de las cinco por turno | 0 perdidas y 0 repetidas en los cinco casos |
| Con cobros apagado, entregas entre las demás | 8 |
| Programas cortados al azar (`kill -9`) mientras enviaban | 240 veces en 60 rondas |
| Entregas esperadas en esas rondas, perdidas, repetidas | 11,460, 0, 0 |
| Mensajes enviados otra vez tras un corte y reconocidos | 64 |

Un mensaje para tres empresas cuenta como tres entregas. Las cifras salen de `recorded/recording.json`.

## Cómo funciona

- **Un archivo por empresa** (`companies/*.json`, `link/company.ts`): el mismo sirve para leer y para escribir. Lo escrito se vuelve a leer y se compara.
- **Un contrato pequeño** (`contract/`, [CONTRACT.md](CONTRACT.md)): pacientes, cobros y avisos. Las versiones 1.0 y 1.1 conviven; la 2.0 se aparta con su explicación.
- **El enlace** (`link/link.ts`): una fila por empresa. La que está apagada o no contesta solo se retrasa a sí misma.
- **Nada perdido, nada doble**: cada mensaje está en disco antes de enviarse, se envía hasta que la otra parte contesta y se reconoce si llega otra vez.
- **Un mensaje con error** se aparta con su motivo. Los que siguen continúan.
- **La revisión** (`link/check.ts`, [ADDING_A_COMPANY.md](ADDING_A_COMPANY.md)): cada empresa la corre sola, con datos inventados.

## Pruebas

```
./run.sh test          # 23 pruebas del enlace y todos los estados de la página en tres idiomas
./run.sh protections   # quita 35 protecciones del código, una por una, y exige que una prueba lo note
```

## Lo que no hace

- **No cifra**, ni en el camino ni en los archivos. Los mensajes van firmados; las respuestas, no. Solo escucha en `127.0.0.1`.
- No se probó con una red real, un corte de luz ni un disco dañado. Cada empresa fue un programa en la misma computadora.
- Supone que todas las empresas usan el mismo número de paciente. Unir pacientes con números distintos es otro problema.
- No cancela ni corrige cobros. Los avisos muestran que el mensaje llega; no sustituyen la alarma del monitor.
- El diario crece sin límite y guarda los datos que llevó. Una empresa nueva recibe también lo anterior de los tipos acordados.
- Un valor de CSV que empieza con `=` se entrega tal cual: una hoja de cálculo podría tomarlo por fórmula.
- El formato es propio de este proyecto. No es un estándar nacional. El gobierno de Japón desarrolla un servicio público para compartir documentos y
  datos clínicos; esto podría complementarlo en lo que ese servicio no abarque, y nadie ha comprobado que funcionen juntos.

Con datos reales harían falta además el consentimiento que pida la ley, contratos entre las partes y una revisión de seguridad.
No tiene costo de licencia. Ponerlo a trabajar sí ocupa horas de la gente de cada empresa.

Apache 2.0. El nombre y el logotipo «Exclie» no están incluidos.
