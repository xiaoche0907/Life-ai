import {buildPortraitSurface,portraitSurfaceShader} from './lighting-surface.js';
import {lightEffects,projectionShader,shapeDefaults,canopy} from './lighting-effects.js';
import * as T from '../../node_modules/three/build/three.module.js';

export function canvas2d(w,h) {
  const c=document.createElement('canvas'); c.width=w; c.height=h; return c;
}
function surface(source,width,height) {
  const c=canvas2d(width,height);
  c.getContext('2d').drawImage(source,0,0,width,height);
  return c;
}
async function encodeGuide(canvas,provider) {
  const encode=(type,quality)=>new Promise(resolve=>canvas.toBlob(resolve,type,quality));
  let blob=await encode('image/png');
  if(!blob)throw new Error('打光辅助图编码失败');
  const target=4*1024*1024;
  if(provider==='aji'&&blob.size>=target){

    const lossless=await encode('image/webp',1);
    if(lossless?.type==='image/webp'&&lossless.size<blob.size)blob=lossless;
    for(const quality of [.96,.92,.88]){
      if(blob.size<target)break;
      const jpg=await encode('image/jpeg',quality);
      if(jpg?.type==='image/jpeg'&&jpg.size<blob.size)blob=jpg;
    }
    if(blob.size>=target){
      const webp=await encode('image/webp',.9);
      if(webp?.type==='image/webp'&&webp.size<blob.size)blob=webp;
    }
  }
  if(blob.size>24*1024*1024)throw new Error('打光参考图过大，请缩小 PS 选区或调低辅助图分辨率');
  const input=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return {input,inputMime:blob.type};
}
export async function guideInput(source,ratios,edgeTier,provider) {
  const aspect=source.width/source.height;
  const ratio=ratios.reduce((best,r)=>{
    const distance=value=>{const [a,b]=value.split(':').map(Number);return Math.abs(Math.log(a/b/aspect));};
    return distance(r)<distance(best)?r:best;
  });
  const [a,b]=ratio.split(':').map(Number);
  const k=Math.ceil(Math.max(source.width/a,source.height/b));
  const scale=Math.min(1,edgeTier/Math.sqrt(k*k*a*b),16384/(k*Math.max(a,b)));
  const width=Math.max(1,Math.round(k*a*scale)),height=Math.max(1,Math.round(k*b*scale));
  const w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale));
  const x=Math.floor((width-w)/2),y=Math.floor((height-h)/2);
  const c=canvas2d(width,height),ctx=c.getContext('2d');
  ctx.fillStyle='#333';ctx.fillRect(0,0,width,height);ctx.drawImage(source,x,y,w,h);
  const encoded=await encodeGuide(c,provider);

  const sample=encoded.inputMime==='image/webp'?surface(c,64,64).toDataURL('image/png').split(',')[1]:undefined;
  return {...encoded,sample,ratio,width,height,rect:[x/width,y/height,w/width,h/height]};
}
export async function loadGuideMaps(blobs,rect){
  const [x,y,w,h]=rect,maps=[];
  for(const blob of blobs){
    const image=await createImageBitmap(blob);
    try {
      const c=canvas2d(Math.max(1,Math.round(w*image.width)),Math.max(1,Math.round(h*image.height)));
      c.getContext('2d').drawImage(image,x*image.width,y*image.height,w*image.width,h*image.height,0,0,c.width,c.height);
      maps.push(c);
    } finally {image.close();}
  }
  return maps;
}
export function unpackAtlas(image,rect) {
  const side=image.width/2, tall=image.height/2;
  return Array.from({length:4},(_,i)=>{
    const [x,y,w,h]=rect,c=canvas2d(Math.max(1,Math.round(w*side)),Math.max(1,Math.round(h*tall)));
    c.getContext('2d').drawImage(image,(i%2+x)*side,(Math.floor(i/2)+y)*tall,w*side,h*tall,0,0,c.width,c.height);
    return c;
  });
}
function broadDepthMap(map){
  const longest=40,scale=longest/Math.max(map.width,map.height);
  const w=Math.max(2,Math.round(map.width*scale)),h=Math.max(2,Math.round(map.height*scale));
  const low=canvas2d(w,h),sample=low.getContext('2d');
  sample.imageSmoothingQuality='high';sample.drawImage(map,0,0,w,h);
  const smooth=canvas2d(w,h),ctx=smooth.getContext('2d');
  const pixels=sample.getImageData(0,0,w,h),out=ctx.createImageData(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    for(const channel of [0,1]){
      let sum=0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const sx=Math.min(w-1,Math.max(0,x+dx)),sy=Math.min(h-1,Math.max(0,y+dy));
        sum+=pixels.data[(sy*w+sx)*4+channel]*(dx===0?2:1)*(dy===0?2:1);
      }
      out.data[i+channel]=sum/16;
    }
    out.data[i+3]=255;
  }
  ctx.putImageData(out,0,0);return smooth;
}


