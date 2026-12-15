import * as T from '../../node_modules/three/build/three.module.js';





const surfacePass=`
precision highp float;
uniform sampler2D field, normals, matte;
uniform float aspect, bodyHeight;
in vec2 uv0;
layout(location=0) out vec4 frame;
layout(location=1) out vec4 sectorsA;
layout(location=2) out vec4 sectorsB;

const vec2 directions[8]=vec2[8](
  vec2(1.,0.),vec2(.707107,.707107),vec2(0.,1.),vec2(-.707107,.707107),
  vec2(-1.,0.),vec2(-.707107,-.707107),vec2(0.,-1.),vec2(.707107,-.707107));
const float radii[6]=float[6](.004,.010,.019,.032,.054,.088);
const float weights[6]=float[6](.23,.21,.19,.16,.13,.08);
float zOf(vec2 v){return .68*clamp(v.x/max(.001,v.y),0.,1.);}
void main(){
  vec2 c=texture(field,uv0).rg;
  frame=vec4(.5,.5,1.,0.);sectorsA=vec4(0.);sectorsB=vec4(0.);
  if(c.y<.015)return;
  vec2 metric=vec2(1./aspect,1.);
  float unit=max(.16,bodyHeight);
  float texels=float(textureSize(field,0).y);
  float z=zOf(c);
  vec4 pos=vec4(0.),neg=vec4(0.);
  vec2 slope=vec2(0.),bend=vec2(0.);
  float support=0.,interior=0.;
  vec3 raw=texture(normals,uv0).rgb*2.-1.;
  vec3 smoothN=raw*2.;
  for(int k=0;k<8;k++){
    vec2 ray=directions[k]*metric;
    vec2 tap=uv0+ray*max(.0014*unit,.8/texels);
    vec3 nearN=texture(normals,tap).rgb*2.-1.;
    vec3 diff=raw-nearN;
    smoothN+=nearN*texture(matte,tap).r*(1.-smoothstep(.018,.45,dot(diff,diff)));
    float exposed=0.,visible=1.;
    for(int j=0;j<6;j++){
      float r=radii[j]*unit;
      vec2 uv=uv0+ray*r;
      if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))break;
      float lod=max(0.,log2(max(1.,texels*r*.23)));
      vec2 t=textureLod(field,uv,lod).rg;
      float dz=z-zOf(t);
      float solid=smoothstep(.12,.85,t.y);
      float drop=smoothstep(.021+.42*r,.058+.67*r,dz);
      float stop=smoothstep(.017+.35*r,.044+.63*r,-dz)*solid;
      visible*=1.-stop;
      float freeSpace=1.-solid;
      float gap=drop*solid;
      float weight=visible*weights[j];
      exposed+=weight*(freeSpace+.82*gap);
      interior+=gap*weight;
      float reliable=solid*(1.-drop)*(1.-stop)*smoothstep(.1,.75,c.y);
      if(j>0&&j<5){
        float a=reliable*weights[j];
        slope+=directions[k]*a*clamp(dz/(.007+r),-1.55,1.55);
        support+=a;
      }
    }
    bend+=directions[k]*exposed;
    if(k<4)pos[k]=exposed;else neg[k-4]=exposed;
  }
  vec3 measured=normalize(vec3(smoothN.xy,max(.18,smoothN.z)));
  vec3 relief=normalize(vec3(slope*1.65/max(.85,support),1.));
  float reliability=smoothstep(.35,2.8,support);
  vec3 normal=mix(measured,relief,.32*reliability);
  float roll=length(bend);
  vec2 outward=bend/max(.01,roll);
  float amount=.78*smoothstep(.13,2.13,roll);
  normal=normalize(mix(normal,vec3(outward,.13),amount));
  sectorsA=pos;sectorsB=neg;
  frame=vec4(.5+.5*normal,clamp(.55*interior,0.,1.));
}
`;

