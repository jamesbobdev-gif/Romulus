/* Settings on a computer: the AI connections (Claude, Gemini, ChatGPT and the rest for the cloud Agent lane, in his order),
   their keys, models and usage. Split from wiring.js; loads just before wiring-log.js, wiring-school.js and wiring.js.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* AI connections (desktop only): Claude / Gemini / ChatGPT / OpenRouter / Grok / Groq / Cloudflare / NVIDIA for the cloud Agent lane, in his order */
// where each free-tier AI's key comes from, and what it does with what's sent (their terms, Oct 2026)
const COMPAT_INFO={
  xai:{where:'console.x.ai',url:'https://console.x.ai',note:'xAI doesn’t train on API data unless you join its data-sharing program for extra free credits.'},
  cloudflare:{where:'account ID + API token, from Workers AI → Use REST API',url:'https://dash.cloudflare.com/?to=/:account/ai/workers-ai',label:'Cloudflare account ID and API token (paste both)',note:'Free: 10,000 “neurons” a day, roughly 10–30 tasks, reset at 8 pm Eastern. Paste the account ID and the token together, with a space between. Cloudflare doesn’t train on what’s sent.'},
  groq:{where:'console.groq.com/keys',url:'https://console.groq.com/keys',note:'Very fast, but the free tier caps tokens per minute, so a big task can be too large for it. Groq doesn’t train on what’s sent.'},
  nvidia:{where:'build.nvidia.com → Get API Key',url:'https://build.nvidia.com/settings/api-keys',note:'Free for trying its models: about 40 requests a minute (it may ask to verify a phone number). It’s a trial, so NVIDIA doesn’t promise not to keep what’s sent; private tasks never go to cloud AIs anyway.'},
};
if(window.desktop&&window.desktop.aiStatus){
  $('aiSection').hidden=false; $('aiUsage').hidden=false;
  let ai=null;
  const say=function(t){ $('aiStatusLine').textContent=t||''; if(t)setTimeout(function(){ if($('aiStatusLine').textContent===t)$('aiStatusLine').textContent=''; },4000); };
  const save=async function(change,msg){
    Object.keys(change).forEach(function(k){ if(/Key$/.test(k)){ delete modelLists[k.slice(0,-3)]; delete keyBad[k.slice(0,-3)]; } }); // a new key: ask for its models again
    try{ ai=await window.desktop.aiSave(change); aiDraw(); say(msg||'saved'); }catch(e){ say('save failed'); } };
  // the Agent tab's "Connect free" button (welcome.js): OpenRouter's sign-in, then switched on → {ok, error}
  window.quickConnectAi=async function(){
    const res=await window.desktop.aiOpenRouterConnect(); ai=res.status; aiDraw(); return res;
  };
  /* one box for any AI's key (Settings, and the Agent tab's "Pick an AI" card): main works out whose it is from its
     shape, saves it there and switches it on. Claude also needs Claude Code, so that installs next on its own */
  const pasteKeyBox=function(inp,status){
    let busy=false, last='';
    const tell=function(t){ status.textContent=t||''; };
    const tryIt=async function(showErr){
      const v=inp.value.trim(); if(busy||!v||v===last)return;
      busy=true; last=v;
      try{
        const res=await window.desktop.aiPasteKey(v);
        if(!res.ok){ if(showErr)tell(res.error); return; }
        inp.value=''; last=''; ai=res.status; aiDraw();
        tell(res.name+' key saved and switched on.');
        if(res.id==='claude'&&ai.claude&&!ai.claude.installed){
          tell('Claude key saved. Installing Claude Code (a minute or two)…');
          try{ const r=await window.desktop.aiClaudeInstall(); ai=r.status; aiDraw(); tell(r.ok?'Claude is ready.':'Key saved, but Claude Code didn’t install: '+r.error); }
          catch(e){ tell('Key saved, but Claude Code didn’t install.'); }
        }
      }catch(e){ tell('Couldn’t save the key.'); }
      finally{ busy=false; }
    };
    inp.addEventListener('paste',function(){ setTimeout(function(){ tryIt(true); },0); });
    inp.addEventListener('keydown',function(e){ if(e.key==='Enter'){ last=''; tryIt(true); } });
    inp.addEventListener('input',function(){ tell(''); });
  };
  pasteKeyBox($('aiPasteKey'),$('aiPasteKeyStatus'));
  pasteKeyBox($('agentPasteKey'),$('agentPasteKeyStatus'));
  const keyRow=function(ph,saveAs,label){
    const r=el('div','settings-row'); r.style.marginTop='8px';
    const k=el('input','settings-inp'); k.type='password'; k.placeholder=ph; k.style.flex='1'; k.style.margin='0'; k.autocomplete='off';
    const b=el('button','ghost mono',label||'Save key');
    b.addEventListener('click',function(){ const v=k.value.trim(); if(!v)return; const c={}; c[saveAs]=v; save(c,'key saved'); });
    r.appendChild(k); r.appendChild(b); return r;
  };
  /* a model menu: Auto (the best one that AI has right now, falling back when it's busy or used up), its models
     best first, or Other… to type one. listId: whose models to ask for; saveAs: the setting it saves to */
  const modelLists={}; // listId → its models, asked once per Settings visit (again after a new key)
  const OTHER='\u0000other';
  const modelRow=function(listId,saveAs,current,autoValue){
    const r=el('div','settings-row'); r.style.marginTop='4px';
    const sel=document.createElement('select'); sel.className='settings-inp'; sel.style.cssText='flex:1;margin:0;min-width:0';
    const used=ai.used&&ai.used[listId==='codex'?'codex':listId];
    const add=function(v,t){ const o=document.createElement('option'); o.value=v; o.textContent=t; sel.appendChild(o); };
    const fill=function(list){
      sel.innerHTML='';
      add('','Auto: best available'+(used?' (last used '+used+')':''));
      (list||[]).forEach(function(m){ if(m!==autoValue)add(m,m); });
      if(current&&current!==autoValue&&(list||[]).indexOf(current)<0)add(current,current);
      add(OTHER,'Other…');
      sel.value=current&&current!==autoValue?current:'';
    };
    fill(modelLists[listId]);
    const other=el('input','settings-inp'); other.placeholder='model name'; other.style.cssText='flex:1;margin:0'; other.hidden=true;
    const ob=el('button','ghost mono','Save'); ob.hidden=true;
    ob.addEventListener('click',function(){ const v=other.value.trim(); if(!v)return; const c={}; c[saveAs]=v; save(c,'model saved'); });
    sel.addEventListener('change',function(){
      if(sel.value===OTHER){ other.hidden=false; ob.hidden=false; other.focus(); return; }
      const c={}; c[saveAs]=sel.value||(autoValue||''); save(c,sel.value?'model saved':'model: Auto');
    });
    r.appendChild(sel); r.appendChild(other); r.appendChild(ob);
    if(!modelLists[listId]){ modelLists[listId]=[];
      window.desktop.aiModels(listId).then(function(res){ modelLists[listId]=(res&&res.models)||[]; if(sel.isConnected&&sel.value!==OTHER)fill(modelLists[listId]); }).catch(function(){}); }
    return r;
  };
  // an extra account of an AI (ai-accounts-ui.js): its own card, its own line
  const acctOf=function(id){ return (ai.accounts||[]).find(function(a){ return a.id===id; })||null; };
  const acctH={save:function(c,m){ return save(c,m); },say:function(t){ say(t); },set:function(s){ ai=s; aiDraw(); }};
  const statusText=function(id){
    const acct=acctOf(id); if(acct)return aiAccountStatusText(acct);
    if(id==='claude'){ const c=ai.claude||{};
      if(!c.installed)return 'not installed';
      if(!c.ready)return 'not signed in';
      if(ai.claudeBlockedUntil)return 'out of usage until '+fmtWhen(ai.claudeBlockedUntil);
      return c.via==='key'?'API key '+c.key:'signed in'+(c.email?' as '+c.email:'')+(c.plan?' · '+c.plan:''); }
    if(id==='gemini'){ const g=ai.gemini;
      if(!g.hasKey)return 'needs an API key';
      return 'API key '+g.key+(g.installed?' · CLI (browser)':' · API (search only)'); }
    if(id==='openai'){ const g=ai.openai;
      if(g.via==='chatgpt')return g.codex.signedIn?'your ChatGPT plan (via Codex)':'not signed in';
      return g.hasKey?'key '+g.key+' · '+(g.model||'Auto'):'no key yet'; }
    const o=ai[id]; return o.hasKey?'key '+o.key+' · '+(o.model&&o.model!=='openrouter/auto'?o.model:'Auto'):'no key yet';
  };
  /* an AI that stopped working (key expired, sign-in ran out, credits gone): the runner's open "Reconnect X:" to-do
     on his Human list, or a failed Test key. Its card says so, with a button to the site to fix it */
  const keyBad={}; // id → why, from Test key
  const SITE={gemini:['Google AI Studio','https://aistudio.google.com/apikey'],openai:['OpenAI','https://platform.openai.com/api-keys'],
    openrouter:['OpenRouter','https://openrouter.ai/keys']};
  const siteFor=function(id){
    if(id==='openai'&&ai.openai.via==='chatgpt')return ['ChatGPT','https://chatgpt.com'];
    if(SITE[id])return SITE[id];
    const info=COMPAT_INFO[id]; return info?[ai.names[id],info.url]:null; // Claude's fix is claude /login in a terminal
  };
  const brokenWhy=function(id){
    if(keyBad[id])return keyBad[id];
    const prefix='Reconnect '+ai.names[id]+':';
    const t=(typeof state!=='undefined'&&state.tasks||[]).find(function(x){ return !x.done&&taskWs(x)==='personal'&&x.title.startsWith(prefix); });
    return t?t.title.slice(prefix.length).trim():null;
  };
  // the runner flagged one (or it answered again): redraw once agent-results.js has added or checked off the to-do
  const redrawSoon=function(){ setTimeout(function(){ if(ai)aiDraw(); },0); };
  if(window.desktop.onAgentReconnect)window.desktop.onAgentReconnect(redrawSoon);
  if(window.desktop.onAgentReconnected)window.desktop.onAgentReconnected(function(p){ const id=p&&p.id; if(id)delete keyBad[id]; redrawSoon(); });
  function aiDraw(){
    usageDraw();
    // the Agent tab's "Pick an AI" card and nudge (welcome.js) follow this
    const readyNow=!!(ai&&ai.ready);
    if(window.agentAiReady!==readyNow){ window.agentAiReady=readyNow; if(typeof render==='function')render(); if(typeof drawSetupList==='function')drawSetupList(); }
    const list=$('aiList'); list.innerHTML='';
    ai.order.forEach(function(p,i){
      const box=el('div',''); box.style.cssText='border:1px solid var(--hairline);border-radius:10px;padding:10px 12px;margin-bottom:8px';
      // switched on but it can't be used: listed at the top of Settings
      const why=statusText(p.id);
      if(p.on&&/^(not installed|not signed in|needs an API key|no key yet)$/.test(why))box.dataset.disconnected=ai.names[p.id]+': '+why;
      const head=el('div','settings-row'); head.style.marginTop='0';
      const sw=el('label','switch'); const cb=document.createElement('input'); cb.type='checkbox'; cb.checked=p.on;
      sw.appendChild(cb); const tr=el('span','track'); tr.setAttribute('aria-hidden','true'); sw.appendChild(tr);
      sw.appendChild(el('span','',(i+1)+'. '+ai.names[p.id]));
      cb.addEventListener('change',function(){ const o=ai.order.map(function(x){ return {id:x.id,on:x.id===p.id?cb.checked:x.on}; }); save({order:o}); });
      head.appendChild(sw);
      const st=el('span','mono',statusText(p.id)); st.style.cssText='font-size:11px;color:var(--muted);flex:1;text-transform:none;letter-spacing:0';
      head.appendChild(st);
      if(i>0){ const up=el('button','ghost mono','↑'); up.title='Try this one earlier';
        up.addEventListener('click',function(){ const o=ai.order.slice(); o.splice(i-1,0,o.splice(i,1)[0]); save({order:o}); }); head.appendChild(up); }
      box.appendChild(head);
      const broke=!box.dataset.disconnected&&brokenWhy(p.id);
      if(broke){
        if(p.on)box.dataset.disconnected=ai.names[p.id]+': disconnected';
        const w=el('div','settings-row'); w.style.cssText='margin-top:6px;align-items:center';
        const m=el('span','','Disconnected: '+broke); m.style.cssText='flex:1;font-size:13px;color:var(--late)';
        w.appendChild(m);
        const site=siteFor(p.id);
        if(site){ const go=el('button','ghost mono','Open '+site[0]+' ↗'); go.addEventListener('click',function(){ openExternal(site[1]); }); w.appendChild(go); }
        box.appendChild(w);
      }
      const acct=acctOf(p.id);
      if(acct){ aiAccountCard(box,acct,acctH,ai.names[acct.base]||acct.base); list.appendChild(box); return; }
      if(p.id==='claude'){
        const c=ai.claude||{};
        const busy=function(b,t){ b.disabled=true; b.textContent=t; };
        if(!c.installed){
          // step 1: Claude Code itself (the official installer; no Node needed)
          const how=el('p','settings-hint','Install Claude Code, then sign in or paste an API key.'); how.style.margin='8px 0 0'; box.appendChild(how);
          const r=el('div','settings-row'); r.style.marginTop='8px';
          const b=el('button','btn-accent','Install Claude Code');
          b.addEventListener('click',async function(){ busy(b,'installing… (a minute or two)');
            try{ const res=await window.desktop.aiClaudeInstall(); ai=res.status; aiDraw(); say(res.ok?'installed: now sign in':'install failed: '+res.error); }
            catch(e){ say('install failed'); b.disabled=false; b.textContent='Install Claude Code'; } });
          r.appendChild(b);
          const already=el('button','ghost mono','I already have it'); already.title='Look again for claude on this computer';
          already.addEventListener('click',async function(){ say('looking…'); try{ ai=await window.desktop.aiClaudeRefresh(); aiDraw(); say(ai.claude.installed?'found it':'still not found: is claude on your PATH?'); }catch(e){ say('couldn’t check'); } });
          r.appendChild(already); box.appendChild(r);
        } else {
          // step 2: a sign-in (the usual way) or an API key
          const r=el('div','settings-row'); r.style.marginTop='8px';
          if(c.signedIn&&c.via!=='key'){ const ok=el('span','','✓ Signed in'+(c.email?' as '+c.email:'')); ok.style.cssText='font-size:13px;flex:1'; r.appendChild(ok); }
          const b=el('button',c.ready?'ghost mono':'btn-accent',c.signedIn?'Sign in again':'Sign in to Claude');
          b.addEventListener('click',async function(){ busy(b,'finish signing in in the window that opened…');
            try{ const res=await window.desktop.aiClaudeLogin(); ai=res.status; aiDraw(); say(res.ok?'signed in':'sign-in failed: '+res.error); }
            catch(e){ say('sign-in failed'); b.disabled=false; } });
          r.appendChild(b);
          if(c.ready){ const t=el('button','ghost mono','Check'); t.addEventListener('click',async function(){ say('asking Claude…');
            const res=await window.desktop.aiClaudeCheck(); say(res.ok?'Claude answered'+(res.model?' ('+res.model+')':''):'didn’t work: '+res.error); }); r.appendChild(t); }
          box.appendChild(r);
          box.appendChild(modelRow('claude','claudeModel',ai.claudeModel));
          // the key: for people without a Claude plan; it wins over the sign-in when both are there
          box.appendChild(keyRow(c.hasKey?'replace Anthropic API key ('+c.key+')':'or an Anthropic API key (console.anthropic.com)','anthropicKey',c.hasKey?'Replace':'Save key'));
          const kr=el('div','settings-row'); kr.style.marginTop='4px';
          if(c.hasKey){ const rm=el('button','ghost mono','Remove key (use the sign-in)'); rm.addEventListener('click',function(){ save({anthropicKey:''},'key removed'); }); kr.appendChild(rm); }
          else { const g=el('button','ghost mono','Get an API key ↗'); g.addEventListener('click',function(){ openExternal('https://console.anthropic.com/settings/keys'); }); kr.appendChild(g); }
          box.appendChild(kr);
          box.appendChild(el('p','settings-hint',c.hasKey?'Billed to this API key. Remove it to use your Claude plan.':'Signed in: runs count against your Claude plan.'));
          box.lastChild.style.margin='8px 0 0';
        }
      }
      if(p.id==='gemini'){
        const g=ai.gemini;
        // unlike Claude, Gemini can't use a Google sign-in any more (Google ended that for personal accounts), so walk him through the key
        if(!g.hasKey){
          const how=el('div','settings-hint'); how.style.margin='8px 0 0';
          how.appendChild(el('p','','Gemini needs a free API key.')); how.lastChild.style.margin='0';
          const ol=document.createElement('ol'); ol.style.cssText='margin:6px 0 0;padding-left:20px';
          ['Open Google AI Studio and sign in.',
           'Click “Create API key” and copy it. No card needed.',
           'Paste it below and press Save key.',
           'Optional: turn on billing so Google doesn’t use your tasks.'
          ].forEach(function(t){ ol.appendChild(el('li','',t)); });
          how.appendChild(ol);
          const ob=el('button','ghost mono','Open Google AI Studio ↗'); ob.style.marginTop='6px';
          ob.addEventListener('click',function(){ openExternal('https://aistudio.google.com/apikey'); });
          how.appendChild(ob);
          box.appendChild(how);
        }
        box.appendChild(keyRow(g.hasKey?'replace Gemini API key':'Gemini API key (aistudio.google.com/apikey)','geminiKey'));
        if(g.hasKey)box.appendChild(modelRow('gemini','geminiModel',g.model));
        // the CLI is optional: it gives Gemini the agent browser and your photos; without it, Google Search only
        if(!g.installed){
          const r=el('div','settings-row'); r.style.marginTop='8px';
          const b=el('button','ghost mono','Install Gemini CLI (optional: adds the browser)');
          b.addEventListener('click',async function(){ b.disabled=true; b.textContent='installing… (a minute or two)';
            try{ const res=await window.desktop.aiGeminiInstall(); ai=res.status; aiDraw(); say(res.ok?'installed':'install failed: '+res.error); }
            catch(e){ say('install failed'); b.disabled=false; } });
          r.appendChild(b); box.appendChild(r);
        }
        // Google's terms: free-tier prompts may be used to improve its models and read by people; paid ones aren't
        const gw=el('p','settings-hint','On a free key, Google may train on your tasks. On a paid key it doesn’t.');
        gw.style.margin='8px 0 0'; box.appendChild(gw);
      }
      if(p.id==='openai'){
        const g=ai.openai, cx=g.codex;
        const swap=function(label,via){ const b=el('button','ghost mono',label); b.addEventListener('click',function(){ save({openaiVia:via}); }); return b; };
        if(g.via==='chatgpt'){
          // his ChatGPT plan, through OpenAI's Codex CLI: install it once, then sign in in the browser
          const r=el('div','settings-row'); r.style.marginTop='8px';
          if(!cx.installed){
            const b=el('button','ghost mono','Install Codex (needed to sign in)');
            b.addEventListener('click',async function(){ b.disabled=true; b.textContent='installing… (a minute or two)';
              try{ const res=await window.desktop.aiCodexInstall(); ai=res.status; aiDraw(); say(res.ok?'installed: now sign in':'install failed: '+res.error); }
              catch(e){ say('install failed'); b.disabled=false; } });
            r.appendChild(b);
          } else {
            if(cx.signedIn){ const ok=el('span','','✓ Signed in with ChatGPT'); ok.style.cssText='font-size:13px;flex:1'; r.appendChild(ok); }
            const b=el('button','ghost mono',cx.signedIn?'Sign in again':'Sign in with ChatGPT');
            b.addEventListener('click',async function(){ b.disabled=true; b.textContent='finish signing in in your browser…';
              try{ const res=await window.desktop.aiCodexLogin(); ai=res.status; aiDraw(); say(res.ok?'signed in':'sign-in failed: '+res.error); }
              catch(e){ say('sign-in failed'); b.disabled=false; } });
            r.appendChild(b);
          }
          box.appendChild(r);
          if(cx.signedIn)box.appendChild(modelRow('codex','codexModel',g.codexModel));
          const r2=el('div','settings-row'); r2.style.marginTop='4px'; r2.appendChild(swap('Use an API key instead','key')); box.appendChild(r2);
          box.appendChild(el('p','settings-hint','Runs on your ChatGPT plan. Web search and the agent browser; no files, Gmail or shell.'));
          box.lastChild.style.margin='8px 0 0';
        } else {
          box.appendChild(keyRow(g.hasKey?'replace OpenAI API key':'OpenAI API key (platform.openai.com/api-keys)','openaiKey'));
          if(g.hasKey)box.appendChild(modelRow('openai','openaiModel',g.model));
          const r2=el('div','settings-row'); r2.style.marginTop='4px'; r2.appendChild(swap('Use my ChatGPT plan instead','chatgpt')); box.appendChild(r2);
          box.appendChild(el('p','settings-hint','Web search and the agent browser; no files or Gmail. Billed separately from ChatGPT Plus.'));
          box.lastChild.style.margin='8px 0 0';
        }
      }
      if(ai[p.id]&&ai[p.id].compat){
        // Grok, Groq: a free API key and a model
        const o=ai[p.id], info=COMPAT_INFO[p.id], name=ai.names[p.id];
        box.appendChild(keyRow(o.hasKey?'replace '+name+' API key':(info.label||name+' API key')+' ('+info.where+')',p.id+'Key'));
        if(o.hasKey)box.appendChild(modelRow(p.id,p.id+'Model',o.model));
        const r=el('div','settings-row'); r.style.marginTop='4px';
        if(o.hasKey){ const t=el('button','ghost mono','Test key'); t.addEventListener('click',async function(){ say('checking…');
          const res=await window.desktop.aiCompatCheck(p.id);
          if(!res.ok!==!!keyBad[p.id]){ if(res.ok)delete keyBad[p.id]; else keyBad[p.id]='key failed: '+res.error; aiDraw(); }
          say(!res.ok?'key failed: '+res.error:res.hasModel?'key works · '+res.count+' models':'key works, but '+o.model+' isn’t one of its models'+(res.suggest?': try '+res.suggest:'')); }); r.appendChild(t); }
        else { const g=el('button','ghost mono','Get a free key ↗'); g.addEventListener('click',function(){ openExternal(info.url); }); r.appendChild(g); }
        box.appendChild(r);
        // a switch for each: free tiers browse poorly and run out fast, so it's off unless he turns it on
        const bs=el('label','switch'); bs.style.marginTop='8px'; const bc=document.createElement('input'); bc.type='checkbox'; bc.checked=!!o.browser;
        bs.appendChild(bc); const bt=el('span','track'); bt.setAttribute('aria-hidden','true'); bs.appendChild(bt);
        bs.appendChild(el('span','','Let '+name+' use the agent browser (slow, uses up its free tier)'));
        bc.addEventListener('change',function(){ const ch={}; ch[p.id+'Browser']=bc.checked; save(ch); });
        box.appendChild(bs);
        box.appendChild(el('p','settings-hint',name+' has a free tier. No web search, files or Gmail'+(o.browser?'':' (or a browser, unless you turn it on above)')+': a backup for questions and writing. '+info.note));
        box.lastChild.style.margin='8px 0 0';
      }
      if(p.id==='openrouter'){
        const o=ai.openrouter;
        if(!o.hasKey){
          // one click: OpenRouter's sign-in in the browser makes a key for this app, nothing to paste
          const cr=el('div','settings-row'); cr.style.marginTop='8px';
          const cb2=el('button','btn-accent','Connect with OpenRouter ↗');
          cb2.addEventListener('click',async function(){ cb2.disabled=true; cb2.textContent='finish in your browser…';
            try{ const res=await window.desktop.aiOpenRouterConnect(); ai=res.status; aiDraw(); say(res.ok?'OpenRouter connected':'didn’t connect: '+res.error); }
            catch(e){ say('didn’t connect'); cb2.disabled=false; cb2.textContent='Connect with OpenRouter ↗'; } });
          cr.appendChild(cb2); box.appendChild(cr);
          box.appendChild(el('p','settings-hint','Sign in and OpenRouter hands Romulus a key. Or paste one from openrouter.ai/keys below.'));
          box.lastChild.style.margin='8px 0 0';
        }
        box.appendChild(keyRow(o.hasKey?'replace OpenRouter key':'OpenRouter API key (openrouter.ai/keys)','openrouterKey'));
        if(o.hasKey)box.appendChild(modelRow('openrouter','openrouterModel',o.model,'openrouter/auto'));
        const r=el('div','settings-row'); r.style.marginTop='4px';
        if(o.hasKey){ const t=el('button','ghost mono','Test key'); t.addEventListener('click',async function(){ say('checking…');
          const res=await window.desktop.aiOpenRouterCheck();
          if(!res.ok!==!!keyBad.openrouter){ if(res.ok)delete keyBad.openrouter; else keyBad.openrouter='key failed: '+res.error; aiDraw(); }
          say(res.ok?'key works'+(res.usage!=null?' · $'+Number(res.usage).toFixed(2)+' used'+(res.limit!=null?' of $'+res.limit:''):''):'key failed: '+res.error); }); r.appendChild(t); }
        box.appendChild(r);
        const ws=el('label','switch'); ws.style.marginTop='8px'; const wc=document.createElement('input'); wc.type='checkbox'; wc.checked=o.web;
        ws.appendChild(wc); const wt=el('span','track'); wt.setAttribute('aria-hidden','true'); ws.appendChild(wt);
        ws.appendChild(el('span','','Add web search results (costs a little extra)'));
        wc.addEventListener('change',function(){ save({openrouterWeb:wc.checked}); });
        box.appendChild(ws);
        const zs=el('label','switch'); zs.style.marginTop='8px'; const zc=document.createElement('input'); zc.type='checkbox'; zc.checked=o.zdr;
        zs.appendChild(zc); const zt=el('span','track'); zt.setAttribute('aria-hidden','true'); zs.appendChild(zt);
        zs.appendChild(el('span','','Zero data retention only (fewer models, nothing kept)'));
        zc.addEventListener('change',function(){ save({openrouterZdr:zc.checked}); });
        box.appendChild(zs);
        // on Auto: its free models first, so credit is only spent when they're busy or used up
        const fs=el('label','switch'); fs.style.marginTop='8px'; const fc=document.createElement('input'); fc.type='checkbox'; fc.checked=o.free;
        fs.appendChild(fc); const ft=el('span','track'); ft.setAttribute('aria-hidden','true'); fs.appendChild(ft);
        fs.appendChild(el('span','','Try free models first (on Auto; 50 free a day, 1,000 once you’ve ever bought $10)'));
        fc.addEventListener('change',function(){ save({openrouterFree:fc.checked}); });
        box.appendChild(fs);
        box.appendChild(el('p','settings-hint','Gets the agent browser when the model can use tools; no files or Gmail. Only providers that don’t train on what’s sent.'));
        box.lastChild.style.margin='8px 0 0';
      }
      // once this AI works: room for a second account of it, which takes over when this one runs out
      if(!/^(not installed|not signed in|needs an API key|no key yet)$/.test(why))aiAddAccountRow(box,p.id,ai.names[p.id],acctH);
      list.appendChild(box);
    });
    // Claude after the others, so his Claude usage is kept for building the app
    const cs=el('label','switch'); cs.style.marginTop='6px'; const cc=document.createElement('input'); cc.type='checkbox'; cc.checked=ai.claudeLast;
    cs.appendChild(cc); const ct=el('span','track'); ct.setAttribute('aria-hidden','true'); cs.appendChild(ct);
    cs.appendChild(el('span','','Save Claude for last: the other AIs go first'));
    cc.addEventListener('change',function(){ save({claudeLast:cc.checked}); });
    list.appendChild(cs);
    list.appendChild(el('p','settings-hint','Claude only gets a task when the others can’t do it or are out of usage.'));
    list.lastChild.style.margin='6px 0 0';
    // the mini PC may hand research to these AIs as helpers (never private tasks or his details)
    const hs=el('label','switch'); hs.style.marginTop='6px'; const hc=document.createElement('input'); hc.type='checkbox'; hc.checked=ai.helpers;
    hs.appendChild(hc); const ht=el('span','track'); ht.setAttribute('aria-hidden','true'); hs.appendChild(ht);
    hs.appendChild(el('span','','The local model can send research to these as helpers'));
    hc.addEventListener('change',function(){ save({helpers:hc.checked}); });
    list.appendChild(hs);
    list.appendChild(el('p','settings-hint','Up to 4 questions at once across the AIs above. Private tasks never go out.'));
    list.lastChild.style.margin='6px 0 0';
  }
  /* the usage pool: one bar per AI that's on. Claude's are its real 5-hour and weekly limits; Gemini counts
     today's calls against the daily limit Google named (once it has); ChatGPT on his plan shows the plan's own
     Codex limit windows; with an API key it's pay as you go, so no bar */
  let use=null, useBusy=false;
  const pctTxt=function(x){ return Math.round((x||0)*100)+'%'; };
  const atTime=function(ms){ return new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}); };
  const usageOn=function(){ return ai.order.filter(function(p){ return p.on; }).map(function(p){ return p.id; }); };
  /* what this computer can say by itself: {id, name, pct, text, out, share}. share marks a real reading (true,
     or the time it resets): those are the rows his other devices get to show (usage-share.js) */
  function usageRows(){
    const rows=[]; let cur=null;
    const row=function(name,pct,text,out,share){ rows.push({id:cur,name:name,pct:pct,text:text,out:!!out,share:share||false}); };
    const u=use||{};
    usageOn().forEach(function(id){
      cur=id;
      const acct=acctOf(id);
      if(acct){ // its own limits aren't read: only whether it's sitting out
        if(acct.held)row(ai.names[id],1,'out until '+fmtWhen(acct.held),true);
        else row(ai.names[id],null,acct.ready?'ready · its own usage isn’t shown here':'not set up');
        return; }
      if(id==='claude'){
        const c=u.claude;
        // an API key is pay as you go: there's no plan limit to measure against
        if(ai.claude&&ai.claude.hasKey){ row('Claude',null,'on your API key · pay as you go, no plan limit to show'); return; }
        // sign-ins and keys stay on each computer, so one that was never signed in has nothing to read
        if(ai.claude&&!ai.claude.installed){ row('Claude',null,'Claude Code isn’t installed on this computer'); return; }
        if(ai.claude&&!ai.claude.signedIn){ row('Claude',null,'not signed in on this computer · sign in under AI connections below'); return; }
        if(!c){ row('Claude · 5h',null,use?'no reading yet':'checking…'); return; }
        if(c.out){ row('Claude',1,'out until '+(c.out===true?'it resets':fmtWhen(c.out)),true,c.out); return; }
        // no live window and an old reading: the check didn't come back, so don't call that 0% used
        if(!c.fiveReset&&!c.weekReset&&Date.now()-(c.at||0)>30*60*1000){ row('Claude',null,'couldn’t read it just now · press ↻ to try again'); return; }
        row('Claude · 5h',c.pct,pctTxt(c.pct)+' used'+(c.fiveReset?' · resets '+atTime(c.fiveReset):''),false,c.fiveReset||true);
        row('Claude · week',c.week,pctTxt(c.week)+' used'+(c.weekReset?' · resets '+fmtWhen(c.weekReset):''),false,c.weekReset||true);
      } else if(id==='gemini'){
        const g=u.gemini;
        if(!ai.gemini.hasKey){ row('Gemini',null,'no key yet'); return; }
        if(!g){ row('Gemini',null,'…'); return; }
        if(g.out){ row('Gemini',1,'out until '+fmtWhen(g.out),true,g.out); return; }
        row('Gemini',g.pct,g.perDay?g.calls+' of '+g.perDay+' today':g.calls+' today · daily limit not hit yet',false,true);
      } else if(id==='openai'){
        const o=u.openai;
        if(ai.openai.via==='chatgpt'){
          if(!ai.openai.codex.signedIn){ row('ChatGPT',null,'not signed in'); return; }
          if(!o){ row('ChatGPT',null,'…'); return; }
          const pl=o.plan, runs=o.calls+' run'+(o.calls===1?'':'s')+' · '+o.tokensText+' tokens this month';
          if(!pl||!pl.windows.length){ row('ChatGPT',null,runs+(pl?'':' · limit not read yet'),false,true); return; }
          if(pl.out){ row('ChatGPT',1,'out until '+(pl.out===true?'it resets':fmtWhen(pl.out)),true,pl.out); return; }
          // Codex names each window by its length: 5 hours, a week, 30 days on the free plan
          const span=function(m){ return !m?'':m<=1440?' · '+Math.round(m/60)+'h':m<=10080?' · week':' · month'; };
          pl.windows.forEach(function(w,i){
            row('ChatGPT'+span(w.mins),w.used,pctTxt(w.used)+' used'+(w.resetsAt?' · resets '+fmtWhen(w.resetsAt):'')+(i===pl.windows.length-1?' · '+runs:''),false,w.resetsAt||true);
          });
          return; }
        if(!ai.openai.hasKey){ row('ChatGPT',null,'no key yet'); return; }
        row('ChatGPT',null,o?o.calls+' calls · '+o.tokensText+' tokens this month (pay as you go)':'…',false,!!o);
      } else if(ai[id]&&ai[id].compat){
        const o=u[id];
        if(!ai[id].hasKey){ row(ai.names[id],null,'no key yet'); return; }
        const rt=o&&o.rate; // Groq's own count of requests left today
        if(rt){
          if(o.out){ row(ai.names[id],1,'out until '+(o.out===true?'it resets':fmtWhen(o.out)),true,o.out); return; }
          row(ai.names[id],o.pct,rt.left+' of '+rt.limit+' requests left today'+(rt.resetsAt&&rt.left<rt.limit?' · full again '+fmtWhen(rt.resetsAt):''),false,rt.resetsAt||true);
          return; }
        row(ai.names[id],null,o?o.calls+' calls · '+o.tokensText+' tokens this month (free tier)':'0 calls this month (free tier)',false,!!o);
      } else if(id==='openrouter'){
        const o=u.openrouter;
        if(!ai.openrouter.hasKey){ row('OpenRouter',null,'no key yet'); return; }
        if(!o){ row('OpenRouter',null,'…'); return; }
        const cr=o.credit;
        row('OpenRouter',o.pct,cr?'$'+Number(cr.usage||0).toFixed(2)+(cr.limit?' of $'+cr.limit:' used · no limit set'):o.calls+' calls this month',false,true);
      }
    });
    return rows;
  }
  function usageDraw(){
    const box=$('aiUsage'); box.innerHTML='';
    if(!ai)return;
    // its own card at the top of Settings, always open
    const wrap=el('div','settings-panel');
    const head=el('div','settings-row'); head.style.cssText='margin-top:0;justify-content:space-between;align-items:center';
    head.appendChild(el('span','settings-label','Usage')); head.lastChild.style.marginBottom='0';
    const rf=el('button','ghost mono',useBusy?'checking…':'↻'); rf.title='Check again now'; rf.disabled=useBusy;
    rf.addEventListener('click',function(){ usageLoad(true); });
    head.appendChild(rf); wrap.appendChild(head);
    const draw=function(x){
      const name=x.name, pct=x.pct, text=x.text, out=x.out;
      const r=el('div',''); r.style.cssText='display:flex;align-items:center;gap:10px;margin-top:8px';
      const n=el('span','',name); n.style.cssText='width:96px;flex:none;font-size:13px';
      const track=el('div',''); track.style.cssText='flex:1;height:8px;border-radius:4px;background:var(--chip);overflow:hidden;min-width:60px';
      if(out||pct!=null){ const f=el('div',''); const p=out?1:Math.max(0,Math.min(1,pct));
        f.style.cssText='height:100%;border-radius:4px;width:'+(p*100)+'%;background:'+(out||p>=0.8?'var(--late)':'var(--accent)');
        track.appendChild(f); }
      const t=el('span','mono',text); t.style.cssText='flex:1.3;font-size:11px;color:'+(out?'var(--late)':'var(--muted)')+';text-transform:none;letter-spacing:0';
      r.appendChild(n); r.appendChild(track); r.appendChild(t); wrap.appendChild(r);
    };
    // an AI this computer has no reading of (not signed in here, no key here) shows what another device read
    const now=Date.now(), others=usageShareOthers(window.devState&&window.devState.doc,window.deviceId?window.deviceId():null,now);
    const rows=usageShareMerge(usageRows(),others,usageOn(),now);
    if(!rows.length)wrap.appendChild(el('p','settings-hint','No AI is switched on.'));
    rows.forEach(draw);
    box.appendChild(wrap);
  }
  // what this computer reads goes up with its entry in the devices list (devices.js deviceMe), for the ones that can't
  function usageShare(){ if(ai)window.usageShared=usageShareMine(usageRows(),Date.now()); }
  // quiet: a background re-read, so the button doesn't flip to "checking…" and back each time
  function usageLoad(refresh,quiet){
    if(!window.desktop.aiUsage||useBusy)return;
    useBusy=true; if(!quiet)usageDraw();
    window.desktop.aiUsage(refresh).then(function(u){ use=u; return window.desktop.aiStatus(); })
      .then(function(s){ if(ai&&s&&s.claude)ai.claude=s.claude; }) // the sign-in check finishes a few seconds after start
      .catch(function(){}).then(function(){ useBusy=false; usageShare(); usageDraw(); });
  }
  /* the bars were read once when the app started and then never again, so an app left running showed
     hours-old numbers. Read them again each time Settings opens, and every minute while it stays open
     (the main process only asks Claude or ChatGPT again once its last reading is old enough) */
  const usageShown=function(){ return !!ai&&!$('settingsPanel').hidden&&!document.hidden; };
  new MutationObserver(function(){ if(usageShown())usageLoad(false); }).observe($('settingsPanel'),{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',function(){ if(usageShown())usageLoad(false,true); });
  setInterval(function(){ if(usageShown())usageLoad(false,true); },60*1000);
  // with Settings shut, a look at the readings as they stand (no AI is asked anything) keeps what's shared current
  setInterval(function(){
    if(!ai||useBusy||usageShown()||!window.desktop.aiUsagePeek)return;
    window.desktop.aiUsagePeek().then(function(u){ if(u){ use=u; usageShare(); } }).catch(function(){});
  },5*60*1000);
  window.desktop.aiStatus().then(function(s){ ai=s; aiDraw(); usageLoad(false); }).catch(function(){ $('aiSection').hidden=true; $('aiUsage').hidden=true; });
}
