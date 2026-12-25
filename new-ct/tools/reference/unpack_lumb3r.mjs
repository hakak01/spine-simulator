import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';import fs from 'fs';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
fs.mkdirSync('parts',{recursive:true});const idx=[];let k=0;
for(const f of ['lumbar','gaps']){const d=await io.read(`/home/claude/hakak01/Lumb3r-vr/assets/${f}.glb`);
 for(const n of d.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;const W=n.getWorldMatrix();
  for(const p of m.listPrimitives()){const a=p.getAttribute('POSITION'),ix=p.getIndices();const N=a.getCount(),v=new Float32Array(N*3),e=[];
   for(let i=0;i<N;i++){a.getElement(i,e);for(let r=0;r<3;r++)v[i*3+r]=W[r]*e[0]+W[4+r]*e[1]+W[8+r]*e[2]+W[12+r];}
   const I=new Uint32Array(ix?ix.getArray():[...Array(N).keys()]);fs.writeFileSync(`parts/${k}.v`,Buffer.from(v.buffer));fs.writeFileSync(`parts/${k}.i`,Buffer.from(I.buffer));idx.push({k,f,name:n.getName(),n:N});k++;}}}
fs.writeFileSync('parts/idx.json',JSON.stringify(idx));console.log(idx.length);
