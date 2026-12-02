---
name: standar-db
description: Consultar las bases de datos de Standar (staging y producción) en modo solo lectura con las herramientas del servidor MCP standar-db-staging o standar-db-production. Usar cuando el usuario pida datos, tablas, conteos, estructura de una tabla o una consulta sobre las bases de Standar.
---

# Consultar las bases de Standar

## Antes de consultar

- Usa **staging** salvo que el usuario pida producción explícitamente. Pregunta si hay duda.
- Los datos reales pueden contener información personal. Consulta solo lo necesario y no vuelques tablas completas.
- Es de solo lectura: cualquier escritura se rechaza (SQLSTATE 25006 o 42501). No intentes eludirlo.

## Herramientas

| Herramienta | Para qué |
|---|---|
| `list_databases` | Ver las bases disponibles (hoy: `business`). |
| `list_schemas` | Ver los esquemas de una base. |
| `list_tables` | Ver las tablas de un esquema. Empieza aquí si no sabes el nombre. |
| `describe_table` | Ver columnas y tipos de una tabla. Úsala antes de escribir consultas sobre una tabla nueva. |
| `run_query` | Ejecutar **una** sentencia SQL. |

## Cómo escribir las consultas

- **Una sola sentencia** por llamada. Si necesitas varias, haz varias llamadas.
- Pide **agregados** (`count`, `sum`, `group by`) en lugar de filas crudas cuando el usuario busca un total o una tendencia.
- Pon **`LIMIT`** en consultas exploratorias. Si no lo pones, el servidor corta a 1000 filas.
- Si la respuesta trae `"truncated": true`, dilo al usuario y ofrece acotar la consulta. No presentes un resultado truncado como completo.
- El tiempo máximo por consulta es de **30 segundos**. Si vence (SQLSTATE 57014), simplifica la consulta: filtra por fecha, usa un índice o agrega menos columnas.

## Flujo recomendado

1. `list_tables` en el esquema `public` si no conoces el nombre.
2. `describe_table` de las tablas que vas a usar.
3. Consulta acotada (con filtro y `LIMIT` o agregado).
4. Resume el resultado en lenguaje natural y muestra la consulta usada.

## Errores habituales

| Error | Significado | Qué hacer |
|---|---|---|
| 401 / "token rechazado o revocado" | El token caducó o se revocó. | Avisar al usuario; no reintentar con otro token. |
| "El token no es válido para este entorno" | Token de otro entorno. | Usar el servidor del entorno correcto. |
| 25006 / 42501 | Intento de escritura o permiso denegado. | Explicar que es solo lectura. |
| 57014 | Consulta demasiado lenta. | Simplificar la consulta. |
| 429 | Demasiadas consultas simultáneas del mismo token. | Esperar y reintentar una vez. |
| 503 | El servicio no está sincronizado. | Avisar al equipo. |
| "conexión no disponible" | Problema de red o de la base. | Avisar al equipo. |

## Qué no hacer

- No pegues tokens ni contraseñas en la conversación.
- No compartas filas con datos personales fuera de la conversación.
- No intentes consultar tablas de credenciales o secretos; si el usuario lo pide, explica que es sensible.
