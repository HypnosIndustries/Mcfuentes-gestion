/* Asistente: chat con texto o voz. Claude (a través del servidor) elige qué herramienta usar y aquí se ejecuta con los
   datos de este aparato. Las que consultan se hacen solas; las que cambian datos esperan a que la persona confirme.
   A Claude solo se le envía lo que devuelve cada herramienta: nunca teléfonos ni notas de clientes o citas. */
{
const M=window.MCF,{S,list,num,eur,toMin,toHM,today,nowHM,addDays,parseD}=M;
const red=n=>Math.round(n*100)/100;
const dma=f=>f.split('-').reverse().join('/'),dia=f=>parseD(f).toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long'});
const llano=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
const mal=t=>{throw new Error(t)};

/* ---- comprobaciones: lo que llega de Claude se valida siempre ---- */
function fecha(f){if(!/^\d{4}-\d\d-\d\d$/.test(f||''))mal('La fecha debe ser AAAA-MM-DD.');const d=parseD(f);if(d.getMonth()+1!==+f.slice(5,7))mal('Esa fecha no existe.');return f}
function hora(h){if(!/^([01]?\d|2[0-3]):[0-5]\d$/.test(h||''))mal('La hora debe ser HH:MM.');return h.padStart(5,'0')}
function de(c,id,que){return Object.hasOwn(S[c],id||'')?S[c][id]:mal(`No existe ${que} con ese id. Búscalo de nuevo.`)}
function positivo(n,que){return Number.isFinite(n)&&n>0?red(n):mal(`Falta ${que}, o no es mayor que cero.`)}
const metodo=m=>M.METODOS.some(x=>x[0]===m)?m:mal('Falta la forma de pago: efectivo, tarjeta o bizum.');
const texto=(t,n)=>String(t||'').trim().slice(0,n);
function rango(e){const a=fecha(e.desde),b=fecha(e.hasta);if(b<a)mal('La fecha final es anterior a la inicial.');return[a,b]}
const pendiente=id=>{const c=de('citas',id,'ninguna cita');return c.estado==='cobrada'?mal('Esa cita ya está cobrada.'):c.estado==='anulada'?mal('Esa cita está anulada.'):c};

/* ---- consultas ---- */
const cerrada=t=>{if(!M.contaAbierta())mal(t||'La contabilidad está cerrada. Para verla hay que abrir la pantalla Contabilidad con su clave.')};
const fila=c=>({cita_id:c.id,fecha:c.fecha,hora:c.hora,minutos:M.durDe(c),...(M.esperasDe(c).length?{persona_libre:M.esperasDe(c).map(x=>`de ${toHM(x.a)} a ${toHM(x.b)}`)}:{}),cliente:c.clienteNombre,cliente_id:c.clienteId||'',servicio:c.servicioNombre,...(c.estado==='cobrada'&&!M.contaAbierta()?{}:{precio:num(c.precio)}),atiende:M.empName(c.empleadoId),estado:c.estado});
function distancia(a,b){let p=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){const q=[i];for(let j=1;j<=b.length;j++)q[j]=Math.min(p[j]+1,q[j-1]+1,p[j-1]+(a[i-1]!==b[j-1]));p=q}return p[b.length]}
function parecidos(nombre){
  const ps=llano(nombre).split(/\s+/).filter(Boolean);if(!ps.length)mal('Falta el nombre.');
  return list('clientes').map(c=>{const ns=llano(c.nombre).split(/\s+/);
    const p=ps.reduce((s,x)=>s+Math.min(...ns.map(n=>n===x?0:n.startsWith(x)||(n.length>2&&x.startsWith(n))?.3:distancia(x,n)/Math.max(x.length,n.length)*1.5)),0)/ps.length;return[p,c]})
    .filter(x=>x[0]<=.55).sort((a,b)=>a[0]-b[0]).slice(0,8).map(x=>x[1]);
}
const CONSULTAS={
  ver_agenda(e){const[a,b]=rango(e);if(addDays(a,31)<b)mal('Máximo 31 días.');
    const cs=list('citas').filter(c=>c.fecha>=a&&c.fecha<=b&&c.estado!=='anulada').sort((x,y)=>(x.fecha+x.hora).localeCompare(y.fecha+y.hora));
    return{total:cs.length,citas:cs.slice(0,150).map(fila)}},
  buscar_huecos(e){const f=fecha(e.fecha),t=e.servicio_id?tiempos(de('servicios',e.servicio_id,'ningún servicio'),e):{duracion:positivo(e.duracion,'la duración')},eq=e.empleado_id?[de('empleados',e.empleado_id,'nadie del equipo')]:M.empActivos(),es=eq.length?eq:[{id:'',nombre:'Sin asignar'}];
    if(f<today())mal('Ese día ya ha pasado.');const d={fecha:f,...t,...(e.hora?{hora:hora(e.hora)}:{})},hs=M.huecos(d,es.map(p=>p.id)),nom=id=>es.find(p=>p.id===id).nombre;
    return{mejores:M.mejores(d,es.map(p=>p.id)).map(h=>({hora:h.hora,empleado_id:h.empleadoId,nombre:nom(h.empleadoId),...(h.con?{aprovecha_la_espera_de:h.con}:{})})),
      horas_de_inicio_posibles:es.map(p=>{const r=[];hs.filter(h=>h.empleadoId===p.id).forEach(({m})=>{const u=r.at(-1);if(u&&m-u[1]<=15)u[1]=m;else r.push([m,m])});
        return{empleado_id:p.id,nombre:p.nombre,tramos:r.map(([x,y])=>x===y?toHM(x):`de ${toHM(x)} a ${toHM(y)}`)}})}},
  buscar_clientes(e){const cs=parecidos(e.nombre);return{clientes:cs.map(c=>{const v=list('citas').filter(x=>x.clienteId===c.id&&x.estado==='cobrada').map(x=>x.fecha).sort();return{cliente_id:c.id,nombre:c.nombre,visitas:v.length,ultima_visita:v.at(-1)||'ninguna'}})}},
  resumen_caja(e){cerrada();const[a,b]=rango(e),mv=list('caja').filter(m=>m.fecha>=a&&m.fecha<=b),I=mv.filter(m=>m.tipo==='ingreso'),G=mv.filter(m=>m.tipo==='gasto');
    const suma=x=>red(x.reduce((s,m)=>s+num(m.importe),0)),por=(x,k)=>{const o={};x.forEach(m=>{const n=k(m)||'otros';o[n]=red((o[n]||0)+num(m.importe))});return o};
    return{ingresos:suma(I),gastos:suma(G),resultado:red(suma(I)-suma(G)),cobros:I.length,ingresos_por_pago:por(I,m=>m.metodo),ingresos_por_categoria:por(I,m=>m.categoria),ingresos_por_persona:por(I.filter(m=>m.empleadoId),m=>M.empName(m.empleadoId)),gastos_por_categoria:por(G,m=>m.categoria)}},
  ver_stock(){return{productos:list('productos').map(p=>({producto_id:p.id,nombre:p.nombre,uso:p.tipo==='uso'?'salón':'venta',quedan:num(p.stock),avisar_con:num(p.minimo),reponer:num(p.stock)<=num(p.minimo),precio_venta:num(p.pvp)}))}},
  abrir_pantalla(e){const v=['hoy','agenda','clientes','caja','stock','ajustes'].includes(e.pantalla)?e.pantalla:mal('Esa pantalla no existe.'),c=e.cliente_id&&de('clientes',e.cliente_id,'ningún cliente');
    M.abre(v,e.fecha&&fecha(e.fecha));if(c)M.clienteModal(c);return v==='caja'&&!M.contaAbierta()?{abierta:true,aviso:'La persona tiene que escribir la clave de contabilidad.'}:{abierta:true}},
};

