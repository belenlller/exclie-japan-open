# Una ayuda para llenar bien desde el principio

[English](README.md) · [日本語](README.ja.md)

> **Solo demostración.** Pacientes y personal inventados. No sirve para uso clínico. No se ha probado con personas en un estudio.

La misma captura en dos pantallas: un formulario en blanco y uno que ya enseña lo que el sistema sabe y ayuda con lo demás. Un técnico registra un estudio; un médico cierra su nota. Pruebas las dos y ves tu tiempo, tus teclas, tus vacíos y tus errores. Nada se guarda ni se envía.

```
npm run page      # y abrir http://127.0.0.1:31660
```

Node.js 22 o más nuevo y PHP 8.4 o más nuevo. Sin instalar nada.

## Qué hace la pantalla nueva

1. Lo que ya se sabe está puesto y se **confirma**. Lo puesto y lo confirmado se ven distintos.
2. El avance dice la verdad. Si ya hay datos no empieza en cero, y si no hay ninguno, sí (hay una casilla para probarlo).
3. Primero lo fácil.
4. Dice qué falta, y la lista se vacía sola.
5. Un valor raro se pregunta al momento. Decide la persona.
6. Una pausa breve para leer la fecha de nacimiento, justo antes de anotar lo que nadie más sabe.
7. «No se sabe» y «no se exploró» son respuestas.
8. Al cerrar, dice qué quedó listo para la siguiente persona.
9. Solo te comparas con tu propia marca, primero los errores y luego el tiempo, y se puede apagar. Sin lista de lugares ni reloj a la vista.

La segunda vista, *Todos ganan*, es una **propuesta sin probar** de incentivo: cuatro personas inventadas, cinco reglas y qué sale mal al quitar cada una.

## Medido con un guion, no con personas

`npm run measure` llena las dos pantallas con cuatro casos inventados y escribe `run/measure.json`.

| | En blanco | La nueva |
|---|---|---|
| Errores puestos a propósito que pasan sin aviso | 11 de 14 | 4 de 14 |
| Caracteres por teclear (español; un estudio y una nota) | 162 | 63 |
| Datos que se teclean aunque el sistema ya los tenía | 10 | 0 |
| Datos vacíos porque no existe esa respuesta | 2 | 0 |
| Elecciones y confirmaciones | 4 | 11 |

Los errores los elegimos nosotros y el formulario en blanco también lo hicimos nosotros: otra lista daría otro resultado. Dos de los cuatro que pasan en la nueva **no pueden ocurrir** en la de siempre: vienen de confirmar un dato viejo sin leerlo. La pausa de identidad solo sirve si la persona lee el brazalete; el guion siempre lo lee.

## Cómo está hecho

| Dónde | Qué |
|---|---|
| `web/public/app/core.js` | Las dos pantallas sin página: qué piden, qué saben, de qué dudan y qué dejan pasar. Sin dependencias |
| `web/public/app/ui.js` | La página. Teclado, lector de pantalla, movimiento reducido, teléfono |
| `web/Rewards.php` | El ejemplo de incentivos, en aritmética simple |
| `web/body.php`, `web/lang/` | La página y sus textos en tres idiomas |
| `measure/run.js` | El guion que mide |
| `ESTUDIO.md` | Borrador de protocolo para un estudio con personas |

```
npm test              # reglas, medición, textos y páginas
npm run test:browser  # pide `npm install` y Chrome; también escribe capturas/
```

## Lo que NO hace

- No demuestra que alguien trabaje más rápido ni mejor. Para eso hace falta un estudio con personas.
- No descubre una cantidad equivocada pero creíble, ni a quien escribe cualquier cosa para terminar.
- El rango del contraste (20 a 150 mL) es un ejemplo, no un límite clínico.
- No está conectada a ningún sistema: lo que «ya se sabe» sale de un archivo de casos inventados.
- No se probó con un lector de pantalla real; solo se revisaron nombres, papeles y foco en un navegador.

Apache 2.0. El nombre y el logotipo «Exclie» no están incluidos.
