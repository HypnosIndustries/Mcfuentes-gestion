# MC Fuentes · Gestión del salón

App instalable (PWA) para la gestión de la peluquería: agenda, clientes, caja diaria y stock.

- `index.html`, `config.js`, `sw.js`: la app.
- `servidor/servidor.js`: servidor sin dependencias (Node 24 + SQLite) que sirve la app y comparte los datos entre dispositivos.

## Railway
Servicio desde este repositorio (usa el `Dockerfile`), con un volumen montado en `/data` y las variables `RESPONSABLE_CORREO` y `RESPONSABLE_CLAVE` (mínimo 8 caracteres). Cambiar la clave ahí la cambia en la app. `/api/estado` dice si falta algo.

Pruebas: `npm test`.