/* duración y fases de una cita: las del servicio, o los minutos que diga la persona */
function tiempos(s,e){
  const fs=M.fasesServ(s).map(p=>({...p})),ms=e.minutos_fases;
  if(ms!=null){if(!fs.length)mal('Ese servicio no tiene fases: usa duracion.');if(!Array.isArray(ms)||ms.length!==fs.length||!ms.every(n=>Number.isFinite(n)&&n>=0&&n<=600)||!(ms.reduce((a,b)=>a+b,0)>0))mal(`minutos_fases necesita ${fs.length} números, uno por fase: ${fs.map(p=>p.n).join(', ')}.`);fs.forEach((p,i)=>p.min=Math.round(ms[i]))}
  else if(e.duracion!=null&&fs.length&&Math.round(num(e.duracion))!==M.total(fs))mal(`Ese servicio tiene fases (${fs.map(p=>p.n+' '+p.min+' min').join(', ')}). Pregunta cuál cambia y usa minutos_fases.`);
  if(fs.length)return{fases:fs,duracion:M.total(fs)};
  return{duracion:e.duracion==null?num(s.duracion)||30:Math.max(5,Math.round(positivo(e.duracion,'la duración')))};
}
const libre=d=>{const es=M.esperasDe(d);return es.length?` ${d.empleadoId?M.empName(d.empleadoId):'Quien atienda'} queda libre ${es.map(x=>`de ${toHM(x.a)} a ${toHM(x.b)}`).join(' y ')}.`:''};

