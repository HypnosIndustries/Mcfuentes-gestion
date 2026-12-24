import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtempSync,readdirSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import http from 'node:http';
const D=mkdtempSync(join(tmpdir(),'mcf-')),P=8191,U='http://127.0.0.1:'+P;let p,n=0;
const arranca=(mas={})=>new Promise(ok=>{p=spawn(process.execPath,[join(import.meta.dirname,'servidor.js')],{env:{...process.env,PORT:P,DATOS:D,ESPERA_MS:1500,RESPONSABLE_CORREO:'Jefa@test.es',RESPONSABLE_CLAVE:'clave-larga',...mas}});p.stdout.once('data',ok);p.stderr.on('data',x=>process.env.VER&&console.error(String(x)))});
const para=()=>new Promise(ok=>{p.once('exit',ok);p.kill('SIGTERM')});
const pide=async(m,r,b,t,h={})=>{const x=await fetch(U+r,{method:m,body:b&&JSON.stringify(b),headers:{...(t?{Authorization:'Bearer '+t}:{}),...h}});return{n:x.status,h:x.headers,...await x.json().catch(()=>({}))}};
const op=o=>({uid:'op-000000'+(++n),c:'citas',id:'a',...o});
test('servidor',async t=>{
  await arranca();t.after(()=>p.kill());let J,E;
  const sube=(tk,...ops)=>pide('POST','/api/cambios',{ops},tk),lee=(tk,r=0)=>pide('GET','/api/cambios?desde='+r,null,tk);
  await t.test('acceso',async()=>{
    assert.equal((await pide('POST','/api/entrar',{correo:'jefa@test.es',clave:'mal'})).n,403);
    J=(await pide('POST','/api/entrar',{correo:'JEFA@test.es',clave:'clave-larga'})).token;assert.ok(J);
    for(const r of [['GET','/api/cambios?desde=0'],['POST','/api/cambios',{ops:[]}],['GET','/api/usuarios'],['POST','/api/usuarios',{}]])assert.equal((await pide(...r)).n,401);
    await pide('POST','/api/usuarios',{nombre:'Ana',correo:'ana@test.es',clave:'ana-12345'},J);
    const e=await pide('POST','/api/entrar',{correo:'ana@test.es',clave:'ana-12345'});E=e.token;assert.equal(e.rol,'equipo');
    assert.equal((await pide('GET','/api/usuarios',null,E)).n,403);assert.equal((await pide('POST','/api/usuarios',{nombre:'x',correo:'x@x.es',clave:'12345678'},E)).n,403);
  });
  await t.test('cambios',async()=>{
    await sube(J,op({nuevo:true,pon:{x:1,y:1}}));await sube(E,op({pon:{x:2}}));await sube(J,op({pon:{y:3}}));
    assert.deepEqual((await lee(E)).cambios[0].slice(0,3),['citas','a',{x:2,y:3}]);
    await sube(J,op({c:'productos',id:'p',nuevo:true,pon:{stock:5}}));const s=op({c:'productos',id:'p',suma:{stock:-1}});
    await Promise.all([sube(J,s),sube(J,s),sube(E,op({c:'productos',id:'p',suma:{stock:-1}}))]);
    assert.equal((await lee(J)).cambios.find(c=>c[0]==='productos')[2].stock,3);
    await sube(J,op({borra:true}));await sube(J,op({pon:{x:9}}));assert.equal((await lee(J)).cambios.find(c=>c[0]==='citas')[2],null);
    const r=await sube(J,op({c:'../x'}),{},op({id:'b',nuevo:true,pon:{x:1}}));assert.equal(r.malas.length,2);assert.equal((await lee(J)).cambios.at(-1)[1],'b');
    assert.equal((await lee(J,99999)).reinicia,true);
  });
  await t.test('contabilidad hermética',async()=>{
    const C=(m,ruta,b,tk,k)=>pide(m,'/api/contabilidad'+ruta,b,tk,k?{'X-Contabilidad':k}:{});
    const cobro=op({c:'caja',id:'cita-a',nuevo:true,pon:{tipo:'ingreso',importe:77.77}});
    assert.equal((await sube(E,cobro)).malas.length,0);
    // el equipo no puede leer, cambiar, borrar ni pisar un cobro, ni apuntar gastos, cierres o costes
    const r=await sube(E,op({c:'caja',id:'cita-a',pon:{importe:1}}),op({c:'caja',id:'cita-a',borra:true}),op({c:'caja',id:'g',nuevo:true,pon:{tipo:'gasto',importe:5}}),op({c:'cierres',id:'x',nuevo:true,pon:{a:1}}),op({c:'costes',id:'x',nuevo:true,pon:{coste:1}}),op({c:'caja',id:'cita-a',nuevo:true,borra:true,pon:{tipo:'ingreso'}}));
    assert.equal(r.malas.length,6);assert.equal((await sube(E,op({c:'caja',id:'cita-a',nuevo:true,pon:{tipo:'ingreso',importe:1}}))).malas.length,0);
    await sube(E,op({id:'c9',nuevo:true,pon:{estado:'cobrada',cobrado:77.77,metodo:'bizum'}}),op({c:'productos',id:'p9',nuevo:true,pon:{stock:1,coste:77.77}}));
    for(const tk of [J,E]){const x=JSON.stringify(await lee(tk));assert.ok(!/77\.77|bizum|"caja"/.test(x));assert.equal((await C('GET','?desde=0',null,tk)).n,403);assert.equal((await C('POST','',{ops:[]},tk)).n,403)}
    // clave: solo la responsable, y con su contraseña
    assert.equal((await C('POST','/abrir',{clave:'246810'},J)).n,409);
    assert.equal((await C('POST','/clave',{cuenta:'ana-12345',nueva:'246810'},E)).n,403);assert.equal((await C('POST','/clave',{cuenta:'mal',nueva:'246810'},J)).n,400);
    assert.equal((await C('POST','/clave',{cuenta:'clave-larga',nueva:'246810'},J)).n,200);
    assert.equal((await C('POST','/abrir',{clave:'000000'},J)).n,400);const k=(await C('POST','/abrir',{clave:'246810'},J)).token;
    const d=(await C('GET','?desde=0',null,J,k)).cambios;assert.deepEqual(d.map(x=>[x[0],x[1],x[2].importe]),[['caja','cita-a',77.77]]);
    assert.equal((await C('GET','?desde=0',null,E,k)).n,403); // la llave no vale en otra sesión
    const w=await C('POST','',{desde:0,ops:[op({c:'caja',id:'g',nuevo:true,pon:{tipo:'gasto',importe:5}})]},J,k);assert.equal(w.cambios?.length,2,JSON.stringify(w));
    await C('POST','/cerrar',{},J,k);assert.equal((await C('GET','?desde=0',null,J,k)).n,403);
    let u;for(let i=0;i<9;i++)u=await C('POST','/abrir',{clave:'000000'},E);assert.equal(u.n,429);
  });
  await t.test('espera avisa al momento',async()=>{const r=(await lee(J)).rev,t0=Date.now(),e=pide('GET',`/api/cambios?desde=${r}&espera=1`,null,E);setTimeout(()=>sube(J,op({id:'z',nuevo:true,pon:{}})),200);assert.equal((await e).cambios[0][1],'z');assert.ok(Date.now()-t0<1200)});
  await t.test('CORS y archivos',async()=>{
    assert.equal((await pide('GET','/api/estado',null,null,{Origin:'https://hypnosindustries.github.io'})).h.get('access-control-allow-origin'),'https://hypnosindustries.github.io');
    assert.equal((await pide('GET','/api/estado',null,null,{Origin:'https://malo.es'})).h.get('access-control-allow-origin'),null);
    assert.equal((await fetch(U+'/')).status,200);for(const f of ['/servidor/servidor.js','/datos/mcfuentes.db','/%2e%2e/etc/passwd','/package.json'])assert.equal((await fetch(U+f)).status,404);
  });
  await t.test('quitar acceso y reinicio',async()=>{
    const {usuarios}=await pide('GET','/api/usuarios',null,J);await pide('POST','/api/usuarios/quitar',{id:usuarios[0].id},J);assert.equal((await lee(E)).n,401);
    const r=(await lee(J)).rev;await para();await arranca();assert.equal((await lee(J)).rev,r);assert.equal(readdirSync(join(D,'copias')).length,1);
    await para();await arranca({RESPONSABLE_CLAVE:'otra-clave-1'});assert.equal((await lee(J)).n,401);assert.ok((await pide('POST','/api/entrar',{correo:'jefa@test.es',clave:'otra-clave-1'})).token);
  });
  await t.test('límite de intentos',async()=>{let u;for(let i=0;i<9;i++)u=await pide('POST','/api/entrar',{correo:'no@test.es',clave:'x'});assert.equal(u.n,429)});
  await t.test('en Railway sin volumen no acepta datos',async()=>{await para();await arranca({RAILWAY_ENVIRONMENT_ID:'x'});assert.equal((await pide('POST','/api/entrar',{})).n,503)});
  await t.test('asistente',async()=>{
    let visto,cab,resp={n:200,b:{id:'m',type:'message',role:'assistant',model:'x',content:[{type:'text',text:'Hola'}],stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1}}};
    const falso=http.createServer(async(q,s)=>{let b='';for await(const x of q)b+=x;visto=JSON.parse(b);cab=q.headers;s.writeHead(resp.n,{'Content-Type':'application/json','x-should-retry':'false'});s.end(JSON.stringify(resp.b))}).listen(8192);t.after(()=>falso.close());
    const M=[{role:'user',content:[{type:'text',text:'hola'}]}],jefa=async()=>(await pide('POST','/api/entrar',{correo:'jefa@test.es',clave:'clave-larga'})).token;
    await para();await arranca({ANTHROPIC_API_KEY:''});assert.equal((await pide('GET','/api/estado')).asistente,false);let k=await jefa();assert.equal((await pide('POST','/api/asistente',{mensajes:M},k)).n,404);
    await para();await arranca({ANTHROPIC_API_KEY:'clave-ia',ANTHROPIC_BASE_URL:'http://127.0.0.1:8192',ASISTENTE_MAX_DIA:'3'});k=await jefa();
    assert.equal((await pide('GET','/api/estado')).asistente,true);assert.equal((await pide('POST','/api/asistente',{mensajes:M})).n,401);
    for(const m of [null,[],[{role:'system',content:'x'}],[{role:'user',content:'x'}],[...M,{role:'assistant',content:[{type:'text',text:'x'}]}],[{role:'user',content:[{type:'image'}]}]])assert.equal((await pide('POST','/api/asistente',{mensajes:m},k)).n,400);
    const r=await pide('POST','/api/asistente',{mensajes:M},k);assert.equal(r.content[0].text,'Hola');assert.equal(r.stop_reason,'end_turn');assert.ok(!JSON.stringify(r).includes('clave-ia'));
    assert.equal(cab.authorization||cab['x-api-key'],'Bearer clave-ia');assert.deepEqual(visto.messages,M);assert.equal(visto.tools.length,13);assert.equal(visto.model,'claude-opus-5-6');
    resp={n:401,b:{type:'error',error:{type:'authentication_error',message:'x'}}};const e=await pide('POST','/api/asistente',{mensajes:M},k);assert.equal(e.n,502);assert.match(e.error,/clave/);
    resp={n:429,b:{type:'error',error:{type:'rate_limit_error',message:'x'}}};assert.equal((await pide('POST','/api/asistente',{mensajes:M},k)).n,503);
    assert.equal((await pide('POST','/api/asistente',{mensajes:M},k)).n,429); // límite diario
    assert.equal((await fetch(U+'/servidor/asistente.js')).status,404);
  });
});
