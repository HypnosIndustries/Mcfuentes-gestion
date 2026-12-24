# MC Fuentes · Gestión del salón

App instalable (PWA) para la gestión de la peluquería: agenda, clientes, stock y contabilidad.

- `index.html`, `config.js`, `sw.js`: la app.
- `asistente.js`: el asistente por texto o voz. Ejecuta las acciones en la app y pide confirmación antes de cambiar datos.
- `servidor/servidor.js`: servidor (Node 24 + SQLite) que sirve la app y comparte los datos entre dispositivos.
- `servidor/asistente.js`: instrucciones y herramientas del asistente, y la llamada a Claude.

## Railway
Servicio desde este repositorio (usa el `Dockerfile`), con un volumen montado en `/data` y las variables `RESPONSABLE_CORREO` y `RESPONSABLE_CLAVE` (mínimo 8 caracteres). Cambiar la clave ahí la cambia en la app. `/api/estado` dice si falta algo.

Contabilidad (caja, cierres y costes): zona aparte con clave propia, que crea la persona responsable desde la app. El servidor no entrega esos datos sin ella y el aparato no los guarda; se cierra al salir o tras dos minutos sin uso.

Asistente: aparece solo si existe la variable `ANTHROPIC_API_KEY` (la clave va en Railway, nunca en el repositorio). Opcionales: `ASISTENTE_MODELO` (por defecto `claude-opus-5-6`) y `ASISTENTE_MAX_DIA` (llamadas al día entre todos, por defecto 300).

Tiempos de espera: un servicio puede tener `fases` (`[{n,min,espera}]`), que se copian en cada cita; `duracion` es la suma. En una espera la clienta ocupa sitio, pero quien la atiende queda libre. `choque`, `huecos` y `mejores` (en `index.html`) son el único cálculo de horarios y los usa también el asistente.

Pruebas: `npm ci && npm test`.
