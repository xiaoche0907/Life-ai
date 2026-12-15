const { nativeImage } = require('electron');
const fs = require('node:fs/promises');

const roleNames={depth:'全景深度',normals:'表面法线',matte:'主体蒙版',plate:'干净背景',bgDepth:'背景深度'};
function rolesFor(mode){return mode==='space'?['depth','normals','matte','plate','bgDepth']:['depth','normals','matte','plate'];}
function labelFor(role,mode){return role==='plate'&&mode==='portrait'?'人物底色':roleNames[role];}
function guidance(mode, selected, only, references=[]) {
  const subject=selected?'the subject indicated by the supplied white-on-black selection guide':mode==='portrait'?'the entire visible person':'the main movable foreground object';
  const specs={
    depth:'Grayscale relative inverse depth of the ORIGINAL whole scene including the foreground. Near is bright, far is dark. Preserve continuous surface gradients.',
    normals:'RGB camera-space unit surface normals. Red is right, green is up, blue is toward camera. A front-facing plane is RGB (128,128,255).',
    matte:'Grayscale alpha matte of '+subject+'. White subject, black background, fractional coverage on hair and fine edges. Exclude cast shadows.',
    plate:mode==='portrait'?'Full-color diffuse albedo in neutral illumination. Preserve the same person, pose, features, hair and clothes.':'Full-color clean background plate. Remove only '+subject+' and inpaint behind it. Keep all other objects aligned.',
    bgDepth:'Inverse depth of the clean BACKGROUND after removing '+subject+'. Fill the entire hidden region. Use the SAME near/far scale as the original depth. Encode depth intensity in the GREEN channel ONLY: RGB (0,depth,0). No foreground silhouette. Preserve geometry outside the removed subject.',
  };
  const roles=only?[only]:rolesFor(mode);
  return [
    only?'Return exactly ONE standalone image for the missing pass.':'Return exactly '+(roles.length===5?'FIVE':'FOUR')+' separate full-resolution image files in ONE response, in this order.',
    'Use the first input as the original camera and canvas. Keep identical framing, projection, dimensions and padding. No collage, labels or captions.',
    ...references.map((r,i)=>'Additional input '+(i+2)+': '+r+'. Use as an aligned reference, never as a new camera.'),
    ...roles.map((r,i)=>(i+1)+'. '+specs[r]),
  ].join('\n');
}

