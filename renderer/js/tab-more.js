/* The tab bar on a computer, in a window too narrow for the sidebar (521 to 999px wide): the tabs that fit stay in
   the bar and the rest go under a More button at its end, so the bar never scrolls or cuts a name off. The open tab
   always stays in the bar. A wide window shows every tab down the left side instead and a phone keeps its own bar
   (styles.css); this file does nothing there.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── which tabs stay in the bar, testable without a page (test/tab-more.test.js) ──
   widths: each tab's own width in bar order; room: the bar's width; moreW: the More button's width; active: the
   open tab's place in widths (-1 for none); gap: the space between two tabs. Returns true for each tab that stays. */
function tabMoreFit(widths,room,moreW,active,gap){
  const n=widths.length, keep=widths.map(function(){ return true; });
  let all=0; widths.forEach(function(w,i){ all+=w+(i?gap:0); });
  if(all<=room)return keep;
  let left=room-moreW; // More takes its place first, then the open tab, then the others in order until one does not fit
  for(let i=0;i<n;i++)keep[i]=false;
  if(active>=0&&active<n){ keep[active]=true; left-=widths[active]+gap; }
  for(let i=0;i<n;i++){
    if(i===active)continue;
    if(widths[i]+gap>left)break;
    keep[i]=true; left-=widths[i]+gap;
  }
  return keep;
}
if(typeof module!=='undefined'&&module.exports)module.exports={ tabMoreFit:tabMoreFit };

if(typeof document!=='undefined')(function(){
  const bar=document.querySelector('.tabs'); if(!bar||!window.matchMedia)return;
  const narrow=window.matchMedia('(min-width:521px) and (max-width:999px)');
  const more=document.createElement('button');
  more.type='button'; more.className='tab-more-btn'; more.hidden=true;
  more.setAttribute('aria-haspopup','menu'); more.setAttribute('aria-expanded','false');
  more.innerHTML='<svg class="tab-ico" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg><span class="tab-name">More</span>';
  bar.appendChild(more);
  let menu=null, queued=0;
  const tabsOn=function(){ return [].filter.call(bar.querySelectorAll('.tab'),function(t){ return !t.hidden&&!t.classList.contains('tab-off'); }); };

  function closeMenu(){
    if(!menu)return;
    menu.remove(); menu=null; more.setAttribute('aria-expanded','false');
  }
  function openMenu(){
    closeMenu();
    const over=tabsOn().filter(function(t){ return t.classList.contains('tab-over'); });
    if(!over.length)return;
    menu=document.createElement('div'); menu.className='tab-more-menu'; menu.setAttribute('role','menu'); menu.setAttribute('aria-label','More tabs');
    over.forEach(function(t){
      const b=document.createElement('button'); b.type='button'; b.className='tab-more-item'; b.setAttribute('role','menuitem');
      const ico=t.querySelector('.tab-ico'); if(ico)b.appendChild(ico.cloneNode(true));
      const name=document.createElement('span'); name.textContent=(t.querySelector('.tab-name')||t).textContent.trim(); b.appendChild(name);
      if(t.classList.contains('busy'))b.classList.add('busy'); // the Agent is working: the same dot as on its tab
      b.addEventListener('click',function(){ closeMenu(); t.click(); });
      menu.appendChild(b);
    });
    document.body.appendChild(menu);
    const r=more.getBoundingClientRect();
    menu.style.top=(r.bottom+6)+'px';
    menu.style.left=Math.max(8,Math.min(r.right-menu.offsetWidth,window.innerWidth-menu.offsetWidth-8))+'px';
    more.setAttribute('aria-expanded','true');
    menu.firstChild.focus();
  }
  more.addEventListener('click',function(e){ e.stopPropagation(); if(menu)closeMenu(); else openMenu(); });
  document.addEventListener('pointerdown',function(e){ if(menu&&!menu.contains(e.target)&&!more.contains(e.target))closeMenu(); });
  document.addEventListener('keydown',function(e){
    if(!menu)return;
    if(e.key==='Escape'){ closeMenu(); more.focus(); return; }
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    const items=[].slice.call(menu.children), at=items.indexOf(document.activeElement);
    e.preventDefault(); items[(at+(e.key==='ArrowDown'?1:items.length-1))%items.length].focus();
  });

  // measure the tabs at their own widths, then mark the ones that go under More
  function layout(){
    queued=0;
    watch.disconnect(); // this function's own class changes are not news
    const tabs=tabsOn();
    [].forEach.call(bar.querySelectorAll('.tab.tab-over'),function(t){ t.classList.remove('tab-over'); });
    if(!narrow.matches||!bar.offsetWidth){ more.hidden=true; closeMenu(); }
    else{
      if(bar.lastElementChild!==more)bar.appendChild(more); // the tab order was changed (tab-picker.js): More stays last
      bar.classList.add('tab-measure'); more.hidden=false;
      const cs=getComputedStyle(bar), gap=parseFloat(cs.columnGap)||0;
      const room=bar.clientWidth-(parseFloat(cs.paddingLeft)||0)-(parseFloat(cs.paddingRight)||0);
      const widths=tabs.map(function(t){ return t.offsetWidth; });
      const act=tabs.indexOf(bar.querySelector('.tab.active'));
      const keep=tabMoreFit(widths,room,more.offsetWidth+gap,act,gap);
      bar.classList.remove('tab-measure');
      let any=false;
      tabs.forEach(function(t,i){ if(!keep[i]){ t.classList.add('tab-over'); any=true; } });
      more.hidden=!any;
      if(!any)closeMenu();
    }
    watch.takeRecords();
    watch.observe(bar,{attributes:true,subtree:true,attributeFilter:['class','hidden']});
  }
  function soon(){ if(!queued)queued=requestAnimationFrame(layout); }
  const watch=new MutationObserver(soon); // another tab opened, or one switched on or off in Settings
  window.addEventListener('resize',function(){ closeMenu(); soon(); });
  window.addEventListener('load',soon);
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(soon);
  layout();
})();
