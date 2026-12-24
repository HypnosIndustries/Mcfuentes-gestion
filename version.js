/* node version.js → pone en sw.js la versión que corresponde al contenido. Con --comprueba, solo mira si está al día. */
import {readFileSync,writeFileSync} from 'node:fs';import {createHash} from 'node:crypto';
const sw=readFileSync('sw.js','utf8'),re=/const V='mcf-[^']*'/,h=createHash('sha256').update(sw.replace(re,''));
for(const f of ['index.html','config.js','asistente.js','manifest.webmanifest'])h.update(readFileSync(f));
const nuevo=sw.replace(re,`const V='mcf-${h.digest('hex').slice(0,8)}'`);
if(process.argv.includes('--comprueba')){if(nuevo!==sw){console.error('Falta ejecutar: npm run actualizar');process.exit(1)}}else{writeFileSync('sw.js',nuevo);console.log(nuevo.match(re)[0])}
