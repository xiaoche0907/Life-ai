import * as T from '../../node_modules/three/build/three.module.js';
import { lampRGB } from './lighting-view.js';

const $=id=>document.getElementById(id);
const limit=v=>Math.max(-2,Math.min(2,v));
const azimuth=Math.PI/4,elevation=Math.PI/4;
const right=Math.cos(azimuth),front=Math.sin(azimuth),tilt=Math.sin(elevation);
const maxRadius=Math.hypot(2,2.34),spread=Math.atan(maxRadius/.55);
const dollHeight=1.32;
const heightScale=dollHeight*Math.cos(elevation);
const archWorld=dollHeight+.32,arcRange=Math.atan(4);
const lampRadius=r=>Math.atan(r/.55)/spread;
function polar(lamp){
  const z=lamp.z;
  return {angle:Math.atan2(lamp.x,z),radius:Math.hypot(lamp.x,z)};
}
function placeAround(lamp,angle,radius){
  lamp.x=radius*Math.sin(angle);
  lamp.z=radius*Math.cos(angle);
}
function dragHeight(start,dy,u,r){
  if(!dy)return start;
  const scale=r?lampRadius(r)/r:1/(.55*spread);
  return limit(start+dy/(u*Math.cos(elevation)*scale));
}

function orthographicCamera(){
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,30);
  const horizontal=8*Math.cos(elevation);
  camera.position.set(horizontal*front,8*tilt,horizontal*right);
  camera.lookAt(0,0,0);camera.updateMatrixWorld();
  return camera;
}

export function mapLayout(w,h,x=1,z=0,camera=orthographicCamera()){

  const above=Math.max(Math.hypot(tilt,archWorld*Math.cos(elevation)),tilt+1.15*heightScale);
  const below=tilt+.15*heightScale;
  const u=Math.max(1,Math.min((w-36)/2,(h-38)/(above+below)));
  const cx=w/2,cy=(h+u*(above-below))/2;
  camera.left=-cx/u;camera.right=cx/u;camera.top=cy/u;camera.bottom=(cy-h)/u;
  camera.updateProjectionMatrix();
  const project=(x,y,z)=>{
    const v=new T.Vector3(x,y,z).project(camera);
    return [(1+v.x)*w/2,(1-v.y)*h/2];
  };
  const r=Math.hypot(x,z),end=project(r>.0001?x/r:1,0,r>.0001?z/r:0);
  const top=project(0,archWorld,0);
  return {u,cx,cy,project,dx:end[0]-cx,dy:end[1]-cy,lift:cy-top[1]};
}



function onArch({cx,cy,dx,dy,lift},angle){
  const c=Math.cos(angle);
  return [cx+dx*c,cy+dy*c-lift*Math.sin(angle)];
}
function arcAngle(side,y){
  const a=Math.PI/4*(1+Math.atan(limit(y)*2)/arcRange);
  return side===1?a:Math.PI-a;
}
export function arcPoint(layout,side,y){
  return onArch(layout,arcAngle(side,y));
}
function archPath(layout,from,to){
  const steps=Math.max(1,Math.ceil(Math.abs(to-from)*32));
  let d='M'+onArch(layout,from);
  for(let i=1;i<=steps;i++)d+='L'+onArch(layout,from+(to-from)*i/steps);
  return d;
}
function nearestAngle(layout,x,y){

  const distance=a=>{
    const [px,py]=onArch(layout,a);
    return (px-x)**2+(py-y)**2;
  };
  const step=Math.PI/96;
  let best=0,d=Infinity;
  for(let i=0;i<=96;i++){
    const error=distance(i*step);
    if(error<d){d=error;best=i*step;}
  }
  let lo=Math.max(0,best-step),hi=Math.min(Math.PI,best+step);
  for(let i=0;i<34;i++){
    const third=(hi-lo)/3;
    if(distance(lo+third)<distance(hi-third))hi-=third;else lo+=third;
  }
  return (lo+hi)/2;
}
function levelAt(angle){
  return limit(.5*Math.tan((Math.min(angle,Math.PI-angle)*4/Math.PI-1)*arcRange));
}
export function arcHeight(layout,x,y){
  return levelAt(nearestAngle(layout,x,y));
}


export function floorPoint(x,z){
  const r=Math.hypot(x,z);
  const scale=r?lampRadius(r)/r:0;
  return [(right*x-front*z)*scale,(front*x+right*z)*tilt*scale];
}
export function lampPoint(dx,dy){
  const depth=dy/tilt,r=Math.hypot(dx,depth);
  const scale=r ? .55*Math.tan(Math.min(r,1)*spread)/r : 0;
  return [(right*dx+front*depth)*scale,(right*depth-front*dx)*scale];
}

