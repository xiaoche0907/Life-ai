'use strict';


function registerLight(reference, current, width, height, mask) {
  const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
  let error=0,bad=0;
  for(let i=0;i<current.length;i++){
    const d=Math.abs(reference[i]-current[i]);
    error+=d;bad+=d>12;
  }
  if(error/current.length<1.5&&bad<current.length*.003)return {state:'same'};
  function half(a,w,h) {
    const b=new Float32Array(w*h/4);
    for(let i=0,j=0;j<h;j+=2)for(let x=0;x<w;x+=2){
      const k=j*w+x;b[i++]=(a[k]+a[k+1]+a[k+w]+a[k+w+1])*.25;
    }
    return b;
  }
  const pyramid=[];
  let a=reference,b=current,w=width,h=height;
  for(;;){
    pyramid.unshift({a,b,w,h});
    if(Math.max(w,h)<=112||Math.min(w,h)<=48||w%2||h%2)break;
    a=half(a,w,h);b=half(b,w,h);w/=2;h/=2;
  }
  const bilinear=(arr,w,h,x,y)=>{
    x=clamp(x,0,w-1.001);y=clamp(y,0,h-1.001);
    const u=x|0,v=y|0,k=v*w+u;
    x-=u;y-=v;
    return (1-y)*(arr[k]*(1-x)+arr[k+1]*x)+y*(arr[k+w]*(1-x)+arr[k+w+1]*x);
  };
  const patch=new Float32Array(81),scores=new Float32Array(1000);
  function search(a,b,w,h,x,y,u,v,range){
    let sum=0,ss=0,p=0;
    for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){
      const t=b[(y+j)*w+x+i];patch[p++]=t;sum+=t;ss+=t*t;
    }
    ss-=sum*sum/81;
    if(ss<240)return;
    for(let i=0;i<81;i++)patch[i]-=sum/81;
    const size=2*range+1,mx=Math.round(u)-range,my=Math.round(v)-range;
    let best=-10,index=-1;
    for(let iy=0,k=0;iy<size;iy++)for(let ix=0;ix<size;ix++,k++){
      const dx=mx+ix,dy=my+iy;
      let c=-10;
      if(x+dx>=4&&y+dy>=4&&x+dx<w-4&&y+dy<h-4){
        let s=0,q=0,d=0,p=0;
        for(let j=-4;j<=4;j++){
          let at=(y+dy+j)*w+x+dx-4;
          for(let i=0;i<9;i++){
            const t=a[at++];s+=t;q+=t*t;d+=patch[p++]*t;
          }
        }
        const norm=Math.max(1,q-s*s/81);
        c=d/Math.sqrt(norm*ss)-(.07/(range*range))*((dx-u)**2+(dy-v)**2);
      }
      scores[k]=c;
      if(c>best){index=k;best=c;}
    }
    if(best<.48)return;
    const j=index%size,i=Math.floor(index/size);
    const sub=n=>{
      const l=scores[index-n],r=scores[index+n];
      return l< -2||r< -2?0:clamp(.5*(r-l)/Math.max(1e-6,2*best-l-r),-.5,.5);
    };
    return [mx+j+(j&&j<size-1?sub(1):0),my+i+(i&&i<size-1?sub(size):0),clamp((best-.48)*2,0,1)**2];
  }
  let field;
  for(const {a,b,w,h} of pyramid){
    const coarse=!field,step=coarse?3:Math.max(w,h)>800?6:4;
    const cols=Math.max(3,Math.round(w/step)),rows=Math.max(3,Math.round(h/step)),n=cols*rows;
    const dx=new Float32Array(n),dy=new Float32Array(n),wt=new Float32Array(n);
    for(let j=0,k=0;j<rows;j++)for(let i=0;i<cols;i++,k++){
      const x=clamp(Math.floor((i+.5)*w/cols),4,w-5),y=clamp(Math.floor((j+.5)*h/rows),4,h-5);
      const predict=f=>coarse?0:2*bilinear(f,field.cols,field.rows,(x+.5)*field.cols/w-.5,(y+.5)*field.rows/h-.5);
      const u=predict(field?.dx),v=predict(field?.dy);
      const hit=search(a,b,w,h,x,y,u,v,coarse?Math.min(14,Math.ceil(Math.max(w,h)*.115)):3);
      dx[k]=hit?hit[0]:u;dy[k]=hit?hit[1]:v;wt[k]=hit?hit[2]:.01;
    }
    let X=dx,Y=dy;
    for(let pass=0;pass<3;pass++){
      const U=new Float32Array(n),V=new Float32Array(n);
      for(let j=0,k=0;j<rows;j++)for(let i=0;i<cols;i++,k++){
        let tx=0,ty=0,total=0;
        for(let r=Math.max(0,j-1);r<=Math.min(j+1,rows-1);r++)for(let c=Math.max(0,i-1);c<=Math.min(i+1,cols-1);c++){
          const idx=r*cols+c;
          const k2=((X[idx]-X[k])**2+(Y[idx]-Y[k])**2);
          const weight=(pass===0?wt[idx]:.08+wt[idx])*(r===j?2:1)*(c===i?2:1)/(1+k2/(coarse?6:3));
          tx+=X[idx]*weight;ty+=Y[idx]*weight;total+=weight;
        }
        const own=pass===0?0:wt[k]*.42;
        U[k]=tx/total*(1-own)+dx[k]*own;V[k]=ty/total*(1-own)+dy[k]*own;
      }
      X=U;Y=V;
    }
    field={dx:X,dy:Y,cols,rows};
  }


  const {dx,dy,cols,rows}=field;
  let count=0,err0=0,err1=0,flow=0,hits=0;
  for(let y=3;y<height-3;y+=3)for(let x=3;x<width-3;x+=3){
    const i=y*width+x;
    const at=f=>bilinear(f,cols,rows,(x+.5)*cols/width-.5,(y+.5)*rows/height-.5);
    const u=at(dx),v=at(dy);
    if(mask&&bilinear(mask,width,height,x+u,y+v)<90&&mask[i]<90)continue;
    if(x+u<3||y+v<3||x+u>=width-3||y+v>=height-3)continue;
    const gx=current[i+2]-current[i-2],gy=current[i+width*2]-current[i-width*2];
    const weight=Math.hypot(gx,gy);
    if(weight<12)continue;
    const cost=(u,v)=>{
      const sample=(a,b)=>bilinear(reference,width,height,x+u+a,y+v+b);
      const px=sample(2,0)-sample(-2,0),py=sample(0,2)-sample(0,-2);
      return Math.min(1,Math.hypot(gx-px,gy-py)/(weight+Math.hypot(px,py)));
    };
    const before=cost(0,0),after=cost(u,v);
    err0+=before;err1+=after;count++;flow+=Math.hypot(u,v);
    hits+=after<.3;
  }
  if(!count)return {state:'uncertain'};
  const stats={before:err0/count,after:err1/count,displacement:flow/count,hits:hits/count,count};
  if(stats.before<.14||stats.before<.29&&stats.after>stats.before*.84)return {state:'same',stats};
  if(stats.after>=.46||stats.hits<.44||stats.after>stats.before*.90||count<45)return {state:'uncertain',stats};
  return {state:'aligned',stats,...field,width,height};
}
if(typeof module==='object')module.exports=registerLight;
else self.onmessage=({data:{reference,current,width,height,mask}})=>{
  const r=registerLight(reference,current,width,height,mask);
  self.postMessage(r,r.dx?[r.dx.buffer,r.dy.buffer]:[]);
};
