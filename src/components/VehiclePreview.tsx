import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildBmwM5 } from '../sim/vehicleModel';
import { VEHICLE_STYLE, type VehicleProfile } from '../data/vehicleProfiles';
import type { TransmissionMode } from '../sim/types';

interface Props {
  profile: VehicleProfile;
  colorHex: string;
  transmission: TransmissionMode;
}

type Face = { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; color: THREE.Color; alpha: number; twoSided: boolean; normal: THREE.Vector3; center: THREE.Vector3 };

// Software fallback for devices with Canvas2D but no WebGL. It projects the
// same 3D mesh, not a static image or an unrelated car drawing.
function extractFaces(root: THREE.Object3D): Face[] {
  const faces: Face[] = [];
  root.updateMatrixWorld(true);
  root.traverseVisible(obj => {
    if (!(obj instanceof THREE.Mesh) || Array.isArray(obj.material)) return;
    const mat = obj.material as THREE.MeshStandardMaterial;
    const pos = obj.geometry.getAttribute('position');
    if (!pos) return;
    const index = obj.geometry.index;
    const length = index ? index.count : pos.count;
    for (let i=0; i+2<length; i+=3) {
      const v = (j: number) => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(j) : j).applyMatrix4(obj.matrixWorld);
      const a=v(i), b=v(i+1), c=v(i+2);
      const normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      faces.push({a,b,c,normal,center:a.clone().add(b).add(c).multiplyScalar(1/3),color:mat.color?.clone() ?? new THREE.Color(0xd1d5db),alpha:mat.transparent?Math.min(.65,mat.opacity):1,twoSided:mat.side===THREE.DoubleSide});
    }
  });
  return faces;
}

function drawSoftware(ctx: CanvasRenderingContext2D, camera: THREE.PerspectiveCamera, faces: Face[], cabin: boolean) {
  const {width:w,height:h}=ctx.canvas;
  const bg=ctx.createLinearGradient(0,0,0,h);
  bg.addColorStop(0,'#0b1725');bg.addColorStop(1,'#24374a');
  ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
  if (!cabin) {
    ctx.fillStyle='#050b13aa';ctx.beginPath();ctx.ellipse(w/2,h*.73,w*.33,h*.095,0,0,Math.PI*2);ctx.fill();
  }
  const light=new THREE.Vector3(-.3,.9,-.4).normalize();
  const tmp=new THREE.Vector3(), view=new THREE.Vector3();
  const projected: {points:number[]; depth:number;color:string;alpha:number}[]=[];
  for (const f of faces) {
    view.copy(camera.position).sub(f.center);
    if (!f.twoSided && f.normal.dot(view)<=0) continue;
    const p:number[]=[];
    let valid=true;let z=0;
    for(const v of [f.a,f.b,f.c]){
      tmp.copy(v).project(camera);
      if (tmp.z < -1 || tmp.z > 1 || !Number.isFinite(tmp.x) || !Number.isFinite(tmp.y)){valid=false;break;}
      p.push((tmp.x*.5+.5)*w,(-tmp.y*.5+.5)*h);z+=tmp.z;
    }
    if(!valid)continue;
    const shade=.52+.48*Math.max(0,f.normal.dot(light));
    const col=f.color.clone().multiplyScalar(shade);
    projected.push({points:p,depth:z/3,color:'#'+col.getHexString(),alpha:f.alpha});
  }
  projected.sort((a,b)=>b.depth-a.depth);
  for (const face of projected) {
    const [x1,y1,x2,y2,x3,y3]=face.points;
    ctx.globalAlpha=face.alpha;
    ctx.fillStyle=face.color;ctx.strokeStyle=face.color;
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.lineTo(x3,y3);ctx.closePath();ctx.fill();
    if(face.alpha===1){ctx.lineWidth=.45;ctx.stroke();}
  }
  ctx.globalAlpha=1;
}