export function lampButton(lamp,index,selected,existing){
  const b=existing||document.createElement('button');
  if(!existing){b.dataset.lamp=index;b.textContent=index+1;}
  b.title=lamp.name+' '+(index+1)+' · 拖动灯位';
  b.setAttribute('aria-label',b.title);
  b.setAttribute('aria-pressed',index===selected);
  const [r,g,blue]=lampRGB(lamp).map(v=>Math.round(v*255));
  b.style.setProperty('--lamp-color','rgb('+r+','+g+','+blue+')');
  b.style.color=.299*r+.587*g+.114*blue>145?'#10131a':'#fff';
  b.classList.toggle('lamp-off',!lamp.enabled);
  return b;
}

function separateLabels(pins,selected,w,h){
  const occupied=[];
  const order=[pins[selected],...pins.filter((_,i)=>i!==selected)];
  for(const pin of order){
    if(!pin)continue;
    const {b,x,y}=pin;
    const step=x>w/2?34:-34;
    const offsets=[[0,0],[step,0],[-step,0],[0,-34],[0,34],[step,-34],[-step,-34],[step,34],[-step,34]];
    const [dx,dy]=pin===pins[selected]?[0,0]:offsets.find(([a,v])=>
      x+a>=16&&x+a<=w-16&&y+v>=16&&y+v<=h-16&&
      occupied.every(([px,py])=>Math.hypot(x+a-px,y+v-py)>31))??[0,0];
    occupied.push([x+dx,y+dy]);
    b.style.left=x+dx+'px';b.style.top=y+dy+'px';
    if(!dx&&!dy)continue;
    const link=document.createElement('span');
    link.className='lampLeader';
    Object.assign(link.style,{left:x+'px',top:y+'px',width:Math.hypot(dx,dy)+'px',transform:'rotate('+Math.atan2(dy,dx)+'rad)'});
    b.before(link);
  }
}

