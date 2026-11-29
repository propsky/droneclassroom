// 頂列收合（跨裝置）：不靠寫死的視窗斷點，直接量「頂列內容是否超出」。
// 頂列是三欄格線（左：品牌＋模式｜中：目前關卡｜右：房間、動作、設定、頭像），
// 中間的關卡名會自己截斷；左右兩欄還是塞不下時才逐級收：
//   L1 body.header-compact：品牌只剩「C.」、房間標籤只剩房碼
//   L2 body.header-tight：關卡膠囊只剩關卡編號、計時去掉圖示、兩組切換鈕內距縮小
// 常用以外的開關一律在「設定」面板裡（本檔也負責開合），所以頂列不再把按鈕搬來搬去。

const $ = (id: string): HTMLElement | null => document.getElementById(id);

const LEVELS = ['header-compact', 'header-tight'] as const;

export function initHeaderOverflow(): void {
  const header = $('header');
  const more = $('header-more');
  const moreBtn = $('header-more-btn');
  const panel = $('header-more-panel');
  if (!header || !more || !moreBtn || !panel) return;

  const body = document.body;

  const overflowing = (): boolean => {
    // 頂列本身被撐寬（grid 軌超出）或內容超出頂列，都算塞不下
    if (header.scrollWidth > header.clientWidth + 1) return true;
    const limit = Math.min(header.getBoundingClientRect().right, document.documentElement.clientWidth);
    const pad = parseFloat(getComputedStyle(header).paddingRight) || 0;
    for (const sel of ['.header-left', '.header-center', '.header-right', '#portrait-menu-btn']) {
      const el = header.querySelector<HTMLElement>(sel);
      if (!el || el.offsetParent === null) continue;
      if (el.getBoundingClientRect().right > limit - pad + 1) return true;
      if (el.scrollWidth > el.clientWidth + 1) return true;
    }
    return false;
  };

  /** 關卡名被截斷（還塞得下，但學生看不全目前在哪一關） */
  const nameTruncated = (): boolean => {
    const name = $('level-current-name');
    return !!name && name.offsetParent !== null && name.scrollWidth > name.clientWidth + 1;
  };

  /** 冪等重排：每次都從完整狀態量起，不夠再逐級收（L1 也為了讓關卡名完整顯示） */
  const relayout = (): void => {
    LEVELS.forEach((c) => body.classList.remove(c));
    if (!overflowing() && !nameTruncated()) return;
    body.classList.add(LEVELS[0]);
    if (overflowing()) body.classList.add(LEVELS[1]);
  };

  let scheduled = false;
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      relayout();
    });
  };

  // 觸發來源 1：頂列（= 視窗寬）與各欄實際寬度變化（進房出現房碼、按鈕改字、換關卡名）
  const ro = new ResizeObserver(schedule);
  ro.observe(header);
  header.querySelectorAll<HTMLElement>('.header-left, .header-right, .header-center').forEach((el) => ro.observe(el));
  window.addEventListener('resize', schedule);

  // 觸發來源 2：body class 變化（直式切換、模式切換）。忽略自己掛的收合 class，避免互相觸發。
  const bodyClassKey = (): string =>
    Array.from(body.classList)
      .filter((c) => !(LEVELS as readonly string[]).includes(c))
      .sort()
      .join(' ');
  let lastBodyKey = bodyClassKey();
  new MutationObserver(() => {
    const key = bodyClassKey();
    if (key === lastBodyKey) return;
    lastBodyKey = key;
    schedule();
  }).observe(body, { attributes: true, attributeFilter: ['class'] });

  // 「設定」面板開合 + 點外面／Esc 關閉（與關卡選單同款行為）
  const setOpen = (open: boolean): void => {
    more.classList.toggle('open', open);
    moreBtn.setAttribute('aria-expanded', String(open));
  };
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(!more.classList.contains('open'));
  });
  document.addEventListener('click', (e) => {
    if (more.classList.contains('open') && !more.contains(e.target as Node)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && more.classList.contains('open')) setOpen(false);
  });

  relayout();
}