function sample(image) {
  return image.resize({width:64,height:64,quality:'best'}).toBitmap();
}
function describe(pixels) {
  let gray=0,mid=0,white=0,black=0,normal=0,green=0,min=255,max=0;
  for(let i=0;i<pixels.length;i+=4) {
    const [b,g,r]=[pixels[i],pixels[i+1],pixels[i+2]];
    const light=(r+g+b)/3;
    if(Math.max(r,g,b)-Math.min(r,g,b)<18)gray++;
    if(light>26&&light<229)mid++;
    if(light>196)white++;
    if(light<60)black++;
    min=Math.min(min,light);max=Math.max(max,light);
    const length=Math.hypot(r-127.5,g-127.5,b-127.5);
    if(g>24 && r<g*.24 && b<g*.24)green++;
    if(b>146&&b>r+12&&length>91&&length<158)normal++;
  }
  const n=pixels.length/4;
  return {
    dark:max<16,
    green:green/n,
    gray:gray/n,
    plate:1-gray/n,
    depth:gray>.88*n&&max-min>16&&mid>.022*n ? gray/n+mid/n : -Infinity,
    normals:normal>.045*n ? 1+normal/n : -Infinity,
    matte:gray>.90*n&&white&&black&&mid<.32*n ? 2-mid/n : -Infinity,
  };
}
function overlap(a,b) {
  let union=0,intersection=0;
  for(let i=0;i<a.length;i+=4){
    const x=a[i]>127,y=b[i]>127;
    if(x||y)union++;if(x&&y)intersection++;
  }
  return union?intersection/union:0;
}
async function inspectFiles(files,{ratio,size},prior=[]) {
  const [a,b]=ratio.split(':').map(Number);
  const list=[...prior];
  for(const file of files) {
    const bytes=await fs.readFile(file),image=nativeImage.createFromBuffer(bytes);
    const {width,height}=image.getSize();
    if(!width||!height||Math.abs(Math.log(width/height/(a/b)))>.04)throw new Error('辅助图比例与输入不符，无法准确对齐');
    if(list.length&&(width!==list[0].width||height!==list[0].height))throw new Error('辅助图的像素尺寸不一致，已保留原场景');
    if(Math.max(width,height)<parseInt(size)*1024*.90)throw new Error('渠道实际返回 '+width+' × '+height+'，低于所选 '+size+' 档');
    const pixels=sample(image);
    if(list.some(x=>x.pixels.equals(pixels)))throw new Error('渠道返回了重复的辅助图');
    const k=128/Math.max(width,height);
    const preview=image.resize({width:Math.max(1,Math.round(width*k)),height:Math.max(1,Math.round(height*k))}).toDataURL();
    const stats=describe(pixels);
    if(stats.dark){
      const full=image.toBitmap();let peak=0;
      for(let i=0;i<full.length&&peak<=192;i+=4)peak=Math.max(peak,full[i],full[i+1],full[i+2]);
      stats.emptyMatte=peak<24;
      stats.tinyMatte=peak>192;
    }
    list.push({file,bytes,pixels,width,height,preview,...stats});
  }
  return list;
}
function foregroundContrast(map,mask,channel=0){
  if(!mask)return 0;
  let inside=0,outside=0,count=0;
  const pixels=map.pixels,m=mask.pixels;
  for(let y=1;y<63;y++)for(let x=1;x<63;x++){
    const i=(y*64+x)*4;
    if(m[i]<160)continue;
    for(const off of [-4,4,-256,256]){
      if(m[i+off]>90)continue;
      inside+=pixels[i+channel];outside+=pixels[i+off+channel];count++;
    }
  }
  return count?Math.max(-1,Math.min(1,(inside-outside)/(count*70))):0;
}
function roleScore(image,role,mode){
  if(role==='matte'&&mode==='portrait'&&(image.emptyMatte||image.tinyMatte))return 2;
  if(role==='bgDepth')return image.green>.12?3+image.green:image.gray>.91?1.1:-Infinity;
  if(role==='plate'){
    if(image.green>.6||image.normals>1.76||image.matte>1.97)return -Infinity;
    return .25+image.plate-(Number.isFinite(image.normals)?image.normals-1:0);
  }
  return image[role];
}