function alignMatte(source,mask){
  const k=Math.min(1,Math.sqrt(20e6/(source.width*source.height)),2*mask.width/source.width,2*mask.height/source.height);
  const w=Math.max(1,Math.round(source.width*k)),h=Math.max(1,Math.round(source.height*k));
  const radius=Math.max(2,Math.min(6,Math.round(Math.min(w,h)*.0014)));
  if(Math.min(w,h)<radius*3)return mask;
  const out=canvas2d(w,h),ctx=out.getContext('2d');
  const rows=256,band=canvas2d(w,rows+radius*2),g=band.getContext('2d',{willReadFrequently:true});
  const dx=radius*4,dy=dx*w;
  for(let top=0;top<h;top+=rows){
    const start=Math.max(0,top-radius),end=Math.min(h,top+rows+radius);
    const pixels=image=>{
      g.clearRect(0,0,w,end-start);g.drawImage(image,0,-start,w,h);
      return g.getImageData(0,0,w,end-start).data;
    };
    const m=pixels(mask),c=pixels(source);
    const n=Math.min(rows,h-top),result=ctx.createImageData(w,n),dst=result.data;
    for(let y=0;y<n;y++)for(let x=0;x<w;x++){
      const j=(y*w+x)*4,i=j+(top-start)*w*4;
      let a=m[i];
      if(x>=radius&&x<w-radius&&y+top>=radius&&y+top<h-radius){
        const sx=m[i+dx]-m[i-dx],sy=m[i+dy]-m[i-dy];
        const d=Math.abs(sx)>Math.abs(sy)?dx:dy;
        const lo=i-d,hi=i+d;
        if(Math.abs(m[hi]-m[lo])>=225){
          const r=c[hi]-c[lo],g=c[hi+1]-c[lo+1],b=c[hi+2]-c[lo+2];
          const contrast=r*r+g*g+b*b;
          if(contrast>900){
            const u=c[i]-c[lo],v=c[i+1]-c[lo+1],s=c[i+2]-c[lo+2];
            const t=Math.max(0,Math.min(1,(u*r+v*g+s*b)/contrast));
            const error=(u-t*r)**2+(v-t*g)**2+(s-t*b)**2;
            const weight=Math.min(1,(contrast-900)/3200)*Math.max(0,1-error/(300+.06*contrast));
            a+=(m[lo]+t*(m[hi]-m[lo])-a)*weight;
          }
        }else if(a<=4&&m[lo]<=4&&m[hi]<=4)a=0;
      }
      dst[j]=dst[j+1]=dst[j+2]=a;dst[j+3]=255;
    }
    ctx.putImageData(result,0,top);
  }
  return out;
}
function subjectGuides(depth,mask){
  const scale=Math.min(1,1024/Math.max(mask.width,mask.height));
  const w=Math.max(1,Math.round(mask.width*scale)),h=Math.max(1,Math.round(mask.height*scale));
  const small=surface(mask,w,h),blur=canvas2d(w,h),g=blur.getContext('2d',{willReadFrequently:true});
  const coverage=small.getContext('2d').getImageData(0,0,w,h);
  const packed=g.createImageData(w,h),weighted=surface(depth,w,h),ctx=weighted.getContext('2d');
  const pixels=ctx.getImageData(0,0,w,h);


  for(let i=0;i<pixels.data.length;i+=4){
    const m=coverage.data[i];
    pixels.data[i]*=m/255;pixels.data[i+1]=m;
    packed.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const filter=(src,radius)=>{
    g.clearRect(0,0,w,h);
    g.filter='blur('+Math.max(.8,Math.min(w,h)*radius)+'px)';
    g.drawImage(src,0,0);
  };

  for(const [channel,radius] of [.0035,.014,.042].entries()){
    filter(small,radius);
    const data=g.getImageData(0,0,w,h).data;
    for(let i=0;i<data.length;i+=4)packed.data[i+channel]=data[i];
  }
  small.getContext('2d').putImageData(packed,0,0);
  filter(weighted,.0035);
  return {silhouette:small,depth:blur};
}
const depthProjection=`
uniform float baseDistance,sceneDepth;
uniform sampler2D broadDepth,broadBackground;
float worldDepth(float inverseDepth,float broad){
  float offset=inverseDepth-.5;
  float original=offset*.68;
  float structural=mix(broad,inverseDepth,.18)-.5;
  float perspective=baseDistance*(1.-1./(1.+.95*structural));
  return mix(original,perspective,sceneDepth);
}`;
const vertex=`
${depthProjection}
varying vec2 imageUV;
uniform float fish,layerDepth,onlyLight,turnPlane;
void main(){
  imageUV=uv;
  vec3 local=position;
  if(turnPlane<.5&&onlyLight<.5){
    local.z=worldDepth(layerDepth,layerDepth);
    local.xy*=(baseDistance-local.z)/baseDistance;
  }
  vec4 pos=modelMatrix*vec4(local,1.);
  vec4 eye=viewMatrix*pos;
  if(fish>0. && eye.z<0.) {
    float r=length(eye.xy)/(-eye.z);
    eye.xy*=mix(1.,r<.000001?1.:atan(r)/r,fish);
  }
  gl_Position=projectionMatrix*eye;
}`;
const fragment=`
${depthProjection}
varying vec2 imageUV;
vec2 coord;
uniform sampler2D photo,normals,depthMap,matte,plate,backgroundDepth,softMatte,subjectField;
uniform bool nativePixels,registered;
uniform sampler2D offsets;
uniform vec2 subjectCenter;
vec2 registeredUV(vec2 uv){
  if(!registered)return uv;
  vec4 q=texture2D(offsets,vec2(uv.x,1.-uv.y))*255.;
  return uv+((q.xz*256.+q.yw)-32768.)/65536.;
}
uniform float layerDepth;
uniform float hasBackgroundDepth; uniform vec3 subjectOffset;
uniform vec2 mapStep; uniform float part,portrait,onlyLight,aspect,ambient,subjectDepth;
uniform int count; uniform vec3 lampPos[8],lampColor[8]; uniform float energy[8],soft[8];
${projectionShader}
float maskAt(vec2 uv){return texture2D(matte,uv).r;}
float depthAt(vec2 uv){return worldDepth(texture2D(depthMap,uv).r,texture2D(broadDepth,uv).r);}
vec3 toLinear(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(vec3(.04045),c));}
vec3 toDisplay(vec3 c){return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));}
uniform float foregroundPlane;
float visibility(vec3 pos,vec3 target,float softness){
  vec3 ray=target-pos;float v=1.;


  if(part<.5&&ray.z>.0001){
    float z=worldDepth(foregroundPlane,foregroundPlane);
    float t=(z+subjectOffset.z-pos.z)/ray.z;
    if(t>0.&&t<1.){
      vec2 uv=.5+(pos.xy+t*ray.xy-subjectOffset.xy)*baseDistance/(max(.12,baseDistance-z)*vec2(aspect,1.));
      if(min(uv.x,uv.y)>=0.&&max(uv.x,uv.y)<=1.){
        float span=t*softness*softness*.26*float(textureSize(subjectField,0).y);
        float cover=textureLod(subjectField,uv,log2(max(1.,span))).g;
        v-=.76*cover*smoothstep(0.,.02,min(t,1.-t)*ray.z);
      }
    }
  }
  for(int j=1;j<=7;j++){
    float t=float(j)/8.;
    vec3 q=pos+ray*t*t;
    vec2 uv=.5+q.xy*baseDistance/(max(.12,baseDistance-q.z)*vec2(aspect,1.));
    if(min(uv.x,uv.y)<0.||max(uv.x,uv.y)>1.)continue;
    float blocker;
    if(hasBackgroundDepth>.5)blocker=worldDepth(texture2D(backgroundDepth,uv).g,texture2D(broadBackground,uv).g);
    else{
      if(maskAt(uv)>.05)continue;
      blocker=depthAt(uv);
    }
    v=min(v,1.-.76*smoothstep(.026,.044+softness*.035,blocker-q.z));
  }
  return v;
}


float portraitZ(vec2 sampleZW){
  return (clamp(sampleZW.x/max(.001,sampleZW.y),0.,1.)-.5)*.68;
}
float portraitShadow(vec3 p,vec3 ray,float radius){
  float travel=length(ray.xy);
  if(travel<.002)return 1.;
  vec2 metric=1./vec2(aspect,1.);
  vec2 tangent=vec2(-ray.y,ray.x)/travel*metric;
  float texels=float(textureSize(broadDepth,0).y);
  vec3 blocked=vec3(0.);


  for(int j=1;j<=10;j++){
    float s=float(j)*.097;
    float t=s*s*min(1.,.36/travel);
    vec3 q=p+ray*t;
    vec2 uv=.5+q.xy*metric;
    float penumbra=radius*t;
    float lod=max(0.,log2(max(1.,texels*penumbra*.6)));
    for(int k=0;k<3;k++){
      vec2 sampleUV=uv+tangent*(float(k)-1.)*penumbra*.66;
      if(min(sampleUV.x,sampleUV.y)<0.||max(sampleUV.x,sampleUV.y)>1.)continue;
      vec2 z=textureLod(broadDepth,sampleUV,lod).rg;
      float occlusion=smoothstep(.012,.025+1.4*penumbra,portraitZ(z)-q.z);
      blocked[k]=max(blocked[k],occlusion*smoothstep(.08,.9,z.y)*(1.-.48*s));
    }
  }
  return 1.-.84*dot(blocked,vec3(.28,.44,.28));
}
vec3 surfaceNormal(vec2 coord,vec2 stepUV){
  vec3 raw=texture2D(normals,coord).rgb*2.-1.;
  vec3 n=raw*2.;
  for(int k=0;k<4;k++){
    vec2 offset=k==0?vec2(1.,0.):k==1?vec2(-1.,0.):k==2?vec2(0.,1.):vec2(0.,-1.);
    vec3 sampleN=texture2D(normals,coord+offset*stepUV).rgb*2.-1.;
    vec3 diff=sampleN-raw;
    n+=sampleN*(1.-smoothstep(.02,.42,dot(diff,diff)));
  }
  return normalize(vec3(n.xy,max(n.z,.08)));
}
void outlineAt(vec2 gx,vec2 gy,out vec2 outward,out vec3 edge){
  vec3 dx=texture2D(softMatte,coord-gx).rgb-texture2D(softMatte,coord+gx).rgb;
  vec3 dy=texture2D(softMatte,coord-gy).rgb-texture2D(softMatte,coord+gy).rgb;
  vec3 weights=vec3(.25,.95,1.25);
  vec2 grad=vec2(dot(dx,weights),dot(dy,weights));
  outward=grad/max(.04,length(grad));
  vec3 cover=texture2D(softMatte,coord).rgb;
  edge=clamp(2.*(1.-cover),0.,1.);
  edge.b*=smoothstep(.11,.36,edge.b);
}
vec3 rimLight(int i,vec3 l,vec3 n,vec3 center,float localZ,float angular,vec3 source,vec2 outward,vec3 edge){
  if(l.z>=.24)return vec3(0.);
  vec2 metric=1./vec2(aspect,1.);
  float span=min(aspect,1.),softness=soft[i],grazing=1.-n.z;


  vec3 axis=lampPos[i]-center;
  axis*=inversesqrt(max(.00001,dot(axis,axis)));
  vec2 lateral=mix(l.xy,axis.xy,.58);
  float alignment=dot(outward,lateral);
  float back=max(0.,-l.z);
  float axial=back*(1.-smoothstep(.04,.56,length(axis.xy)));
  float side=smoothstep(-.08-.32*angular,.35+.20*angular,alignment+.38*axial+.08*back);
  float rear=1.-smoothstep(-.68,.24,l.z);
  float facing=dot(n.xy,lateral);
  float form=smoothstep(-.04,.51,facing);
  float spread=clamp(.2*softness+1.6*angular,0.,1.);
  float core=edge.r*(.61-.38*spread);
  float contour=edge.g*(.42+.18*spread);
  float bounce=edge.b*(.08+.52*spread);
  float rim=(core+contour+bounce)*side*(.43+.72*grazing+.89*form);


  vec2 dir=lateral/max(.08,length(lateral));
  vec2 probe=coord+dir*metric*span*(.018+.022*spread);
  vec2 behind=textureLod(subjectField,probe,1.5).rg;
  float gap=smoothstep(.036,.112,localZ-portraitZ(behind))*smoothstep(.3,.85,behind.y);
  float escape=1.-smoothstep(.04,.96,behind.y);
  vec2 farProbe=coord+dir*metric*span*(.059+.041*spread);
  vec2 farZ=textureLod(subjectField,farProbe,3.1).rg;
  float clear=1.-smoothstep(.03,.96,farZ.y);
  float openSide=clamp(escape+gap+axial+.42*clear,0.,1.);
  rim*=mix(.44,1.,openSide);
  float exposed=smoothstep(.04,.46,edge.b);
  float wrapLight=(gap+.55*clear)*exposed+.74*edge.b*openSide;
  rim+=form*form*(.14+1.06*grazing)*wrapLight*(.54+.85*spread);
  return (.058+.98*sqrt(source))*rim*rear;
}
${portraitSurfaceShader}
vec3 portraitTarget(vec3 base){
  vec2 metric=1./vec2(aspect,1.);
  float span=min(aspect,1.);
  vec2 z=texture2D(broadDepth,coord).rg;
  float rawZ=(texture2D(depthMap,coord).r-.5)*.68;
  float depth=mix(subjectDepth,portraitZ(z),smoothstep(.03,.36,z.y));
  depth+=clamp(rawZ-depth,-.008,.008)*smoothstep(.55,.98,z.y);
  vec3 p=vec3((imageUV-.5)/metric,depth);
  vec4 geom=texture2D(curveNormal,coord);
  vec4 sectorsA=texture2D(openA,coord),sectorsB=texture2D(openB,coord);
  float peak=aperturePeak(sectorsA,sectorsB);
  vec3 raw=texture2D(normals,coord).xyz*2.-1.;
  vec3 detail=vec3(raw.xy,max(.08,raw.z));
  vec3 n=normalize(mix(geom.rgb*2.-1.,detail,.23-.18*peak));
  vec2 gx=vec2(.005*span*metric.x,0.),gy=vec2(0.,.005*span);
  vec3 source=toLinear(base);
  vec3 guide=(texture2D(plate,coord+gx).rgb+texture2D(plate,coord-gx).rgb+
              texture2D(plate,coord+gy).rgb+texture2D(plate,coord-gy).rgb)*.25;
  vec3 lum=vec3(.2126,.7152,.0722);
  float reflectance=clamp((dot(guide,lum)+.10)/(dot(base,lum)+.10),.72,1.44);
  vec3 diffuseColor=source*mix(1.,reflectance,.45);
  float roughness=mix(.52,.29,smoothstep(.26,.9,dot(base,lum)));
  vec3 added=vec3(0.);
  float strength=0.;
  for(int i=0;i<8;i++){
    if(i>=count)break;
    added+=portraitIrradiance(i,p,n,source,diffuseColor,roughness,sectorsA,sectorsB,geom.a,metric,peak);

    vec3 axis=lampPos[i]-vec3(subjectCenter,subjectDepth);
    strength+=energy[i]*smoothstep(.0,.68,axis.z*inversesqrt(max(1e-6,dot(axis,axis))));
  }
  float keep=mix(1.,ambient,min(1.,strength));
  vec3 delta=source*(keep-1.)+added;
  vec3 shoulder=1.+.72*smoothstep(vec3(.41),vec3(.98),source);
  vec3 result=source+delta/(1.+shoulder*max(delta,vec3(0.))/max(vec3(.0001),1.-source));
  return toDisplay(clamp(result,0.,1.));
}
vec3 spaceTarget(vec3 base,float m){
  vec3 pos;
  pos.z=part<.5&&hasBackgroundDepth>.5?worldDepth(texture2D(backgroundDepth,coord).g,texture2D(broadBackground,coord).g):depthAt(coord);
  pos.xy=(coord-.5)*vec2(aspect,1.)*(baseDistance-pos.z)/baseDistance;
  if(part>.5)pos+=subjectOffset;
  vec2 metric=1./vec2(aspect,1.);
  vec3 n=surfaceNormal(coord,max(mapStep*.6,metric*.0009));
  vec3 bgNormal=cross(dFdx(pos),dFdy(pos));
  if(part<.5&&hasBackgroundDepth>.5&&m>.001){
    if(dot(bgNormal,bgNormal)>1e-12){bgNormal=normalize(bgNormal);n=normalize(mix(n,bgNormal.z<0.?-bgNormal:bgNormal,m));}
  }
  vec2 outward=vec2(0.);vec3 edge=vec3(0.);
  vec3 center=subjectOffset+vec3(0.,0.,worldDepth(layerDepth,layerDepth));
  float localZ=0.;
  if(part>.5){
    vec2 stepUV=.005*min(aspect,1.)*metric;
    outlineAt(vec2(stepUV.x,0.),vec2(0.,stepUV.y),outward,edge);
    localZ=portraitZ(texture2D(subjectField,coord).rg);
  }
  vec3 albedo=toLinear(base);
  vec3 light=vec3(0.);
  for(int i=0;i<8;i++){
    if(i>=count)break;
    vec3 d=lampPos[i]-pos; float dist=max(length(d),.025); vec3 l=d/dist;
    float radius=.012+.30*soft[i]*soft[i];
    float angular=radius*inversesqrt(dist*dist+radius*radius);
    float wrap=.035+.79*angular+.055*soft[i];
    float nl=dot(n,l);
    float diffuse=nl>=wrap?nl:pow(max(nl+wrap,0.),2.)/(4.*wrap);
    float vis=visibility(pos,lampPos[i],soft[i]);
    if(radius>.014){
      vec3 dx=vec3(.7*radius,0.,0.),dy=vec3(0.,.7*radius,0.);
      float sides=visibility(pos,lampPos[i]+dx,soft[i])+visibility(pos,lampPos[i]-dx,soft[i])
                 +visibility(pos,lampPos[i]+dy,soft[i])+visibility(pos,lampPos[i]-dy,soft[i]);
      vis=mix(vis,sides*.25,.8*smoothstep(.014,.055,radius));
    }
    vec3 halfway=l+normalize(cameraPosition-pos);
    halfway*=inversesqrt(max(.0001,dot(halfway,halfway)));
    float spec=pow(max(dot(n,halfway),0.),mix(88.,10.,angular))*(.09-.06*angular);
    vec3 incident=vis*(albedo+.016+spec)*diffuse;
    if(part>.5)incident+=rimLight(i,l,n,center,localZ,angular,albedo,outward,edge);
    light+=projectionLight(i,pos,n)*toLinear(lampColor[i])*energy[i]/(1.+dist*dist+radius*radius)*incident;
  }
  return clamp(toDisplay(albedo+(1.-albedo)*(1.-exp(-light))),0.,1.);
}
void main(){

  vec2 size=vec2(textureSize(photo,0));
  ivec2 pixel=ivec2(imageUV*size);
  coord=nativePixels?(vec2(pixel)+.5)/size:imageUV;
  vec4 src=nativePixels?texelFetch(photo,pixel,0):texture2D(photo,coord);
  coord=registeredUV(coord);
  float m=maskAt(coord);
  if(part>.5 && (m<.006 || src.a<.001))discard;
  vec3 base=src.rgb,target;
  if(portrait>.5){
    if(m*src.a<.001||count==0){
      if(onlyLight>.5)discard;
      gl_FragColor=src;return;
    }
    target=portraitTarget(base);
  }else{
    if(part<.5)base=mix(base,texture2D(plate,coord).rgb,m);
    target=spaceTarget(base,m);
  }
  vec3 delta=target-base;
  vec3 coverage=max(delta/max(1.-base,vec3(.0001)),-delta/max(base,vec3(.0001)));
  float a=clamp(max(max(coverage.r,coverage.g),coverage.b),0.,1.);
  if(onlyLight>.5){
    if(a<.001 || m*src.a<.001)discard;
    gl_FragColor=vec4(clamp(base+delta/a,0.,1.),a*m*src.a);
  }else{
    float opacity=part>.5?m*src.a:src.a;
    gl_FragColor=vec4(portrait>.5?mix(base,target,m):target,opacity);
  }
}`;

function kelvin(k) {
  const t=k/100,lim=v=>Math.min(255,Math.max(0,v))/255;
  return [lim(t<=66?255:329.699*Math.pow(t-60,-.1332)),lim(t<=66?99.471*Math.log(t)-161.12:288.122*Math.pow(t-60,-.0755)),lim(t>=66?255:t<=19?0:138.518*Math.log(t-10)-305.045)];
}
export function lampRGB(lamp){
  const tint=new T.Color().setHSL(lamp.hue/360,lamp.saturation/100,.5);
  const white=kelvin(lamp.kelvin),pick=[tint.r,tint.g,tint.b],s=lamp.saturation/100;
  return white.map((v,i)=>v*(1-s+s*pick[i]/Math.max(...pick,.001)));
}
export function newLamp(preset='主光') {
  const rim=preset==='轮廓光';
  return {...shapeDefaults,name:preset,x:rim ? .43 : -.32,y:.23,z:rim ? -.65 : .72,power:rim ? 120 : 85,softness:55,kelvin:5600,hue:32,saturation:0,enabled:true};
}
function texture(img) {
  const t=new T.Texture(img);t.minFilter=t.magFilter=T.LinearFilter;t.generateMipmaps=false;t.needsUpdate=true;return t;
}
function layerDepths(maps,portrait){
  const aspect=maps[0].width/maps[0].height;
  const w=Math.max(1,Math.round(64*Math.min(1,aspect))),h=Math.max(1,Math.round(64*Math.min(1,1/aspect)));
  const sample=map=>surface(map,w,h).getContext('2d').getImageData(0,0,w,h).data;
  const scene=sample(maps[0]);
  const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]/255;
  const all=[];for(let i=0;i<scene.length;i+=4)all.push(scene[i]);
  const mask=sample(maps[2]),clean=maps[4]?sample(maps[4]):scene,channel=maps[4]?1:0;
  const bg=[],fg=[],allBg=[];
  for(let i=0;i<scene.length;i+=4){
    allBg.push(clean[i+channel]);
    if(mask[i]>=128)fg.push(scene[i]);else bg.push(clean[i+channel]);
  }
  if(portrait)return [median(fg.length?fg:all)];
  const background=median(bg.length?bg:allBg);
  return [background,Math.max(background,median(fg.length?fg:all))];
}



