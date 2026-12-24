/* The tab bar's bubble, on a phone and a computer alike: the pill behind the open tab slides to the tab you pick, and can be held and dragged along the bar.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── the sums, testable without a page (test/tab-drag.test.js) ──
   spans: each showing tab as {left,width}, in bar order, measured inside the bar's scrolling content */
// which tab the bubble is over: the one whose middle is nearest the bubble's middle
function tabDragPick(spans,mid){
  let best=-1, gap=Infinity;
  for(let i=0;i<spans.length;i++){
    const g=Math.abs(spans[i].left+spans[i].width/2-mid);
    if(g<gap){ gap=g; best=i; }
  }
  return best;
}
// the bubble stays on the bar: no further left than the first tab, no further right than the last
function tabDragClamp(left,spans,width){
  if(!spans.length)return left;
  const last=spans[spans.length-1];
  return Math.max(spans[0].left,Math.min(last.left+last.width-width,left));
}
// held near an end of a bar with more tabs than fit: how far the bar scrolls this frame (faster the nearer the end)
function tabDragEdgeScroll(x,barWidth){
  const zone=40;
  if(x<zone)return -Math.ceil((zone-x)/5);
  if(x>barWidth-zone)return Math.ceil((x-(barWidth-zone))/5);
  return 0;
}
if(typeof module!=='undefined'&&module.exports)module.exports={ tabDragPick:tabDragPick, tabDragClamp:tabDragClamp, tabDragEdgeScroll:tabDragEdgeScroll };

if(typeof document!=='undefined')(function(){
  const bar=document.querySelector('.tabs'); if(!bar)return;
  const bubble=document.createElement('span'); bubble.className='tab-bubble'; bubble.setAttribute('aria-hidden','true');
  bar.insertBefore(bubble,bar.firstChild);
  const shown=function(){ return Array.prototype.filter.call(bar.querySelectorAll('.tab'),function(t){ return t.offsetWidth>0; }); };
  let drag=null, swallowUntil=0, follow=false; // follow: tab-slide.js has the bubble, part way between two tabs

  // put the bubble behind the open tab; it slides there unless told to jump (a resize, the first draw)
  function place(jump){
    if(drag||follow)return;
    const act=bar.querySelector('.tab.active');
    if(!act||!act.offsetWidth){ if(bar.classList.contains('has-bubble'))bar.classList.remove('has-bubble'); return; }
    if(jump)bubble.style.transition='none';
    bubble.style.top=act.offsetTop+'px';
    bubble.style.width=act.offsetWidth+'px'; bubble.style.height=act.offsetHeight+'px';
    bubble.style.setProperty('--x',act.offsetLeft+'px');
    if(!bar.classList.contains('has-bubble'))bar.classList.add('has-bubble');
    if(jump){ void bubble.offsetWidth; bubble.style.transition=''; }
  }

  // one frame of a drag: the bubble under the finger, the tab it is over lit, a tick each time that changes
  function step(){
    if(!drag||!drag.moved)return;
    const r=bar.getBoundingClientRect(), by=tabDragEdgeScroll(drag.x-r.left,r.width), before=bar.scrollLeft;
    if(by)bar.scrollLeft+=by;
    const tabs=shown(), spans=tabs.map(function(t){ return {left:t.offsetLeft,width:t.offsetWidth}; }), w=bubble.offsetWidth;
    const left=tabDragClamp(drag.left0+(drag.x-drag.x0)+(bar.scrollLeft-drag.scroll0),spans,w);
    bubble.style.setProperty('--x',left+'px');
    const over=tabs[tabDragPick(spans,left+w/2)];
    if(over&&over!==drag.over){
      if(drag.over)drag.over.classList.remove('drag-over');
      over.classList.add('drag-over'); drag.over=over;
      bubble.style.width=over.offsetWidth+'px';
      buzz('tab');
    }
    drag.raf=by&&bar.scrollLeft!==before?requestAnimationFrame(step):0; // keeps scrolling while held at an end
  }

  bar.addEventListener('pointerdown',function(e){
    const t=e.target.closest&&e.target.closest('.tab');
    if(drag||!t||!t.classList.contains('active')||!bar.classList.contains('has-bubble'))return; // only the bubble is picked up; anywhere else scrolls the bar
    if(getComputedStyle(bar).flexDirection==='column')return; // a wide window: the tabs run down the side, and a drag along a row has nowhere to go
    if(e.pointerType==='mouse'&&e.button!==0)return;
    drag={id:e.pointerId,tab:t,over:t,x0:e.clientX,x:e.clientX,scroll0:bar.scrollLeft,left0:t.offsetLeft,moved:false,raf:0};
    bubble.classList.add('held'); // swells a little under the finger
  });
  bar.addEventListener('pointermove',function(e){
    if(!drag||e.pointerId!==drag.id)return;
    drag.x=e.clientX;
    if(!drag.moved){
      if(Math.abs(e.clientX-drag.x0)<6)return; // a tap that wobbled is still a tap
      drag.moved=true;
      try{ bar.setPointerCapture(e.pointerId); }catch(err){}
      bar.classList.add('dragging'); drag.tab.classList.add('drag-over');
      buzz('grab');
    }
    e.preventDefault();
    if(!drag.raf)step();
  });
  function end(e,cancelled){
    if(!drag||e.pointerId!==drag.id)return;
    const d=drag; drag=null;
    if(d.raf)cancelAnimationFrame(d.raf);
    bubble.classList.remove('held'); bar.classList.remove('dragging');
    d.tab.classList.remove('drag-over'); d.over.classList.remove('drag-over');
    if(!d.moved)return;
    swallowUntil=Date.now()+400; // the finger lifting is also a tap on the tab it started on
    if(!cancelled&&d.over!==d.tab)d.over.click(); // the tab's own click: its buzz and whatever else a tap on it does
    else buzz('tick');                            // let go where it started: it settles back
    place();                                      // springs into the slot
  }
  bar.addEventListener('pointerup',function(e){ end(e,false); });
  bar.addEventListener('pointercancel',function(e){ end(e,true); });
  document.addEventListener('click',function(e){
    if(!e.isTrusted||Date.now()>swallowUntil||!bar.contains(e.target))return;
    swallowUntil=0; e.stopPropagation(); e.preventDefault();
  },true);

  // tab-slide.js, while a finger drags the page across: the bubble sits that far (p, 0 to 1) from tab a to tab b,
  // jumping there, or sliding if glide is set. Called with no tab it is let go, and settles behind the open tab.
  window.tabBubbleFollow=function(a,b,p,glide){
    if(!a||!b){ if(!follow)return; follow=false; bubble.style.transition=''; place(); return; }
    if(drag||!bar.classList.contains('has-bubble'))return;
    follow=true; bubble.style.transition=glide?'':'none';
    bubble.style.setProperty('--x',(a.offsetLeft+(b.offsetLeft-a.offsetLeft)*p)+'px');
    bubble.style.width=(a.offsetWidth+(b.offsetWidth-a.offsetWidth)*p)+'px';
  };

  new MutationObserver(function(){ place(); }).observe(bar,{attributes:true,subtree:true,attributeFilter:['class','hidden']}); // another tab opened, or one switched off
  window.addEventListener('resize',function(){ place(true); });
  window.addEventListener('load',function(){ place(true); });
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){ place(true); });
  place(true);
})();
