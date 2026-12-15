export function createDraft(mode,api,readControls){
  const key='studio.draft.v1.'+mode;
  const info=document.getElementById('draftInfo'),state=document.getElementById('draftState');
  let revision=null,timer,last='';
  function label(text,error){
    info.hidden=false;state.textContent=text;state.classList.toggle('error',!!error);
    info.title=error?.message||'自动保存在本机。每张打光卡各保留最近一次创作';
  }
  async function request(action,body){
    const r=await api.studioDraft({action,mode,...body});
    if(!r?.ok)throw Error(r?.error||'本地草稿不可用');
    return r;
  }


  function detach(){
    clearTimeout(timer);revision=null;last='';
  }
  function flush(){
    clearTimeout(timer);
    if(!revision)return;
    try{
      const data=JSON.stringify({revision,controls:readControls()});
      if(data!==last){localStorage.setItem(key,data);last=data;}
      label('已自动保存');
    }catch(e){label('参数保存失败',e);}
  }
  function changed(){
    if(!revision)return;
    clearTimeout(timer);timer=setTimeout(flush,180);
  }
  async function save(build){
    detach();label('正在保存…');
    try{
      const {meta,assets}=await build();
      const id=crypto.randomUUID();
      const bytes=new Uint8Array(await assets.arrayBuffer());
      await request('save',{bytes,capture:meta.capture,meta:{...meta,capture:undefined,mode,revision:id,controls:readControls()}});
      revision=id;flush();
    }catch(e){label('自动保存失败',e);}
  }
  async function restore(apply){
    let r;
    try{
      r=await request('load');
      if(!r.meta)return;
      label('正在恢复…');
      const m=r.meta;
      let saved;
      try{saved=JSON.parse(localStorage.getItem(key));}catch{}
      const controls=saved?.revision===m.revision?saved.controls:m.controls;
      await apply(m,controls,new Blob([r.bytes]),r.capture);
      revision=m.revision;label('已自动保存');
    }catch(e){
      if(r?.capture)api.studioRelease(r.capture);
      label('草稿恢复失败',e);
      throw e;
    }
  }
  async function clear(){
    await request('clear');
    detach();
    try{localStorage.removeItem(key);}catch{}
    info.hidden=true;
  }
  window.addEventListener('studio-deactivate',flush);
  window.addEventListener('blur',flush);
  window.addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
  return {changed,save,restore,clear,detach,flush};
}
