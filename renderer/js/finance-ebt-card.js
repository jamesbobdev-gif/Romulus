/* Finance tab, the EBT card: what's left on his EBT card, the next deposit, the form that saves them, and the
   copy the grocery list reads while Finance is locked. The sums are in finance-ebt.js.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* EBT wallet (finance-ebt.js): about what's left on his EBT card, when the next deposit lands, and what the
   Agent's grocery orders put on it since the last one. He types the balance in now and then; the Agent's
   checkout notes keep it current in between */
// the phone and CSV files: a copy of the EBT settings on this device, for the grocery list while Finance is
// locked (grocery-list.js loadGroceryEbt). The computer keeps a sealed one in main/finance.js instead
function finKeepEbtCopy(e){
  if(window.desktop&&window.desktop.financeEbtNow)return;
  try{ localStorage.setItem('finance.ebtCopy',JSON.stringify(ebtClean(e))); }catch(err){}
  if(typeof loadGroceryEbt==='function')loadGroceryEbt();
}
// a photo he picked → {mime, b64}, at most 1600 px on its long side (small print stays readable, sends quickly)
function finShrinkImage(file){ return pictureB64(file,1600,'not a picture'); }
// a saved EBT wallet: Finance's copy and the grocery list's copy. Saved while locked, the copy already has
// it, marked for the next unlock (finance-ebt.js ebtKeepPending), so it's only read again
function finEbtSaved(ebt,locked){
  if(locked){ if(typeof loadGroceryEbt==='function')loadGroceryEbt(); return; }
  if(fin.data)fin.data.ebt=ebt;
  finKeepEbtCopy(ebt);
}
/* the balance / next deposit / deposit amount boxes and Save, for the Finance card.
   e: ebtClean settings, w: ebtWallet. → {row, msg, bal}; onSaved runs after a save went through */
function finEbtForm(e,w,onSaved){
  const field=function(label,input){ const l=el('label','fin-ebt-field'); l.appendChild(el('span','mono fin-label',label)); l.appendChild(input); return l; };
  const bal=finInput('text','$0.00'); bal.inputMode='decimal'; bal.title='On your last grocery receipt, your state’s EBT site or the Propel app';
  // the date his benefits next load: only its day of the month is kept, and it repeats monthly
  const dd=finInput('date',''); if(w.nextDeposit!=null)dd.value=ebtYmd(w.nextDeposit); dd.title='When your benefits load. Repeats monthly';
  const mo=finInput('text','$0.00'); mo.inputMode='decimal'; if(e.monthly)mo.value=String(e.monthly); mo.title='How much loads each month';
  const row=el('div','fin-row fin-ebt-form');
  row.appendChild(field('Balance',bal)); row.appendChild(field('Next deposit',dd)); row.appendChild(field('Deposit amount',mo));
  const save=el('button','btn-accent','Save');
  const msg=el('p','fin-msg err'); msg.hidden=true;
  save.addEventListener('click',async function(){
    const money=function(s){ const t=String(s).replace(/[$,\s]/g,''); return t===''?null:Number(t); };
    const b=money(bal.value), m=money(mo.value), n=/^\d{4}-\d{2}-\d{2}$/.test(dd.value)?Number(dd.value.slice(8,10)):null;
    if((b!=null&&!(b>=0))||(m!=null&&!(m>0))){ msg.textContent='Use amounts like 143.20.'; msg.hidden=false; return; }
    const next={day:n||undefined,monthly:m||undefined};
    if(b!=null){ next.balance=b; next.at=Date.now(); }
    else if(e.balance!=null){ next.balance=e.balance; next.at=e.at; } // only the deposit changed
    if(!finApi||!finApi.financeSetEbt){ msg.textContent='Set up Finance first.'; msg.hidden=false; return; }
    save.disabled=true;
    const r=await finApi.financeSetEbt(next).catch(function(err){ return {ok:false,error:err.message}; });
    save.disabled=false;
    if(!r.ok){ msg.textContent=r.error==='locked'?'Finance locked. Unlock it and try again.':'Couldn’t save that.'; msg.hidden=false; return; }
    finEbtSaved(r.ebt,r.locked); if(onSaved)onSaved(r.ebt,!!r.locked); if(!r.locked)finSyncSoon();
  });
  row.appendChild(save);
  return {row:row,msg:msg,bal:bal};
}
/* EBT is a switch on each device (grocery-list.js ebtOn). Off: the card is one line and a button to turn it
   on. On: the wallet, the low-balance alert (ebt-alerts.js) and a way to turn it off again */
