import {car} from './process.mjs';import cars from './cars.mjs';import fs from 'fs';
const meta=JSON.parse(fs.readFileSync('meta.json'));
for(const c of cars.filter(c=>['c4s','svj','r34','c7','m3','urus','c110','gt500'].includes(c.id))){
  for(const [n,tris,tex] of [[1,14000,128],[2,4500,64]]){
    const m=await car({...c,id:`${c.id}_lod${n}`,tris,tex,lod:true,eye:null});
    meta[c.id]['lod'+n]={tris:m.tris,bytes:m.bytes};console.log(c.id,n,m.tris,m.bytes/1e3|0)}
}
fs.writeFileSync('meta.json',JSON.stringify(meta));