export function createLampMap({scene,selection,select,update,blocked}){
  const host=$('mapScene'),floor=$('mapFloor'),holder=$('mapLights'),axis=$('lampHeight');
  const sides=new WeakMap();
  let arcDrag;
  const world=new T.Scene(),camera=orthographicCamera();
  const fill=new T.DirectionalLight(0xe8efff,1.25);
  fill.position.set(-2,3,3);
  world.add(fill,new T.HemisphereLight(0xe4f0ff,0x72778a,1.1));
  const lights=Array.from({length:8},()=>{
    const light=new T.PointLight(0xffffff,0,0,1.3);
    world.add(light);return light;
  });
  let renderer,model,drag,layout,disposed=false;
  function init(){
    renderer=new T.WebGLRenderer({canvas:$('mapDoll'),alpha:true,antialias:true});
    renderer.toneMapping=T.ACESFilmicToneMapping;
    const data=new XMLHttpRequest();
    data.open('GET',new URL('./lighting-mannequin.json',import.meta.url));
    data.responseType='json';
    data.onload=()=>{
      if(disposed)return;
      if(!data.response)return data.onerror();
      const geometry=new T.BufferGeometryLoader().parse(data.response);
      geometry.computeVertexNormals();
      model=new T.Mesh(geometry,new T.MeshStandardMaterial({color:0xe5e9ef,roughness:.68,side:T.DoubleSide}));
      model.scale.setScalar(dollHeight);world.add(model);update();
      $('lampMap').querySelector('strong').title='Ball Joint Doll Basemesh · ChamberSu / 手掌 zacko · CC BY 4.0 · 静态白模，来源及改动见 lighting-mannequin.json';
    };
    data.onerror=()=>{$('mapReading').textContent='白模加载失败';};
    data.send();
  }
  function draw(){
    if($('lampMap').hidden||!scene())return;
    const w=host.clientWidth,h=host.clientHeight;
    if(w<40||h<40)return;
    if(!renderer)init();
    const pixel=Math.min(2,window.devicePixelRatio||1);
    const view=scene(),sel=selection(),l=view.lamps[sel];
    layout=mapLayout(w,h,l?.x,l?l.z:0,camera);
    const {u,cx,cy}=layout;
    const W=Math.round(w*pixel),H=Math.round(h*pixel);
    if(floor.width!==W||floor.height!==H){
      floor.width=W;floor.height=H;renderer.setSize(W,H,false);
    }
    const g=floor.getContext('2d');
    g.setTransform(pixel,0,0,pixel,0,0);g.clearRect(0,0,w,h);
    const ellipse=r=>{g.beginPath();g.ellipse(cx,cy,r*u,r*u*tilt,0,0,Math.PI*2);};
    ellipse(1);g.fillStyle='#182332';g.fill();
    g.strokeStyle='#89a7c346';g.lineWidth=1;
    for(const r of [.33,.66,1]){ellipse(r);g.stroke();}
    for(let i=0;i<24;i++){
      const angle=azimuth+i*Math.PI/12,dx=Math.cos(angle)*u,dy=Math.sin(angle)*u*tilt;
      const inner=i%6===0?0:i%3===0?.88:.95;
      g.beginPath();g.moveTo(cx+inner*dx,cy+inner*dy);g.lineTo(cx+dx,cy+dy);g.stroke();
    }
    const shade=g.createRadialGradient(cx,cy,0,cx,cy,u*.29);
    shade.addColorStop(0,'#03050ae0');shade.addColorStop(1,'#03050a00');
    ellipse(.32);g.fillStyle=shade;g.fill();
    g.font='12px Microsoft YaHei';g.textAlign='center';g.textBaseline='middle';
    for(const [label,x,z] of [['后',0,-1],['前',0,1],['左',-1,0],['右',1,0]]){
      const dx=right*x-front*z,dy=front*x+right*z;
      g.fillStyle=label==='前'?'#ffffff':'#c1d0e3';
      g.fillText(label,cx+(u+17)*dx,cy+(u*tilt+17)*dy);
    }

    const buttons=holder.querySelectorAll('button'),feet=holder.querySelectorAll('.lampFoot');
    holder.querySelectorAll('.lampLeader').forEach(line=>line.remove());
    for(let i=view.lamps.length;i<buttons.length;i++){buttons[i].remove();feet[i].remove();}
    const pins=[];
    lights.forEach((light,i)=>{
      const l=view.lamps[i];
      light.visible=!!l?.enabled&&l.power>0;
      if(!l)return;
      const z=l.z,r=Math.hypot(l.x,z),s=r?lampRadius(r)/r:0;


      const level=dollHeight*.5+l.y*(r?s:1/(.55*spread));
      light.position.set(l.x*s,level,z*s);
      const [x,y]=layout.project(light.position.x,0,light.position.z);
      const [,head]=layout.project(light.position.x,Math.max(-.15*dollHeight,Math.min(1.15*dollHeight,level)),light.position.z);
      const b=lampButton(l,i,sel,buttons[i]);
      pins[i]={b,x,y:head};
      b.title=l.name+' '+(i+1)+' · 左右绕人物旋转，上下升降，斜拖同时调整，滚轮调远近';
      b.setAttribute('aria-label',b.title);
      const foot=feet[i]||document.createElement('span');
      foot.className='lampFoot';foot.setAttribute('aria-hidden','true');
      foot.style.left=x+'px';foot.style.top=y+'px';
      foot.style.setProperty('--stem',Math.abs(head-y)+'px');
      foot.classList.toggle('below',head>y);
      foot.classList.toggle('selected',sel===i);
      if(!buttons[i])holder.append(foot,b);
      light.color.fromArray(lampRGB(l));light.intensity=l.power/100*(.5+.25*l.softness/100);
      if(i===sel){
        const rgb=lampRGB(l).map(v=>Math.round(v*255)).join(',');
        const hue='rgba('+rgb+',';
        const spot=g.createRadialGradient(x,y,1,x,y,u*.55);
        spot.addColorStop(0,hue+'.34)');spot.addColorStop(1,hue+'0)');
        ellipse(1);g.fillStyle=spot;g.fill();
        g.beginPath();g.moveTo(cx,cy);g.lineTo(x,y);g.strokeStyle=hue+'.8)';g.setLineDash([4,4]);g.stroke();g.setLineDash([]);
      }
    });
    const y=limit(l?.y??0);
    const previous=sides.get(l);
    const side=previous&&previous.x===l.x&&previous.z===l.z?previous.side:1;
    const path=archPath(layout,0,Math.PI);
    $('heightGuide').setAttribute('d','M'+cx+' '+cy+'V'+(cy-layout.lift));
    $('heightArc').setAttribute('d',path);$('heightHit').setAttribute('d',path);
    separateLabels(pins,sel,w,h);
    $('heightActive').setAttribute('d',l?archPath(layout,side===1?0:Math.PI,arcAngle(side,y)):'');
    axis.setAttribute('aria-valuenow',y.toFixed(2));
    axis.setAttribute('aria-disabled',String(!l||blocked()));
    axis.tabIndex=l&&!blocked()?0:-1;
    $('mapReading').textContent=l?l.name+' '+(sel+1)+'  ·  高度 '+(l.y>0?'+':'')+l.y.toFixed(2)+'  ·  距离 '+polar(l).radius.toFixed(2):'请先添加灯光';
    renderer.render(world,camera);
  }
  function move(e){
    if(!drag||e.pointerId!==drag.id||blocked()||!layout)return;
    const {u,cx,cy}=layout,v=scene(),l=v?.lamps[drag.index];
    if(!l||l!==drag.lamp)return;
    if(drag.floor){
      const rect=host.getBoundingClientRect();
      const [x,z]=lampPoint((e.clientX-rect.left-cx)/u,(e.clientY-rect.top-cy)/u);
      l.x=x;l.z=z;
    }else{
      const dx=e.clientX-drag.mouseX,dy=drag.mouseY-e.clientY;

      const turn=Math.abs(dx)>2?dx*Math.PI/(2*u):0;
      l.y=dragHeight(drag.startY,Math.abs(dy)>2?dy:0,u,drag.radius);
      if(turn===0){
        l.x=drag.startX;l.z=drag.startZ;
      }else{
        placeAround(l,drag.angle+turn,drag.radius||.04);
      }
    }
    update();
  }
  host.onpointerdown=e=>{
    if(blocked()||!layout||e.button!==0)return;
    const hit=e.target.closest('[data-lamp]'),index=hit?+hit.dataset.lamp:selection();
    const v=scene(),l=v?.lamps[index];if(!l)return;
    drag={id:e.pointerId,index,lamp:l,floor:!hit,startX:l.x,startY:l.y,startZ:l.z,
      mouseX:e.clientX,mouseY:e.clientY,...polar(l)};
    host.setPointerCapture(e.pointerId);e.preventDefault();select(index);
    if(!hit)move(e);
  };
  host.onpointermove=move;
  host.onpointerup=host.onpointercancel=host.onlostpointercapture=()=>{drag=null;};
  function setHeight(y){
    const l=scene()?.lamps[selection()];
    if(!l||blocked())return;
    l.y=limit(Math.round(y*100)/100);update();
  }
  function readArc(e){
    if(!arcDrag||arcDrag.id!==e.pointerId||blocked()||arcDrag.lamp!==scene()?.lamps[selection()])return;
    const r=host.getBoundingClientRect();
    const x=e.clientX-r.left,y=e.clientY-r.top;
    if(arcDrag.edgeOn){
      setHeight(arcDrag.startY+(arcDrag.mouseY-e.clientY)/layout.lift);
      return;
    }
    const angle=nearestAngle(layout,x,y);
    sides.set(arcDrag.lamp,{x:arcDrag.lamp.x,z:arcDrag.lamp.z,side:angle<Math.PI/2?1:-1});
    setHeight(levelAt(angle));
  }
  axis.onpointerdown=e=>{
    e.stopPropagation();
    const lamp=scene()?.lamps[selection()];
    if(!lamp||!layout||blocked()||e.button!==0)return;
    arcDrag={lamp,id:e.pointerId};
    e.preventDefault();axis.focus({preventScroll:true});axis.setPointerCapture(e.pointerId);

    arcDrag.edgeOn=Math.abs(layout.dx)<8;
    arcDrag.startY=lamp.y;arcDrag.mouseY=e.clientY;
    if(!arcDrag.edgeOn)readArc(e);
  };
  axis.onpointermove=readArc;
  axis.onpointerup=axis.onpointercancel=axis.onlostpointercapture=()=>{arcDrag=null;};
  axis.onkeydown=e=>{
    const l=scene()?.lamps[selection()];if(!l||blocked())return;
    const step=e.shiftKey ? .1 : .01;
    const next={ArrowUp:l.y+step,ArrowDown:l.y-step,Home:-2,End:2,PageUp:l.y+.25,PageDown:l.y-.25}[e.key];
    if(next!==undefined){e.preventDefault();setHeight(next);}
  };
  function wheel(e){
    if(blocked()||!e.deltaY)return;
    const hit=e.target.closest('[data-lamp]'),index=drag?.index??(hit?+hit.dataset.lamp:selection());
    const v=scene(),l=v?.lamps[index];if(!l)return;
    e.preventDefault();
    const ticks=e.deltaMode?Math.sign(e.deltaY):Math.max(-3,Math.min(3,e.deltaY/100));
    const {angle,radius}=polar(l);
    const next=Math.min(maxRadius,Math.max(Math.min(radius,.025),(radius+.35)*Math.exp(ticks*.10)-.35));
    if(next!==radius)placeAround(l,angle,next);
    if(drag?.lamp===l&&!drag.floor){
      drag.radius=next;
      drag.startX=next*Math.sin(drag.angle);drag.startZ=next*Math.cos(drag.angle);
    }
    if(index===selection())update();else select(index);
  }
  host.onwheel=wheel;
  const resize=new ResizeObserver(update);resize.observe(host);
  return {draw,wheel,dispose(){disposed=true;resize.disconnect();model?.geometry.dispose();model?.material.dispose();renderer?.dispose();}};
}
