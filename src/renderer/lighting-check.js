import {canvas2d} from './lighting-view.js';

function solve(data){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./lighting-flow.js',import.meta.url));
    const end=()=>{clearTimeout(timer);worker.terminate();};
    const timer=setTimeout(()=>{end();reject(Error('底图核对超时，请重试'));},12000);
    worker.onmessage=e=>{end();resolve(e.data);};
    worker.onerror=()=>{end();reject(Error('无法核对底图，请重新读取'));};
    worker.postMessage(data,[data.reference.buffer,data.current.buffer,data.mask.buffer]);
  });
}
export async function verifyPortrait(api,id,original,view){
  if(!api.studioCheckLight||!id||!view?.portrait)return '';
  async function read(full){
    const r=await api.studioCheckLight({id,full});
    if(!r.ok)throw Error(r.error);
    return createImageBitmap(new Blob([r.bytes],{type:'image/png'}));
  }
  const small=await read(false);
  const scale=Math.min(1,1024/Math.max(original.width,original.height));
  const dim=v=>Math.max(32,Math.round(v*scale/16)*16);
  const width=dim(original.width),height=dim(original.height);
  const canvas=canvas2d(width,height),g=canvas.getContext('2d',{willReadFrequently:true});
  const gray=image=>{
    g.clearRect(0,0,width,height);g.imageSmoothingQuality='high';
    g.drawImage(image,0,0,width,height);
    const pix=g.getImageData(0,0,width,height).data,out=new Uint8Array(width*height);
    for(let i=0,j=0;i<out.length;i++,j+=4)out[i]=(54*pix[j]+183*pix[j+1]+19*pix[j+2])>>8;
    return out;
  };
  let result;
  try{
    result=await solve({width,height,reference:gray(original),current:gray(small),mask:gray(view.maps[2])});
  }finally{small.close();canvas.width=canvas.height=1;}
  if(result.state==='uncertain')throw Error('当前 PS 人物与草稿差异过大，无法可靠对齐。请重新读取 PS 画面');
  if(result.state==='same'){
    if(view.registration)view.registerPhoto(original,null);
    return '';
  }
  const latest=await read(true);
  if(latest.width!==original.width||latest.height!==original.height){
    latest.close();throw Error('PS 取图区域已变，请重新读取');
  }
  view.registerPhoto(latest,result);
  return '已对齐当前 PS 人物';
}

