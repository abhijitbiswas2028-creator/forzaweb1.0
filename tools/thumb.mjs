import {chromium} from 'playwright';import fs from 'fs';import sharp from 'sharp';import cars from './cars.mjs';
const br=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const pg=await br.newPage();
await pg.route('http://x/**',r=>{const p=new URL(r.request().url()).pathname.slice(1);r.fulfill({body:fs.readFileSync(p),contentType:p.endsWith('html')?'text/html':p.endsWith('js')?'text/javascript':'application/octet-stream'})});
await pg.goto('http://x/view.html?w=640&t=1');await pg.waitForFunction('window.ready');
fs.mkdirSync('thumbs',{recursive:true});
for(const c of cars){const u=await pg.evaluate(u=>shot(u,{type:'thumb'}),`/out/${c.id}.glb`);await sharp(Buffer.from(u.split(',')[1],'base64')).resize(320,180).webp({quality:72}).toFile(`thumbs/${c.id}.webp`)}
await br.close();