function matchesPlate(image,mask,photo){
  if(!photo||!image||!mask||image.gray<.88||Math.abs(foregroundContrast(image,mask))>.18)return false;
  let total=0,count=0,close=0;
  for(let i=0;i<photo.length;i+=4){
    if(mask.pixels[i]>24||photo[i+3]<240)continue;
    const diff=(Math.abs(photo[i]-image.pixels[i])+Math.abs(photo[i+1]-image.pixels[i+1])+Math.abs(photo[i+2]-image.pixels[i+2]))/3;
    total+=diff;count++;
    if(diff<16)close++;
  }
  return count>=128&&total/count<20&&close/count>.72;
}
async function identifyMaps(list,{mode='portrait',selection,review,known=[],photo}){
  const roles=rolesFor(mode),candidates=[];
  function assign(picks,score){
    if(picks.length===list.length){
      const maps=roles.map(role=>list[picks.indexOf(role)]);
      if(mode==='space'){
        const [depth,,mask,plate,bg]=maps;
        if(matchesPlate(plate,mask,photo))score+=3;
        if(matchesPlate(depth,mask,photo))score-=2;
        if(depth)score+=.7*foregroundContrast(depth,mask);
        if(bg&&bg.green<=.12)score-=.7*foregroundContrast(bg,mask);
      }
      candidates.push({picks,score,maps});
      return;
    }
    const i=picks.length;
    for(const role of roles){
      if(picks.includes(role)||(known[i]&&known[i]!==role))continue;
      const weight=roleScore(list[i],role,mode);
      if(Number.isFinite(weight))assign([...picks,role],score+weight);
    }
  }
  assign([],0);
  candidates.sort((a,b)=>b.score-a.score);
  if(!candidates.length)throw new Error('回图内容不符合所需辅助图类型，已保留原场景');
  let chosen=candidates[0];
  const possible=candidates.filter(c=>chosen.score-c.score<=.22);
  if(mode==='space'&&(!chosen.maps[4]||chosen.maps[4].green<=.12)){
    const swapped=chosen.picks.map(role=>role==='depth'?'bgDepth':role==='bgDepth'?'depth':role);
    const other=candidates.find(c=>c.picks.every((role,i)=>role===swapped[i]));
    const contrast=map=>map?foregroundContrast(map,chosen.maps[2]):0;
    if(other&&!possible.includes(other)&&contrast(chosen.maps[0])-contrast(chosen.maps[4])<.26)possible.push(other);
  }
  if(possible.length>1){
    if(!review)throw new Error('无法可靠区分辅助图类型，请核对回图');
    const selected=await review({
      images:list.map((f,i)=>({preview:f.preview,options:[...new Set(possible.map(c=>c.picks[i]))]})),
      roles:Object.fromEntries(roles.map(r=>[r,labelFor(r,mode)])),suggested:chosen.picks,
      choices:possible.map(c=>c.picks)
    });
    chosen=possible.find(c=>c.picks.every((r,i)=>selected?.[i]===r));
    if(!chosen)throw new Error('已取消辅助图确认，已保留原场景');
  }
  if(selection&&chosen.maps[2]&&!chosen.maps[2].emptyMatte&&overlap(sample(nativeImage.createFromBuffer(selection)),chosen.maps[2].pixels)<.42)throw new Error('返回蒙版与点选主体不符，已保留原场景');
  const [scene,,mask,,background]=chosen.maps;
  if(scene&&mask&&background&&foregroundContrast(scene,mask)>.42&&foregroundContrast(background,mask,1)>.42){
    let difference=0,n=0;
    for(let i=0;i<mask.pixels.length;i+=4)if(mask.pixels[i]>160){
      difference+=Math.abs(scene.pixels[i]-background.pixels[i+1]);n++;
    }
    if(n>=12&&difference/n<6)throw new Error('背景深度仍保留了前景主体，无法用于补全遮挡区域，已保留回图');
  }
  return {maps:chosen.maps,assigned:chosen.picks,missing:roles.filter(r=>!chosen.picks.includes(r))};
}
async function readMaps(files,options){
  const count=rolesFor(options.mode).length;
  if(files.length!==count)throw new Error('需要 '+count+' 张独立辅助图，渠道实际返回 '+files.length+' 张');
  return (await identifyMaps(await inspectFiles(files,options),options)).maps;
}
function usablePortraitMaps(mode,maps,selection){
  if(mode!=='portrait'||!maps[2]?.emptyMatte)return {bytes:maps.map(m=>m.bytes),scope:null};
  const {width,height}=maps[2];
  const mask=selection?nativeImage.createFromBuffer(selection):nativeImage.createFromBitmap(Buffer.from([255,255,255,255]),{width:1,height:1});
  const bytes=maps.map(m=>m.bytes);
  bytes[2]=mask.resize({width,height,quality:'best'}).toPNG();
  return {bytes,scope:selection?'selected':'full'};
}
module.exports={guidance,rolesFor,labelFor,inspectFiles,identifyMaps,readMaps,usablePortraitMaps,sample};
