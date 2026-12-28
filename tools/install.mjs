import fs from 'fs';import cars from './cars.mjs';import env from './env.mjs';
const A=process.env.HOME+'/sandbox/src/assets';
for(const x of cars){fs.copyFileSync(`out/${x.id}.glb`,`${A}/vehicles/${x.id}.glb`);fs.copyFileSync(`thumbs/${x.id}.webp`,`${A}/thumbs/${x.id}.webp`)}
for(const id of ['c4s','svj','r34','c7','m3','urus','c110','gt500'])for(const n of [1,2])fs.copyFileSync(`out/${id}_lod${n}.glb`,`${A}/vehicles/lod/${id}_lod${n}.glb`);
for(const x of env)fs.copyFileSync(`out/${x.id}.glb`,`${A}/environments/${x.id}.glb`);
const m=JSON.parse(fs.readFileSync('meta.json'));const o={};for(const c of cars){const v=m[c.id];o[c.id]={dims:v.dims,wheels:v.wheels,steer:v.steer,axis:v.axis,tris:v.tris,flipped:!!c.flip}}
fs.writeFileSync(process.env.HOME+'/sandbox/src/game/carMeta.json',JSON.stringify(o));
