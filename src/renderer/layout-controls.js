(() => {
const $ = (id) => document.getElementById(id);
  const S24 = (p) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  if ($('ico')) $('ico').innerHTML = window.ORANGE_ICONS.layout || '🧩';

  const I_HOME = S24('<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>');
  const I_GRID = S24('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>');
  const I_PLUS = S24('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>');

  let customs = [];
  let customIcons = {};
  let hasDefault = true;

  const PICK = ['grid', 'home', 'star', 'heart2', 'bolt', 'fire', 'sun', 'moon', 'cloud', 'leaf', 'flower', 'tree', 'mount', 'wave',
    'gem', 'crown', 'camera', 'film', 'brush', 'palette', 'eye', 'feather', 'qp-layers', 'user', 'cup', 'glasses', 'hat', 'lips'];
  function iconSvg(k) {
    if (k === 'grid') return I_GRID;
    if (k === 'home') return I_HOME;
    const s = (window.PLIB_ICONS && window.PLIB_ICONS[k]) || (window.ORANGE_ICONS && window.ORANGE_ICONS[k]);
    return typeof s === 'string' && s.indexOf('<svg') >= 0 ? s : null;
  }
  const PICK_LIST = () => PICK.map((k) => ({ k, svg: iconSvg(k) })).filter((x) => x.svg);



  let tileDownAt = null;
  document.addEventListener('pointerdown', (e) => { tileDownAt = { x: e.screenX, y: e.screenY }; }, true);
  document.addEventListener('click', (e) => {
    if (tileDownAt && e.target.closest && e.target.closest('.sq')
        && Math.abs(e.screenX - tileDownAt.x) + Math.abs(e.screenY - tileDownAt.y) > 6) { e.stopPropagation(); e.preventDefault(); }
  }, true);

  function delBtn(onDel, title) {
    const del = document.createElement('span');
    del.className = 'del';
    del.textContent = '✕';
    del.title = title;
    del.addEventListener('click', async (e) => { e.stopPropagation(); await onDel(); });
    return del;
  }



  let armDef = null;
  function armSetDefault(el) {
    const nm = el.querySelector('.nm');
    if (armDef && armDef.el === el) {
      clearTimeout(armDef.t); armDef = null;
      window.orange.layoutSetDefault();
      return;
    }
    if (armDef) { clearTimeout(armDef.t); if (armDef.nm) armDef.nm.textContent = armDef.txt; }
    armDef = { el, nm, txt: nm ? nm.textContent : '', t: setTimeout(() => { if (armDef && armDef.nm) armDef.nm.textContent = armDef.txt; armDef = null; }, 2500) };
    if (nm) nm.textContent = '再右键=收录';
  }
  function render() {
    if (roller) roller.release();
    const box = $('tiles') || $('refsRow');
    box.innerHTML = '';


    if (hasDefault) {
      const def = document.createElement('div');
      def.className = 'sq slot tool-choice def';
      def.innerHTML = I_HOME + '<span class="nm label">默认布局</span>';
      def.title = '点击=切到默认布局 · 连点两下右键=用当前排布重新收录默认';
      def.addEventListener('click', () => window.orange.layoutApply('__default'));
      def.addEventListener('contextmenu', (e) => { e.preventDefault(); armSetDefault(def); });
      def.appendChild(delBtn(() => window.orange.layoutDelete('__default'), '删除默认布局'));
      box.appendChild(def);
    }


    customs.forEach((name) => {
      const t = document.createElement('div');
      t.className = 'sq slot tool-choice';
      t.innerHTML = iconSvg(customIcons[name]) || I_GRID;
      const nm = document.createElement('span');
      nm.className = 'nm label';
      nm.textContent = name;
      t.appendChild(nm);
      t.title = '切换到布局「' + name + '」';
      t.addEventListener('click', () => window.orange.layoutApply(name));
      t.appendChild(delBtn(() => window.orange.layoutDelete(name), '删除该布局'));
      box.appendChild(t);
    });


    const add = document.createElement('div');
    add.className = 'sq slot tool-choice';
    add.innerHTML = I_PLUS + '<span class="nm label">存当前</span>';
    add.title = '点击=把当前排布保存为自定义布局 · 连点两下右键=收录为默认布局';

    add.addEventListener('click', async () => {

      const r = await window.orange.inputPop({ placeholder: '布局名称（最多12字）', maxLength: 12, icons: PICK_LIST(), icon: 'grid' });
      const name = r && typeof r === 'object' ? r.text : r;
      if (name) await window.orange.layoutSave(r && typeof r === 'object' && r.icon ? { name, icon: r.icon } : name);
    });
    add.addEventListener('contextmenu', (e) => { e.preventDefault(); armSetDefault(add); });
    box.appendChild(add);
    for (const tile of box.querySelectorAll('.sq')) { tile.dataset.pass = ''; tile.dataset.toolTip = tile.querySelector('.nm')?.textContent || '布局'; tile.removeAttribute('title'); }
    if (roller) roller.reload();
  }
  let roller = null;

  async function refresh() {
    const r = await window.orange.layoutList();
    customs = r.custom || [];
    customIcons = (r && r.icons) || {};
    hasDefault = !!r.hasDefault;
    render();
    if (document.body.classList.contains("drawer")) window.orange.sleeveDrawer("layout", "refresh");
  }


  if (window.ORANGE_ROLLER) roller = window.ORANGE_ROLLER.mount($('tiles'), { narrowWhen: (aw, ah) => aw < 64 * 2 + 8 && !window.ORANGE_ROLLER.isTall(aw, ah) });
  refresh();
  window.orange.onLayoutsChanged(refresh);

})();
