(() => {
  const menu = document.createElement('div');
  menu.id = 'cardMenu';
  menu.className = 'card-menu';
  menu.setAttribute('popover', 'auto');
  menu.setAttribute('role', 'menu');
  menu.dataset.pass = '';
  document.body.append(menu);

  let trigger = null;
  let pressedTrigger = null;
  document.addEventListener('pointerdown', (e) => {

    pressedTrigger = menu.matches(':popover-open') && trigger?.contains(e.target) ? trigger : null;
  }, true);
  function close() {
    if (menu.matches(':popover-open')) menu.hidePopover();
    trigger?.setAttribute('aria-expanded', 'false');
    trigger = null;
  }
  menu.addEventListener('toggle', () => { if (!menu.matches(':popover-open')) close(); });
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...menu.querySelectorAll('button:not(:disabled)')];
    if (!items.length) return;
    e.preventDefault();
    const index = items.indexOf(document.activeElement);
    items[(index + (e.key === 'ArrowDown' ? 1 : items.length - 1) + items.length) % items.length].focus();
  });
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
  window.closeCardMenu = close;
  window.showCardMenu = (anchor, items, point) => {
    const toggling = !point && (pressedTrigger === anchor || (trigger === anchor && menu.matches(':popover-open')));
    pressedTrigger = null;
    close();
    if (toggling) return;
    trigger = point ? null : anchor;
    trigger?.setAttribute('aria-expanded', 'true');
    menu.setAttribute('aria-label', point ? '结果操作' : anchor.getAttribute('aria-label') || '选项');
    menu.replaceChildren(...items.map((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'card-menu-item' + (item.selected ? ' on' : '');
      button.textContent = item.label;
      button.title = item.title || '';
      button.disabled = !!item.disabled;
      button.setAttribute('role', item.selected === undefined ? 'menuitem' : 'menuitemradio');
      if (item.selected !== undefined) button.setAttribute('aria-checked', String(item.selected));
      button.addEventListener('click', () => { close(); item.run(); });
      return button;
    }));
    menu.showPopover();
    const card = document.getElementById('card').getBoundingClientRect();
    const target = anchor.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    const left = point?.clientX ?? target.left;
    let top = point?.clientY ?? target.bottom + 4;
    if (top + height > card.bottom - 5) top = (point?.clientY ?? target.top) - height - 4;
    menu.style.left = Math.max(card.left + 5, Math.min(left, card.right - width - 5)) + 'px';
    menu.style.top = Math.max(card.top + 5, Math.min(top, card.bottom - height - 5)) + 'px';
    (menu.querySelector('button.on:not(:disabled)') || menu.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  };
})();
