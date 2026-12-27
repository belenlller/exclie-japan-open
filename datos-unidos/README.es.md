# ¿Cuántos pacientes tengo de verdad?

[English](README.md) · [日本語](README.ja.md)

Un técnico teclea un número de paciente con dos dígitos al revés y el estudio cae en el expediente de otra persona. Esta demostración
enseña la salida: con lista de trabajo, el equipo *recibe* los datos y nadie los teclea; lo que ya se capturó mal se detecta y se le
muestra a una persona, y nada dudoso se une solo. Solo entonces vale la pena contar pacientes.

Todo es inventado: dos hospitales, sus pacientes y sus sistemas.

    ./run.sh          # de cero a run/result.json
    ./run.sh live     # lo mismo, despacio, con las páginas en http://127.0.0.1:31714
    ./run.sh test     # todas las pruebas

Pide Node 22.6+, Python 3.12+ y PHP 8.4+. La primera vez crea aquí `.venv/` con dos paquetes de Python. Nada escucha fuera de
`127.0.0.1` (puertos 31710 a 31714).

## Qué pasa

1. `demo/generate.py` inventa los hospitales y guarda la verdad aparte.
2. `receiver/` (Node.js, TypeScript, sin dependencias) recibe HL7 v2 y CSV, los pasa a un formato común basado en FHIR R4 y transmite en vivo lo que llega.
3. `nodes/` (Python): lista de trabajo, archivo de imágenes y dos tomógrafos, procesos distintos que hablan DICOM.
4. `analysis/` (Python) lee las cabeceras, decide quién es quién, arma la línea de tiempo y contesta la pregunta.
5. `web/` (PHP): el error del número, y el embudo que se recalcula al cambiar los criterios.
6. `demo/score.py` compara con la verdad. Nada de `analysis/` la lee.

## Quién es quién: tres respuestas

**Mismo**, solo si coinciden el nombre (kanji o kana), el nacimiento y un ancla (mismo teléfono, o mismo número en el mismo hospital) y nada
los contradice. **Distinto**, si claramente lo son. **Por revisar**, todo lo demás. El número de paciente por sí solo nunca decide.

## Medido

Corrida grabada: 277 números de paciente son entre 197 y 227 personas (son 201); 53 uniones, 0 falsas, y 26 por revisar; 260 estudios
archivados, 0 en el expediente equivocado, y 21 por revisar. Tecleados a mano, 11 de 152 traían el número de otro paciente; con lista de
trabajo, 0 de 129. En la pregunta principal, 10 confirmados, todos correctos, y 7 que una revisión puede recuperar; la verdad es 23 (los otros 6 dependen de mensajes apartados o de una orden detenida).

En otros 30 mundos inventados: 1,692 uniones, 0 falsas; 670 por revisar y 8 omitidas. La proporción de errores se eligió para la demostración y no
describe a ningún hospital.

## Lo que NO hace

- No es para uso clínico ni se probó con pacientes o equipos reales.
- No afirma apego a HL7, FHIR, DICOM ni a ninguna norma nacional; no se pasó por un validador oficial.
- Si el técnico elige *completo* a otro paciente (número, nombre y nacimiento), en la lista de trabajo o en otro lado, ninguna regla lo nota. La lista reduce los errores al teclear, pero no evita elegir mal ni comprueba quién está en la sala: hay que confirmar la identidad antes del estudio.
- Uniría a dos personas con el mismo nombre, nacimiento y teléfono.
- No trae pantalla para resolver lo que espera revisión, solo la lista con su motivo.
- Quitar el nombre no basta para publicar datos de grupos pequeños. La página no enseña casos si hay menos de diez pacientes confirmados.
- Compara todos los pares: sirve para cientos de pacientes, no para millones.
- No simula MPPS ni confirmación de guardado. Las imágenes son figuras sintéticas. No hay TLS ni inicio de sesión.

Para agregar un sistema sin programar: [ADDING_A_SYSTEM.md](ADDING_A_SYSTEM.md). Licencia Apache 2.0; ver `NOTICE`.
