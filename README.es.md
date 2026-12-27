# Respuestas pequeñas que funcionan, para problemas que equipos de salud contaron en público

[English](README.md) · [日本語](README.ja.md)

Equipos de Japón han escrito abiertamente sobre los problemas que enfrentan cada día. Cada carpeta toma uno de esos problemas y
lo responde con algo que se puede correr, leer y cambiar. Para verlas funcionando, sin iniciar sesión: <https://jp.exclie.com/demo-soluciones/es>

**Todos los datos son inventados. No es un dispositivo médico ni sirve para uso clínico.**

| | Problema | Qué enseña la demostración | Corre con |
|---|---|---|---|
| [datos-unidos](datos-unidos/README.es.md) | Un número mal tecleado manda el estudio al expediente de otra persona | El equipo recibe los datos del paciente; las dudas las resuelve una persona | Node.js, Python, PHP |
| [cobros](cobros/README.es.md) | El mismo estudio se vuelve a teclear para cobrarlo | Se captura una vez y el cierre de mes se ensaya | PHP |
| [mudanza](mudanza/README.es.md) | El cambio a un sistema nuevo se corta a la mitad | Continúa donde iba, y se comprueba cada renglón y cada imagen | Python |
| [avisos](avisos/README.es.md) | Los monitores suenan por todo | Reglas fijas deciden a quién llamar; un redactor simulado ocupa el lugar de la IA que escribiría la nota | Node.js |
| [ia-sin-esperas](ia-sin-esperas/README.es.md) | La gente espera a que la IA empiece a contestar | Los documentos están listos antes de la pregunta, y la respuesta enseña de dónde salió | Python |
| [llenar-bien](llenar-bien/README.es.md) | Con prisa es fácil teclear un dato equivocado o dejarlo vacío | Lo que ya se sabe aparece para confirmarlo, y un valor raro se pregunta al momento. Todavía no se prueba con personas | Node.js, PHP |
| [todos-conectados](todos-conectados/README.es.md) | Los sistemas de empresas distintas no se entienden, y uno que se detiene puede frenar a los demás | Cada empresa conserva su sistema y corre un programa pequeño con su propio archivo. La que se detiene solo retrasa sus mensajes. Probado en una sola computadora con empresas inventadas | Node.js, PHP |

Cada carpeta es independiente: copia solo la que necesites. Cada una dice cómo se corre, qué se midió y qué **no** hace.

![Las siete demostraciones](screenshots/indice-es.png)

## Video

[Leí lo que han publicado empresas y organismos públicos de Japón y lo convertí en propuestas](https://youtu.be/m_-XPOHfBLo) (13 min, en japonés).
Los datos de la demo son ficticios. Las empresas y organismos que aparecen no son clientes de Exclie, ni hay con ellos relación
comercial o alianza. El avatar, la animación y la voz se generaron con IA.

[datos-unidos 6:58](https://youtu.be/m_-XPOHfBLo?t=418) · [cobros 7:31](https://youtu.be/m_-XPOHfBLo?t=451) · [mudanza 7:48](https://youtu.be/m_-XPOHfBLo?t=468) · [avisos 8:04](https://youtu.be/m_-XPOHfBLo?t=484) · [ia-sin-esperas 8:26](https://youtu.be/m_-XPOHfBLo?t=506) · [llenar-bien 8:52](https://youtu.be/m_-XPOHfBLo?t=532) · [todos-conectados 9:16](https://youtu.be/m_-XPOHfBLo?t=556)

[El desarrollador se presenta](https://youtu.be/TRpV-c-1soM) (90 segundos, en japonés) · [Sobre el desarrollador](https://exclie.com/gustavo)

## Un hospital simulado

En un hospital inventado, equipos simulados de tomografía, resonancia, mastografía y ultrasonido y un servidor de imágenes se mandan
estudios con mensajes DICOM reales. Los pacientes son inventados y las imágenes vienen de colecciones públicas. Además de un día
normal, se pueden probar cuatro problemas: el servidor se detiene, un número de paciente se teclea mal, un estudio se manda dos veces
y un equipo sin registrar intenta conectarse. Por ahora solo se comparan nombres en letras latinas. Los nombres en kanji o kana
todavía no se comparan. El código está en el
[repositorio de radiología](https://github.com/belenlller/exclierad-open/tree/main/tools/nodos-dicom).

## Quién lo hizo

Gustavo Morales, ingeniero de México que trabaja en sistemas para hospitales y quiere vivir y trabajar en Japón. Son propuestas
hechas con respeto por alguien a quien todavía le falta aprender mucho de cómo se trabaja allá. Las correcciones son bienvenidas.

Los sistemas completos también son abiertos, con licencia AGPL-3.0:
[expediente](https://github.com/belenlller/exclie-expediente-open) ·
[clínica](https://github.com/belenlller/exclie-his-open) ·
[hospital](https://github.com/belenlller/exclie-hospital-open) ·
[radiología](https://github.com/belenlller/exclierad-open) ·
[laboratorio](https://github.com/belenlller/exclielis-open)

## Licencia

El código de este repositorio usa Apache 2.0: se puede usar, cambiar y compartir según sus condiciones, sin costo de licencia.
Ponerlo a trabajar sí requiere probarlo bien, revisar las leyes que apliquen, tiempo de personas, acuerdos y cuidado de los datos. El nombre y el logotipo «Exclie» no están incluidos.
