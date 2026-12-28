import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions';
import {dedup,prune,textureCompress,metalRough,quantize,reorder} from '@gltf-transform/functions';
import {MeshoptSimplifier,MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';import fs from 'fs';import draco3d from 'draco3dgltf';
await MeshoptEncoder.ready;await MeshoptSimplifier.ready;await MeshoptDecoder.ready;
export const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder,'draco3d.decoder':await draco3d.createDecoderModule()});
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export async function car(cfg){
  const doc=await io.read(cfg.file||`raw/${cfg.src}.glb`);
  await doc.transform(metalRough());
  const root=doc.getRoot();
  root.listAnimations().forEach(a=>a.dispose());
  const prims=[];
  for(const node of root.listNodes()){
    const mesh=node.getMesh(); if(!mesh) continue;
    const m=node.getWorldMatrix();
    const det=m[0]*(m[5]*m[10]-m[6]*m[9])-m[4]*(m[1]*m[10]-m[2]*m[9])+m[8]*(m[1]*m[6]-m[2]*m[5]);
    for(const p of mesh.listPrimitives()){
      if(p.getMode()!==4) continue;
      const P=p.getAttribute('POSITION'),N=p.getAttribute('NORMAL'),U=p.getAttribute('TEXCOORD_0');
      const n=P.getCount(),pos=new Float32Array(n*3),nor=new Float32Array(n*3),uv=U?new Float32Array(n*2):null,t=[];
      for(let i=0;i<n;i++){
        P.getElement(i,t);const[x,y,z]=t;
        pos[i*3]=m[0]*x+m[4]*y+m[8]*z+m[12];pos[i*3+1]=m[1]*x+m[5]*y+m[9]*z+m[13];pos[i*3+2]=m[2]*x+m[6]*y+m[10]*z+m[14];
        if(N){N.getElement(i,t);const a=[m[0],m[1],m[2]],b=[m[4],m[5],m[6]],c=[m[8],m[9],m[10]];
          const c0=cross(b,c),c1=cross(c,a),c2=cross(a,b),s=det<0?-1:1;
          let v=[0,1,2].map(k=>s*(c0[k]*t[0]+c1[k]*t[1]+c2[k]*t[2]));const l=Math.hypot(...v)||1;nor.set(v.map(q=>q/l),i*3);}
        if(U){U.getElement(i,t);uv[i*2]=t[0];uv[i*2+1]=t[1];}
      }
      const I=p.getIndices();let idx=I?Uint32Array.from({length:I.getCount()},(_,i)=>I.getScalar(i)):Uint32Array.from({length:n},(_,i)=>i);
      if(det<0) for(let i=0;i<idx.length;i+=3){const q=idx[i+1];idx[i+1]=idx[i+2];idx[i+2]=q;}
      const mat=p.getMaterial();
      const Cc=p.getAttribute('COLOR_0');let col=null;if(Cc){col=new Float32Array(n*3);const q=[];for(let i=0;i<n;i++){Cc.getElement(i,q);col.set([q[0],q[1],q[2]],i*3)}}
      prims.push({pos,nor,uv,col,idx,mat,hasN:!!N,name:(node.getName()+' '+mesh.getName()+' '+(mat?.getName()||'')+' '+(node.listParents()[0]?.getName?.()||'')).toLowerCase()});
    }
  }
  const bounds=(list)=>{const lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];for(const q of list)for(const i of q.idx)for(let k=0;k<3;k++){const v=q.pos[i*3+k];if(v<lo[k])lo[k]=v;if(v>hi[k])hi[k]=v;}return{lo,hi,s:hi.map((h,k)=>h-lo[k])}};
  let list=prims.filter(q=>!(cfg.dropMat&&cfg.dropMat.test(q.mat?.getName()||''))).filter(q=>!(cfg.drop&&new RegExp(cfg.drop,'i').test(q.name)));
  // remove flat ground / backdrop planes
  let b=bounds(list);
  if(!cfg.prop)list=list.filter(q=>{const c=bounds([q]);return !(q.idx.length<=600&&c.s[1]<b.s[1]*.02&&c.s[0]*c.s[2]>b.s[0]*b.s[2]*.35&&c.lo[1]<b.lo[1]+b.s[1]*.15)});
  b=bounds(list);
  // orient: length along Z
  const rot=!cfg.prop&&b.s[0]>b.s[2];
  const yaw=(rot?Math.PI/2:0)+(cfg.flip?Math.PI:0),cs=Math.round(Math.cos(yaw)),sn=Math.round(Math.sin(yaw));
  const turn=(a)=>{for(let i=0;i<a.length;i+=3){const x=a[i],z=a[i+2];a[i]=cs*x+sn*z;a[i+2]=-sn*x+cs*z;}};
  list.forEach(q=>{turn(q.pos);turn(q.nor)});
  b=bounds(list);
  const sc=cfg.h?cfg.h/b.s[1]:cfg.length/b.s[2],off=[(b.lo[0]+b.hi[0])/2,b.lo[1],(b.lo[2]+b.hi[2])/2];
  list.forEach(q=>{for(let i=0;i<q.pos.length;i++)q.pos[i]=(q.pos[i]-off[i%3])*sc});
  b=bounds(list);
  // connected components
  const comps=[];
  for(const q of list){
    const key=new Map(),id=new Int32Array(q.pos.length/3);
    for(let i=0;i<id.length;i++){const k=Math.round(q.pos[i*3]*2000)+','+Math.round(q.pos[i*3+1]*2000)+','+Math.round(q.pos[i*3+2]*2000);let v=key.get(k);if(v===undefined){v=key.size;key.set(k,v)}id[i]=v}
    const par=Int32Array.from({length:key.size},(_,i)=>i);const f=x=>{while(par[x]!==x){par[x]=par[par[x]];x=par[x]}return x};
    for(let i=0;i<q.idx.length;i+=3){const a=f(id[q.idx[i]]),c=f(id[q.idx[i+1]]),d=f(id[q.idx[i+2]]);par[c]=a;par[f(d)]=a}
    const m=new Map();
    for(let i=0;i<q.idx.length;i+=3){const r=f(id[q.idx[i]]);let c=m.get(r);if(!c){c={q,tri:[],lo:[1e9,1e9,1e9],hi:[-1e9,-1e9,-1e9],g:'body'};m.set(r,c);comps.push(c)}c.tri.push(i);for(let j=0;j<3;j++){const v=q.idx[i+j];for(let k=0;k<3;k++){const p=q.pos[v*3+k];c.lo[k]=Math.min(c.lo[k],p);c.hi[k]=Math.max(c.hi[k],p)}}}
  }
  if(cfg.crop){for(let i=comps.length-1;i>=0;i--){const x=(comps[i].lo[0]+comps[i].hi[0])/2;if(x<cfg.crop[0]||x>cfg.crop[1])comps.splice(i,1)}}
  // wheels: tyre = large round components touching the ground
  const wheels=[];
  if(!cfg.prop)  for(const [n,sx,sz] of [['FL',1,1],['FR',-1,1],['RL',1,-1],['RR',-1,-1]]){
    const cand=comps.filter(c=>{const d=c.hi.map((h,k)=>h-c.lo[k]);const cx=(c.lo[0]+c.hi[0])/2,cz=(c.lo[2]+c.hi[2])/2;
      return cx*sx>b.s[0]*.2&&cz*sz>b.s[2]*.15&&c.lo[1]<.07&&d[1]>.45&&d[1]<1.05&&Math.abs(d[1]-d[2])<d[1]*.14&&d[0]<.7});
    cand.sort((a,c)=>(c.hi[1]-c.lo[1])-(a.hi[1]-a.lo[1]));
    if(!cand.length) continue;
    const t=cand[0];const r=(t.hi[1]-t.lo[1])/2;
    wheels.push({n,sx,r,c:[(t.lo[0]+t.hi[0])/2,t.lo[1]+r,(t.lo[2]+t.hi[2])/2],x0:t.lo[0],x1:t.hi[0]});
  }
  if(cfg.wheels) { wheels.length=0; const [x,r,zf,zr,w=.3]=cfg.wheels; for(const [n,sx,z] of [['FL',1,zf],['FR',-1,zf],['RL',1,zr],['RR',-1,zr]]) wheels.push({n,sx,r,c:[sx*x,r,z],x0:sx*x-w/2,x1:sx*x+w/2}); }
  for(const w of wheels){
    const inner=w.sx>0?[w.x0-.14,w.x1+.09]:[w.x0-.09,w.x1+.14];
    for(const c of comps){
      if(c.lo[0]<inner[0]||c.hi[0]>inner[1]) continue;
      let ok=true;for(const k of [1,2]){if(c.lo[k]<w.c[k]-w.r*1.06||c.hi[k]>w.c[k]+w.r*1.06)ok=false}
      if(!ok)continue;
      c.g=/calip|calliper/.test(c.q.name)?'hub_'+w.n:'wheel_'+w.n;
    }
  }
  const steer=cfg.prop?[]:comps.filter(c=>(!cfg.eye||Math.abs((c.lo[0]+c.hi[0])/2-cfg.eye[0])<.22)&&/steer|volant|stwheel/.test(c.q.name)&&c.g==='body'&&c.hi[1]>.4);
  let sw=null;if(steer.length){const lo=[0,1,2].map(k=>Math.min(...steer.map(c=>c.lo[k]))),hi=[0,1,2].map(k=>Math.max(...steer.map(c=>c.hi[k])));if(hi[0]-lo[0]<.6&&hi[1]-lo[1]<.6){steer.forEach(c=>c.g='steer');sw=lo.map((v,k)=>(v+hi[k])/2)}}
  let axis=null;
  if(cfg.eye&&!sw){const [ex,ey,ez]=cfg.eye;
    const cand=comps.filter(c=>{if(c.g!=='body')return false;const d=c.hi.map((h,k)=>h-c.lo[k]),m=c.hi.map((h,k)=>(h+c.lo[k])/2);return Math.abs(m[0]-ex)<.11&&m[1]<ey-.08&&m[1]>ey-.55&&m[2]>ez+.2&&m[2]<ez+.9&&d[0]>.27&&d[0]<.46&&d[1]>.16&&d[1]<.46&&d[2]<.3});
    cand.sort((a,c)=>(c.hi[0]-c.lo[0])*(c.hi[1]-c.lo[1])-(a.hi[0]-a.lo[0])*(a.hi[1]-a.lo[1]));
    if(cand.length){const t=cand[0];for(const c of comps){if(c.g==='body'&&[0,1,2].every(k=>c.lo[k]>=t.lo[k]-.015&&c.hi[k]<=t.hi[k]+.015))c.g='steer'}sw=[0,1,2].map(k=>(t.lo[k]+t.hi[k])/2)}}
  if(sw){const sc_=comps.filter(c=>c.g==='steer');const lo=[0,1,2].map(k=>Math.min(...sc_.map(c=>c.lo[k]))),hi=[0,1,2].map(k=>Math.max(...sc_.map(c=>c.hi[k])));const t=Math.min(.6,Math.atan2(hi[2]-lo[2],hi[1]-lo[1])*.8);axis=[0,-Math.sin(t),Math.cos(t)].map(v=>+v.toFixed(3));}
  // rebuild document
  const scene=root.listScenes()[0];const old=root.listNodes(),oldMesh=root.listMeshes();
  const buffer=root.listBuffers()[0];
  const groups=new Map();
  for(const c of comps){const mk=c.g;if(!groups.has(mk))groups.set(mk,new Map());const g=groups.get(mk);if(!g.has(c.q))g.set(c.q,[]);const arr=g.get(c.q);for(const i of c.tri)arr.push(c.q.idx[i],c.q.idx[i+1],c.q.idx[i+2])}
  const pivots={};wheels.forEach(w=>{pivots['wheel_'+w.n]=w.c;pivots['hub_'+w.n]=w.c});if(sw)pivots.steer=sw;
  const made=[];
  const total=comps.reduce((a,c)=>a+c.tri.length,0),ratio=Math.min(1,(cfg.tris||70000)/total);
  for(const [gname,m] of groups){
    const byMat=new Map();for(const [q,ix] of m){const k=q.mat;if(!byMat.has(k))byMat.set(k,[]);byMat.get(k).push([q,ix])}
    const mesh=doc.createMesh(gname);const pv=pivots[gname]||[0,0,0];
    for(const [mat,parts] of byMat){
      const P=[],N=[],U=[],Co=[];let I=[];const useC=parts.some(([q])=>q.col);const useU=parts.some(([q])=>q.uv),useN=parts.every(([q])=>q.hasN);
      const hash=new Map();
      for(const [q,ix] of parts){for(const v of ix){
        let k=Math.round(q.pos[v*3]*4000)+','+Math.round(q.pos[v*3+1]*4000)+','+Math.round(q.pos[v*3+2]*4000);
        if(useN)k+=','+Math.round(q.nor[v*3]*8)+','+Math.round(q.nor[v*3+1]*8)+','+Math.round(q.nor[v*3+2]*8);
        if(useU&&mat&&mat.getBaseColorTexture()&&q.uv)k+=','+Math.round(q.uv[v*2]*512)+','+Math.round(q.uv[v*2+1]*512);
        if(useC&&q.col)k+=','+Math.round(q.col[v*3]*32)+','+Math.round(q.col[v*3+1]*32)+','+Math.round(q.col[v*3+2]*32);
        let n=hash.get(k);if(n===undefined){n=P.length/3;hash.set(k,n);for(let j=0;j<3;j++){P.push(q.pos[v*3+j]-pv[j]);N.push(q.nor[v*3+j]);if(useC)Co.push(q.col?q.col[v*3+j]:1)}if(useU)U.push(q.uv?q.uv[v*2]:0,q.uv?q.uv[v*2+1]:0)}I.push(n)}}
      if(ratio<1&&I.length>240){
        const Pf=new Float32Array(P),Nf=new Float32Array(N),tgt=Math.max(120,Math.floor(I.length*ratio/3)*3);
        const es=cfg.prop?Math.max(1,b.s[0]/12):1;
        for(const err of [.004,.012,.03,...(cfg.lod?[.08,.2]:[])].map(e=>e*es)){
          const [out]=MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(I),Pf,3,Nf,3,[.6,.6,.6],null,tgt,err,cfg.lod?['ErrorAbsolute','Prune']:['ErrorAbsolute']);
          I=Array.from(out);if(I.length<=tgt*1.3)break;
        }
      }
      if(!I.length)continue;
      const acc=(a,t,C)=>doc.createAccessor().setArray(new C(a)).setType(t).setBuffer(buffer);
      const prim=doc.createPrimitive().setAttribute('POSITION',acc(P,'VEC3',Float32Array)).setIndices(acc(I,'SCALAR',Uint32Array)).setMaterial(mat);
      if(useN)prim.setAttribute('NORMAL',acc(N,'VEC3',Float32Array));
      if(useC)prim.setAttribute('COLOR_0',acc(Co,'VEC3',Float32Array));
      if(useU)prim.setAttribute('TEXCOORD_0',acc(U,'VEC2',Float32Array));
      mesh.addPrimitive(prim);
    }
    made.push(doc.createNode(gname).setMesh(mesh).setTranslation(pv));
  }
  old.forEach(n=>n.dispose());oldMesh.forEach(n=>n.dispose());root.listSkins().forEach(s=>s.dispose());
  made.forEach(n=>scene.addChild(n));
  const tris=()=>root.listMeshes().reduce((a,m)=>a+m.listPrimitives().reduce((s,p)=>s+p.getIndices().getCount()/3,0),0);
  for(const mat of root.listMaterials()){
    const n=mat.getName().toLowerCase();
    mat.setExtension('KHR_materials_transmission',null);mat.setExtension('KHR_materials_volume',null);
    if(!cfg.prop&&/glass|window|vidro|windshield/.test(n)&&!/light|lamp|head|tail|chrome|frame/.test(n)){mat.setAlphaMode('BLEND').setBaseColorFactor([.05,.07,.09,.34]).setRoughnessFactor(.05).setMetallicFactor(.6).setBaseColorTexture(null)}
    else if(cfg.opaque&&mat.getAlphaMode()==='BLEND'){mat.setAlphaMode('OPAQUE')}
    if(cfg.lod){mat.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null)}
  }
  await doc.transform(prune(),dedup());
  const src=total/1;
  await doc.transform(textureCompress({encoder:sharp,targetFormat:'webp',resize:[cfg.tex||512,cfg.tex||512],quality:78}),prune(),dedup(),reorder({encoder:MeshoptEncoder}),quantize({quantizePosition:14,quantizeNormal:8}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:'filter'});
  for(const e of root.listExtensionsUsed()) if(/draco|specular.*gloss/i.test(e.extensionName)) e.dispose();
  const size=b.s;
  await io.write(`out/${cfg.id}.glb`,doc);
  return {id:cfg.id,srcTris:Math.round(src),tris:Math.round(tris()),bytes:fs.statSync(`out/${cfg.id}.glb`).size,dims:size.map(v=>+v.toFixed(2)),wheels:wheels.map(w=>({n:w.n,c:w.c.map(v=>+v.toFixed(3)),r:+w.r.toFixed(3)})),steer:sw&&sw.map(v=>+v.toFixed(3)),axis,mats:root.listMaterials().map(m=>m.getName())};
}
