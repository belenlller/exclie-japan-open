# Avisos filtrados por reglas

[English](README.md) · [日本語](README.ja.md)

> **Solo simulación.** Monitores, personas y datos inventados. Límites de ejemplo, no clínicos. No sirve para uso clínico.

Si cada cosa que pasa manda un mensaje, el personal deja de hacer caso. Aquí los datos del monitor se revisan conforme llegan, unas reglas fijas deciden a quién se llama y un redactor simulado ocupa el lugar de la IA que escribiría la nota.

```
npm run demo      # una noche simulada con ocho camas; escribe out/shift.json
```

Node.js 22.6 o más nuevo. Sin instalar nada, sin llave y sin red. Con el disco ocupado tarda uno o dos minutos.

| Una noche simulada | |
|---|---|
| Mensajes recibidos de los monitores | 11,520 |
| Sonaría sin filtro (cada vez que un signo sale de rango o un sensor se suelta) | 44 |
| Avisos (14 mensajes al teléfono; uno se atendió desde el tablero, con la mensajería caída) | 11 |
| Lecturas críticas sin aviso | 0 de 30 |

Las cifras salen del guion de `src/scenarios.ts`. Otra noche daría otras.

## Cómo funciona

- **Reglas** (`rules.json`, `src/rules.ts`). Una sola lectura crítica avisa de inmediato. Un cambio menor avisa si dura dos minutos o si se repite. Un sensor suelto llama a enfermería a los cinco minutos. Mientras nadie contesta, otros cambios de la misma cama no vuelven a llamar; después de contestar solo se calla el mismo signo, por un tiempo limitado, y otro que salga de rango sí avisa.
- **IA** (`src/writer.ts`). No decide si suena, a quién se llama ni con qué prioridad. Lo crítico no la espera. Si falla, tarda más de 8 segundos o usa un número que no se le dio, sale el texto fijo de la regla.
- **Mensaje.** Una cama y un enlace que pide sesión. Ni nombre ni valores. El segmento del paciente del mensaje HL7 nunca se lee.
- **Bitácora** (`src/journal.ts`). Una línea por hecho, también lo que no sonó y por qué. Después de una caída, el servicio se reconstruye con ella.
- **Especialista externo.** Un médico comparte una imagen. El enlace dura 15 minutos, sirve solo a esa persona y cada intento queda registrado.

## Otros comandos

```
npm run live      # en tiempo real; abrir http://127.0.0.1:31401/board
npm run latency   # tiempos de punta a punta en tu equipo
npm test          # 203 pruebas, unos dos minutos
```

Medido en un Apple M1 Max con otra carga y mensajería simulada (mediana / 95 %): crítico al teléfono, 4.4 / 5.2 ms; con la IA trabada, 4.4 / 4.7 ms; al tablero con la mensajería caída, 15.8 / 32.5 ms.

Para que redacte Claude con tu propia cuenta, ver el README en inglés. En ese caso la cama, los valores y las horas salen hacia Anthropic.

## Qué no hace

- No detecta urgencias ni tiene validación clínica.
- No avisa si un monitor deja de mandar datos por completo, ni si un mensaje no se puede leer (contesta con error y lo anota).
- La mensajería es un archivo en este equipo. Una real tiene que aceptar una llave de repetición; si no, un reintento podría mandar dos veces el mismo mensaje.
- Sin cifrado entre monitor y servicio, un solo proceso y sin rotación de la bitácora. Se entra con un PIN creado en cada corrida.

Apache 2.0. El nombre y el logotipo «Exclie» no están incluidos.
