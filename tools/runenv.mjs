import {car} from './process.mjs';import env from './env.mjs';import fs from 'fs';
const meta=fs.existsSync('envmeta.json')?JSON.parse(fs.readFileSync('envmeta.json')):{};
const only=process.argv.slice(2);let tot=0;
for(const c of env){ if(only.length&&!only.includes(c.id))continue;
  try{const m=await car(c);delete m.mats;meta[c.id]=m;tot+=m.bytes;console.log(c.id,m.tris,(m.bytes/1e3|0)+'k',m.dims.join('x'))}catch(e){console.log(c.id,'ERR',e.message)}
  fs.writeFileSync('envmeta.json',JSON.stringify(meta));}
console.log('total',tot/1e6)