export function buildPortraitSurface(renderer,uniforms,height){
  const field=uniforms.subjectField.value;
  const {width:w,height:h}=field.image;
  const target=new T.WebGLRenderTarget(w,h,{
    count:3,depthBuffer:false,stencilBuffer:false,
    type:T.UnsignedByteType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,
    generateMipmaps:false
  });
  const material=new T.RawShaderMaterial({
    glslVersion:T.GLSL3,depthTest:false,depthWrite:false,
    uniforms:{field:{value:field},normals:uniforms.normals,matte:uniforms.matte,
      aspect:uniforms.aspect,bodyHeight:{value:height}},
    vertexShader:`precision highp float;
      in vec3 position;in vec2 uv;out vec2 uv0;
      void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:surfacePass
  });
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material);
  quad.frustumCulled=false;
  const saved=renderer.getRenderTarget();
  try{
    renderer.setRenderTarget(target);
    renderer.render(quad,new T.Camera());
    return target;
  }catch(err){
    target.dispose();throw err;
  }finally{
    renderer.setRenderTarget(saved);
    quad.geometry.dispose();material.dispose();
  }
}





export const portraitSurfaceShader=`
uniform sampler2D curveNormal,openA,openB;

float exposureTo(vec2 dir,vec4 a,vec4 b){
  vec4 d=vec4(dir.x,(dir.x+dir.y)*.707107,dir.y,(dir.y-dir.x)*.707107);
  vec4 u=max(d,vec4(0.)),v=max(-d,vec4(0.));
  u*=u;v*=v;
  return (dot(u,a)+dot(v,b))*.5;
}
float aperturePeak(vec4 a,vec4 b){
  vec4 m=max(a,b);return max(max(m.x,m.y),max(m.z,m.w));
}
vec3 portraitIrradiance(int i,vec3 p,vec3 n,vec3 base,vec3 albedo,float roughness,
                         vec4 a,vec4 b,float fold,vec2 metric,float peak){
  vec3 lightVector=lampPos[i]-p;
  float d2=max(1e-6,dot(lightVector,lightVector));
  vec3 l=lightVector*inversesqrt(d2);
  vec3 axis=lampPos[i]-vec3(subjectCenter,subjectDepth);
  axis*=inversesqrt(max(.00001,dot(axis,axis)));
  float wide=soft[i],radius=.012+.30*wide*wide;
  float angular=radius*inversesqrt(d2+radius*radius);
  float spread=clamp(.29*wide+1.65*angular,0.,1.);
  float power=energy[i]/(.89+1.08*d2+radius*radius);
  float nl=dot(n,l),grazing=1.-clamp(n.z,0.,1.);
  float wrap=.035+.76*angular+.048*wide;
  float cosine=nl>=wrap?nl:pow(max(nl+wrap,0.),2.)/(4.*wrap);
  float rear=1.-smoothstep(-.84,.14,axis.z);
  float incidence=1.;
  if(cosine>.001&&l.z>-.45){
    float occlusion=portraitShadow(vec3((coord-.5)/metric,p.z),lightVector,radius);
    incidence=mix(1.,occlusion,smoothstep(-.45,-.06,l.z));
  }
  vec3 halfDir=l+vec3(0.,0.,1.);
  halfDir*=inversesqrt(max(.0001,dot(halfDir,halfDir)));
  float alpha2=roughness*roughness+.7*angular*angular;
  float nh=max(0.,dot(n,halfDir));
  float spec=alpha2/max(.0001,pow(1.+(alpha2-1.)*nh*nh,2.));
  vec2 lateral=axis.xy;
  float radial=length(lateral);
  vec2 dir=lateral/max(.001,radial);
  float axial=1.-smoothstep(.03,.52+.15*angular,radial);
  float directional=exposureTo(dir,a,b);
  float sky=dot(a+b,vec4(.125));
  float aperture=mix(directional,peak*.64+sky*.51,axial);
  float facing=dot(dir,n.xy);
  float exposed=mix(smoothstep(.06,.78,facing),1.,axial);
  float escape=smoothstep(.008,.45,aperture);
  float openForm=smoothstep(.02,.84,grazing)*exposed;
  float access=clamp(escape+openForm*(.25+.7*fold),0.,1.);
  float direct=cosine*incidence*mix(1.,access,rear);
  vec3 result=(albedo+spec*(.012+.036*grazing*grazing))*direct;
  float edgePower=pow(max(0.,aperture),mix(2.55,.87,spread));
  float thin=peak*mix(.03,.28,spread)*escape;
  float backscatter=(1.-smoothstep(-.96,.21,axis.z))+.32*(1.-smoothstep(-.45,.38,axis.z));
  float fresnel=grazing*grazing;
  float transmitted=(edgePower*(.55+.56*exposed+.82*fresnel)+thin)*backscatter;
  float curve=exposed*smoothstep(.10,.76,grazing)*(.12+.88*access);
  float glint=curve*rear*(.36+.76*max(0.,nl))*(.53+.47*fold);
  vec3 scatter=.013+.65*sqrt(max(base,vec3(0.)))+.44*base;
  scatter+=.067*fresnel*smoothstep(.35,.85,aperture);
  result+=scatter*(1.28*transmitted+glint);
  return projectionLight(i,p,n)*toLinear(lampColor[i])*power*result;
}
`;