export function portraitFrame(mask,aspect,field=null) {
  const w=Math.max(24,Math.round(240*Math.min(1,aspect))),h=Math.max(24,Math.round(240*Math.min(1,1/aspect)));
  const pixels=surface(mask,w,h).getContext('2d').getImageData(0,0,w,h).data;
  const rows=[],empty={x:0,y:0,height:1};
  let total=0;
  for(let j=0;j<h;j++){
    let n=0,x=0;
    for(let i=0;i<w;i++){
      let q=j*w+i;
      if(field){
        const k=Math.min(field.rows-1,Math.floor((j+.5)*field.rows/h))*field.cols+Math.floor((i+.5)*field.cols/w);
        const u=i+Math.round(field.dx[k]*w/field.width),v=j+Math.round(field.dy[k]*h/field.height);
        if(u<0||v<0||u>=w||v>=h)continue;
        q=v*w+u;
      }
      if(pixels[q*4]>127){x+=i+.5;n++;}
    }
    if(n>=Math.max(2,w*.012)){rows.push({y:j,x:x/n,n});total+=n;}
  }
  if(total<w*h*.002||total>w*h*.97||rows.length<5)return empty;
  let mass=0;
  const points=rows.filter(row=>{mass+=row.n;return mass>total*.004&&mass-row.n<total*.996;});
  const top=points[0].y,bottom=points.at(-1).y+1;
  const height=(bottom-top)/h;
  const torso=points.filter(p=>p.y>=top+.08*(bottom-top)&&p.y<=top+.56*(bottom-top)).map(p=>p.x).sort((a,b)=>a-b);
  const x=torso.length?torso[torso.length>>1]:points[points.length>>1].x;
  return {x:(x/w-.5)*aspect,y:.5-(top+bottom)/(2*h),height:Math.max(.12,height)};
}

