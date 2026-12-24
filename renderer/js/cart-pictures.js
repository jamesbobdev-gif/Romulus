/* Pictures for an order's cards that were saved without one. The Agent's run gives each card a picture when it
   answers (agent/runner.js), but a store can turn the app away that minute, and then the cart stays a wall of
   letters. So when a grocery cart is shown on a computer, each card (and each other size/brand on its menu)
   still without a picture is looked up by name in Instacart's search (main: agent/previews.js
   kitchen:pictureFor, the closest product's picture), kept on the task, and the card is redrawn. The phone gets
   the pictures through sync. Each name is asked once a session. */

// a store's product name without its size or notes: "Ground Turkey (93% lean), 19.2 oz" → "Ground Turkey"
const cpName=function(n){ return String(n||'').split(',')[0].replace(/\([^)]*\)/g,' ').replace(/\s+/g,' ').trim(); };
const cpHas=function(it){ return /^https:\/\//i.test(String(it&&it.image||'')); };
/* what in a cart has no picture: [{name, card, option}] — card = the cart item's name, option = the name on its
   menu when it is another size/brand (else null). Only a grocery cart (its items are marked food or not), and
   not the things in it that aren't food: the search is a grocery store's. tried: names already asked. At most 60 */
function cpMissing(cart,tried){
  const list=(Array.isArray(cart)?cart:[]).filter(function(it){ return it&&it.name; });
  if(!list.some(function(it){ return typeof it.food==='boolean'; }))return [];
  const out=[];
  const add=function(it,card,option){
    const name=cpName(it.name);
    if(cpHas(it)||!name||(tried&&tried.has(name.toLowerCase())))return;
    out.push({name:name,card:card,option:option});
  };
  list.forEach(function(it){
    if(it.food===false)return;
    add(it,it.name,null);
    (Array.isArray(it.options)?it.options:[]).forEach(function(op){ if(op&&op.name)add(op,it.name,op.name); });
  });
  return out.slice(0,60);
}
// put a found picture on the cart item (or the option on its menu) it was looked up for → true when it was set
function cpSet(cart,m,img){
  if(!/^https:\/\//i.test(String(img||'')))return false;
  const it=(Array.isArray(cart)?cart:[]).find(function(x){ return x&&x.name===m.card; });
  const at=it&&m.option?(Array.isArray(it.options)?it.options:[]).find(function(o){ return o&&o.name===m.option; }):it;
  if(!at||cpHas(at))return false;
  at.image=String(img).slice(0,500);
  return true;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { cpName, cpMissing, cpSet };

if (typeof document !== 'undefined') {
  const cpTried=new Set(); // names already asked this session, picture or not
  const cpBusy=new Set();  // tasks being filled in now
  const cpDraw={};         // task id → how to redraw one of its cards (the strip on screen now; the page redraws often)
  // t: the task whose cart is on screen. redraw(cardName): draw that card again
  window.cartPicturesFill=function(t,redraw){
    const find=window.desktop&&window.desktop.kitchenPictureFor;
    if(!find||!t||!Array.isArray(t.cart))return;
    cpDraw[t.id]=redraw;
    if(cpBusy.has(t.id))return;
    const need=cpMissing(liveTask(t).cart,cpTried);
    if(!need.length)return;
    cpBusy.add(t.id);
    need.forEach(function(m){ cpTried.add(m.name.toLowerCase()); });
    (async function(){
      try{
        // four at a time, like the Agent's own pass
        for(let i=0;i<need.length;i+=4)await Promise.all(need.slice(i,i+4).map(async function(m){
          const img=await find(m.name).catch(function(){ return null; });
          if(!img)return;
          const set=cpSet(liveTask(t).cart,m,img);
          if(t.cart!==liveTask(t).cart)cpSet(t.cart,m,img); // the copy this strip was drawn from
          if(!set)return;
          persist();
          if(cpDraw[t.id])cpDraw[t.id](m.card);
        }));
      }finally{ cpBusy.delete(t.id); }
    })();
  };
}
