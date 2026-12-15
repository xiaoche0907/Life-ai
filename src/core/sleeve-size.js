


module.exports = function sleeveSize(width, height, zoom, count, orientation, ui = {}) {
  const z = Math.max(.1, Number(zoom) || 1);
  const vertical = orientation === 'vertical';


  const labelTile=ui.sideLabels===false?24:Math.max(44,Math.ceil(50*(Number(ui.fontScale)||100)/100/Math.min(1,z)+12));
  const minCross=Math.max(68,Math.ceil((40+labelTile)*z)),minTile=Math.max(labelTile,Math.floor(minCross/z)-40);
  const minExtra=Math.max(0,minTile*.1-9);
  const length=Math.max(Math.ceil((76+2.35*minTile+minExtra)*z),Math.round(vertical?height:width));


  const budget=Math.floor(length/z),availableTile=(budget-76)/2.35;
  const maxTile=availableTile>90?(budget-67)/2.45:availableTile;
  const cross=Math.max(minCross,Math.min(Math.round(vertical?width:height),Math.floor((maxTile+40)*z)));
  const w=vertical?cross:length,h=vertical?length:cross;
  const tile = Math.max(24, Math.floor((vertical?w:h) / z) - 40);
  const extra=Math.max(0,(cross/z-40-tile*.8)/2-9);
  const max = Math.ceil((69 + 7*count + (count+1.35)*tile + extra) * z);
  return vertical ? [w,Math.min(h,max)] : [Math.min(w,max),h];
};
module.exports.folded = function foldedSize(width, height, zoom, orientation) {
  const z = Math.max(.1, Number(zoom) || 1), vertical = orientation === 'vertical';
  const cross = Math.round(vertical ? width : height);
  const tile=Math.max(24,Math.floor(cross/z)-40);
  const inset=Math.max(0,(cross/z-40-tile*.8)/2);
  const length = Math.ceil((40 + 1.11 * Math.max(24, cross / z - 40) + inset) * z);
  return vertical ? [cross, length] : [length, cross];
};
