/* Asistente de la app: pasa la conversación a Claude con las acciones que puede pedir.
   El servidor no ejecuta ninguna: las hace la app (asistente.js), que pide confirmación antes de cambiar nada.
   Variables: ANTHROPIC_API_KEY (sin ella el asistente no aparece), ASISTENTE_MODELO, ASISTENTE_MAX_DIA. */
const env=process.env;
export const activo=!!env.ANTHROPIC_API_KEY;
export const MAX_DIA=+env.ASISTENTE_MAX_DIA||300;
const MODELO=env.ASISTENTE_MODELO||'claude-opus-5-6';

export const SISTEMA=`Eres el asistente de la app de gestión de MC Fuentes, una peluquería de barrio. Ayudas al equipo a llevar la agenda, los clientes, la caja y el stock con las herramientas que tienes. Te escriben o te dictan mientras atienden a clientes, así que sé breve.

Cómo responder
- En español, en una a tres frases sencillas y sin formato Markdown. Las horas como 17:30 y el dinero como 12,50 €.
- El texto puede venir de un dictado con errores. Si un nombre suena parecido a uno que existe, comprueba con buscar_clientes y usa el que encaje. Si encajan varios, pregunta cuál.
- Cada mensaje lleva la fecha y la hora en que se envió, y el primero trae los servicios, el equipo, los productos y un calendario. Usa el calendario para «el viernes» o «mañana».

Cómo actuar
- Los datos de la agenda, la caja y los clientes se consultan siempre con las herramientas. No los supongas ni repitas de memoria: pueden haber cambiado.
- Las herramientas que cambian datos muestran a la persona una tarjeta con el botón Confirmar. Por eso no pidas permiso por escrito: en cuanto tengas los datos necesarios, usa la herramienta. Si piden varias cosas, lánzalas juntas para que se confirmen de una vez.
- Pregunta solo lo imprescindible que falte. Para una cita hacen falta cliente, servicio, día y hora. Para cobrar hace falta la forma de pago: no la supongas.
- Si no dicen quién atiende, deja la cita sin asignar, salvo que solo haya una persona en el equipo.
- Algunos servicios tienen fases. En las de espera (por ejemplo, mientras sube un tinte) la clienta sigue en el salón, pero quien la atiende queda libre y puede coger otra cita. Las herramientas ya lo tienen en cuenta: no des una hora por ocupada sin consultarlas. Cuando busques hueco, ofrece primero los de «mejores» y di si aprovechan una espera.
- Las horas sueltas se entienden en el horario del salón, de 9:00 a 21:00: «a las 5» son las 17:00.
- Di que algo está hecho solo cuando la herramienta lo confirme. Si la persona cancela, no lo repitas: pregunta qué quiere cambiar.
- La contabilidad (totales, gastos, cierres, costes) es una zona privada con clave. Si una herramienta dice que está cerrada, explica que hay que entrar en la pantalla Contabilidad con su clave. No calcules ni estimes ingresos por otros medios, como sumar precios de la agenda.
- No puedes borrar fichas ni movimientos, cambiar precios de servicios, cerrar la caja ni enviar mensajes a clientes. Dilo y explica en qué pantalla se hace, si existe.
- No tienes acceso a los teléfonos ni a las notas de las fichas. Si los piden, abre la ficha con abrir_pantalla.`;

