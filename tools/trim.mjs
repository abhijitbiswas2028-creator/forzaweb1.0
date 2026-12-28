import sharp from 'sharp';import cars from './cars.mjs';
for(const c of cars){const t=await sharp(`thumbs/${c.id}.webp`).trim().toBuffer();await sharp(t).resize(320,180,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).webp({quality:78}).toFile(`${process.env.HOME}/sandbox/src/assets/thumbs/${c.id}.webp`)}