export class LightingView {
  constructor(canvas,source,maps,portrait,autoMatte=true) {
    this.source=source;this.portrait=portrait;this.aspect=source.width/source.height;
    this.renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:true});
    const limit=this.renderer.capabilities.maxTextureSize;
    if(Math.max(source.width,source.height)>limit){this.renderer.dispose();this.renderer.forceContextLoss();throw new Error('原图超过显卡纹理上限 '+limit+'px，请缩小选区');}
    maps=maps.slice();
    if(autoMatte)maps[2]=alignMatte(source,maps[2]);
    this.maps=maps;
    this.scene=new T.Scene();this.camera=new T.PerspectiveCamera(40,this.aspect,.02,100);
    this.camera.filmGauge=36;this.camera.setFocalLength(50);
    this.distance=.5/Math.tan(T.MathUtils.degToRad(this.camera.fov*.5));


    this.textures=[surface(source,source.width,source.height),maps[1],maps[0],maps[2],maps[3],...(maps[4]?[maps[4]]:[])].map(texture);
    const un=v=>({value:v});
    this.uniforms={photo:un(this.textures[0]),normals:un(this.textures[1]),depthMap:un(this.textures[2]),matte:un(this.textures[3]),plate:un(this.textures[4]),mapStep:un(new T.Vector2(2/maps[1].width,2/maps[1].height)),count:un(0),portrait:un(+portrait),sceneDepth:un(0),baseDistance:un(this.distance),aspect:un(this.aspect),onlyLight:un(0),turnPlane:un(0),fish:un(0),lampPos:un([]),lampColor:un([]),energy:un(new Float32Array(8)),soft:un(new Float32Array(8))};
    for(let i=0;i<8;i++){this.uniforms.lampPos.value.push(new T.Vector3());this.uniforms.lampColor.value.push(new T.Vector3());}
    this.frame=portrait?portraitFrame(maps[2],this.aspect):{x:0,y:0,height:1};
    const offsets=new T.DataTexture(new Uint8Array(4),1,1);
    offsets.magFilter=offsets.minFilter=T.LinearFilter;offsets.needsUpdate=true;
    this.uniforms.offsets=un(offsets);this.uniforms.registered=un(false);
    this.uniforms.subjectCenter=un(new T.Vector2());
    this.uniforms.subjectHeight=un(1);
    this.uniforms.leaves=un(null);
    this.uniforms.shape=un(Array.from({length:8},()=>new T.Vector4()));
    this.uniforms.gobo=un(Array.from({length:8},()=>new T.Vector4()));
    this.uniforms.nativePixels=un(false);
    this.uniforms.backgroundDepth=un(this.textures[5]||this.textures[2]);
    const guides=subjectGuides(maps[0],maps[2]);
    const softMask=texture(guides.silhouette),field=texture(guides.depth);
    field.minFilter=T.LinearMipmapLinearFilter;field.generateMipmaps=true;
    this.textures.push(softMask,field);
    this.uniforms.subjectField=un(field);
    this.uniforms.softMatte=un(softMask);
    this.uniforms.hasBackgroundDepth=un(!portrait&&maps[4]?1:0);
    this.uniforms.subjectOffset=un(new T.Vector3());
    this.uniforms.ambient=un(.75);this.originalLight=75;
    const broad=portrait?field:texture(broadDepthMap(maps[0])),broadBg=maps[4]?texture(broadDepthMap(maps[4])):broad;
    this.uniforms.broadDepth=un(broad);this.uniforms.broadBackground=un(broadBg);
    if(broad!==field)this.textures.push(broad);
    if(broadBg!==broad)this.textures.push(broadBg);
    this.uniforms.curveNormal=un(null);
    this.uniforms.openA=un(null);
    this.uniforms.openB=un(null);
    if(portrait)this.rebuildSurface();
    this.meshes=[];
    this.plane=new T.PlaneGeometry(this.aspect,1,80,48);
    const depths=layerDepths(maps,portrait);
    this.portraitDepth=(depths[0]-.5)*.68;
    this.uniforms.subjectDepth=un(this.portraitDepth);
    this.uniforms.foregroundPlane=un(depths[1]??depths[0]);
    for(const [part,depth] of depths.entries()){
      const mat=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms:{...this.uniforms,part:un(part),layerDepth:un(depth)},side:T.DoubleSide,transparent:part===1,depthWrite:part===0});
      const mesh=new T.Mesh(this.plane,mat);mesh.frustumCulled=false;mesh.renderOrder=part;this.scene.add(mesh);this.meshes.push(mesh);
    }
    this.turnLimits={
      yaw:Math.floor(T.MathUtils.radToDeg(Math.atan(.5*this.aspect/this.distance))),
      pitch:Math.floor(T.MathUtils.radToDeg(Math.atan(.5/this.distance)))
    };
    this.sceneDepth=0;
    this.resetCamera();this.subject={x:0,y:0,z:0};this.fill='#26272a';this.lamps=[];this.text='';
  }
  resetCamera(){this.pose={yaw:0,pitch:0,panX:0,panY:0,dolly:1,focal:50,fisheye:false,motion:this.pose?.motion??'turn'};}
  atOriginalCamera(){
    const p=this.pose;
    return !p.yaw&&!p.pitch&&!p.panX&&!p.panY&&p.dolly===1&&p.focal===50&&!p.fisheye;
  }
  rebuildSurface(){
    const old=this.surface;
    this.surface=buildPortraitSurface(this.renderer,this.uniforms,this.frame.height);
    const u=this.uniforms;
    [u.curveNormal.value,u.openA.value,u.openB.value]=this.surface.textures;
    old?.dispose();
  }
  setPortraitMatte(matte){
    this.frame=portraitFrame(matte,this.aspect,this.registration);
    this.maps[2]=matte;this.textures[3].image=matte;this.textures[3].needsUpdate=true;
    const guides=subjectGuides(this.maps[0],matte);
    const smooth=this.uniforms.softMatte.value,broad=this.uniforms.subjectField.value;
    smooth.image=guides.silhouette;smooth.needsUpdate=true;
    broad.image=guides.depth;broad.needsUpdate=true;
    this.portraitDepth=(layerDepths(this.maps,true)[0]-.5)*.68;
    this.uniforms.subjectDepth.value=this.portraitDepth;
    this.rebuildSurface();
  }
  registerPhoto(image,field){
    const map=this.uniforms.offsets.value;
    if(field){


      const {cols,rows,width,height,dx,dy}=field;
      const bytes=new Uint8Array(cols*rows*4);
      for(let i=0;i<dx.length;i++){
        const u=Math.round(32768+dx[i]/width*65536),v=Math.round(32768-dy[i]/height*65536);
        bytes[4*i]=u>>8;bytes[4*i+1]=u;
        bytes[4*i+2]=v>>8;bytes[4*i+3]=v;
      }
      map.dispose();map.image={data:bytes,width:cols,height:rows};map.needsUpdate=true;
    }
    this.uniforms.registered.value=!!field;
    this.registration=field;
    this.frame=portraitFrame(this.maps[2],this.aspect,field);
    if(this.liveImage&&this.liveImage!==image)this.liveImage.close();
    this.liveImage=field?image:null;
    this.setPhoto(image);
  }
  setPhoto(source){
    this.source=source;
    this.textures[0].image=surface(source,source.width,source.height);
    this.textures[0].needsUpdate=true;
  }
  lampWorld(l) {
    if(!this.portrait)return l;
    const {x,y,height}=this.frame;
    return {x:x+l.x*height,y:y+l.y*height,z:this.portraitDepth+l.z*height};
  }
  relativeLamp(l){
    const {x,y,height}=this.frame;
    return {...l,x:(l.x-x)/height,y:(l.y-y)/height,z:(l.z-this.portraitDepth)/height};
  }
  dragObject(obj,x0,y0,x1,y1,fromEdge=false){
    if(this.portrait){
      const {x,y,height}=this.frame;
      const start=this.lampWorld(obj);
      const move=(v,delta,bound,cursor,center)=>{
        if(!delta)return (v-center)/height;
        const world=fromEdge&&Math.abs(v)>=bound&&delta*v<0?cursor:v+delta;
        return T.MathUtils.clamp((world-center)/height,-2,2);
      };
      obj.x=move(start.x,(x1-x0)*this.aspect,.5*this.aspect,(x1-.5)*this.aspect,x);
      obj.y=move(start.y,y0-y1,.5,.5-y1,y);
      return;
    }
    this.sync();
    const origin=new T.Vector3(obj.x,obj.y,obj.z);
    const forward=this.camera.getWorldDirection(new T.Vector3());
    const depth=origin.clone().sub(this.camera.position).dot(forward);
    if(depth<=.02&&obj===this.subject)return;
    const distance=depth<=.02?this.distance:depth;
    const intersect=(x,y)=>{
      const projection=this.camera.projectionMatrix.elements;
      const u=(2*x-1+projection[8])/projection[0],v=(1-2*y+projection[9])/projection[5];
      const radius=Math.hypot(u,v),k=this.pose.fisheye&&radius>.00001?Math.tan(Math.min(radius,1.48))/radius:1;
      return new T.Vector3(u*k,v*k,-1).multiplyScalar(distance).applyMatrix4(this.camera.matrixWorld);
    };
    if(fromEdge)origin.copy(intersect(x1,y1)).addScaledVector(forward,depth-distance);
    else origin.add(intersect(x1,y1).sub(intersect(x0,y0)));
    for(const k of ['x','y','z'])obj[k]=T.MathUtils.clamp(origin[k],-2,2);
  }
  sync(){
    const p=this.pose,r=this.distance*p.dolly;
    const aim=new T.Vector3(p.panX,p.panY,0);
    let shiftX=0,shiftY=0;
    if(p.motion==='turn'){
      this.camera.position.set(p.panX,p.panY,r);
      aim.set(Math.sin(p.yaw)*Math.cos(p.pitch),Math.sin(p.pitch),-Math.cos(p.yaw)*Math.cos(p.pitch)).add(this.camera.position);
    }else if(p.motion==='shift'){
      shiftX=Math.sin(p.yaw)*this.aspect*.32;shiftY=Math.sin(p.pitch)*.32;
      aim.x+=shiftX;aim.y+=shiftY;
      this.camera.position.copy(aim);this.camera.position.z+=r;
    }else this.camera.position.set(Math.sin(p.yaw)*Math.cos(p.pitch)*r,Math.sin(p.pitch)*r,Math.cos(p.yaw)*Math.cos(p.pitch)*r).add(aim);
    this.camera.lookAt(aim);this.camera.setFocalLength(p.focal);this.camera.updateProjectionMatrix();this.camera.updateMatrixWorld();
    if(p.motion==='shift'&&!this.portrait){
      const projection=this.camera.projectionMatrix.elements;
      projection[8]-=projection[0]*shiftX/r;projection[9]-=projection[5]*shiftY/r;
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    }
    this.uniforms.subjectHeight.value=this.frame.height;
    this.uniforms.subjectCenter.value.set(this.frame.x,this.frame.y);
    this.uniforms.sceneDepth.value=this.sceneDepth/100;
    this.uniforms.fish.value=p.fisheye?1:0;
    this.uniforms.ambient.value=this.originalLight/100;
    const lights=this.lamps.filter(l=>l.enabled);
    this.uniforms.count.value=lights.length;
    lights.forEach((l,i)=>{
      const pos=this.lampWorld(l);
      const type=lightEffects.findIndex(([k])=>k===l.effect);
      if(type===1&&!this.uniforms.leaves.value){
        const tex=new T.CanvasTexture(canopy());
        tex.wrapS=tex.wrapT=T.RepeatWrapping;
        this.uniforms.leaves.value=tex;this.textures.push(tex);
      }
      const value=(key,min,max)=>T.MathUtils.clamp(Number.isFinite(l[key])?l[key]:shapeDefaults[key],min,max);
      this.uniforms.shape.value[i].set(Math.max(0,type),value('goboScale',20,300)/100,
        value('goboAngle',-180,180)*Math.PI/180,value('goboStrength',0,100)/100);
      this.uniforms.gobo.value[i].set(value('goboX',-100,100)/100,value('goboY',-100,100)/100,
        value('goboBlur',0,100)/100,0);
      this.uniforms.lampPos.value[i].set(pos.x,pos.y,pos.z);
      this.uniforms.lampColor.value[i].fromArray(lampRGB(l));
      this.uniforms.energy.value[i]=l.power/100;
      this.uniforms.soft.value[i]=l.softness/100;
    });
    if(this.meshes[1]){
      this.meshes[1].position.set(this.subject.x,this.subject.y,this.subject.z);
      this.uniforms.subjectOffset.value.copy(this.meshes[1].position);
    }
  }
  draw(w,h,lightOnly=false){
    this.sync();this.uniforms.onlyLight.value=+lightOnly;
    const tile=this.camera.view;
    this.uniforms.nativePixels.value=this.portrait&&this.atOriginalCamera()&&
      (tile?.enabled?tile.fullWidth===this.source.width&&tile.fullHeight===this.source.height:
        w===this.source.width&&h===this.source.height);
    this.uniforms.turnPlane.value=+(this.pose.motion==='turn');
    const canvas=this.renderer.domElement;
    if(canvas.width!==w||canvas.height!==h)this.renderer.setSize(w,h,false);
    this.renderer.setClearColor(this.fill,lightOnly?0:1);
    this.renderer.render(this.scene,this.camera);
  }
  project(lamp){
    if(this.portrait){const p=this.lampWorld(lamp);return [.5+p.x/this.aspect,.5-p.y];}
    const v=new T.Vector3(lamp.x,lamp.y,lamp.z).applyMatrix4(this.camera.matrixWorldInverse);
    const behind=v.z>=-.02;
    if(behind)v.z=-this.distance;
    const rad=Math.hypot(v.x,v.y)/(-v.z), f=this.pose.fisheye&&rad>.00001?Math.atan(rad)/rad:1;
    v.x*=f;v.y*=f;v.applyMatrix4(this.camera.projectionMatrix);return [(v.x+1)/2,(1-v.y)/2,behind];
  }
  dispose(){
    this.surface?.dispose();
    this.uniforms.offsets.value.dispose();
    this.liveImage?.close();
    this.plane.dispose();
    this.textures.forEach(t=>t.dispose());this.meshes.forEach(m=>m.material.dispose());
    this.renderer.dispose();this.renderer.forceContextLoss();
  }
}
