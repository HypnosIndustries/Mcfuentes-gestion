/* Servidor de MC Fuentes: sirve la app y guarda los datos compartidos en SQLite.
   Su única dependencia es el SDK de Anthropic, para el asistente. Variables: RESPONSABLE_CORREO y RESPONSABLE_CLAVE (usuario principal), PORT.
   Los datos van al volumen de Railway (RAILWAY_VOLUME_MOUNT_PATH).
   Contabilidad: caja, cierres y costes solo salen por /api/contabilidad, con una clave propia que se pide cada vez.
   Un usuario normal puede apuntar un cobro, pero no leer, cambiar ni borrar ninguno. */
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {mkdirSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {join,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import * as asistente from './asistente.js';

const RAIZ=join(dirname(fileURLToPath(import.meta.url)),'..');
const SCRYPT=promisify(scrypt),env=process.env;
const ORIGENES=new Set(['https://hypnosindustries.github.io',...(env.ORIGENES||'').split(',').filter(Boolean)]);
const ESTATICOS=['index.html','config.js','asistente.js','sw.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png','icon-maskable.png'];
const TIPOS={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png'};
const DIA=864e5,ESPERA=+env.ESPERA_MS||25000;

/* ---- datos ---- */
const enRailway=!!env.RAILWAY_ENVIRONMENT_ID,dir=env.RAILWAY_VOLUME_MOUNT_PATH||(enRailway?'':env.DATOS||join(RAIZ,'datos'));
let db=null,fallo='';
if(!dir){fallo='Falta el volumen: sin él los datos se perderían en cada actualización.';console.error(fallo)}
else{
  mkdirSync(join(dir,'copias'),{recursive:true});db=new DatabaseSync(join(dir,'mcfuentes.db'));
  db.exec(`PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS docs(c TEXT,id TEXT,d TEXT,rev INTEGER NOT NULL,por TEXT,cuando INTEGER,PRIMARY KEY(c,id)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS docs_rev ON docs(rev);
    CREATE TABLE IF NOT EXISTS hechas(uid TEXT PRIMARY KEY,cuando INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS asistente(dia TEXT PRIMARY KEY,usos INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ajustes(k TEXT PRIMARY KEY,v TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS usuarios(id TEXT PRIMARY KEY,nombre TEXT,correo TEXT UNIQUE,clave TEXT,rol TEXT);
    CREATE TABLE IF NOT EXISTS sesiones(h TEXT PRIMARY KEY,usuario TEXT,visto INTEGER);`);
}
const sql={},q=t=>sql[t]||=db.prepare(t);
let rev=db?q('SELECT coalesce(max(rev),0) r FROM docs').get().r:0;
function tx(f){db.exec('BEGIN IMMEDIATE');try{const r=f();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}

const cifra=async(clave,sal=randomBytes(16).toString('hex'))=>sal+':'+(await SCRYPT(clave,sal,32)).toString('hex');
const comprueba=async(clave,g)=>{const [sal,h]=g.split(':');return timingSafeEqual(await SCRYPT(clave,sal,32),Buffer.from(h,'hex'))};
const huella=t=>createHash('sha256').update(t).digest('hex');
const correoOk=c=>typeof c==='string'&&c.length<200&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c);
const claveOk=c=>typeof c==='string'&&c.length>=8&&c.length<=200;
class Mal extends Error{constructor(n,m){super(m);this.n=n}}

async function responsable(){ // la clave de Railway manda: cambiarla allí la cambia aquí y cierra sus sesiones
  const correo=(env.RESPONSABLE_CORREO||'').trim().toLowerCase(),clave=env.RESPONSABLE_CLAVE||'';
  if(!correoOk(correo)||!claveOk(clave)){if(!q("SELECT 1 FROM usuarios WHERE rol='duena'").get()){fallo='Faltan RESPONSABLE_CORREO y RESPONSABLE_CLAVE (mínimo 8 caracteres).';console.error(fallo)}return}
  const u=q("SELECT * FROM usuarios WHERE rol='duena'").get();
  if(u&&u.correo===correo&&await comprueba(clave,u.clave))return;
  const g=await cifra(clave);
  tx(()=>{q('DELETE FROM usuarios WHERE correo=? AND rol<>?').run(correo,'duena');
    if(u){q('UPDATE usuarios SET correo=?,clave=? WHERE id=?').run(correo,g,u.id);q('DELETE FROM sesiones WHERE usuario=?').run(u.id)}
    else q('INSERT INTO usuarios VALUES(?,?,?,?,?)').run(randomUUID(),'Responsable',correo,g,'duena')});
}
if(db)await responsable();

/* ---- copias diarias, 14 días ---- */
function copia(){try{const d=join(dir,'copias'),f=join(d,new Date().toISOString().slice(0,10)+'.db');
  if(!existsSync(f))db.prepare('VACUUM INTO ?').run(f);
  readdirSync(d).filter(x=>/^\d{4}-\d\d-\d\d\.db$/.test(x)).sort().slice(0,-14).forEach(x=>rmSync(join(d,x)));
  q('DELETE FROM hechas WHERE cuando<?').run(Date.now()-90*DIA);q('DELETE FROM sesiones WHERE visto<?').run(Date.now()-180*DIA)}catch(e){console.error('copia',e.message)}}
if(db){copia();setInterval(copia,DIA/4).unref()}

/* ---- cambios ---- */
const objeto=x=>x&&typeof x==='object'&&!Array.isArray(x);
const CLAVE_MALA=new Set(['__proto__','constructor','prototype']);
const opOk=o=>objeto(o)&&/^[\w-]{8,64}$/.test(o.uid)&&/^[a-z]{2,30}$/.test(o.c)&&typeof o.id==='string'&&/^[\w.-]{1,80}$/.test(o.id)
  &&(o.pon===undefined||objeto(o.pon))&&(o.quita===undefined||Array.isArray(o.quita))&&(o.suma===undefined||(objeto(o.suma)&&Object.values(o.suma).every(Number.isFinite)))
  &&![...Object.keys(o.pon||{}),...Object.keys(o.suma||{})].some(k=>CLAVE_MALA.has(k))&&JSON.stringify(o).length<20000;
/* op: {uid,c,id, nuevo|borra, pon:{campo:valor}, quita:[campo], suma:{campo:n}} */
function aplica(o,por){
  if(q('SELECT 1 FROM hechas WHERE uid=?').get(o.uid))return;
  q('INSERT INTO hechas VALUES(?,?)').run(o.uid,Date.now());
  const f=q('SELECT d FROM docs WHERE c=? AND id=?').get(o.c,o.id);let d=f&&f.d?JSON.parse(f.d):null;
  if(o.borra){if(!d)return;d=null}
  else if(o.nuevo)d={...o.pon};
  else{if(!d)return;Object.assign(d,o.pon);for(const k of o.quita||[])delete d[k];for(const k in o.suma||{})d[k]=(Number(d[k])||0)+o.suma[k]}
  q('INSERT INTO docs VALUES(?,?,?,?,?,?) ON CONFLICT(c,id) DO UPDATE SET d=excluded.d,rev=excluded.rev,por=excluded.por,cuando=excluded.cuando').run(o.c,o.id,d&&JSON.stringify(d),++rev,por,Date.now());
}
/* ---- contabilidad ---- */
const PRIV=['caja','cierres','costes'],enPriv=PRIV.map(c=>`'${c}'`).join();
const AJENOS={citas:['cobrado','metodo'],productos:['coste']}; // datos de contabilidad que nunca se guardan en fichas abiertas al equipo
function limpia(o){for(const k of AJENOS[o.c]||[]){if(o.pon)delete o.pon[k];if(o.suma)delete o.suma[k]}return o}
/* lo que puede apuntar cualquiera del equipo; un cobro repetido se ignora, sin decir que ya existía */
function abierta(o){
  if(!PRIV.includes(o.c))return true;
  return o.c==='caja'&&o.nuevo===true&&!o.borra&&o.pon?.tipo==='ingreso';
}
const repetido=o=>PRIV.includes(o.c)&&!!q('SELECT d FROM docs WHERE c=? AND id=?').get(o.c,o.id)?.d;
const abiertas=new Map(),DURA=30*60000; // huella → {sesion,hasta}. Solo en memoria: al reiniciar queda todo cerrado
function conta(req,u){
  const h=huella(String(req.headers['x-contabilidad']||'')),a=abiertas.get(h);
  if(a&&a.hasta<Date.now())abiertas.delete(h);
  if(!a||a.sesion!==u.h||a.hasta<Date.now()){throw new Mal(403,'La contabilidad está cerrada.')}
  return h;
}
const claveConta=()=>q("SELECT v FROM ajustes WHERE k='clave_conta'").get()?.v;
function frena(k,n){const v=(intentos.get(k)||0)+1;if(v>n)throw new Mal(429,'Demasiados intentos. Espera 15 minutos.');intentos.set(k,v)}

const oyentes=new Set(),avisa=()=>{for(const f of [...oyentes])f()};
const TOPE=2000;
function desde(r,priv){const f=q(`SELECT c,id,d,rev FROM docs WHERE rev>? AND c ${priv?'':'NOT '}IN(${enPriv}) ORDER BY rev LIMIT ?`).all(r,TOPE);
  return{rev:f.length===TOPE?f[TOPE-1].rev:rev,mas:f.length===TOPE,cambios:f.map(x=>[x.c,x.id,x.d&&JSON.parse(x.d),x.rev])}}

/* ---- acceso ---- */
const intentos=new Map();setInterval(()=>intentos.clear(),15*60000).unref();
const FALSA=await cifra('nadie');
async function entrar(b,ip){
  const correo=String(b.correo||'').trim().toLowerCase();
  const ks=[['i'+ip,20],['c'+correo+ip,8]];if(ks.some(([k,n])=>(intentos.get(k)||0)>=n))throw new Mal(429,'Demasiados intentos. Espera 15 minutos.');
  ks.forEach(([k])=>intentos.set(k,(intentos.get(k)||0)+1));
  const u=q('SELECT * FROM usuarios WHERE correo=?').get(correo);
  const ok=await comprueba(String(b.clave||'').slice(0,200),u?u.clave:FALSA);
  if(!u||!ok)throw new Mal(403,'Correo o contraseña incorrectos.');
  ks.forEach(([k])=>intentos.delete(k));
  const t=randomBytes(32).toString('base64url');q('INSERT INTO sesiones VALUES(?,?,?)').run(huella(t),u.id,Date.now());
  return{token:t,nombre:u.nombre,correo:u.correo,rol:u.rol};
}
function quien(req){
  const m=/^Bearer ([\w-]{20,100})$/.exec(req.headers.authorization||'');const h=m&&huella(m[1]);
  const u=h&&q('SELECT u.*,s.visto FROM sesiones s JOIN usuarios u ON u.id=s.usuario WHERE s.h=?').get(h);
  if(!u)throw new Mal(401,'Vuelve a entrar con tu usuario.');
  if(Date.now()-u.visto>DIA)q('UPDATE sesiones SET visto=? WHERE h=?').run(Date.now(),h);
  return{...u,h};
}
const soloDuena=u=>{if(u.rol!=='duena')throw new Mal(403,'Solo la persona responsable puede hacerlo.')};
async function cuerpo(req){let n=0;const p=[];for await(const x of req){n+=x.length;if(n>4e6)throw new Mal(413,'Demasiados datos.');p.push(x)}
  try{const j=JSON.parse(Buffer.concat(p).toString()||'{}');if(objeto(j))return j}catch(e){}throw new Mal(400,'Petición no válida.')}

const ritmo=new Map();setInterval(()=>ritmo.clear(),60000).unref();

const API={
  'POST /api/entrar':async req=>entrar(await cuerpo(req),req.headers['x-real-ip']||req.socket.remoteAddress),
  'POST /api/salir':async req=>{q('DELETE FROM sesiones WHERE h=?').run(quien(req).h);avisa();return{}},
  'GET /api/cambios':async(req,url,res)=>{
    const r=Math.max(0,Math.floor(+url.searchParams.get('desde'))||0);const u=quien(req);
    // si el aparato va por delante es que se restauró una copia antigua del servidor: que lo pida todo
    if(r>rev)return{reinicia:true};
    if(r===rev&&url.searchParams.get('espera'))await new Promise(ok=>{const fin=()=>{clearTimeout(t);oyentes.delete(fin);ok()};const t=setTimeout(fin,ESPERA);oyentes.add(fin);res.on('close',fin)});
    quien(req);return{...desde(r),rol:u.rol};
  },
  'POST /api/cambios':async req=>{
    const b=await cuerpo(req),u=quien(req);if(!Array.isArray(b.ops)||b.ops.length>500)throw new Mal(400,'Petición no válida.');
    const antes=rev,malas=[];
    try{tx(()=>b.ops.forEach(o=>{if(!opOk(o)||!abierta(o))malas.push(o&&o.uid);else if(!repetido(o))aplica(limpia(o),u.id)}))}catch(e){rev=antes;throw e}
    if(rev!==antes)avisa();const r=Math.max(0,Math.floor(+b.desde)||0);return{...(r>rev?{reinicia:true}:desde(r)),rol:u.rol,malas};
  },
  'POST /api/asistente':async req=>{
    const u=quien(req);if(!asistente.activo)throw new Mal(404,'El asistente no está activado.');
    const b=await cuerpo(req);if(!asistente.mensajesOk(b.mensajes))throw new Mal(400,'La conversación es demasiado larga. Empieza una nueva.');
    const n=(ritmo.get(u.id)||0)+1;if(n>30)throw new Mal(429,'Vas muy rápido. Espera un minuto.');ritmo.set(u.id,n);
    const dia=new Date().toISOString().slice(0,10),usado=q('SELECT usos FROM asistente WHERE dia=?').get(dia)?.usos||0;
    if(usado>=asistente.MAX_DIA)throw new Mal(429,'El asistente ha llegado a su límite de uso de hoy. Mañana vuelve a funcionar.');
    q('INSERT INTO asistente VALUES(?,1) ON CONFLICT(dia) DO UPDATE SET usos=usos+1').run(dia);
    try{return await asistente.responde(b.mensajes)}catch(e){throw e instanceof asistente.Fallo?new Mal(e.n,e.message):e}
  },
  'GET /api/contabilidad/estado':async req=>{const u=quien(req);return{hayClave:!!claveConta(),duena:u.rol==='duena'}},
  'POST /api/contabilidad/abrir':async req=>{
    const b=await cuerpo(req),u=quien(req),g=claveConta();if(!g)throw new Mal(409,'Todavía no hay clave de contabilidad.');
    frena('k'+u.id,8);if(!await comprueba(String(b.clave||'').slice(0,200),g))throw new Mal(400,'La clave no es correcta.');
    intentos.delete('k'+u.id);const t=randomBytes(32).toString('base64url');abiertas.set(huella(t),{sesion:u.h,hasta:Date.now()+DURA});return{token:t};
  },
  'POST /api/contabilidad/cerrar':async req=>{const u=quien(req);abiertas.delete(conta(req,u));return{}},
  // poner o cambiar la clave exige además la contraseña de la responsable, por si la tablet tiene su sesión abierta
  'POST /api/contabilidad/clave':async req=>{
    const b=await cuerpo(req),u=quien(req);soloDuena(u);frena('p'+u.id,8);
    if(!await comprueba(String(b.cuenta||'').slice(0,200),u.clave))throw new Mal(400,'Tu contraseña de la app no es correcta.');
    if(typeof b.nueva!=='string'||b.nueva.length<6||b.nueva.length>200)throw new Mal(400,'La clave necesita al menos 6 caracteres.');
    if(b.nueva===b.cuenta)throw new Mal(400,'La clave debe ser distinta de tu contraseña de la app.');
    const g=await cifra(b.nueva);q("INSERT INTO ajustes VALUES('clave_conta',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(g);
    intentos.delete('p'+u.id);abiertas.clear();return{};
  },
  'GET /api/contabilidad':async(req,url)=>{conta(req,quien(req));const r=Math.max(0,Math.floor(+url.searchParams.get('desde'))||0);return r>rev?{reinicia:true}:desde(r,true)},
  'POST /api/contabilidad':async req=>{
    const b=await cuerpo(req),u=quien(req);conta(req,u);if(!Array.isArray(b.ops)||b.ops.length>500)throw new Mal(400,'Petición no válida.');
    const antes=rev,malas=[];
    try{tx(()=>b.ops.forEach(o=>{if(opOk(o))aplica(limpia(o),u.id);else malas.push(o&&o.uid)}))}catch(e){rev=antes;throw e}
    if(rev!==antes)avisa();const r=Math.max(0,Math.floor(+b.desde)||0);return{...(r>rev?{reinicia:true}:desde(r,true)),malas};
  },
  'GET /api/usuarios':async req=>{soloDuena(quien(req));return{usuarios:q("SELECT id,nombre,correo FROM usuarios WHERE rol<>'duena' ORDER BY nombre").all()}},
  'POST /api/usuarios':async req=>{
    const b=await cuerpo(req);soloDuena(quien(req));const correo=String(b.correo||'').trim().toLowerCase(),nombre=String(b.nombre||'').trim().slice(0,80);
    if(!nombre||!correoOk(correo))throw new Mal(400,'Revisa el nombre y el correo.');if(!claveOk(b.clave))throw new Mal(400,'La contraseña necesita al menos 8 caracteres.');
    const g=await cifra(b.clave),u=q('SELECT * FROM usuarios WHERE correo=?').get(correo);
    if(u&&u.rol==='duena')throw new Mal(400,'Ese correo es el de la persona responsable.');
    tx(()=>{if(u){q('UPDATE usuarios SET nombre=?,clave=? WHERE id=?').run(nombre,g,u.id);q('DELETE FROM sesiones WHERE usuario=?').run(u.id)}else q('INSERT INTO usuarios VALUES(?,?,?,?,?)').run(randomUUID(),nombre,correo,g,'equipo')});
    avisa();return{cambiada:!!u};
  },
  'POST /api/usuarios/quitar':async req=>{const b=await cuerpo(req);soloDuena(quien(req));
    tx(()=>{const r=q("DELETE FROM usuarios WHERE id=? AND rol<>'duena'").run(String(b.id));if(r.changes)q('DELETE FROM sesiones WHERE usuario=?').run(String(b.id))});avisa();return{}},
};

const servidor=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://x'),o=req.headers.origin;
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Strict-Transport-Security','max-age=31536000');
  const json=(n,x)=>{if(res.destroyed)return;res.writeHead(n,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(x))};
  try{
    if(url.pathname.startsWith('/api/')){
      if(o&&ORIGENES.has(o)){res.setHeader('Access-Control-Allow-Origin',o);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, X-Contabilidad');res.setHeader('Access-Control-Max-Age','86400')}
      if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
      if(url.pathname==='/api/estado')return json(fallo?503:200,{ok:!fallo,fallo,asistente:asistente.activo&&!fallo});
      const f=API[req.method+' '+url.pathname];if(!f)throw new Mal(404,'No existe.');
      if(fallo)throw new Mal(503,fallo);
      return json(200,await f(req,url,res));
    }
    const f=url.pathname==='/'?'index.html':url.pathname.slice(1);
    if(!['GET','HEAD'].includes(req.method)||!ESTATICOS.includes(f)){res.writeHead(404);return res.end('No existe')}
    const b=await readFile(join(RAIZ,f));res.writeHead(200,{'Content-Type':TIPOS[extname(f)],'Cache-Control':'no-cache'});res.end(req.method==='HEAD'?undefined:b);
  }catch(e){if(!(e instanceof Mal))console.error(e);json(e.n||500,{error:e instanceof Mal?e.message:'Error del servidor.'})}
});
servidor.listen(+env.PORT||8090,()=>console.log('MC Fuentes en el puerto '+servidor.address().port));
for(const s of ['SIGTERM','SIGINT'])process.on(s,()=>{avisa();servidor.close();setTimeout(()=>{if(db)db.close();process.exit(0)},300)});