function finEbtCard(d){
  if(!ebtOn()){
    const off=el('div','fin-card fin-ebt');
    off.appendChild(el('p','fin-note','SNAP balance and deposit alerts.'));
    const on=el('button','ghost mono','I use EBT');
    on.addEventListener('click',function(){ setEbtOn(true); renderFinance(); });
    off.appendChild(on);
    return finFoldable(off,'ebt','EBT','off');
  }
  if(JSON.stringify(ebtClean(d.ebt))!==JSON.stringify(groceryEbt))finKeepEbtCopy(d.ebt); // an older copy, or none yet
  const box=el('div','fin-card fin-chart fin-ebt');
  box.appendChild(el('h3',null,'EBT'));
  const w=ebtWallet(d.ebt,agentOrders(state.tasks));
  const e=ebtClean(d.ebt);
  const day=function(ms){ return new Date(ms).toLocaleDateString(undefined,{month:'short',day:'numeric'}); };
  // two short rows: the balance, and the next deposit
  const line=function(label,sub,amt,neg){
    const r=el('div','fin-acct');
    const who=el('span','fin-desc'); who.appendChild(el('b',null,label)); if(sub)who.appendChild(el('span','fin-sub',sub));
    r.appendChild(who); r.appendChild(el('span','fin-amt'+(neg?' neg':''),amt)); box.appendChild(r);
  };
  if(w.known)line('Balance',w.balance<0?'out of date, update it':'as of '+day(w.asOf),finMoney(w.balance),w.balance<0);
  if(w.nextDeposit!=null)line('Next deposit',w.daysToDeposit<=0?'today':w.daysToDeposit===1?'tomorrow':'in '+w.daysToDeposit+' days',
    day(w.nextDeposit)+(e.monthly?' · '+finMoney(e.monthly):''));
  if(w.spent.length){
    box.appendChild(el('div','mono fin-label fin-org',w.nextDeposit!=null?'Spent since deposit':'Spent, last 30 days'));
    w.spent.forEach(function(x){
      const r=el('div','fin-acct');
      const who=el('span','fin-desc'); who.appendChild(el('span',null,x.title)); who.appendChild(el('span','fin-sub',day(x.at)));
      r.appendChild(who); r.appendChild(el('span','fin-amt',finMoney(x.ebt)));
      box.appendChild(r);
    });
  }
  if(finApi.financeSetEbt){
    const f=finEbtForm(e,w,function(){ box.replaceWith(finEbtCard(fin.data)); });
    const row=f.row, msg=f.msg, bal=f.bal;
    const tools=el('div','fin-ebt-tools');
    // set up: the boxes wait behind "update"; not yet: they're the whole card
    if(w.known){
      const up=el('button','ghost mono','update');
      up.addEventListener('click',function(){ up.hidden=true; row.hidden=false; bal.focus(); });
      row.hidden=true; tools.appendChild(up);
    }
    // a receipt photo: the SNAP balance printed on it becomes the balance (main/finance.js finance:ebtReceipt)
    if(finApi.financeEbtReceipt){
      const pick=document.createElement('input'); pick.type='file'; pick.accept='image/*'; pick.hidden=true;
      const rb=el('button','ghost mono','read a receipt'); rb.title='A photo of a store receipt';
      rb.addEventListener('click',function(){ pick.click(); });
      pick.addEventListener('change',async function(){
        const f=pick.files&&pick.files[0]; pick.value=''; if(!f)return;
        rb.disabled=true; rb.textContent='reading…'; msg.hidden=true;
        let r;
        try{ r=await finApi.financeEbtReceipt(await finShrinkImage(f)); }catch(err){ r={ok:false,error:'That picture can’t be read.'}; }
        if(r.ok){
          const s=await finApi.financeSetEbt(Object.assign({},e,{balance:r.balance,at:r.at})).catch(function(err){ return {ok:false,error:err.message}; });
          if(s.ok){ voiceToast('EBT balance from the receipt: '+finMoney(r.balance)+' (read by '+r.via+')'); fin.data.ebt=s.ebt; finKeepEbtCopy(s.ebt); box.replaceWith(finEbtCard(fin.data)); finSyncSoon(); return; }
          r={ok:false,error:s.error==='locked'?'Finance locked. Unlock it and try again.':'Couldn’t save that.'};
        }
        rb.disabled=false; rb.textContent='read a receipt'; msg.textContent=r.error; msg.hidden=false;
      });
      tools.appendChild(rb); tools.appendChild(pick);
    }
    if(tools.childNodes.length)box.appendChild(tools);
    box.appendChild(row); box.appendChild(msg);
  }
  // the low-balance alert and the off switch: kept outside the vault, so they work while Finance is locked too
  // (and shared with his other devices, shared-settings.js)
  const alertRow=el('div','fin-row fin-ebt-alert');
  alertRow.appendChild(el('span',null,'Alert me when it’s under $'));
  const low=finInput('text',''); low.inputMode='decimal'; low.value=String(ebtLow()); low.style.width='80px'; low.setAttribute('aria-label','Low balance alert, in dollars');
  low.addEventListener('change',function(){ if(!setEbtLow(low.value))low.value=String(ebtLow()); });
  alertRow.appendChild(low);
  const offBtn=el('button','ghost mono','I don’t use EBT'); offBtn.title='Hides EBT here and on the grocery list, and stops its alerts';
  offBtn.addEventListener('click',function(){ setEbtOn(false); renderFinance(); });
  alertRow.appendChild(offBtn);
  box.appendChild(alertRow);
  const sum=w.known?finMoney(w.balance)+' left'+(w.daysToDeposit!=null?' · deposit '+(w.daysToDeposit<=0?'today':w.daysToDeposit===1?'tomorrow':'in '+w.daysToDeposit+' days'):''):'not set up';
  return finFoldable(box,'ebt','EBT',sum);
}