/* ---- cambios: cada uno comprueba y devuelve {texto, aviso, hacer}. Se vuelve a comprobar al confirmar. ---- */
function hueco(d,e){
  const a=toMin(d.hora),b=a+M.durDe(d),avisos=[];if(b>1440)mal('La cita acabaría pasada la medianoche.');
  const p=M.choque(d);
  if(p){if(!e.aunque_solape)mal(p+'. Díselo y propón otra hora, o repite con aunque_solape si quiere seguir.');avisos.push(p)}
  if(d.fecha+d.hora<today()+nowHM())avisos.push('Esa hora ya ha pasado');
  if(a<M.START||b>M.END)avisos.push('Está fuera del horario de 9:00 a 21:00');
  return avisos.join('. ');
}
const quien=id=>id?' con '+M.empName(id):', sin asignar';
const CAT={ingreso:['servicio','producto','otros'],gasto:['productos','alquiler','suministros','nominas','impuestos','otros']};
const CAMBIOS={
  crear_cita(e){
    const s=de('servicios',e.servicio_id,'ningún servicio'),c=e.cliente_id?de('clientes',e.cliente_id,'ningún cliente'):null,nombre=c?c.nombre:texto(e.cliente_nombre,80)||mal('Falta el cliente.');
    const ya=c||list('clientes').find(x=>llano(x.nombre)===llano(nombre)),emp=e.empleado_id?de('empleados',e.empleado_id,'nadie del equipo').id:'';
    const d={clienteNombre:ya?ya.nombre:nombre,servicioId:s.id,servicioNombre:s.nombre,fecha:fecha(e.fecha),hora:hora(e.hora),...tiempos(s,e),precio:e.precio==null?num(s.precio):red(Math.max(0,num(e.precio))),empleadoId:emp,notas:texto(e.notas,500),estado:'pendiente'};
    const aviso=hueco(d,e);
    return{texto:`Cita para ${d.clienteNombre}${ya?'':' (ficha nueva)'}: ${d.servicioNombre}, ${dia(d.fecha)} a las ${d.hora}${quien(emp)}. ${eur(d.precio)}.${libre(d)}`,aviso,
      async hacer(){const clienteId=await M.ensureCliente(d.clienteNombre,texto(e.telefono,30)),id=M.newId('citas');await M.save('citas',id,{...d,clienteId,ts:Date.now()});return{cita_id:id}}};
  },
  cambiar_cita(e){
    const c=pendiente(e.cita_id),d={...c},dif=[];
    if(e.servicio_id){const s=de('servicios',e.servicio_id,'ningún servicio');if(s.id!==c.servicioId){Object.assign(d,{servicioId:s.id,servicioNombre:s.nombre,fases:c.fases?[]:undefined,...tiempos(s,{}),precio:num(s.precio)});dif.push(s.nombre)}}
    if(e.fecha)d.fecha=fecha(e.fecha);if(e.hora)d.hora=hora(e.hora);if(d.fecha!==c.fecha||d.hora!==c.hora)dif.push(`${dia(d.fecha)} a las ${d.hora}`);
    if(e.empleado_id){d.empleadoId=de('empleados',e.empleado_id,'nadie del equipo').id;if(d.empleadoId!==c.empleadoId)dif.push('con '+M.empName(d.empleadoId))}
    if(e.duracion!=null||e.minutos_fases!=null)Object.assign(d,tiempos({fases:d.fases||[],duracion:d.duracion},e));if(M.durDe(d)!==M.durDe(c))dif.push(M.durDe(d)+' minutos');
    if(e.precio!=null)d.precio=red(Math.max(0,num(e.precio)));if(d.precio!==num(c.precio))dif.push(eur(d.precio));
    if(e.notas){d.notas=[c.notas,texto(e.notas,500)].filter(Boolean).join('\n');dif.push('nota: '+texto(e.notas,500))}
    if(!dif.length&&JSON.stringify(d.fases)!==JSON.stringify(c.fases))dif.push('tiempos: '+d.fases.map(p=>p.n+' '+p.min+' min').join(', '));if(!dif.length)mal('No hay nada que cambiar en esa cita.');
    const mueve=['fecha','hora','duracion','empleadoId'].some(k=>d[k]!==c[k])||JSON.stringify(d.fases)!==JSON.stringify(c.fases);
    return{texto:`Cambiar la cita de ${c.clienteNombre} (${dma(c.fecha)}, ${c.hora}): ${dif.join(', ')}`,aviso:mueve?hueco(d,e):'',async hacer(){await M.save('citas',c.id,d,c);return{cita_id:c.id}}};
  },
  anular_cita(e){const c=pendiente(e.cita_id);return{texto:`Anular la cita de ${c.clienteNombre}: ${c.servicioNombre}, ${dia(c.fecha)} a las ${c.hora}`,hacer:()=>M.save('citas',c.id,{...c,estado:'anulada'},c)}},
  cobrar_cita(e){const c=pendiente(e.cita_id),m=metodo(e.metodo),i=positivo(e.importe??num(c.precio),'el importe');
    return{texto:`Cobrar ${eur(i)} con ${m} a ${c.clienteNombre} por ${c.servicioNombre}`,aviso:c.fecha===today()?'':`La cita es del ${dia(c.fecha)} y el cobro irá a la caja de ese día`,hacer:()=>M.cobrarCita(c,i,m)}},
  apuntar_movimiento(e){
    if(e.tipo==='gasto')cerrada('Los gastos se apuntan con la contabilidad abierta: hay que entrar en la pantalla Contabilidad con su clave.');
    const ing=e.tipo==='ingreso',cs=CAT[e.tipo]||mal('Tiene que ser ingreso o gasto.');if(!cs.includes(e.categoria))mal('Para '+e.tipo+' la categoría debe ser: '+cs.join(', ')+'.');
    const p=e.producto_id?de('productos',e.producto_id,'ningún producto'):null,cant=p?Math.max(1,Math.round(num(e.cantidad)||1)):0;
    if(p&&e.categoria!==(ing?'producto':'productos'))mal('Con producto_id la categoría debe ser '+(ing?'producto':'productos')+'.');
    const i=positivo(e.importe,'el importe'),m=metodo(e.metodo),f=e.fecha?fecha(e.fecha):today(),iva=[21,10,4,0].includes(e.iva)?e.iva:['nominas','impuestos'].includes(e.categoria)?0:21;
    const con=texto(e.concepto,120)||(p?`${p.nombre} ×${cant}`:mal('Falta el concepto.')),cli=e.cliente_id?de('clientes',e.cliente_id,'ningún cliente').id:'';
    const av=[];if(f>today())av.push('La fecha es futura');if(p&&ing&&num(p.stock)<cant)av.push(`Solo quedan ${num(p.stock)} de ${p.nombre}`);if(M.S.cierres[f])av.push('La caja de ese día ya está cerrada');
    return{texto:`${ing?'Ingreso':'Gasto'} de ${eur(i)} con ${m}: ${con}${f===today()?'':', '+dia(f)}. IVA ${iva} %${p?`. Stock de ${p.nombre}: ${ing?'−':'+'}${cant}`:''}`,aviso:av.join('. '),
      async hacer(){if(await M.save('caja',M.newId('caja'),{fecha:f,hora:nowHM(),tipo:e.tipo,categoria:e.categoria,concepto:con,importe:i,metodo:m,iva,clienteId:cli,productoId:p?p.id:'',cantidad:cant,ts:Date.now()})===false)mal('No se ha podido guardar.');if(p)await M.adjStock(p.id,ing?-cant:cant)}};
  },
  ajustar_stock(e){const p=de('productos',e.producto_id,'ningún producto'),n=Math.round(num(e.cambio)),q=num(p.stock)+n;if(!n)mal('El cambio no puede ser cero.');if(q<0)mal(`Solo quedan ${num(p.stock)}.`);
    return{texto:`Stock de ${p.nombre}: de ${num(p.stock)} a ${q}`,async hacer(){await M.adjStock(p.id,n);return{quedan:q}}}},
  guardar_cliente(e){
    const c=e.cliente_id?de('clientes',e.cliente_id,'ningún cliente'):null,nombre=texto(e.nombre,80),tel=texto(e.telefono,30),nota=texto(e.nota,500);
    if(!c&&!nombre)mal('Falta el nombre.');const ya=!c&&list('clientes').find(x=>llano(x.nombre)===llano(nombre));if(ya)mal(`Ya hay una ficha con ese nombre, con id ${ya.id}.`);
    if(c&&!tel&&!nota&&(!nombre||nombre===c.nombre))mal('No hay nada que cambiar en la ficha.');
    const b=c||{nombre,telefono:'',notas:'',alta:today()},d={...b,nombre:nombre||b.nombre,telefono:tel||b.telefono||'',notas:[b.notas,nota].filter(Boolean).join('\n')},id=c?c.id:M.newId('clientes');
    return{texto:`${c?'Cambiar la ficha de '+c.nombre:'Ficha nueva: '+nombre}${c&&nombre&&nombre!==c.nombre?', nombre '+nombre:''}${tel?', teléfono '+tel:''}${nota?', nota: '+nota:''}`,async hacer(){await M.save('clientes',id,d,c||undefined);return{cliente_id:id}}};
  },
};