export function VehiclePreview({ profile,colorHex,transmission }: Props) {
  const mount=useRef<HTMLDivElement>(null);
  const render=useRef<((angle:number,cabin:boolean)=>void)|null>(null);
  const [open,setOpen]=useState(false);
  const [angle,setAngle]=useState(35);
  const [cabin,setCabin]=useState(false);
  const [backend,setBackend]=useState<'gpu'|'software'|'unavailable'|null>(null);
  const latest=useRef({angle,cabin});
  latest.current={angle,cabin};
  useEffect(() => {
    if (!open || !mount.current) return;
    const holder=mount.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x142337);
    const rig=buildBmwM5(colorHex,false,profile,transmission);
    scene.add(rig.group);
    const camera=new THREE.PerspectiveCamera(39, 1.7, 0.05, 80);
    const hemi=new THREE.HemisphereLight(0xe7f1ff,0x68768a,2.4);scene.add(hemi);
    const key=new THREE.DirectionalLight(0xfff2de,3);key.position.set(-4,7,-5);scene.add(key);
    const fill=new THREE.DirectionalLight(0xc0ddff,1.7);fill.position.set(5,3,4);scene.add(fill);
    let renderer:THREE.WebGLRenderer|null=null;
    let pmrem:THREE.PMREMGenerator|null=null;
    let env:THREE.WebGLRenderTarget|null=null;
    let floor:THREE.Mesh|null=null;
    let ctx:CanvasRenderingContext2D|null=null;
    let faces:Face[]=[];
    let canvas:HTMLCanvasElement;
    try {
      renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
      renderer.toneMapping=THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure=1.1;
      pmrem=new THREE.PMREMGenerator(renderer);
      const room=new RoomEnvironment();
      env=pmrem.fromScene(room,0.05);room.dispose();
      scene.environment=env.texture;
      floor=new THREE.Mesh(new THREE.CircleGeometry(5.5,48),new THREE.MeshStandardMaterial({color:0x22364d,roughness:.83,metalness:.1}));
      floor.rotation.x=-Math.PI/2;floor.position.y=-.025;scene.add(floor);
      canvas=renderer.domElement;
      setBackend('gpu');
    } catch {
      env?.dispose();env=null;pmrem?.dispose();pmrem=null;
      renderer?.dispose();renderer=null;
      canvas=document.createElement('canvas');
      ctx=canvas.getContext('2d');
      if(ctx) faces=extractFaces(rig.group);
      setBackend(ctx?'software':'unavailable');
    }
    canvas.style.width='100%';canvas.style.height='100%';canvas.style.display='block';
    canvas.setAttribute('aria-label',profile.name+' 360 dərəcə önizləmə');
    holder.appendChild(canvas);
    const draw=(a:number,inside:boolean) => {
      const width=Math.max(240,holder.clientWidth),height=Math.max(140,holder.clientHeight);
      camera.aspect=width/height;
      camera.fov=inside?65:39;
      if(inside) {
        const [sx,sy,sz]=profile.scale;
        camera.position.set(-.34*sx,1.19*sy,.05*sz);
        camera.lookAt(-.15*sx,.94*sy,-1.36*sz);
      } else {
        const rad=a/180*Math.PI;
        camera.position.set(Math.sin(rad)*7.6,2.8,Math.cos(rad)*-7.6);
        camera.lookAt(0,.75,0);
      }
      camera.updateProjectionMatrix();camera.updateMatrixWorld();
      if(renderer) {renderer.setSize(width,height,false);renderer.render(scene,camera);}
      else if(ctx){canvas.width=Math.min(800,width);canvas.height=Math.round(canvas.width*height/width);drawSoftware(ctx,camera,faces,inside);}
    };
    render.current=draw;
    draw(latest.current.angle,latest.current.cabin);
    const resize=new ResizeObserver(()=>draw(latest.current.angle,latest.current.cabin));
    resize.observe(holder);
    return ()=>{
      resize.disconnect();render.current=null;
      const geometries=new Set<THREE.BufferGeometry>(), materials=new Set<THREE.Material>(), textures=new Set<THREE.Texture>();
      scene.traverse(o=>{if(o instanceof THREE.Mesh){geometries.add(o.geometry);for(const mat of Array.isArray(o.material)?o.material:[o.material]){materials.add(mat);const map=(mat as THREE.MeshStandardMaterial).map;if(map)textures.add(map);}}});
      geometries.forEach(x=>x.dispose());materials.forEach(x=>x.dispose());textures.forEach(x=>x.dispose());
      env?.dispose();pmrem?.dispose();renderer?.dispose();renderer?.forceContextLoss();canvas.remove();
    };
  },[open,profile,colorHex,transmission]);
  useEffect(()=>{render.current?.(angle,cabin);},[angle,cabin]);

  return <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
    <button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-sky-300 hover:bg-slate-900">
      <span>360° önizləmə · Salon</span><span>{open?'−':'+'}</span>
    </button>
    {open && <div className="px-3 pb-3">
      <div className="flex gap-2 mb-2">
        <button type="button" aria-pressed={!cabin} onClick={()=>setCabin(false)} className={'flex-1 rounded-lg px-3 py-2 text-xs font-semibold '+(!cabin?'bg-sky-900 text-sky-100':'bg-slate-800 text-slate-300')}>Kuzov · 360°</button>
        <button type="button" aria-pressed={cabin} onClick={()=>setCabin(true)} className={'flex-1 rounded-lg px-3 py-2 text-xs font-semibold '+(cabin?'bg-sky-900 text-sky-100':'bg-slate-800 text-slate-300')}>Salon</button>
      </div>
      <div ref={mount} className="aspect-video w-full rounded-lg bg-slate-900 overflow-hidden" />
      {backend==='software'&&<p className="mt-1 text-[10px] text-slate-500">Sadələşdirilmiş qrafik rejimi</p>}
      {backend==='unavailable'&&<p role="status" className="text-xs text-amber-300">Önizləmə üçün qrafik dəstəyi yoxdur.</p>}
      {!cabin?<div className="mt-3 flex items-center gap-2">
        <button type="button" aria-label="Sola fırlat" onClick={()=>setAngle(v=>(v+315)%360)} className="rounded-lg border border-slate-700 px-3 py-2 text-sky-300">↶</button>
        <input type="range" min={0} max={360} step={5} value={angle} onChange={e=>setAngle(Number(e.target.value))} aria-label="Maşının baxış bucağı" className="min-w-0 flex-1 accent-sky-400"/>
        <span className="w-9 text-right text-xs text-slate-400">{angle}°</span>
        <button type="button" aria-label="Sağa fırlat" onClick={()=>setAngle(v=>(v+45)%360)} className="rounded-lg border border-slate-700 px-3 py-2 text-sky-300">↷</button>
      </div>:<p className="mt-2 text-xs text-slate-400">{VEHICLE_STYLE[profile.id].cabin} · {transmission==='manual'?'Mexaniki':'Avtomatik'}</p>}
    </div>}
  </div>;
}
