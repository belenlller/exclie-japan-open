# IA que acorta la espera y enseña sus pruebas

Dos demostraciones pequeñas sobre usar IA donde hay personas esperando o siendo comparadas. Todo es ficticio.
Resultados completos y tabla de tiempos: [README.md](README.md). [日本語](README.ja.md)

```
python3 run.py              # repite las corridas reales grabadas: Python 3.12+, sin llave, sin red, sin instalar nada
python3 -m unittest         # pruebas
```
Para repetirlo con tu llave: crea `.venv`, instala `requirements.txt`, entra con `ant auth login` o define `ANTHROPIC_API_KEY`, y corre
`.venv/bin/python run.py --live --budget 4`. Se guarda en `my-runs/`.

**A. Menos espera frente a la pantalla.** Un asistente de una ciudad inventada. En japonés, la primera palabra pasó de 5.29 a 0.95
segundos (mediana de 5); en inglés, de 5.74 a 0.77; en español, de 5.75 a 1.95. Tres cosas que no esperábamos:
- Si la IA conserva la herramienta de búsqueda, el texto llega todo junto al final, aunque se pida por partes.
- Con documentos tan cortos, prepararlos no fue más rápido que mandarlos con la pregunta; bajó el costo de 0.0244 a 0.0096 USD por
  respuesta, más unos 0.02 USD cada vez que se leen (la lectura caduca a los 5 minutos sin uso).
- En español, buscar y contestar en otra petición empezó igual de pronto que prepararlo (1.87 contra 1.95).

Se corrigieron dos cosas después de ver resultados: el corrector no aceptaba «2 semanas» por «14 días», y la primera pregunta en inglés
decía «file», con lo que la versión preparada omitía el aviso del agua (1 de 10 correctas). La primera redacción sigue en el reporte.

**B. Qué tengo, qué me falta y con qué lo pruebo.** La IA solo copia hechos con su frase literal; una regla de una página los compara; una
persona decide. El silencio nunca es un «no». Nombre, edad, sexo, nacionalidad, foto y estado civil se quitan antes de llamar a la IA.
Tres lecturas sin errores en 186 resultados cada una, en un conjunto pequeño cuyas respuestas escribió el mismo autor.

**Lo que no hace.** Sin voz. No es una herramienta de contratación y no califica ni ordena personas. Quitar datos personales es por
patrones y puede dejar pistas. Una frase falsa que nadie note cuenta como texto del currículum. Un taller cuenta como experiencia.

Licencia Apache 2.0 (`LICENSE`, `NOTICE`). La marca Exclie queda fuera.