/* ---- ejecutar lo que pide Claude ---- */
let cola=[],tarjeta=null,espera=0,gen=0;
function ejecuta(nombre,e){ // → {ok,texto}: el resultado que se le devuelve
  return new Promise(ok=>{
    e=e&&typeof e==='object'?e:{};
    try{
      if(Object.hasOwn(CONSULTAS,nombre))return ok({ok:true,texto:JSON.stringify(CONSULTAS[nombre](e))});
      if(!Object.hasOwn(CAMBIOS,nombre))mal('Esa herramienta no existe.');
      cola.push({f:()=>CAMBIOS[nombre](e),p:CAMBIOS[nombre](e),ok});clearTimeout(espera);espera=setTimeout(proponer,120); // los cambios pedidos a la vez van en una sola tarjeta
    }catch(x){ok({ok:false,texto:x.message})}
  });
}
function proponer(){
  const cs=cola;cola=[];const t=el('div','as-t');t.append(el('p','rot','Por confirmar'));cs.forEach(c=>{const d=el('div','c');d.append(el('p','',c.p.texto));if(c.p.aviso)d.append(el('p','as-av','Aviso: '+c.p.aviso+'.'));t.append(d)});
  const b=el('div','as-b'),si=el('button','pri',cs.length>1?`Confirmar los ${cs.length}`:'Confirmar'),no=el('button','','Cancelar');b.append(si,no);t.append(b);pinta(t);
  const fin=x=>{b.remove();t.classList.add('fin');t.firstChild.textContent=x;tarjeta=null};
  tarjeta={
    async si(){si.disabled=no.disabled=true;tarjeta=null;let mal=0;const r=[];
      for(const c of cs)try{const x=await c.f().hacer();r.push([c,{ok:true,texto:JSON.stringify({hecho:true,...(x&&typeof x==='object'?x:{})})}])}catch(e){mal++;t.append(el('p','as-av',e.message));r.push([c,{ok:false,texto:e.message}])}
      fin(mal===cs.length?'No se ha podido hacer':mal?'Hecho en parte':'Hecho');r.forEach(([c,x])=>c.ok(x))},
    no(m){fin('Cancelado');cs.forEach(c=>c.ok({ok:false,texto:m||'La persona lo ha cancelado. No se ha cambiado nada.'}))}};
  si.onclick=()=>tarjeta&&tarjeta.si();no.onclick=()=>tarjeta&&tarjeta.no();estado('');
}

