import {car} from './process.mjs';import cars from './cars.mjs';import fs from 'fs';
const meta=fs.existsSync('meta.json')?JSON.parse(fs.readFileSync('meta.json')):{};
const only=process.argv.slice(2);
for(const c of cars){ if(only.length&&!only.includes(c.id))continue;
  try{const m=await car(c);meta[c.id]=m;console.log(c.id,Math.round(m.srcTris),'->',m.tris,(m.bytes/1e6).toFixed(2)+'MB',m.dims.join('x'),'w',m.wheels.length,m.steer?'STEER':'')}catch(e){console.log(c.id,'ERR',e.stack.slice(0,300))}
  fs.writeFileSync('meta.json',JSON.stringify(meta));}
