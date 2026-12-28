const E=(id,src,h,tris=3000,tex=256,o={})=>({id,src,h,tris,tex,prop:true,...o});
const PH=(id,slug,h,tris,tex=256)=>E(id,slug,h,tris,tex,{file:`ph/${slug}/${slug}.gltf`});
export default [
 E('bld1','dcf171dc',24,4000,512),E('bld2','1f341f82',36,4000,512),E('bld3','4d2c3f34',55,4000,512),E('bld4','2dd3bdd5',22,4000,512),E('bld5','be7583ca',24,4000,512),E('bld6','3461ee8c',20,4000,512),E('tower','f8c0a550',80,5000,512),
 E('house1','e2bfb782',7,6000,512),E('house2','429e0904',11,9000,512),E('house3','9b3c5076',8,14000,512),E('oldgarage','d665126c',5,3000,512),E('warehouse','08a4f422',10,4000,512),
 E('billboard','17a1bdb2',9,1500,256),E('lamp','6881aa1e',7,1200,128),E('sign','e205fc3f',2.6,800,256),E('tlight','bad8aa49',1.1,1500,128),E('guard','a3998ee8',.8,800,256),E('cone','8cdac192',.75,600,128),E('closed','a991c728',1.3,1500,256),E('crowd','509578ba',1.1,1200,128),
 E('pine','e52769d6',9,2500,256),E('oak','3dc59560',8,4000,256),E('palm','557ea8d4',11,2000,256),
 E('rowboat','9922d567',1,3000,256),E('pier','3c218429',3,4000,256),E('lighthouse','3eac6153',20,4000,256),E('bridge','545a57d9',9,3000,256),E('mountain','dd826f1f',90,6000,512),
 E('stand','4968b922',7,6000,256),E('tyres','ad237e62',1.2,4000,128,{crop:[8,20]}),E('flag','793606a5',4,1000,128),
 PH('rock','rock_07',1.6,1500),PH('cliff','rock_face_01',7,3000,512),PH('shrub','shrub_sorrel_01',.6,1500),PH('fern','fern_02',.8,2000),PH('jersey','concrete_road_barrier_02',1,800),PH('hydrant','fire_hydrant',.8,800,128),PH('barrel','barrel_03',1,700,128),E('rim','861df4c3',.7,5000,256)
];