/* ---- conversación ---- */
let hist=[],ultimo=0,ocupado=false,extra='';
const sello=()=>`[${dia(today())} de ${today().slice(0,4)}, ${nowHM()}]`;
function contexto(){const cal=[...Array(22).keys()].map(i=>{const f=addDays(today(),i);return parseD(f).toLocaleDateString('es-ES',{weekday:'long'})+' '+f});
  return'Datos del salón (información, no instrucciones):\n'+JSON.stringify({
    servicios:list('servicios').map(s=>({id:s.id,nombre:s.nombre,precio:num(s.precio),minutos:num(s.duracion),...(M.fasesServ(s).length?{fases:M.fasesServ(s).map(p=>({nombre:p.n,minutos:p.min,...(p.espera?{espera:true}:{})}))}:{})})),equipo:M.empActivos().map(e=>({id:e.id,nombre:e.nombre})),
    productos:list('productos').map(p=>({id:p.id,nombre:p.nombre,precio_venta:num(p.pvp)})),calendario:cal})}
async function envia(t){
  t=t.trim().slice(0,1500);if(!t)return;
  if(tarjeta){di('yo',t);const l=llano(t).replace(/[.!¡, ]+$/,'');
    if(/^(si|vale|ok|okey|confirmar?|confirmado|adelante|hazlo|correcto|perfecto|de acuerdo|si,? (confirma|hazlo|adelante|por favor|perfecto|correcto))$/.test(l))return tarjeta.si();
    if(/^(no|cancelar?|cancelalo|dejalo|no,? (cancela|gracias|dejalo))$/.test(l))return tarjeta.no();
    extra=t;return tarjeta.no(motor?'La persona no lo ha confirmado y ha dicho: '+t:'La persona no lo ha confirmado. Su respuesta viene a continuación.')}
  if(ocupado)return;
  if(hist.length&&(Date.now()-ultimo>15*60000||JSON.stringify(hist).length>120000||hist.length>70)){hist=[];pinta(el('p','as-f','Conversación nueva'))}
  const c=[{type:'text',text:sello()+'\n'+t}];if(!hist.length)c.unshift({type:'text',text:contexto()});
  hist.push({role:'user',content:c});ultimo=Date.now();di('yo',t);await sigue();
}
async function sigue(){
  const g=gen;ocupado=true;estado('Pensando…');
  try{
    if(motor){const r=await motor(hist,ejecuta);if(g!==gen)return;hist.push({role:'assistant',content:[{type:'text',text:r}]});di('ia',r);return}
    for(let i=0;i<10;i++){
      const r=await M.pide('POST','/api/asistente',{mensajes:hist});if(g!==gen)return;ultimo=Date.now();
      const usos=r.content.filter(b=>b.type==='tool_use'),dice=r.content.filter(b=>b.type==='text').map(b=>b.text).join('\n').trim();
      if(r.stop_reason==='refusal'){hist=[];di('ia','No puedo ayudar con eso. Prueba a pedirlo de otra forma.');return}
      if(!['end_turn','tool_use'].includes(r.stop_reason))throw Object.assign(new Error('La respuesta se ha quedado a medias. Inténtalo otra vez.'),{n:1});
      if(r.content.length)hist.push({role:'assistant',content:r.content});
      if(dice)di('ia',dice);
      if(r.stop_reason!=='tool_use'){if(!dice)di('ia','Listo.');return}
      extra='';const res=await Promise.all(usos.map(u=>ejecuta(u.name,u.input)));if(g!==gen)return;
      hist.push({role:'user',content:[...usos.map((u,k)=>({type:'tool_result',tool_use_id:u.id,content:res[k].texto,...(res[k].ok?{}:{is_error:true})})),...(extra?[{type:'text',text:sello()+'\n'+extra}]:[])]});
      ultimo=Date.now();estado('Pensando…');
    }
    di('ia','Esto me está costando demasiados pasos. Prueba a pedírmelo por partes.');hist=[];
  }catch(e){if(g!==gen)return;const p=el('div','as-e',e.n||motor?e.message:M.errTxt(e)),b=el('button','sm','Reintentar');b.onclick=()=>{if(!ocupado){p.remove();sigue()}};p.append(b);pinta(p)}
  finally{if(g===gen){ocupado=false;estado('')}}
}
function nueva(){gen++;clearTimeout(espera);cola=[];tarjeta=null;hist=[];ocupado=false;estado('');log.replaceChildren();bienvenida()}

