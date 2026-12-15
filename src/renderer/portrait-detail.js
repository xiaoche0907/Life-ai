'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.makePortraitDetail = factory;
})(typeof self === 'undefined' ? this : self, function (H) {
  const { IDX, P, polyOf, ptsBox, clampBox, cropOf, polyM, piece, colorMode, hslRgb, gaussFast, eyeCut, softSkin, pts, yccToRgb, boxOfMap } = H;
  const clamp = (x, a=0, b=1) => Math.max(a,Math.min(b,x));
  const smooth = (a,b,x) => { const t=clamp((x-a)/(b-a)); return t*t*(3-2*t); };
  const mix = (a,b,t) => a+(b-a)*t;
  const bell = t => Math.exp(-.5*t*t);
  const local = (C,points,pad) => {
    const b=clampBox(ptsBox(points,pad),C.w,C.h);
    return b && cropOf(C,b);
  };
  function bil(a,w,h,x,y) {
    x=clamp(x,0,w-1); y=clamp(y,0,h-1);
    const i=x|0,j=y|0,k=j*w+i,l=j+1<h?k+w:k,u=i+1<w?1:0;
    return mix(mix(a[k],a[k+u],x-i),mix(a[l],a[l+u],x-i),y-j);
  }
  const median = a => { a.sort((x,y)=>x-y); return a[a.length>>1] || 0; };
  const opts = C => C.mkc || {};
  const shade = (C,key,defaultValue) => opts(C)[key]>=0 ? opts(C)[key] : defaultValue;
  function paint(d,i,c,col,weight,light=0) {
    const o=3*i;
    d[o]+=(col[0]-c.R[i])*weight+light;
    d[o+1]+=(col[1]-c.G[i])*weight+light;
    d[o+2]+=(col[2]-c.B[i])*weight+light;
  }
  function tint(d,i,c,col,weight,tmp,light=0) {
    colorMode(c.R[i],c.G[i],c.B[i],col[0],col[1],col[2],tmp);
    paint(d,i,c,tmp,weight,light);
  }



  const skinKeys=['smooth','even','spot','basecoat'];
  function combineSkin(units,reuse) {
    const groups=[];
    for(const [k,ps,gain] of units) for(const p of ps||[]) {
      if(!gain) continue;
      const body=k==='bsmooth'||k==='bodyb';
      const x=p.x0+p.w,y=p.y0+p.h;
      let b=groups.find(r=>r.body===body && r.x0<x && r.y0<y && r.x1>p.x0 && r.y1>p.y0);
      if(!b) groups.push(b={body,x0:p.x0,y0:p.y0,x1:x,y1:y,list:[]});
      b.x0=Math.min(b.x0,p.x0); b.y0=Math.min(b.y0,p.y0); b.x1=Math.max(b.x1,x); b.y1=Math.max(b.y1,y);
      b.list.push([p,gain]);
    }
    const out=[];
    for(const b of groups) {
      const w=b.x1-b.x0,h=b.y1-b.y0,n=w*h*3,prev=reuse?.[out.length]?.d;
      const d=prev?.length===n?prev.fill(0):new Float32Array(n);
      let first=true;
      for(const [p,gain] of b.list) {
        if(first) {
          for(let y=0;y<p.h;y++){
            let j=3*((p.y0-b.y0+y)*w+p.x0-b.x0);
            for(let i=y*p.w*3,end=i+p.w*3;i<end;i++)d[j++]=p.d[i]*gain;
          }
          first=false; continue;
        }
        for(let y=0;y<p.h;y++){
        let j=3*((p.y0-b.y0+y)*w+p.x0-b.x0);
        for(let i=y*p.w*3,end=i+p.w*3;i<end;i+=3,j+=3){
          const r=p.d[i]*gain,g=p.d[i+1]*gain,bl=p.d[i+2]*gain;
          if(!r&&!g&&!bl) continue;
          const a=.299*d[j]+.587*d[j+1]+.114*d[j+2],v=.299*r+.587*g+.114*bl;
          const common=a*v>0?(Math.abs(a)<Math.abs(v)?a:v):0;
          d[j]+=r-common;d[j+1]+=g-common;d[j+2]+=bl-common;
        }
      }
      }
      out.push({x0:b.x0,y0:b.y0,w,h,d});
    }
    return out;
  }



  function tone(C) {
    const {w,h,rgba:a,S}=C, box=boxOfMap(S,w,h,.01,0);
    if(!box) return null;
    const [x0,y0,x1,y1]=box,W=x1-x0,H=y1-y0;
    const step=clamp(Math.round(C.F*.016),4,16);
    const nx=Math.ceil(W/step),ny=Math.ceil(H/step), n=nx*ny;
    const u=new Float32Array(n),v=new Float32Array(n),m=new Float32Array(n);
    const anchors=(C.faces||[]).map(f=>({x:f.g.c[0],y:f.g.c[1]+f.g.D*.65,s:Math.max(2,f.g.hw),us:[],vs:[]}));
    const all={us:[],vs:[]};
    const nearest=(x,y)=>{
      if(anchors.length<=1)return all;
      let best=Infinity,t=all;
      for(const f of anchors){
        const dx=x-f.x,dy=y-f.y,k=(dx*dx+dy*dy*.44)/f.s;
        if(k<best){best=k;t=f;}
      }
      return t;
    };
    for(let y=0;y<H;y++) for(let x=0,i=(y+y0)*w+x0;x<W;x++,i++){
      const s=S[i]; if(s<.01) continue;
      const r=a[i*4],g=a[i*4+1],b=a[i*4+2],Y=.299*r+.587*g+.114*b;
      if(Y<32||Y>242) continue;
      const j=((y/step)|0)*nx+((x/step)|0);
      u[j]+=(b-Y)*.564*s/Y; v[j]+=(r-Y)*.713*s/Y; m[j]+=s;
    }
    for(let j=0;j<n;j++) if(m[j]>.25*step*step){
      const x=x0+(j%nx+.5)*step, y=y0+((j/nx|0)+.5)*step;
      const a=u[j]/m[j],b=v[j]/m[j];
      all.us.push(a);all.vs.push(b);
      const f=nearest(x,y);
      if(f!==all && Math.hypot(x-f.x,y-f.y)<f.s*.96){f.us.push(a);f.vs.push(b);}
    }
    if(all.us.length<5)return null;
    for(const f of [all,...anchors]){
      if(f===all || (anchors.length>1 && f.us.length>=5)){f.u=median(f.us)*.9; f.v=median(f.vs)*.9;}
      else { f.u=all.u; f.v=all.v; }
    }
    const sigma=Math.max(.8,.025*C.F/step),B=q=>gaussFast(q,nx,ny,sigma);
    const U=B(u),V=B(v),M=B(m);
    for(let j=0;j<n;j++){
      const f=nearest(x0+(j%nx+.5)*step,y0+((j/nx|0)+.5)*step);
      if(M[j]<.001){U[j]=V[j]=0; continue;}
      U[j]=f.u-U[j]/M[j];V[j]=f.v-V[j]/M[j];
    }
    const d=new Float32Array(W*H*3);
    for(let y=0;y<H;y++)for(let x=0,i=(y+y0)*w+x0;x<W;x++,i++){
      if(S[i]<.01) continue;
      const l=.299*a[4*i]+.587*a[4*i+1]+.114*a[4*i+2];
      let k=.9*S[i]*smooth(25,60,l)*(1-smooth(230,250,l))*l;
      const X=(x+.5)/step-.5,Y=(y+.5)/step-.5;
      const b=bil(U,nx,ny,X,Y),r=bil(V,nx,ny,X,Y);
      const j=r>0?r*.6:r;
      if(k*k*(b*b+j*j)>144) k=12/Math.sqrt(b*b+j*j);
      yccToRgb(0,k*b,k*j,d,3*(y*W+x));
    }
    return {x0,y0,w:W,h:H,d};
  }

  const defaults={finish:0,sat:72,value:50,gloss:0,texture:100,edge:34,gradient:0,blushShape:0,
    linerEnd:36,shadeKeep:65};
  const finishes=[
    ['原生',0,100,34,0],['雾面',0,84,35,0],['丝绒',18,78,39,12],
    ['水润',52,95,30,6],['镜面',85,100,26,9],['咬唇',27,95,68,80]
  ];
  const swatches=[
    ['豆沙',349,42,48],['奶茶',19,40,53],['正红',358,83,46],
    ['枫叶',10,74,41],['玫瑰',337,62,48],['裸粉',350,37,61]
  ];
  function options(p){
    const o={};
    for(const [k,v] of Object.entries(defaults)){
      const n=Number(p?.[k]);
      o[k]=Number.isFinite(n)?clamp(Math.round(n),0,k==='finish'?5:k==='blushShape'?3:100):v;
    }
    return o;
  }
  function variant(k,p) {
    const opts=options(p);
    const keys=({lipc:['finish','sat','value','gloss','texture','edge','gradient'],'lipc~':['edge'],
      blush:['blushShape'],'blush~':['blushShape'],liner:['linerEnd'],lashes:['linerEnd'],
      jawLift:['shadeKeep'],jawLine:['shadeKeep'],neckSoft:['shadeKeep']})[k];
    return keys?keys.filter(x=>opts[x]!==defaults[x]).map(x=>'|'+x+opts[x]).join(''):'';
  }

  function lipRegion(C,f,pad=0){
    const g=f.g,D=g.D,outer=polyOf(f.lm,IDX.lipsOut),inner=polyOf(f.lm,IDX.lipsIn);
    const c=local(C,outer,Math.max(.08*D,3*pad)+3);
    if(!c)return null;
    const a=polyM(c,outer,0),b=polyM(c,inner,0),R=new Float32Array(c.n);
    const s=options(opts(C)),width=Math.max(.65,Math.min(.035*D,g.mouth.mh*.1)*(.32+s.edge*.016));
    const soft=gaussFast(a,c.w,c.h,width),oral=gaussFast(b,c.w,c.h,Math.max(.6,width*.65));
    const skin=[],skinY=[],lip=[],light=[],blue=[],green=[];
    const cavity=gaussFast(b,c.w,c.h,Math.max(.9,Math.min(.036*D,g.mouth.mh*.19)));
    for(let i=0;i<c.n;i++){
      const red=c.R[i]-1.6*c.G[i]+.6*c.B[i];
      if(!a[i] && soft[i]<.08){skin.push(red);skinY.push(c.Y[i]);}
      if(a[i] && soft[i]>.78 && oral[i]<.12){lip.push(red);light.push(c.Y[i]);blue.push(c.B[i]-c.G[i]);green.push(c.R[i]-c.G[i]);}
    }
    const base=median(skin),ySkin=median(skinY),ref=median(lip),y0=median(light)||110;
    const different=smooth(6,24,Math.abs(ref-base)),r0=median(green),b0=median(blue);
    for(let i=0;i<c.n;i++){
      if(!a[i])continue;
      const y=c.Y[i],span=Math.max(c.R[i],c.G[i],c.B[i])-Math.min(c.R[i],c.G[i],c.B[i]);
      const tooth=(1-smooth(12,38,span))*smooth(Math.min(164,y0+23),Math.min(202,y0+64),y);
      const chroma=clamp((c.R[i]-1.6*c.G[i]+.6*c.B[i]-base)/(ref-base||1));
      const sameSkin=(1-smooth(1,9,Math.abs(c.R[i]-1.6*c.G[i]+.6*c.B[i]-base)))*(1-smooth(2,18,Math.abs(y-ySkin)));
      const tissue=1-different*(1-smooth(.04,.66,chroma))*(1-smooth(.69,.99,soft[i])*.56*(1-sameSkin));


      const dr=c.R[i]-c.G[i],db=c.B[i]-c.G[i];
      const match=smooth(15,35,dr)*smooth(38,12,Math.abs(dr-r0))*smooth(46,18,Math.abs(db-b0));
      const lipSide=match*smooth(.92,.49,cavity[i])*smooth(y0*.30,y0*.54,y)*smooth(36,53,span+Math.max(db,0));
      const edge=Math.max(1-smooth(.02,.58,oral[i]),lipSide);
      const white=(1-smooth(24,41,span))*smooth(.035,.27,cavity[i])*smooth(96,144,y);
      R[i]=smooth(.4,.96,soft[i])*edge*tissue*(1-Math.max(tooth,white))*smooth(4,Math.min(48,y0*.55),y);
    }
    return {c,R,oral,y0};
  }
  function lipstick(C,f){
    const q=lipRegion(C,f);if(!q)return null;
    const {c,R,oral,y0}=q,g=f.g,s=options(opts(C)),out=piece(c),tmp=[0,0,0];
    const hue=shade(C,'lipc',-1),auto=hue<0;
    const col=hslRgb(hue,s.sat*.01,.5);
    const small=gaussFast(c.Y,c.w,c.h,Math.max(.7,g.D*.007));
    const mid=gaussFast(c.Y,c.w,c.h,Math.max(1.3,g.D*.023));
    let dir=0,mass=0;
    for(let i=0;i<c.n;i++)if(R[i]>.4){
      const w=Math.max(0,small[i]-y0);
      dir+=w*((i%c.w+c.x0+.5-g.mouth.c[0])*g.ux+((i/c.w|0)+c.y0+.5-g.mouth.c[1])*g.uy);mass+=w;
    }
    dir=clamp(dir/Math.max(1,mass*g.mouth.mw),-.44,.44);
    for(let i=0;i<c.n;i++){
      if(R[i]<.001)continue;
      const dx=i%c.w+c.x0+.5-g.mouth.c[0],dy=(i/c.w|0)+c.y0+.5-g.mouth.c[1];
      const u=(dx*g.ux+dy*g.uy)/g.mouth.mw,v=(-dx*g.uy+dy*g.ux)/g.mouth.mh;
      const y=c.Y[i],texture=y-small[i],spec=Math.max(0,small[i]-mid[i]);
      const arc=v-.275+.12*u*u;
      const rim=bell(arc/.092)*bell((u-dir)/.43)+.42*bell((v+.30-.08*Math.abs(u))/.064)*bell(u/.38);
      const center=smooth(.97,.20,Math.abs(u))*smooth(.49,.1,Math.abs(v));
      const gradient=mix(1,.18+.82*clamp(center+oral[i]),s.gradient*.01);
      const gloss=s.gloss*.01, matte=s.finish===1?.94:s.finish===2?.51:0;
      const sheen=smooth(-7,12,texture+spec);
      const reflection=gloss*((.34+.66*sheen)*rim+.2*smooth(3,22,spec));
      const bright=smooth(y0+16,y0+62,y);
      const alpha=R[i]/1.45;
      const amount=alpha*gradient*(1-.5*bright*(1-matte))*(1-.33*reflection);
      const delta=(s.value-50)*.77+texture*(s.texture*.01-1)-matte*(spec*.62+bright*17+Math.max(0,texture)*.3)
        +reflection*clamp(253-y,0,s.finish===4?98:65)+spec*.23*gloss;
      if(auto){
        const l=c.Y[i];
        yccToRgb(-.046*l*amount+delta*alpha,((c.B[i]-l)*.145-2)*amount*s.sat/72,
          ((c.R[i]-l)*.21+6)*amount*s.sat/72,out.d,3*i);
      } else {
        const a=.91-.09*smooth(y0+10,y0+52,y);
        tint(out.d,i,c,col,a*amount,tmp,delta*alpha);
      }
    }
    return out;
  }



  function jawProfile(C,f) {
    if(!C.cacheProfiles)return measureJaw(C,f);
    const old=C.cacheProfiles.get(f);
    if(old && old.depth===C.zmap)return old.profile;
    const profile=measureJaw(C,f);
    C.cacheProfiles.set(f,{depth:C.zmap,profile});
    return profile;
  }
  function measureJaw(C,f){
    const g=f.g,D=g.D;
    if(D<13)return null;
    const ref=P(f.lm,152),ids=[172,136,150,149,176,148,152,377,400,378,379,365,397];
    const frame=C.rect||[0,0,1,1],Z=C.zmap, line=ids.map(i=>{
      const p=P(f.lm,i); return [g.lu(p,ref)/D,g.lv(p,ref)/D];
    }).sort((a,b)=>a[0]-b[0]);
    const lo=Math.max(-1.1,line[0][0]),hi=Math.min(1.1,line[line.length-1][0]);
    if(hi-lo<.42)return null;
    const xy=(u,v)=>[ref[0]+D*(u*g.ux-v*g.uy),ref[1]+D*(u*g.uy+v*g.ux)];
    const idx=(x,y)=>Math.floor(y)*C.w+Math.floor(x);
    const sample=(u,v)=>{
      const [x,y]=xy(u,v);
      if(x<0||y<0||x>=C.w||y>=C.h)return null;
      const i=idx(x,y),a=C.rgba,k=4*i;
      const Y=.299*a[k]+.587*a[k+1]+.114*a[k+2];
      const dep=Z ? bil(Z.d,Z.w,Z.h,(frame[0]+x/C.w*frame[2])*Z.w-.5,(frame[1]+y/C.h*frame[3])*Z.h-.5)/255 : 0;
      return {Y,dep,skin:C.S[i],ok:a[k+3]>190&&C.S[i]>.07};
    };
    const guide=[];
    for(const s of C.guides||[])if(s.add && s.sec==='jaw')for(const a of s.pts) {
      const p=[(a[0]-frame[0])/frame[2]*C.w,(a[1]-frame[1])/frame[3]*C.h];
      const u=g.lu(p,ref)/D,v=g.lv(p,ref)/D;
      if(u>=lo-.1&&u<=hi+.1&&v>-.71&&v<.5)guide.push([u,v]);
    }
    const rows=[],N=48;
    for(let j=0;j<=N;j++){
      const u=mix(lo,hi,j/N);
      let k=1;while(k<line.length-1 && line[k][0]<u)k++;
      const [a,b]=line[k-1],[x,y]=line[k];
      const guess=mix(b,y,clamp((u-a)/Math.max(.0001,x-a)));
      let rim=guess,best=1,ink=0,w=0;
      for(const [s,t] of guide)if(Math.abs(u-s)<.13&&Math.abs(t-guess)<.39){
        const q=bell((s-u)/.042);ink+=t*q;w+=q;
      }
      for(let m=-6;m<=6;m++){
        const v=guess+m*.018,U=sample(u,v-.04),L=sample(u,v+.045);
        if(!U?.ok||!L?.ok)continue;
        const vote=(U.Y-L.Y+clamp((U.dep-L.dep)*120,-8,14))*bell(m/5);
        if(vote>best){best=vote;rim=v;}
      }
      const manual=clamp(w*2);
      if(w)rim=mix(rim,ink/w,manual);
      let fold=.24,evidence=0;
      for(let m=0;m<=18;m++){
        const t=.108+m*.021, mid=sample(u,rim+t);
        if(!mid?.ok)continue;
        const U=sample(u,rim+t-.076),L=sample(u,rim+t+.082);
        if(!U?.ok||!L?.ok)continue;
        const dip=Math.min(U.Y-mid.Y,L.Y-mid.Y);
        const s=dip*smooth(.08,.39,mid.skin)*bell((t-.245)/.2);
        if(s>evidence){fold=t; evidence=s;}
      }
      rows.push({rim,fold,conf:smooth(2.2,12,evidence),edge:smooth(3,19,best),manual});
    }
    const filtered=rows.map((r,i)=>{
      let rim=0,conf=0,fold=0,edge=0,n=0;
      for(let j=Math.max(0,i-3);j<=Math.min(N,i+3);j++){
        const b=rows[j],wt=bell((j-i)/1.65);
        rim+=b.rim*wt;edge+=b.edge*wt;fold+=b.fold*b.conf*wt;conf+=b.conf*wt;n+=wt;
      }
      return {rim:rim/n,fold:conf>.1?fold/conf:.24,conf:smooth(.09,.48,conf/n),edge:edge/n,manual:r.manual};
    });
    return {rows:filtered,ref,lo,hi,xy,D,g,sample};
  }

  function jawPieces(C,f,kind){
    const p=jawProfile(C,f); if(!p)return null;
    const {ref,lo,hi,D,g,xy,rows}=p;
    const corners=[];
    rows.forEach((r,j)=>{const u=mix(lo,hi,j/(rows.length-1));corners.push(xy(u,r.rim-.11),xy(u,r.rim+.72));});
    const c=local(C,corners,3); if(!c)return null;
    const out=piece(c),Y=gaussFast(c.Y,c.w,c.h,Math.max(.7,.011*D));
    const keep=options(opts(C)).shadeKeep/100;
    let any=false;
    for(let y=0,i=0;y<c.h;y++)for(let x=0;x<c.w;x++,i++){
      if(c.S[i]<.015) continue;
      const dx=(x+c.x0+.5-ref[0])/D,dy=(y+c.y0+.5-ref[1])/D;
      const a=(dx*g.ux+dy*g.uy-lo)/(hi-lo);
      if(a<=0||a>=1)continue;
      const pos=a*(rows.length-1),j=pos|0,t=pos-j,r=rows[j],s=rows[j+1];
      const v=dy*g.ux-dx*g.uy-mix(r.rim,s.rim,t);
      if(v<-.09||v>.63)continue;
      const mask=c.S[i]*smooth(0,.145,Math.min(a,1-a));
      const conf=mix(r.conf,s.conf,t),edge=mix(r.edge,s.edge,t),manual=mix(r.manual,s.manual,t);
      let light=0;
      if(kind==='jawLine'){
        light=(3*bell((v+.035)/.025)-(4+6*keep)*bell((v-.045)/.038))*
          Math.max(manual,edge,conf*.5)*smooth(.08,.45,c.S[i]);
      } else {
        if(v<=.045)continue;
        const dy0=D*(kind==='jawLift'?.093:.047);
        const u=x+g.uy*dy0,l=x-g.uy*dy0,up=y-g.ux*dy0,down=y+g.ux*dy0;
        const w=Math.min(bil(c.S,c.w,c.h,u,up),bil(c.S,c.w,c.h,l,down));
        if(w<.04) continue;
        const Y1=bil(Y,c.w,c.h,u,up),Y2=bil(Y,c.w,c.h,l,down);
        const diff=.5*(Y1+Y2)-Y[i];
        const valid=smooth(.04,.44,w)*smooth(.05,.15,v)*smooth(.63,.45,v);
        if(kind==='jawLift'){
          const region=bell((v-mix(r.fold,s.fold,t))/.087)*conf;
          light=clamp(diff,-4,26)*valid*region*(1-.35*keep);
        } else {
          light=clamp(diff,0,14)*valid*(1-.45*keep)*smooth(1,6,diff)*(.85-.45*conf);
        }
      }
      if(Math.abs(light)<.01) continue;
      const k=clamp(mask*light/Math.max(40,Y[i]),-.21,.33);
      out.d[i*3]=k*c.R[i];out.d[i*3+1]=k*c.G[i];out.d[i*3+2]=k*c.B[i];any=true;
    }
    return any?out:null;
  }


  function jawOn(p){
    return !!(p?.rt?.jawLift || p?.rt?.jawLine || p?.rt?.neckSoft || (p?.fps||p?.faces||[]).some(f=>f?.jawTight) || p?.tpl?.jawTight);
  }
  function jawPrims(C,targets,amounts,rt){
    const prims=[];
    C.faces.forEach((face,i)=>{
      const lift=clamp((rt?.jawLift||0)/100),tight=clamp((amounts[i]?.jawTight||0)/100);
      if(!targets[i]||!(lift||tight))return;
      const p=jawProfile(C,face);
      if(!p)return;
      const {lo,hi,rows,sample}=p,{lm,g}=targets[i],D=g.D,ref=P(lm,152);
      const points=[],moves=[]; let any=false;
      for(let j=0;j<rows.length;j+=2){
        const r=rows[j],a=j/(rows.length-1),u=mix(lo,hi,a);
        const fade=smooth(0,.17,Math.min(a,1-a));
        const force=fade*(lift*.058*Math.max(r.conf,r.manual*.72)+tight*.074*Math.max(r.conf,r.edge*.54,r.manual));

        const pivot=clamp(r.fold,.16,.32);
        let gate=1;
        for(const [offset,w] of [[-.065,0],[.03,.32],[pivot*.6,.82],[pivot,1],[pivot+.119,.38],[pivot+.25,0]]){
          const v=r.rim+offset,s=sample(u,v);
          if(offset>0)gate=Math.min(gate,s?.ok?smooth(.08,.52,s.skin):0);
          const dy=D*force*w*gate;
          if(dy>.01)any=true;
          points.push([ref[0]+D*(u*g.ux-v*g.uy),ref[1]+D*(u*g.uy+v*g.ux)]);
          moves.push([g.uy*dy,-g.ux*dy]);
        }
      }
      if(any){
        const k=p.D/D,q=pts(points,moves,D*.145),pad=.31*p.D;
        const box=clampBox([p.ref[0]+(q.box[0]-ref[0])*k-pad,p.ref[1]+(q.box[1]-ref[1])*k-pad,
          p.ref[0]+(q.box[2]-ref[0])*k+pad,p.ref[1]+(q.box[3]-ref[1])*k+pad],C.w,C.h);
        if(!box)return;
        const [x0,y0,x1,y1]=box,w=x1-x0,h=y1-y0,skin=new Float32Array(w*h);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          skin[w*y+x]=smooth(.07,.48,C.S[(y0+y)*C.w+x0+x]);
        }
        const protect=gaussFast(skin,w,h,Math.max(1,.094*p.D));
        const gate=(x,y)=>{
          const sx=p.ref[0]+(x-ref[0])*k-.5,sy=p.ref[1]+(y-ref[1])*k-.5;
          return smooth(.47,.98,bil(protect,w,h,sx-x0,sy-y0));
        };
        prims.push(Object.assign(q,{grp:'jaw',gate}));
      }
    });
    return prims;
  }
  const jawFx=Object.fromEntries(['jawLift','jawLine','neckSoft'].map(k=>[k,(C,f)=>jawPieces(C,f,k)]));



  function hair(mask,c,A,B,K,r,opacity) {
    const n=Math.max(4,Math.ceil(Math.hypot(A[0]-B[0],A[1]-B[1])/Math.max(.55,r*.6)));
    for(let i=0;i<=n;i++){
      const t=i/n,s=1-t,x=s*s*A[0]+2*s*t*K[0]+t*t*B[0]-c.x0-.5,y=s*s*A[1]+2*s*t*K[1]+t*t*B[1]-c.y0-.5;
      const w=r*(1-t*.87)+.55;
      for(let j=Math.max(0,Math.ceil(y-w));j<=Math.min(c.h-1,y+w);j++)
        for(let k=Math.max(0,Math.ceil(x-w));k<=Math.min(c.w-1,x+w);k++){
          const ix=j*c.w+k;
          mask[ix]=Math.max(mask[ix],opacity*(1-.6*t)*clamp(w-Math.hypot(k-x,j-y)));
        }
    }
  }
  function eyes(C,f,kind){
    const {g,lm}=f,D=g.D;
    if(D<12)return null;
    const c=local(C,polyOf(lm,IDX.eyeL.concat(IDX.eyeR)),D*.25+2); if(!c)return null;
    const out=piece(c),tmp=[0,0,0],ext=options(opts(C)).linerEnd*.01,cut=eyeCut(c,f,0);
    const lashes=kind==='lashes',liner=kind==='liner',M=new Float32Array(c.n);
    for(const right of [false,true]){
      const e=right?g.eR:g.eL,sgn=right?1:-1;
      const ids=right?IDX.eyeR:IDX.eyeL;
      const pts=[8,9,10,11,12,13,14,15,0].map(i=>P(lm,ids[i])).map(p=>[sgn*g.lu(p,e.c),g.lv(p,e.c)]).sort((a,b)=>a[0]-b[0]);
      const left=pts[0][0],end=pts[8][0],span=end-left;
      if(span<D*.13)continue;
      const pos=(u,v)=>[e.c[0]+g.ux*u*sgn-g.uy*v,e.c[1]+g.uy*u*sgn+g.ux*v];
      const lid=u=>{
        let j=1;while(j<8 && pts[j][0]<u)j++;
        return mix(pts[j-1][1],pts[j][1],clamp((u-pts[j-1][0])/Math.max(.01,pts[j][0]-pts[j-1][0])));
      };
      if(lashes){
        const count=Math.max(8,Math.round(20*clamp(span/D*2,.5,1.2)));
        for(let n=0;n<count;n++){
          const v=(n+.4+.18*Math.sin(n*7.4))/count,u=left+span*(.13+.86*v),y=lid(u);
          const len=D*(.018+.064*v)*(.85+.19*Math.sin(n*3.84))*(.74+ext*.55),lean=.08+.8*v+.21*Math.sin(2.17*n);
          hair(M,c,pos(u,y),pos(u+lean*len,y-len*(1-.2*v)),pos(u+len*lean*.72,y-.24*len),Math.max(.25,D*.0035),.5+.42*v);
        }
        continue;
      }
      const x0=clamp(Math.floor(e.c[0]-c.x0-span-D*.2),0,c.w),x1=clamp(Math.ceil(e.c[0]-c.x0+span+D*.2),0,c.w);
      for(let y=0;y<c.h;y++)for(let x=x0;x<x1;x++){
        const i=y*c.w+x; if(cut[i]>.95)continue;
        const dx=x+.5+c.x0-e.c[0],dy=y+.5+c.y0-e.c[1];
        const u=(dx*g.ux+dy*g.uy)*sgn,v=-dx*g.uy+dy*g.ux,t=(u-left)/span;
        if(t<-.12||t>1.5)continue;
        const above=lid(u)-v;
        let m;
        if(liner){
          const tail=(u-end)/Math.max(.1,D*.16*ext);
          if(t<0||tail>1)continue;
          const thick=Math.max(.63,D*(.007+.018*clamp(t)))*smooth(0,.24,t);
          const d=t<=1?above-.48*thick:above-(.48*thick+tail*ext*D*(.066+.033*tail));
          m=clamp(.5+thick*.6*(1-clamp(tail))-Math.abs(d))*smooth(0,.12,t)*smooth(1,.69,tail);
        }else{
          const band=bell((t-.62)/.37)*smooth(-.05,.18,t)*smooth(1.35,.98,t);
          const outer=bell((t-.91)/.17);
          m=band*smooth(-.005,.016,above/D)*bell((above/D-.032)/.064)*(.57+.52*outer);
        }
        M[i]=Math.max(M[i],m);
      }
    }
    const col=hslRgb(shade(C,'shadow',18),.46,.39);
    for(let i=0;i<c.n;i++){
      const m=M[i]*(1-cut[i]); if(m<.002)continue;
      if(liner||lashes){
        const k=m*(liner?.8:.74)*smooth(9,55,c.Y[i])*clamp(D/55,.48,1);
        paint(out.d,i,c,[26,18,20],k);
      } else {
        const k=m*smooth(20,80,c.Y[i])*smooth(255,207,c.Y[i]);
        tint(out.d,i,c,col,.53*k,tmp,-.21*k*c.Y[i]);
      }
    }
    return out;
  }
  const eyeFx=Object.fromEntries(['liner','lashes','shadow'].map(k=>[k,(C,f)=>eyes(C,f,k)]));


  function brow(C,f) {
    const q=H.browRegion(C,f);if(!q)return null;
    const {c,R,Ff}=q,{lm,g}=f,D=g.D;
    const base=H.nb(c,c.Y,c.S,.05*Ff),fine=gaussFast(c.Y,c.w,c.h,Math.max(.6,D*.004));
    const M=new Float32Array(c.n),out=piece(c);
    for(const ids of [IDX.browL,IDX.browR]){
      const poly=polyOf(lm,ids);
      const at=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
      const path=(t,lower)=>{
        const j=Math.min(3,t*4|0);
        return lower?at(poly[5+j],poly[6+j],t*4-j):at(poly[4-j],poly[3-j],t*4-j);
      };
      if(D<46)continue;
      for(let i=0;i<46;i++){
        const t=(i+.48+.24*Math.sin(2.1*i))/46;
        const a=path(t,true),b=path(Math.min(1,t+.036+.098*t),false);
        const start=at(a,b,.21+.17*Math.sin(9*i)),end=at(a,b,.84+.16*Math.sin(i*4));
        hair(M,c,start,end,at(path(t,false),end,.45),.0028*D,.64*smooth(0,.15,t)*smooth(1,.88,t));
      }
    }
    const hue=shade(C,'brow',-1),col=hslRgb(hue,.28,.26),tmp=[0,0,0];
    for(let i=0;i<c.n;i++){
      if(R[i]<.005)continue;
      const k=R[i]*smooth(8,45,c.Y[i])*(.029+.19*smooth(3,32,base[i]-fine[i])+.18*M[i]);
      if(hue>=0)tint(out.d,i,c,col,k*1.62,tmp,-c.Y[i]*k);
      else paint(out.d,i,c,[19,14,13],k);
    }
    return out;
  }

  function blushRegion(C,f) {
    const {g,lm}=f,D=g.D,shape=options(opts(C)).blushShape;
    const [du,dv,sx,sy,slant]=[[0,0,.212,.158,.16],[.116,-.065,.265,.115,.5],[-.046,-.124,.26,.09,.085],[-.068,.007,.164,.165,0]][shape];
    const centers=[[50,205,-1],[280,425,1]].map(([a,b,s])=>{
      const p=P(lm,a),q=P(lm,b);
      return [mix(p[0],q[0],.4)+D*((du+.04)*g.ux*s-dv*g.uy),mix(p[1],q[1],.4)+D*((du+.04)*g.uy*s+dv*g.ux),s];
    });
    const c=local(C,centers,D*.65+2);if(!c)return null;
    const R=new Float32Array(c.n),cut=eyeCut(c,f,.05),skin=softSkin(c,D);
    for(let i=0;i<c.n;i++){
      if(cut[i]>.99||skin[i]<.01)continue;
      const x=i%c.w+c.x0+.5,y=(i/c.w|0)+c.y0+.5;
      let w=0;
      for(const [a,b,s] of centers){
        const u=((x-a)*g.ux+(y-b)*g.uy)*s/D,v=((y-b)*g.ux-(x-a)*g.uy)/D;
        w=Math.max(w,bell(u/sx)*bell((v+u*slant)/sy));
      }
      R[i]=w*(1-cut[i])*skin[i]*smooth(24,95,c.Y[i])*smooth(254,205,c.Y[i]);
    }
    return {c,R};
  }

  function basecoat(C,f){
    const g=f.g,D=g.D,oval=polyOf(f.lm,IDX.oval);
    const c=local(C,oval,.06*D);if(!c)return null;
    const mask=polyM(c,oval,.046*D),cut=eyeCut(c,f,.054),out=piece(c);
    const lip=polyM(c,polyOf(f.lm,IDX.lipsOut),.035*D);
    let r=0,b=0,w=0;
    for(let i=0;i<c.n;i++){
      const k=c.S[i]*mask[i]*(1-cut[i])*(1-lip[i])*smooth(25,80,c.Y[i])*smooth(250,212,c.Y[i]);
      mask[i]=k;
      if(k>.3){r+=(c.R[i]-c.Y[i])*k;b+=(c.B[i]-c.Y[i])*k;w+=k;}
    }
    if(w<10)return null;
    r/=w;b/=w;
    const small=gaussFast(c.Y,c.w,c.h,Math.max(.7,.009*D));
    for(let i=0;i<c.n;i++){
      if(mask[i]<.001)continue;
      const dr=clamp(r-(c.R[i]-c.Y[i]),-28,28),db=clamp(b-(c.B[i]-c.Y[i]),-28,28);
      const k=mask[i]*(1-.68*smooth(6,18,Math.abs(small[i]-c.Y[i])));
      const light=k*clamp((200-small[i])*.085,0,8);
      out.d[i*3]=k*dr*.53+light;
      out.d[i*3+1]=-k*(.299*dr+.114*db)*.53/.587+light;
      out.d[i*3+2]=k*db*.53+light;
    }
    return out;
  }


  const looks=[
    ['一键淡妆',0,0,0,{basecoat:25,lipc:46,blush:29,brow:22,eyeb:14,shadow:17,liner:20,lashes:25,hilite:12},{blush:353,shadow:22,brow:24}],
    ['韩系水光',5,3,2,{basecoat:40,lipc:67,blush:39,brow:27,eyeb:25,aegyo:38,shadow:29,liner:31,lashes:37,hilite:37},{blush:351,shadow:7,linerEnd:20}],
    ['欧美立体',1,1,1,{basecoat:35,lipc:78,blush:26,brow:56,eyeb:27,shadow:62,liner:64,lashes:72,hilite:48,contour:47},{blush:15,shadow:25,brow:25,linerEnd:69}],
    ['杂志高级',3,2,1,{basecoat:23,lipc:69,blush:21,brow:37,eyeb:14,shadow:39,liner:44,lashes:38,hilite:28,contour:37},{blush:17,shadow:22,brow:23,linerEnd:48}],
    ['复古港风',2,2,0,{basecoat:29,lipc:86,blush:30,brow:54,eyeb:15,shadow:42,liner:61,lashes:56,hilite:19,contour:28},{blush:3,shadow:15,brow:18,linerEnd:64}]
  ];
  const lipstickColor=i=>({lipc:swatches[i][1],sat:swatches[i][2],value:swatches[i][3]});
  const finishOf=i=>({finish:i,gloss:finishes[i][1],texture:finishes[i][2],edge:finishes[i][3],gradient:finishes[i][4]});
  function look(i) {
    const [,color,finish,blushShape,rt,more]=looks[i];
    return {rt,mkc:{...defaults,...lipstickColor(color),...finishOf(finish),blushShape,...more}};
  }

  return {tone,combineSkin,skinKeys,lipRegion,lipstick,defaults,options,variant,finishes,swatches,jawProfile,jawOn,jawPrims,looks,look,lipstickColor,finishOf,blushRegion,fx:{...jawFx,...eyeFx,brow,basecoat}};
});