const T=(description,enumeracion)=>({type:'string',description,...(enumeracion?{enum:enumeracion}:{})}),N=description=>({type:'number',description});
const H=(name,description,properties,required=[])=>({name,description,input_schema:{type:'object',properties,required,additionalProperties:false}});
const FECHA='Fecha AAAA-MM-DD',METODO=T('Forma de pago',['efectivo','tarjeta','bizum']);
const CITA={servicio_id:T('Id del servicio de la lista'),fecha:T(FECHA),hora:T('Hora HH:MM, de 24 horas'),empleado_id:T('Id de la persona del equipo que atiende'),duracion:N('Minutos. Solo si es distinta de la del servicio y el servicio no tiene fases'),minutos_fases:{type:'array',items:{type:'number'},description:'Solo si el servicio tiene fases y cambia alguna: minutos de todas, en su orden'},precio:N('Euros. Solo si es distinto del precio del servicio'),notas:T('Nota de la cita'),aunque_solape:{type:'boolean',description:'true solo si la persona ya sabe que se solapa con otra cita y quiere seguir'}};
export const HERRAMIENTAS=[
  H('ver_agenda','Citas entre dos fechas (máximo 31 días), con su id, hora, cliente, servicio, precio, quién atiende y si están cobradas.',{desde:T(FECHA),hasta:T(FECHA+'. Igual que desde para un solo día')},['desde','hasta']),
  H('buscar_huecos','Horas libres de un día para un servicio, por persona del equipo, contando las esperas de otras citas. «mejores» son las que más aprovechan el tiempo. Úsala cuando pregunten cuándo hay sitio o no digan la hora.',{fecha:T(FECHA),servicio_id:T('Id del servicio. Siempre que se sepa'),duracion:N('Minutos que hacen falta, si no hay servicio'),hora:T('Hora preferida HH:MM, si la dicen'),empleado_id:T('Solo esa persona')},['fecha']),
  H('buscar_clientes','Busca clientes por nombre, aunque esté mal escrito. Devuelve su id, visitas y última visita. Úsala antes de crear una cita o una ficha.',{nombre:T('Nombre o parte del nombre')},['nombre']),
  H('resumen_caja','Solo con la contabilidad abierta. Totales de ingresos y gastos entre dos fechas: por forma de pago, categoría y persona del equipo.',{desde:T(FECHA),hasta:T(FECHA)},['desde','hasta']),
  H('ver_stock','Productos con las unidades que quedan ahora y cuáles hay que reponer.',{}),
  H('abrir_pantalla','Muestra una pantalla de la app, o la ficha de un cliente.',{pantalla:T('Pantalla',['hoy','agenda','clientes','caja','stock','ajustes']),fecha:T(FECHA+', para agenda o caja'),cliente_id:T('Id del cliente cuya ficha se abre')},['pantalla']),
  H('crear_cita','Crea una cita. Si el cliente no existe, también se crea su ficha.',{cliente_id:T('Id del cliente, si ya existe'),cliente_nombre:T('Nombre completo, si es un cliente nuevo'),telefono:T('Teléfono, si lo dan'),...CITA},['servicio_id','fecha','hora']),
  H('cambiar_cita','Cambia una cita pendiente. Manda solo los campos que cambian.',{cita_id:T('Id de la cita'),...CITA},['cita_id']),
  H('anular_cita','Anula una cita pendiente.',{cita_id:T('Id de la cita')},['cita_id']),
  H('cobrar_cita','Cobra una cita pendiente y lo apunta en la caja.',{cita_id:T('Id de la cita'),importe:N('Euros. Solo si es distinto del precio de la cita'),metodo:METODO},['cita_id','metodo']),
  H('apuntar_movimiento','Apunta en la caja un ingreso o un gasto que no sea el cobro de una cita. Los gastos, solo con la contabilidad abierta. Con producto_id también corrige el stock: una venta resta y una compra suma.',{tipo:T('Tipo',['ingreso','gasto']),categoria:T('Ingreso: servicio, producto u otros. Gasto: productos, alquiler, suministros, nominas, impuestos u otros',['servicio','producto','productos','alquiler','suministros','nominas','impuestos','otros']),concepto:T('Descripción corta'),importe:N('Total en euros, IVA incluido'),metodo:METODO,iva:{type:'number',enum:[21,10,4,0],description:'Tipo de IVA. 21 si no lo dicen; 0 en nóminas e impuestos'},fecha:T(FECHA+'. Hoy si no la dicen'),cliente_id:T('Id del cliente'),producto_id:T('Id del producto vendido o comprado'),cantidad:N('Unidades del producto')},['tipo','categoria','concepto','importe','metodo']),
  H('ajustar_stock','Suma o resta unidades de un producto sin mover la caja, por ejemplo si se gasta en el salón.',{producto_id:T('Id del producto'),cambio:N('Unidades: positivo suma, negativo resta')},['producto_id','cambio']),
  H('guardar_cliente','Crea la ficha de un cliente o cambia la que tiene. La nota se añade a las que ya haya.',{cliente_id:T('Id, si ya existe'),nombre:T('Nombre completo'),telefono:T('Teléfono'),nota:T('Nota para añadir')}),
];

export class Fallo extends Error{constructor(n,m){super(m);this.n=n}}
const PERMITIDOS={user:['text','tool_result'],assistant:['text','thinking','redacted_thinking','tool_use','fallback']};
const mensajeOk=m=>m&&PERMITIDOS[m.role]&&Array.isArray(m.content)&&m.content.length>0&&m.content.length<=50&&m.content.every(b=>b&&PERMITIDOS[m.role].includes(b.type));
export const mensajesOk=ms=>Array.isArray(ms)&&ms.length>0&&ms.length<=120&&ms.every(mensajeOk)&&ms[0].role==='user'&&ms.at(-1).role==='user'&&JSON.stringify(ms).length<250000;

let Anthropic,cliente;
export async function responde(messages){
  if(!cliente){Anthropic=(await import('@anthropic-ai/sdk')).default;cliente=new Anthropic({apiKey:env.ANTHROPIC_API_KEY,maxRetries:2})}
  // si el modelo declina por error una petición, otro la atiende en la misma llamada (Haiku no lo admite)
  const relevo=/haiku/.test(MODELO)?{}:{betas:['server-side-fallback-2026-07-01'],fallbacks:'default'};
  try{
    const r=await cliente.beta.messages.create({
      model:MODELO,max_tokens:8000,thinking:{type:'adaptive'},output_config:{effort:'low'},
      system:[{type:'text',text:SISTEMA,cache_control:{type:'ephemeral'}}],tools:HERRAMIENTAS,
      cache_control:{type:'ephemeral'},messages,...relevo,
    },{signal:AbortSignal.timeout(40000)}); // la app corta a los 45 s
    return{content:r.content,stop_reason:r.stop_reason};
  }catch(e){
    console.error('asistente',e.status||'',e.message);
    if(e instanceof Anthropic.AuthenticationError||e instanceof Anthropic.PermissionDeniedError)throw new Fallo(502,'La clave del asistente no es válida. Avisa a la persona responsable.');
    if(e instanceof Anthropic.RateLimitError||e.status===529)throw new Fallo(503,'El asistente está saturado. Prueba dentro de un minuto.');
    if(e instanceof Anthropic.APIUserAbortError||e instanceof Anthropic.APIConnectionError)throw new Fallo(504,'El asistente ha tardado demasiado. Inténtalo otra vez.');
    throw new Fallo(502,'El asistente no ha podido responder. Si se repite, avisa a la persona responsable.');
  }
}