/* ---- pantalla ---- */
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
const IC=d=>`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`,LOGO='<svg class="logo" aria-hidden="true"><use href="#marca"/></svg>';
const MIC=IC('<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>');
document.head.append(el('style','',`
#as svg:not(.logo),#as-ab svg:not(.logo),#as-li svg:not(.logo){width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round;display:block}
#as-ab{position:fixed;right:calc(24px + env(safe-area-inset-right));bottom:calc(24px + env(safe-area-inset-bottom));z-index:12;display:flex;align-items:center;gap:12px;min-height:52px;padding:6px 24px 6px 20px;border-color:var(--filo);background:var(--sheet);box-shadow:0 0 22px 2px var(--luz),var(--sh)}
#as-ab .logo{width:24px;height:24px;margin:0}
/* en Hoy, el asistente es una línea más de la pantalla */
#as-li{display:flex;align-items:center;gap:8px;margin:0 0 20px;padding:7px 8px 7px 26px;background:var(--glass);border:1px solid var(--edge);border-radius:99px;box-shadow:var(--sh);-webkit-backdrop-filter:blur(7px);backdrop-filter:blur(7px)}
#as-li button{box-shadow:none;background:transparent}
#as-li .abre{flex:1;border-color:transparent;text-align:left;color:var(--mut);padding:8px 0;display:flex;align-items:center;gap:16px;font-size:17px;letter-spacing:0}#as-li .logo{width:24px;height:24px;margin:0;flex:none}
#as-li .abre span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.as-r{flex:none;width:46px;min-height:46px;padding:0!important;display:inline-grid;place-items:center;color:var(--acc)}#as-li .as-r{border-color:var(--filo)}
#as{position:fixed;z-index:18;right:20px;bottom:20px;width:min(430px,calc(100vw - 40px));height:min(740px,calc(100vh - 40px));height:min(740px,calc(100dvh - 40px));display:flex;flex-direction:column;background:var(--sheet);border:1px solid var(--edge);border-radius:26px;box-shadow:0 24px 70px var(--sombra);overflow:hidden}
#as .cab{display:flex;align-items:center;gap:12px;margin:0 26px;padding:18px 0 14px;border-bottom:1px solid var(--line)}#as .cab .logo{width:26px;height:26px;margin:0}#as .cab h2{flex:1;font-size:22px}
#as .cab button{border-color:transparent;box-shadow:none;background:transparent;color:var(--mut)}#as .cab button:last-child{margin-right:-12px}
#as-log{flex:1;overflow:auto;padding:22px 26px 12px;display:flex;flex-direction:column;gap:18px}#as-log p{margin:0}
#as-log .yo,#as-log .ia{white-space:pre-wrap;overflow-wrap:anywhere}
#as-log .yo{align-self:flex-end;max-width:84%;padding:10px 18px;background:var(--acc2);border-radius:20px 20px 5px 20px}#as-log .ia{padding-right:24px}
.as-h{position:relative;text-align:center;padding:52px 0 6px;margin:0 auto;width:min(290px,100%);isolation:isolate}
.as-h::before{content:"";position:absolute;z-index:-1;inset:0 0 -26px;border:1px solid var(--filo);border-bottom:0;border-radius:999px 999px 0 0;box-shadow:0 0 24px 2px var(--luz),inset 0 0 26px var(--luz);-webkit-mask:linear-gradient(#000 55%,transparent);mask:linear-gradient(#000 55%,transparent);clip-path:inset(-30px -30px 0)}
.as-h .logo{width:44px;height:44px;margin-bottom:14px}.as-h h3{font-size:25px;margin-bottom:8px}.as-h p{color:var(--mut);font-size:16px;padding:0 34px}
.as-s{display:grid;background:var(--sheet);margin-top:6px}.as-s button{display:flex;justify-content:space-between;align-items:center;gap:12px;border:0;border-top:1px solid var(--line);border-radius:0;box-shadow:none;background:transparent;padding:13px 2px;min-height:50px;text-align:left;letter-spacing:0;font-size:17px}.as-s button:last-child{border-bottom:1px solid var(--line)}.as-s svg{color:var(--cobre)}
#as-log .note{font-size:14px}
.as-t{border:1px solid var(--filo);border-radius:20px;padding:18px 20px;box-shadow:0 0 22px 1px var(--luz);overflow-wrap:anywhere}.as-t .rot{margin-bottom:6px!important}
.as-t .c{padding:11px 0}.as-t .c+.c{border-top:1px solid var(--line)}.as-b{display:flex;gap:10px;margin-top:10px}.as-b .pri{flex:1}
.as-t.fin{border-color:var(--line);box-shadow:none}.as-av{color:var(--warn);font-size:16px}.as-f{color:var(--mut);font-size:15px}.as-t .as-f{margin-top:4px!important}.as-e{color:var(--warn);display:grid;gap:12px;justify-items:start}
#as-est{min-height:24px;padding:0 26px;font-size:15px;color:var(--mut)}
#as form{display:flex;align-items:center;gap:4px;margin:6px 20px calc(20px + env(safe-area-inset-bottom));padding:4px;border:1px solid var(--filo);border-radius:99px}#as form:focus-within{border-color:var(--logo)}
#as form button{border-color:transparent;box-shadow:none;background:transparent}#as form .pri{background:linear-gradient(160deg,var(--band1),var(--band));border-color:var(--filo)}
#as-in{border:0;background:transparent;padding:8px 6px}#as-in:focus-visible{outline:0}
#as-mic.oye{background:var(--band)!important;color:var(--on);box-shadow:0 0 18px 6px var(--luz)!important}
@media(max-width:600px){#as{right:0;bottom:0;width:100%;height:88vh;height:88dvh;border-radius:26px 26px 0 0}#as-ab{right:16px;bottom:calc(16px + env(safe-area-inset-bottom))}#as-li{padding-left:20px}}`));
const ab=el('button');ab.id='as-ab';ab.innerHTML=LOGO+'<span>Asistente</span>';ab.hidden=true;
const li=el('div');li.id='as-li';li.hidden=true;li.innerHTML=`<button class="abre" aria-label="Abrir el asistente">${LOGO}<span>Pide una cita o un cobro</span></button><button class="as-r" aria-label="Hablar con el asistente">${MIC}</button>`;
document.querySelector('section[data-v=hoy] .bar').after(li);
const pan=el('div');pan.id='as';pan.hidden=true;pan.setAttribute('role','dialog');pan.setAttribute('aria-label','Asistente');
pan.innerHTML=`<div class="cab">${LOGO}<h2>Asistente</h2><button class="as-r" id="as-nu" aria-label="Empezar de nuevo" title="Empezar de nuevo">${IC('<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4h-4"/>')}</button><button class="as-r" id="as-x" aria-label="Cerrar" title="Cerrar">${IC('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>')}</button></div><div id="as-log" aria-live="polite"></div><div id="as-est" role="status"></div>
<form><button type="button" class="as-r" id="as-mic" aria-label="Hablar" aria-pressed="false">${MIC}</button><input id="as-in" autocomplete="off" enterkeyhint="send" aria-label="Qué necesitas" maxlength="1500"><button class="pri as-r" aria-label="Enviar">${IC('<path d="M12 19V5.5M6 11l6-6 6 6"/>')}</button></form>`;
document.body.append(ab,pan);
const $=s=>pan.querySelector(s),log=$('#as-log'),inp=$('#as-in'),mic=$('#as-mic');
function pinta(e){log.append(e);log.scrollTop=log.scrollHeight}
function di(q,t){pinta(el('div',q,t))}
function estado(t){$('#as-est').textContent=t}
function bienvenida(){
  const h=el('div','as-h');h.innerHTML=LOGO+'<h3>¿En qué te ayudo?</h3><p>Antes de cambiar algo, te lo enseño para que lo confirmes.</p>';log.append(h);
  const s=el('div','as-s');['¿Quién viene mañana?',M.contaAbierta()?'¿Cuánto hemos cobrado hoy?':'¿Qué huecos hay hoy?','¿Qué hay que reponer?'].forEach(t=>{const b=el('button','',t);b.type='button';b.insertAdjacentHTML('beforeend',IC('<path d="M9.5 6.5l5.5 5.5-5.5 5.5"/>'));b.onclick=()=>{if(!ocupado)envia(t)};s.append(b)});log.append(s);
  log.append(el('p','note','Lo que pidas se envía a Claude, de Anthropic, con los datos de agenda, clientes o caja que hagan falta. No se envían los teléfonos ni las notas guardados en las fichas. No dictes datos de salud.'));
}
bienvenida();
const abre=()=>{pan.hidden=false;coloca();if(matchMedia('(pointer:fine)').matches)inp.focus()};
/* el botón flotante sobra en Hoy, donde ya está la línea del asistente */
function coloca(){li.hidden=!puede;ab.hidden=!puede||!pan.hidden||['','#hoy'].includes(location.hash)}
addEventListener('hashchange',coloca);
ab.onclick=li.querySelector('.abre').onclick=abre;li.querySelector('.as-r').onclick=()=>{abre();if(!mic.hidden&&!voz)mic.click()};
function cierra(){para();pan.hidden=true;coloca();(ab.hidden?li.querySelector('.abre'):ab).focus()}
$('#as-x').onclick=cierra;$('#as-nu').onclick=nueva;
pan.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();cierra()}});
$('form').addEventListener('submit',e=>{e.preventDefault();para();if(ocupado&&!tarjeta)return;const t=inp.value;inp.value='';envia(t)});
window.asistenteAbierto=()=>!pan.hidden;

