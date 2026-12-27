# Borrador de protocolo: ¿ayuda esta pantalla a llenar bien?

Borrador para discutirlo con una universidad. No hay acuerdo con ninguna y no se ha reunido a nadie. Los supuestos están marcados para que se cambien antes de empezar.

## Pregunta
Con casos ficticios, ¿las personas cometen menos errores al capturar con la pantalla nueva que con la de siempre? Y si es así, ¿sigue pasando semanas después, cuando deja de ser novedad?

**Hipótesis principal:** menos errores por persona. **Lo que vigilamos en contra:** que la pantalla nueva cause errores propios, sobre todo confirmar un dato viejo sin leerlo.

## Quiénes y cómo
- **Participantes:** estudiantes de radiología, enfermería, medicina o informática médica. Son estudiantes, no personal en turno: el resultado no se puede pasar tal cual a un hospital.
- **Diseño cruzado:** cada persona usa las dos pantallas y se compara consigo misma.
- **Sorteo:** cuatro grupos iguales, según qué pantalla va primero y qué juego de casos toca en cada una. Lo hace un programa, en bloques, y quien recibe a los participantes no lo conoce de antemano.
- **Sesión 1:** cinco minutos de práctica con cada pantalla, seis casos con una, descanso de diez minutos y seis casos con la otra. Los dos juegos de casos tienen la misma dificultad y las mismas trampas: un dato viejo, una respuesta que no se pudo obtener, una cantidad fácil de teclear mal y una persona que no corresponde.
- **Sesiones 2 y 3:** a las 4 y a las 8 semanas, con casos nuevos.
- **A ciegas, hasta donde se puede:** quien participa ve qué pantalla usa. Quien califica los errores recibe los datos sin saber de qué pantalla vienen.

## Qué se mide, en este orden
1. **Errores por persona** (medida principal): datos que no coinciden con el caso, sumados en los seis casos. Los que causa confirmar sin leer se cuentan también aparte.
2. **Vacíos** que no dicen por qué están vacíos.
3. **Tiempo** por caso. Solo se interpreta si los errores no suben.
4. **Carga percibida**, con un cuestionario ya validado en el idioma de los participantes.
5. **Si sigue sirviendo:** la diferencia de errores en las semanas 4 y 8.

## Cuántas personas
Cálculo para comparar a cada persona consigo misma, con prueba de dos lados y 5 % de error. El tamaño del efecto es la diferencia media de errores dividida entre su desviación estándar.

| Efecto supuesto | Con 80 % de potencia | Con 90 % de potencia |
|---|---|---|
| 0.5 | 34 | 44 |
| **0.4** | 51 | **68** |
| 0.3 | 90 | 119 |

**Propuesta: 88 personas, 22 por grupo.** Son las 68 de la tabla, más las que se pierdan si 20 % no regresa (68 / 0.8 = 85), redondeado para que los cuatro grupos sean iguales.

Supuestos a la vista: el 0.4 no sale de ningún estudio, lo elegimos como el efecto más pequeño que justificaría cambiar una pantalla. Un piloto con 12 personas, que no cuentan en el resultado, sirve para estimar la variación y rehacer la cuenta antes de empezar. El 20 % de pérdidas también es un supuesto.

## Cómo se analiza
- Modelo mixto de conteo: pantalla, orden, juego de casos y sesión, con cada persona como efecto aleatorio. El plan se registra en público antes del primer participante.
- **Aprendizaje:** quien ya usó una pantalla llega con práctica a la otra. Por eso se sortea el orden y se informa si el orden cambió el resultado.
- **Novedad:** una pantalla nueva puede funcionar solo por ser nueva. La sesión 1 sola no basta: el resultado que vale es el de la semana 8. Si la ventaja se reduce a menos de la mitad, se informa como efecto de novedad.
- Se publican todos los resultados, también los que no favorezcan a la pantalla.

## Cuidado de las personas
- Los pacientes de los casos son inventados. De los participantes no se guarda nombre junto a sus respuestas: solo una clave.
- Participar es voluntario, se puede dejar en cualquier momento y **no cambia calificaciones**, ni a favor ni en contra. Invita y recoge el consentimiento alguien que no les da clase. El profesor no sabe quién participó.
- Una compensación, si la hay, es igual para todos y no depende del resultado.
- No empieza hasta que lo revise y lo apruebe el **comité de ética** de la universidad.
- Quien hizo la pantalla no recluta, no califica y no analiza solo. Su interés se declara.

## Qué nos haría abandonar la idea
Se decide antes de ver los datos. Basta con una:
1. En la semana 8 no hay menos errores, o el intervalo de confianza incluye que haya más.
2. Los errores por confirmar sin leer suben más de lo que bajan los demás.
3. Alguna de las trampas graves (persona equivocada, cantidad diez veces mayor) pasa más veces con la pantalla nueva.
4. Se ahorra tiempo, pero con más errores. Eso cuenta como fracaso, no como empate.

Los incentivos económicos no entran en este estudio. Solo tendría sentido probarlos después, por separado, y si la pantalla pasa estas cuatro condiciones.

## Módulo de clase: diseñar, probar y criticar
Cuatro sesiones de 90 minutos, en equipos de 4 o 5 con papeles que rotan: quien diseña, quien prueba, quien observa y quien lleva el registro. Es una actividad del curso, separada del estudio: nadie tiene que participar en el estudio para aprobarla.

| Sesión | Qué hacen | Qué entregan |
|---|---|---|
| 1. Mirar | Llenan las dos pantallas y anotan dónde dudaron. Buscan errores que ninguna detecta. | Lista de cinco fallas, con la entrada que las provoca |
| 2. Diseñar | Rehacen una sola parte, en papel o en el código. | Un cambio y la razón, en una página |
| 3. Probar | Otro equipo usa su versión con casos ficticios. Miden errores antes que tiempo. | Resultados, también los malos |
| 4. Criticar | Cada equipo defiende el diseño de otro y ataca el propio. Discuten la propuesta de incentivos: quién podría salir perdiendo. | Qué conservarían, qué quitarían y qué no saben |

Se califica el razonamiento y la honestidad del registro, no que su pantalla gane. Un equipo que demuestra que su idea no sirve puede sacar la nota más alta.
