/* The options the Agent found for a task (products, places, links), as picture cards in the open task's panel:
   photo, blurb, link, share, watch the price, and one tap to choose. buildPanel calls it (task-panel.js).
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

// t: the task; panel: its open panel, added to; agentBusy: the Agent is working on it now, so a pick adds to what he already sent
function panelOptions(t,panel,agentBusy){
  if(taskWs(t)==='agent'&&Array.isArray(t.options)&&t.options.length){
    const grid=el('div','agent-opts');
    const canPick=!t.done;
    const opts=t.options.slice(0,10);
    opts.forEach(function(o,i){
      const label=String(o.label||('Option '+(i+1)));
      const card=el('div','agent-opt'+(t.reply&&t.reply.indexOf(label)!==-1?' picked':''));
      // no picture (or one that won't load): a tile with the site's name, so every card's text lines up
      const noPic=function(){ return el('div','opt-nopic',o.url?siteName(o.url):label.charAt(0)); };
      if(o.image&&/^https:\/\//i.test(String(o.image))){ const im=document.createElement('img'); im.src=o.image; im.alt=label; im.loading='lazy'; im.referrerPolicy='no-referrer'; im.addEventListener('error',function(){ im.replaceWith(noPic()); });
        // a wide page banner fills the frame; a product shot stays whole on white
        im.addEventListener('load',function(){ if(im.naturalWidth>im.naturalHeight*1.25)im.classList.add('wide'); });
        im.title='Click to enlarge'; im.addEventListener('click',function(e){ e.stopPropagation(); openLightbox(opts,i); }); card.appendChild(im); }
      else card.appendChild(noPic());
      card.appendChild(el('div','opt-label',(i+1)+'. '+label));
      if(o.desc)card.appendChild(el('div','opt-desc',String(o.desc)));
      const metaBits=[o.price,o.rating].filter(Boolean);
      if(metaBits.length)card.appendChild(el('div','opt-meta',metaBits.join(' · ')));
      const btns=el('div','opt-btns');
      const store=buyStoreOf(o), kind=store?'order':isTicketSite(o.url)?'tickets':optionKind(o.url);
      if(o.url){ const ob=el('button','opt-open',siteName(o.url)+' ↗'); ob.addEventListener('click',function(){ openExternal(String(o.url)); }); btns.appendChild(ob);
        const sb=el('button','opt-share'); sb.innerHTML=SHARE_ICON; sb.title='Send this link to someone'; sb.setAttribute('aria-label','Share link'); sb.addEventListener('click',function(e){ e.stopPropagation(); shareLink(o.url,sb); }); btns.appendChild(sb);
        // email the link to yourself (the desktop sends it; nothing is picked or bought);
        // not when "Send me link" below already does exactly that
        if(!(canPick&&kind==='link')){ const mb=el('button','opt-share'); mb.innerHTML=MAIL_ICON; mb.title='Email this link to yourself'; mb.setAttribute('aria-label','Email to myself');
        mb.addEventListener('click',function(e){ e.stopPropagation(); t.buyEmail={label:label,url:String(o.url),price:o.price||null,rating:o.rating||null,image:(o.image&&/^https:\/\//i.test(String(o.image)))?String(o.image):null,kind:'link',at:Date.now()}; agentSay(t,'sys','Emailing you the link to '+label+'.'); if(typeof linkEmailPick==='function')linkEmailPick(t); buzz('send'); touch(); });
        btns.appendChild(mb); }
        // something with a price: watch it, and the Agent says when it drops (triggers.js watchPriceFrom; a computer looks)
        if((o.price||kind==='order'||kind==='buy')&&typeof triggerCanWatch==='function'&&triggerCanWatch()){ const wb=el('button','opt-share'); wb.innerHTML=PRICE_ICON; wb.title='Watch the price: tell me when it drops'; wb.setAttribute('aria-label','Watch price');
          wb.addEventListener('click',function(e){ e.stopPropagation(); watchPriceFrom(o,label); });
          btns.appendChild(wb); } }
      if(canPick&&isLegionTask(t)){
        const booked=(t.bookedFrom||[]).indexOf(label)!==-1;
        const bb=el('button','opt-pick',booked?'Booking…':'Book this'); bb.disabled=booked;
        bb.title='Finds times and prices, and asks before paying';
        bb.addEventListener('click',function(e){ e.stopPropagation(); bookFromLegion(t,o,label); });
        btns.appendChild(bb);
      }
      else if(canPick){
        const pb=el('button','opt-pick',kind==='print'?'Print this':kind==='link'?'Send me link':(kind==='order'||kind==='tickets')?'Buy this':'Choose this');
        pb.title=kind==='print'?'Picks this model and emails it to you to print':kind==='link'?'Picks this and emails you the link':kind==='buy'?'Picks this and emails you the link to buy it':kind==='order'?'The Agent gets the '+store+' order ready and shows it to you; it’s only placed after you reply yes':kind==='tickets'?'Shows you the total. Only bought after your yes':'Picks this option';
        pb.addEventListener('click',function(){ const pick=(kind==='print'?'I’ll print option ':'I choose option ')+(i+1)+': '+label+(kind==='order'?'. Buy it on '+store+'.':kind==='tickets'?'. Book it.':''); t.reply=(agentBusy&&t.reply)?t.reply+'\n'+pick:pick; agentSay(t,'you',pick); buzz('send'); if(t.status!=='working')t.status='queued'; delete replyDrafts[t.id]; saveDrafts();
          // stores it orders from, and ticket sites: The Agent builds the order and asks for a yes before placing it
          if(kind==='order')agentSay(t,'sys','Getting the '+store+' order ready. You’ll see it before anything is bought.');
          else if(kind==='tickets')agentSay(t,'sys','Getting the booking ready. You’ll see the total first.');
          // other links: stage an email with it — the desktop sends it (never orders anything)
          else if(o.url){ t.buyEmail={label:label,url:String(o.url),price:o.price||null,rating:o.rating||null,image:(o.image&&/^https:\/\//i.test(String(o.image)))?String(o.image):null,at:Date.now()}; if(kind!=='buy')t.buyEmail.kind=kind; agentSay(t,'sys',kind==='print'?'Emailing you the model to print.':kind==='link'?'Emailing you the link.':'Emailing you the link to buy this.'); if(typeof linkEmailPick==='function')linkEmailPick(t); }
          touch(); });
        btns.appendChild(pb);
      }
      card.appendChild(btns);
      grid.appendChild(card);
    });
    const wrap=el('div','opts-wrap');
    wrap.appendChild(grid);
    if(opts.length>3){
      // arrows + "1–3 of N": one click pages by the three visible cards
      const prev=el('button','opts-arrow prev','‹'), next=el('button','opts-arrow next','›');
      prev.setAttribute('aria-label','Previous options'); next.setAttribute('aria-label','More options');
      const count=el('div','opts-count');
      const page=function(dir){ return function(e){ e.stopPropagation(); grid.scrollBy({left:dir*grid.clientWidth,behavior:'smooth'}); }; };
      prev.addEventListener('click',page(-1)); next.addEventListener('click',page(1));
      const sync=function(){
        const card=grid.firstChild; if(!card)return;
        const step=card.getBoundingClientRect().width+10;
        const first=Math.round(grid.scrollLeft/step);
        const shown=Math.max(1,Math.round((grid.clientWidth+10)/step));
        prev.disabled=grid.scrollLeft<=2;
        next.disabled=grid.scrollLeft+grid.clientWidth>=grid.scrollWidth-2;
        count.textContent=(first+1)+'–'+Math.min(opts.length,first+shown)+' of '+opts.length;
      };
      grid.addEventListener('scroll',sync,{passive:true});
      // a plain mouse wheel over the cards scrolls them sideways
      grid.addEventListener('wheel',function(e){
        if(Math.abs(e.deltaY)<=Math.abs(e.deltaX))return;
        const atEnd=e.deltaY>0?grid.scrollLeft+grid.clientWidth>=grid.scrollWidth-2:grid.scrollLeft<=2;
        if(atEnd)return; // let the page scroll once the row is at its end
        e.preventDefault(); grid.scrollBy({left:e.deltaY>0?grid.clientWidth:-grid.clientWidth,behavior:'smooth'});
      },{passive:false});
      const nav=el('div','opts-nav');
      nav.appendChild(prev); nav.appendChild(count); nav.appendChild(next);
      wrap.appendChild(nav);
      // runs once the row is laid out (and again if the window is resized)
      if(window.ResizeObserver)new ResizeObserver(sync).observe(grid); else setTimeout(sync,0);
    }
    panel.appendChild(wrap);
  }
}