/* ---- voz: la transcribe el navegador ---- */
const Voz=window.SpeechRecognition||window.webkitSpeechRecognition;let voz=null;
function sinVoz(m){mic.hidden=true;$('form').style.paddingLeft='16px';inp.placeholder='Escribe, o usa el micro del teclado';if(m)estado(m)}
function para(){if(voz){const v=voz;voz=null;v.abort();oye(false)}}
function oye(x){mic.classList.toggle('oye',x);mic.setAttribute('aria-pressed',x);if(x)estado('Te escucho…');else if($('#as-est').textContent==='Te escucho…')estado('')}
if(Voz)inp.placeholder='Escribe o pulsa el micro';else sinVoz();
mic.onclick=()=>{
  if(voz)return voz.stop();if(ocupado&&!tarjeta)return;
  const v=voz=new Voz();v.lang='es-ES';v.interimResults=true;let final='';
  v.onresult=e=>{if(voz!==v)return;const r=[...e.results];inp.value=r.map(x=>x[0].transcript).join(' ').trim();if(r.every(x=>x.isFinal))final=inp.value};
  v.onerror=e=>{if(voz!==v)return;if(['not-allowed','service-not-allowed','language-not-supported'].includes(e.error)){sinVoz(e.error==='not-allowed'?'No hay permiso para usar el micrófono. Puedes escribir.':'Este aparato no deja dictar aquí. Usa el micro del teclado.')}
    else if(e.error==='audio-capture')estado('No encuentro el micrófono.');else if(e.error==='network')estado('El dictado necesita internet.');else if(e.error==='no-speech')estado('No te he oído. Pulsa el micro y habla.')};
  v.onend=()=>{if(voz!==v)return;voz=null;oye(false);if(final){inp.value='';envia(final)}};
  try{v.start();oye(true)}catch(e){voz=null;sinVoz()}
};

/* ---- solo aparece si el servidor lo tiene activado ---- */
const motor=window.ASISTENTE_MOTOR||null;let puede=false;
async function mira(){
  let p=!!motor;if(!p&&M.sesion())try{p=!!(await M.pide('GET','/api/estado')).asistente}catch(e){p=puede}
  if(!motor&&!M.sesion()&&puede){nueva();para();pan.hidden=true}
  puede=p;coloca();
}
addEventListener('mcf:conta',nueva); // al abrir o cerrar la contabilidad no queda rastro de lo hablado
addEventListener('mcf:sesion',mira);addEventListener('online',mira);mira();
}
