/* Home kept calm: what needs him (the local model stopped on a sign-in, sign-ins to redo, the Agent's questions
   and suggestions) folds into one quiet line over the chat, "3 things need you", that opens on a tap.
   The cards themselves are drawn as before (agent-live-view.js into #homeStuck, home.js and list-cards.js into
   #homeSuggest); this only counts them and shows or hides the two boxes. Loads after home.js. */
'use strict';

// how many things the two boxes hold: the stuck box is one line however many tasks it pages through
function homeCalmCount(stuckShown,cards){ return (stuckShown?1:0)+Math.max(0,cards|0); }
function homeCalmWords(n){ return n===1?'1 thing needs you':n+' things need you'; }

if(typeof module!=='undefined'&&module.exports)module.exports={homeCalmCount,homeCalmWords};

if(typeof document!=='undefined'&&document.getElementById('homeView')){
  (function(){
    const view=$('homeView'), stuck=$('homeStuck'), sug=$('homeSuggest');
    const bar=el('button','home-calm'); bar.type='button'; bar.hidden=true;
    const dot=el('span','home-calm-dot'), words=el('span','home-calm-words'), first=el('span','home-calm-first'), arrow=el('span','home-calm-arrow');
    bar.appendChild(dot); bar.appendChild(words); bar.appendChild(first); bar.appendChild(arrow);
    stuck.parentNode.insertBefore(bar,stuck);
    let open=false;
    const firstTitle=function(){
      const t=(!stuck.hidden&&stuck.querySelector('.lupa-stuck-title'))||sug.querySelector('.yes-title');
      return t?t.textContent.replace(/\s+/g,' ').trim():'';
    };
    const draw=function(){
      const n=homeCalmCount(!stuck.hidden&&stuck.childNodes.length>0,sug.hidden?0:sug.querySelectorAll('.yes-card').length);
      bar.hidden=!n; if(!n)open=false;
      view.classList.toggle('home-calm-shut',!!n&&!open);
      bar.classList.toggle('open',open);
      words.textContent=homeCalmWords(n);
      const f=firstTitle(); first.textContent=f&&!open?f:''; first.hidden=!f||open;
      arrow.textContent=open?'Hide':'Show';
      bar.setAttribute('aria-expanded',String(open));
    };
    bar.addEventListener('click',function(){ open=!open; draw(); });
    const watch=new MutationObserver(draw);
    [stuck,sug].forEach(function(b){ watch.observe(b,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']}); });
    draw();
  })();
}
