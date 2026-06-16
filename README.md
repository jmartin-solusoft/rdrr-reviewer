# RDR-R Reviewer

Mini aplicación local para revisar los ficheros `.tsv` generados para RDR-R.

## Alcance inicial

- Visualización de **RevenueSummary**
- Visualización de **RevenueDetails**
- Detección automática del tipo de fichero al cargarlo
- Rejilla por tipo de registro (`RHEA.01`, `SRS1`, `SRD1`, `RFFO`)
- Vista de detalle con todos los campos de la fila seleccionada
- Exportación a **`.xlsx`** con una hoja por sección del fichero cargado

La pestaña de **RevenueReport** queda preparada como siguiente ampliación, pero todavía no tiene visor detallado.

## Arranque local

```bash
npm install
npm run dev
```

Para generar la versión de producción:

```bash
npm run build
```

## Uso

1. Arranca la aplicación.
2. Pulsa **Cargar TSV**.
3. Selecciona un fichero `.tsv` generado por el sistema.
4. La aplicación detectará si es `RevenueSummary` o `RevenueDetails` y cambiará a la pestaña correspondiente.
5. Filtra por tipo de registro y selecciona una fila para inspeccionar todos sus campos.
6. Pulsa **Exportar XLSX** para descargar un Excel del fichero cargado en la pestaña activa, con una hoja por tipo de registro.

## Notas

- El parser trabaja en cliente; el fichero no sale del equipo.
- Si el número de columnas no coincide con el esperado para un tipo de registro, se muestra una incidencia en pantalla.
- La exportación a Excel genera una hoja por sección (`RHEA.01`, `SRS1`, `SRD1`, `RFFO`, etc.) e incluye una columna de incidencias si existen.

## Docker

La aplicación queda preparada para empaquetarse como contenedor web estático con `nginx`.

```bash
docker build -t rdrr-reviewer:local .
docker run --rm -p 8080:80 rdrr-reviewer:local
```

Después podrá abrirse en `http://localhost:8080/`.

## GitLab CI

Se incluye un `.gitlab-ci.yml` para que, al publicar un tag, GitLab:

1. construya la imagen Docker
2. la publique en el **GitLab Container Registry** del proyecto
3. suba tanto la tag concreta como `latest`

La imagen resultante quedará disponible en la ruta estándar del proyecto, es decir, en `CI_REGISTRY_IMAGE`.
