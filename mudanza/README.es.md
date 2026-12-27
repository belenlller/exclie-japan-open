# Mudanza que evita duplicados y faltantes

[English](README.md) ・ [日本語](README.ja.md)

Un ejemplo completo de cómo pasar un servidor viejo de imágenes médicas, base de datos e imágenes DICOM, a uno nuevo. Viene de una mudanza real en la que trabajó el autor, en una institución de salud: primero se investigó la plataforma, las imágenes se pasaron con DICOM Toolkit y los datos se leyeron por SQL y se importaron a PostgreSQL. Este repositorio es una versión nueva y pequeña de esa idea, solo con datos inventados.

Lo que protege los datos no es copiar. Es **estudiar, equiparar, ensayar y comprobar**.

## Cómo se corre

```sh
./run.sh            # la historia completa desde cero, con 60 cargas matadas al azar (unos 10 minutos)
./run.sh demo 5     # lo mismo con 5
./run.sh test       # las pruebas, con 50 cargas al azar (CUTS=5 para una corrida corta)
./run.sh help       # los pasos uno por uno
```

Necesita Python 3.12 o más nuevo. La primera vez instala tres bibliotecas dentro de `.venv`. Si hay PostgreSQL instalado, levanta uno propio en `run/`; si no, usa SQLite. Si hay DICOM Toolkit, con él pasa las imágenes; si no, con pynetdicom. Todo escucha solo en `127.0.0.1`, puertos 31511 a 31560.

## Los pasos

1. **Estudio:** renglones dañados, repetidos y huérfanos, Shift_JIS y EUC-JP, fechas en era japonesa, y disco y tiempo a partir de la velocidad medida.
2. **Equivalencias:** `rules/equivalences.toml`. Lo que no está ahí se aparta con su motivo; no se inventa.
3. **Ensayo:** toda la mudanza contra una copia, con informe.
4. **Carga:** está hecha para morir en cualquier punto y seguir sin duplicar ni perder. Cada renglón y su línea en la libreta se guardan en la misma transacción. Una imagen se anota solo después de leerla de vuelta del servidor nuevo y compararla.
5. **Comprobación:** conteos, sumas y huella por renglón y por imagen. Una diferencia bloquea el cambio. El regreso está probado.
6. **Tareas en curso:** `rules/transfer_cancelled.toml` dice qué pasa con cada tarea si se cancela un traslado a medio camino.
7. **Formatos viejos:** el informe no se reescribe; cada versión conserva su lector.

## Lo que no hace

- No copia cambios hechos durante la carga: el sistema viejo debe estar en solo lectura para la final.
- No une pacientes parecidos: los señala.
- No descubre una equivalencia mal escrita por una persona.
- Las imágenes van sin comprimir. La que el servidor viejo no pueda entregar, por lo que sea, se aparta.
- Los dos servidores DICOM son simulaciones pequeñas. No se ha probado con uno comercial.
- La hoja de capacidad usa la velocidad de un solo equipo, sin red de por medio.
- Es una demostración. No es para uso clínico.

## Licencia

Apache 2.0. Ver `LICENSE` y `NOTICE`. El nombre y el logotipo Exclie quedan fuera del permiso.
