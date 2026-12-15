
export const lightEffects = [
  ['none','自然光'], ['dapple','树叶光斑'], ['blind','百叶窗'], ['window','窗光'],
  ['stage','舞台聚光'], ['water','水下光斑'], ['flash','闪光灯直闪'],
  ['golden','黄金时刻逆光'], ['neon','霓虹双色']
];
export const shapeDefaults={effect:'none',goboScale:100,goboAngle:0,goboStrength:100,goboBlur:26,goboX:0,goboY:0};



export function canopy(){
  const c=document.createElement('canvas'),n=c.width=c.height=768,g=c.getContext('2d');
  let seed=481;
  const rnd=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  g.fillStyle='#fff';g.fillRect(0,0,n,n);
  g.fillStyle='#080808';g.strokeStyle='#151515';g.lineCap='round';
  for(let i=0;i<68;i++){
    const cx=rnd()*n,cy=rnd()*n,base=Math.PI*2*rnd();
    const stems=[];
    for(let j=0;j<5;j++){
      const a=base+(rnd()-.5)*2.7,len=36+72*rnd();
      const leaves=[];
      for(let k=0;k<9;k++){
        const s=.12+rnd()*.95,t=a+(k%2?1:-1)*(.34+.82*rnd());
        leaves.push([len*s,7+19*rnd(),t-a,.22+rnd()*.31]);
      }
      stems.push({a,len,leaves});
    }
    for(const ox of [-n,0,n])for(const oy of [-n,0,n]){
      if(cx+ox< -155||cy+oy< -155||cx+ox>n+155||cy+oy>n+155)continue;
      for(const {a,len,leaves} of stems){
        g.save();g.translate(cx+ox,cy+oy);g.rotate(a);
        g.beginPath();g.moveTo(0,-2);g.lineTo(len,0);g.lineTo(0,2);g.fill();
        for(const [x,r,t,w] of leaves){
          g.save();g.translate(x,0);g.rotate(t);g.scale(r,r*w);
          g.beginPath();g.moveTo(0,0);g.quadraticCurveTo(.42,-1.5,1.7,0);
          g.quadraticCurveTo(.77,1.4,0,0);g.fill();g.restore();
        }
        g.restore();
      }
    }
  }
  return c;
}


export const projectionShader=`
uniform vec4 shape[8],gobo[8];
uniform float subjectHeight;
uniform sampler2D leaves;
vec3 projectionLight(int i,vec3 p,vec3 normal){
  vec4 f=shape[i],g=gobo[i];
  if(f.x<.5||f.w<=0.)return vec3(1.);
  vec3 axis=lampPos[i]-vec3(subjectCenter,subjectDepth);
  float scale=max(.12,subjectHeight);
  vec2 uv=(p.xy-subjectCenter-axis.xy*.19)/scale-g.xy;
  uv-=clamp((p.z-subjectDepth)/scale,-.31,.31)*axis.xy/max(.35*scale,abs(axis.z))*.58;
  float ca=cos(f.z),sa=sin(f.z);
  uv=mat2(ca,sa,-sa,ca)*uv/f.y;
  float pen=.0016+.034*g.z*g.z;
  vec3 light=vec3(1.);
  if(f.x<1.5){
    float a=textureLod(leaves,uv*.85+vec2(.488,.36),.55+4.65*g.z).r;
    light=vec3(.035+2.38*smoothstep(.01,.88,a));
  }else if(f.x<2.5){
    float slat=abs(fract((uv.y-.16*uv.x)*9.5+.5)-.5);
    light=vec3(.025+1.96*(1.-smoothstep(.26-pen*8.,.26+pen*8.,slat)));
  }else if(f.x<3.5){
    vec2 q=vec2(uv.x+.24*uv.y,uv.y-.14*uv.x);
    vec2 border=vec2(.355,.53)-abs(q);
    float vertical=abs(fract(q.x/.235+.5)-.5)*.235;
    float horizontal=abs(fract(q.y/.27+.5)-.5)*.27;
    float bars=min(vertical-.026,horizontal-.028);
    light=vec3(.018+2.25*smoothstep(-pen,pen,min(bars,min(border.x,border.y))));
  }else if(f.x<4.5){
    light=vec3(.025+2.6*(1.-smoothstep(.205-pen,.25+2.*pen,length(uv))));
  }else if(f.x<5.5){
    vec2 p1=uv*32.+vec2(1.,1.6);
    p1+=sin(p1.yx*.86+cos(p1.xy*.56))*.78;
    float waves=sin(p1.x)+sin(p1.y*1.24)+sin(dot(p1,vec2(.78,-.94))+.82);
    float lines=exp(-abs(waves)*mix(6.,1.9,g.z));
    light=vec3(.24,.52,.65)+vec3(1.55,2.78,3.56)*lines;
  }else if(f.x<6.5){
    float spot=dot(uv,uv);
    light=vec3((1.85+.8*pow(max(normal.z,0.),12.))/(1.+spot*6.));
  }else if(f.x<7.5){
    float glow=pow(1.-clamp(normal.z,0.,1.),1.5);
    light=vec3(2.65,1.34,.48)*(.64+glow*1.9)*exp(-dot(uv,uv)*1.9);
  }else{
    float split=smoothstep(-.14-pen,.14+pen,uv.x+normal.x*.09);
    light=mix(vec3(.14,1.41,3.05),vec3(3.24,.16,1.52),split);
  }
  return mix(vec3(1.),light,f.w);
}`;

