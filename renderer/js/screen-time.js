/* Screen time: what he was doing on each of his devices, as a kind (School, Work, Watching...) and a short name
   ("Canvas", "Premiere Pro"), a quarter of an hour at a time. This file is the parts with no page in them: telling
   what a window or a phone app is (sctClassify), keeping the day's record, joining his devices into one day
   without counting a minute twice (sctDaySlots), the sync merge, and the year's numbers for the Year in review.
   A computer records the name of the window in front (main/screen-time.js); an Android phone reads the system's own
   app usage (mobile/android ScreenTimePlugin.java). A window's title is never kept or synced: only the kind and the
   short name are. Password managers, banks, sign-in pages and private browser windows are written down as
   "Private" and nothing else. The tab is screen-time-view.js.
   The record, state.screen:
     { days: { 'YYYY-MM-DD': { devs: { <device id>: { k: 'pc'|'phone', n: name, at, s: { <slot 0..95>: [[label, kind, seconds]] } } } }
                             | { sum: { at, rows: [[label, kind, seconds]], hours: [24 seconds], pc, phone } } },   (older than three weeks)
       kinds: { <label>: [kind, at] },   his own pick for a name, on every device
       cleared: ms }                     "Delete everything": anything written before this is dropped
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them.
   Also loaded by main/screen-time.js and test/screen-time.test.js, so it uses no page globals. */
'use strict';

const SCT_CATS=[['school','School'],['work','Work'],['make','Making things'],['talk','Messages and calls'],['social','Social'],['watch','Watching and listening'],['games','Games'],['browse','Browsing'],['other','Other']];
const SCT_COLORS={school:'#2742C8',work:'#0E8A6A',make:'#C2410C',talk:'#7C3AED',social:'#DB2777',watch:'#DC2626',games:'#CA8A04',browse:'#0891B2',other:'#8A8A84'};
const SCT_SLOT_SEC=900, SCT_SLOTS=96, SCT_DETAIL_DAYS=21, SCT_KEEP_YEARS=2, SCT_PRIVATE='Private';
function sctCatName(k){ for(let i=0;i<SCT_CATS.length;i++)if(SCT_CATS[i][0]===k)return SCT_CATS[i][1]; return 'Other'; }
function sctIsCat(k){ return SCT_CATS.some(function(c){ return c[0]===k; }); }

/* ── what a window or an app is ── */
// never looked at, never named: the time is still counted, as "Private"
const SCT_PRIVATE_APP=/1password|bitwarden|keepass|lastpass|dashlane|nordpass|proton ?pass|enpass|roboform|authenticator|authy|credential|windows security|lockapp|logonui|keychain|wallet|bank|credit union|paypal|venmo|cash ?app|zelle|chime|fidelity|schwab|vanguard|robinhood|coinbase|turbotax|providers|\bebt\b/i;
const SCT_PRIVATE_TITLE=/\b(?:inprivate|incognito|private browsing|private window)\b|\b(?:bank(?:ing)?|credit union|chase|wells fargo|capital one|citi(?:bank)?|paypal|venmo|zelle|fidelity|schwab|vanguard|robinhood|coinbase|turbotax|irs|ebt|social security|password|passcode|sign[ -]?in|log[ -]?in|two[- ]factor|verification code|checkout|payment)\b/i;
const SCT_BROWSER=/^(?:chrome|msedge|firefox|brave|opera|opera_gx|vivaldi|arc|safari|iexplore|chromium|zen|librewolf|waterfox|duckduckgo|samsung internet|google chrome|microsoft edge|mozilla firefox)$/i;
const SCT_BROWSER_TAIL=/\s+[-\u2013\u2014|]\s+(?:(?:personal|work|school|profile \d+)\s+[-\u2013\u2014|]\s+)?(?:google chrome|chromium|microsoft\u200b? ?edge|mozilla firefox(?: private browsing)?|firefox|brave|opera(?: gx)?|vivaldi|arc|safari|zen browser|librewolf|duckduckgo)\s*$/i;
// [kind, name, what its app name or its page title looks like]; the first that fits wins
const SCT_KNOWN=[
  ['school','Canvas',/\bcanvas\b|instructure/i],['school','Blackboard',/blackboard/i],['school','Moodle',/moodle/i],['school','Brightspace',/brightspace|\bd2l\b/i],
  ['school','Gradescope',/gradescope/i],['school','Google Classroom',/google classroom|\bclassroom\b/i],['school','Quizlet',/quizlet/i],['school','Khan Academy',/khan academy/i],
  ['school','Coursera',/coursera/i],['school','edX',/\bedx\b/i],['school','Chegg',/chegg/i],['school','Pearson',/pearson|mylab|mastering(?:physics|chemistry|biology)/i],
  ['school','McGraw Hill',/mcgraw|aleks\b/i],['school','WebAssign',/webassign/i],['school','zyBooks',/zybooks/i],['school','Turnitin',/turnitin/i],['school','Duolingo',/duolingo/i],
  ['school','Anki',/\banki\b/i],['school','Schoolwork',/\b(?:syllabus|lecture|homework|assignment|midterm|problem set|study guide|coursework|office hours)\b/i],
  ['make','Premiere Pro',/premiere/i],['make','After Effects',/after ?effects|afterfx/i],['make','Photoshop',/photoshop/i],['make','Illustrator',/illustrator/i],['make','Lightroom',/lightroom/i],
  ['make','DaVinci Resolve',/davinci|\bresolve\b/i],['make','Blender',/blender/i],['make','Figma',/figma/i],['make','Canva',/\bcanva\b/i],['make','CapCut',/capcut/i],['make','Audacity',/audacity/i],
  ['make','OBS',/\bobs(?:64| studio)?\b/i],['make','Ableton',/ableton/i],['make','FL Studio',/fl ?studio|\bfl64\b/i],['make','Final Cut',/final cut/i],['make','Logic Pro',/logic pro/i],['make','GarageBand',/garageband/i],
  ['make','Krita',/krita/i],['make','GIMP',/\bgimp/i],['make','Inkscape',/inkscape/i],['make','Unity',/\bunity\b/i],['make','Godot',/godot/i],
  ['make','VS Code',/visual studio code|^code$|vscode/i],['make','Cursor',/^cursor$/i],['make','Visual Studio',/visual studio|devenv/i],['make','Android Studio',/android studio|studio64/i],['make','Xcode',/xcode/i],
  ['make','JetBrains',/intellij|pycharm|webstorm|rider64|clion|goland|idea64/i],['make','Terminal',/windows ?terminal|^wt$|powershell|^pwsh$|^cmd$|command prompt|^terminal$|iterm|^bash$/i],
  ['make','GitHub',/github/i],['make','Claude',/\bclaude\b/i],['make','ChatGPT',/chatgpt/i],
  ['talk','Discord',/discord/i],['talk','Slack',/\bslack\b/i],['talk','Teams',/\bteams\b/i],['talk','Zoom',/\bzoom\b/i],['talk','Google Meet',/google meet|^meet$/i],['talk','Telegram',/telegram/i],
  ['talk','WhatsApp',/whatsapp/i],['talk','Signal',/^signal$|signal private/i],['talk','Messenger',/messenger/i],['talk','Messages',/^messages$|\bmessaging\b|imessage/i],['talk','FaceTime',/facetime/i],
  ['talk','Skype',/skype/i],['talk','Phone',/^phone$|dialer|\bincallui\b/i],['talk','Gmail',/gmail/i],['talk','Outlook',/outlook/i],['talk','Mail',/^mail$|thunderbird|proton ?mail|yahoo mail|\binbox\b/i],
  ['social','Instagram',/instagram/i],['social','TikTok',/tiktok|musically/i],['social','Snapchat',/snapchat/i],['social','Facebook',/facebook/i],['social','X',/twitter|\/ x$|^x$/i],['social','Reddit',/reddit/i],
  ['social','Threads',/^threads$|threads\.net|on threads/i],['social','Bluesky',/bluesky/i],['social','Pinterest',/pinterest/i],['social','Tumblr',/tumblr/i],['social','BeReal',/bereal/i],['social','LinkedIn',/linkedin/i],
  ['watch','YouTube',/youtube/i],['watch','Netflix',/netflix/i],['watch','Hulu',/\bhulu\b/i],['watch','Disney+',/disney\+|disney ?plus/i],['watch','Prime Video',/prime video/i],['watch','Max',/\bhbo\b|^max$|\| max$/i],
  ['watch','Twitch',/twitch/i],['watch','Crunchyroll',/crunchyroll/i],['watch','Peacock',/peacock/i],['watch','Paramount+',/paramount/i],['watch','Tubi',/\btubi\b/i],['watch','Kick',/\bkick\b - |kick\.com/i],
  ['watch','Plex',/\bplex\b/i],['watch','VLC',/\bvlc\b/i],['watch','Video player',/\bmpv\b|media player|movies & tv|quicktime/i],['watch','Spotify',/spotify/i],['watch','Apple Music',/apple music|itunes/i],
  ['watch','Podcasts',/podcast|pocket ?casts/i],['watch','Audible',/audible/i],
  ['games','Steam',/\bsteam\b/i],['games','Epic Games',/epic games/i],['games','Riot',/riot client|valorant|league of legends/i],['games','Minecraft',/minecraft/i],['games','Roblox',/roblox/i],
  ['games','Fortnite',/fortnite/i],['games','Battle.net',/battle\.net/i],['games','Xbox',/\bxbox\b/i],['games','Genshin Impact',/genshin/i],['games','osu!',/\bosu!?/i],['games','Chess',/chess\.com|lichess/i],
  ['games','0 A.D.',/pyrogenesis|^0 ?a\.?d\.?(?:$|\s)/i], // its program is pyrogenesis.exe
  ['work','Excel',/\bexcel\b/i],['work','Word',/winword|microsoft word|- word$|^word$/i],['work','PowerPoint',/powerpnt|powerpoint/i],['work','OneNote',/onenote/i],['work','Google Docs',/google docs/i],
  ['work','Google Sheets',/google sheets/i],['work','Google Slides',/google slides/i],['work','Google Drive',/google drive/i],['work','Notion',/notion/i],['work','Obsidian',/obsidian/i],
  ['work','QuickBooks',/quickbooks/i],['work','Jira',/\bjira\b/i],['work','Asana',/asana/i],['work','Trello',/trello/i],['work','Linear',/^linear$|linear\.app/i],['work','Shopify',/shopify/i],
  ['work','Acrobat',/acrobat|\.pdf\b/i],['work','Calendar',/calendar/i],['work','Romulus',/romulus/i],
  ['browse','Amazon',/amazon/i],['browse','Walmart',/walmart/i],['browse','eBay',/\bebay\b/i],['browse','Maps',/\bmaps\b/i],['browse','Wikipedia',/wikipedia/i],['browse','Google Search',/google search|- google$|^google$/i],
  ['browse','News',/\bnews\b/i],['browse','Weather',/weather/i],
  ['other','Windows',/^(?:explorer|searchhost|searchapp|shellexperiencehost|startmenuexperiencehost|dwm|taskmgr|systemsettings|windows explorer|finder|dock|loginwindow)$/i]
];
// Android's own kind for an app (ApplicationInfo.category): 0 game, 1 audio, 2 video, 3 image, 4 social, 5 news, 6 maps, 7 productivity
const SCT_ANDROID=['games','watch','watch','make','social','browse','browse','work'];
function sctClip(s,n){ return String(s==null?'':s).replace(/[\u0000-\u001f\u200b]/g,' ').replace(/\s+/g,' ').trim().slice(0,n); }
function sctKnown(text){
  for(let i=0;i<SCT_KNOWN.length;i++)if(SCT_KNOWN[i][2].test(text))return SCT_KNOWN[i];
  return null;
}
/* A window in front on a computer, or an app on the phone → {cat, label, sure} or {private: true}.
   w: {app (the program's file name, no ".exe"), name (how the program names itself), title (the window's; a
   computer only), sys (Android's own kind; a phone only)}. sure: false means the name alone didn't say what he
   was doing, and his own model may be asked (main/screen-time.js). */
function sctClassify(w){
  w=w||{};
  const app=sctClip(w.app,80), title=sctClip(w.title,300);
  // Windows shows its Store apps inside one host program: the window's title is the app's name
  const name=/^applicationframehost$/i.test(app)&&title?title:sctClip(w.name,80)||app;
  if(!app&&!name)return null;
  if(SCT_PRIVATE_APP.test(app)||SCT_PRIVATE_APP.test(name))return {private:true};
  const browser=SCT_BROWSER.test(app)||SCT_BROWSER.test(name);
  if(browser){
    if(!title)return {cat:'browse',label:sctAppName(name),sure:true};
    if(SCT_PRIVATE_TITLE.test(title))return {private:true};
    const page=title.replace(SCT_BROWSER_TAIL,''), k=sctKnown(page);
    return k?{cat:k[0],label:k[1],sure:true}:{cat:'browse',label:sctAppName(name),sure:false,browser:true};
  }
  if(title&&SCT_PRIVATE_TITLE.test(title)&&/\b(?:inprivate|incognito|private browsing|password|passcode)\b/i.test(title))return {private:true};
  const k=sctKnown(app)||sctKnown(name);
  if(k)return {cat:k[0],label:k[1],sure:true};
  if(w.sys>=0&&w.sys<SCT_ANDROID.length)return {cat:SCT_ANDROID[w.sys],label:sctAppName(name),sure:true};
  // a bank, a sign-in or a checkout in an app the rules don't know (a browser not on the list, a PDF): counted under
  // the app's name and never asked about, so neither its title nor a picture of it goes to the model
  return {cat:'other',label:sctAppName(name),sure:!!(title&&SCT_PRIVATE_TITLE.test(title))};
}
// a program's name, tidied: "Google Chrome", not "chrome.exe" or "GOOGLE CHROME (64-bit)"
function sctAppName(name){
  let s=sctClip(name,60).replace(/\.exe$/i,'').replace(/\s*\((?:64|32)-bit\)|\s+x64$/i,'');
  if(s&&s===s.toLowerCase())s=s.replace(/(^|[\s_-])[a-z]/g,function(c){ return c.toUpperCase(); }).replace(/[_-]/g,' ');
  return s.slice(0,40)||'Something else';
}
/* his own model's answer about a window it was asked about ("watch, YouTube") → {cat, label} or null ("unsure", or
   nothing usable). The question is sctAskWords. */
function sctAskWords(w,withPicture){
  return 'Someone is using their computer. Say what they are doing right now as ONE of these words: '+
    SCT_CATS.map(function(c){ return c[0]+' ('+c[1].toLowerCase()+')'; }).join(', ')+'.\n'+
    'Program: '+sctClip(w.name||w.app,80)+'\nWindow title: '+sctClip(w.title,200)+'\n'+
    (withPicture?'The picture is that window. ':'')+
    'Answer with the one word, a comma, then the short name of the site or program (two or three words at most). '+
    'Nothing else. If you cannot tell, answer: unsure';
}
function sctParseGuess(text){
  const s=sctClip(text,200).replace(/^["'`*\s]+|["'`*.\s]+$/g,'');
  const m=/^([a-z]+)\s*[,:;-]\s*(.+)$/i.exec(s)||/^([a-z]+)$/i.exec(s);
  if(!m)return null;
  const cat=m[1].toLowerCase(); if(!sctIsCat(cat))return null;
  const label=sctClip(m[2]||'',40).replace(/^["'`*\s]+|["'`*.\s]+$/g,'');
  if(label&&(SCT_PRIVATE_TITLE.test(label)||label.split(' ').length>5))return {cat:cat,label:''};
  return {cat:cat,label:label};
}
// the same window asked about once: its program and its title with the numbers and the changing parts out
function sctAskKey(w){ return (sctClip(w.app,40)+'|'+sctClip(w.title,200).replace(SCT_BROWSER_TAIL,'').replace(/\(\d+\)|\d+/g,'#')).toLowerCase().slice(0,160); }

/* ── the record ── */
function sctDayKeyOf(ms){ const d=new Date(ms); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function sctDayStart(key){ const p=key.split('-').map(Number); return new Date(p[0],p[1]-1,p[2]).getTime(); }
function sctAddDays(key,n){ const p=key.split('-').map(Number); return sctDayKeyOf(new Date(p[0],p[1]-1,p[2]+n,12).getTime()); }
function sctSlotOf(ms){ const d=new Date(ms); return Math.floor((d.getHours()*60+d.getMinutes())/15); }
function sctRow(r){
  if(!Array.isArray(r))return null;
  const label=sctClip(r[0],40), sec=Math.round(+r[2]||0);
  return label&&sec>0?[label,sctIsCat(r[1])?r[1]:'other',sec]:null;
}
// one slot of one device: its biggest four, never more than the quarter hour
function sctSlotClean(list){
  const by={};
  (Array.isArray(list)?list:[]).forEach(function(r){ const c=sctRow(r); if(!c)return; const k=c[0]+'\n'+c[1]; if(by[k])by[k][2]+=c[2]; else by[k]=c; });
  const rows=Object.keys(by).map(function(k){ return by[k]; }).sort(function(a,b){ return b[2]-a[2]||(a[0]<b[0]?-1:1); }).slice(0,4);
  let room=SCT_SLOT_SEC;
  return rows.map(function(r){ const s=Math.min(r[2],room); room-=s; return [r[0],r[1],s]; }).filter(function(r){ return r[2]>0; });
}
function sctDevClean(d){
  if(!d||typeof d!=='object')return null;
  const s={}, src=d.s&&typeof d.s==='object'?d.s:{};
  Object.keys(src).forEach(function(k){ const i=+k; if(!(i>=0&&i<SCT_SLOTS&&Math.floor(i)===i))return; const c=sctSlotClean(src[k]); if(c.length)s[i]=c; });
  return {k:d.k==='phone'?'phone':'pc',n:sctClip(d.n,40),at:+d.at||0,s:s};
}
function sctSumClean(m){
  if(!m||typeof m!=='object')return null;
  const rows=(Array.isArray(m.rows)?m.rows:[]).map(sctRow).filter(Boolean).slice(0,40);
  const hours=[]; for(let h=0;h<24;h++)hours.push(Math.max(0,Math.round(+(m.hours||[])[h]||0)));
  return {at:+m.at||0,rows:rows,hours:hours,pc:Math.max(0,Math.round(+m.pc||0)),phone:Math.max(0,Math.round(+m.phone||0))};
}
function sctNorm(raw){
  const r=raw&&typeof raw==='object'?raw:{}, out={days:{},kinds:{},cleared:+r.cleared||0};
  const src=r.days&&typeof r.days==='object'?r.days:{};
  Object.keys(src).forEach(function(day){
    const d=src[day]; if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!d||typeof d!=='object')return;
    if(d.sum){ const m=sctSumClean(d.sum); if(m&&m.rows.length&&m.at>out.cleared)out.days[day]={sum:m}; return; }
    const devs={};
    Object.keys(d.devs&&typeof d.devs==='object'?d.devs:{}).slice(0,12).forEach(function(id){
      const c=sctDevClean(d.devs[id]); if(c&&c.at>out.cleared&&Object.keys(c.s).length)devs[String(id).slice(0,80)]=c;
    });
    if(Object.keys(devs).length)out.days[day]={devs:devs};
  });
  const kinds=r.kinds&&typeof r.kinds==='object'?r.kinds:{};
  Object.keys(kinds).slice(0,400).forEach(function(label){
    const v=kinds[label], name=sctClip(label,40);
    if(name&&Array.isArray(v)&&sctIsCat(v[0]))out.kinds[name]=[v[0],+v[1]||0];
  });
  return out;
}
/* seconds of one thing on this device, into the quarter hour that `at` falls in. dev: {id, k, n}.
   A day already folded into its sum (older than three weeks) takes nothing more. */
function sctPut(screen,dev,at,label,cat,sec,now){
  const day=sctDayKeyOf(at), slot=sctSlotOf(at);
  let d=screen.days[day]; if(d&&d.sum)return false;
  if(!d)d=screen.days[day]={devs:{}};
  let me=d.devs[dev.id]; if(!me)me=d.devs[dev.id]={k:dev.k==='phone'?'phone':'pc',n:sctClip(dev.n,40),at:0,s:{}};
  me.s[slot]=sctSlotClean((me.s[slot]||[]).concat([[label,cat,sec]]));
  me.at=now||Date.now(); me.n=sctClip(dev.n,40)||me.n;
  return true;
}
/* a phone's day from the system's own list of what was in front and when: [{label, cat, start, end}] (ms) →
   the slots of `day`, as a device record keeps them. Nothing from before `since` (Delete everything) */
function sctSlotsFrom(spans,day,since){
  const from=sctDayStart(day), to=sctDayStart(sctAddDays(day,1)), s={};
  (spans||[]).forEach(function(x){
    let a=Math.max(from,+since||0,+x.start||0); const b=Math.min(to,+x.end||0);
    while(a<b){
      // the next quarter hour, counted from the day's start: on the night the clocks go back an hour comes twice
      const slot=sctSlotOf(a), stop=Math.min(b,a+(900000-((a-from)%900000)));
      (s[slot]=s[slot]||[]).push([x.label,x.cat,Math.round((stop-a)/1000)]);
      a=stop;
    }
  });
  Object.keys(s).forEach(function(k){ s[k]=sctSlotClean(s[k]); if(!s[k].length)delete s[k]; });
  return s;
}
// this device's whole day, replaced (the phone reads the day again each time). → true when it changed
function sctSetDay(screen,dev,day,slots,now){
  const d=screen.days[day]; if(d&&d.sum)return false;
  const old=d&&d.devs[dev.id];
  if(JSON.stringify(old?old.s:{})===JSON.stringify(slots))return false;
  if(!Object.keys(slots).length){ if(old){ delete d.devs[dev.id]; if(!Object.keys(d.devs).length)delete screen.days[day]; } return !!old; }
  (screen.days[day]=d||{devs:{}}).devs[dev.id]={k:dev.k==='phone'?'phone':'pc',n:sctClip(dev.n,40),at:now||Date.now(),s:slots};
  return true;
}

/* ── his devices as one day ──
   Each quarter of an hour is at most a quarter of an hour, however many devices were on. Everything every device
   wrote down for it goes in one pile, the longest first, and the pile is cut at fifteen minutes: a computer left
   open while he is on his phone adds nothing (it only records while he is using it), and a phone in his hand
   while a film plays on the computer shares the time with it instead of doubling it.
   → [96] of [[label, kind, seconds, 'pc'|'phone']] */
function sctDaySlots(d){
  const out=[]; for(let i=0;i<SCT_SLOTS;i++)out.push([]);
  if(!d||!d.devs)return out;
  const ids=Object.keys(d.devs).sort();
  for(let i=0;i<SCT_SLOTS;i++){
    const pile=[];
    ids.forEach(function(id){ const dev=d.devs[id]; (dev.s[i]||[]).forEach(function(r){ pile.push([r[0],r[1],r[2],dev.k,id]); }); });
    if(!pile.length)continue;
    pile.sort(function(a,b){ return b[2]-a[2]||(a[3]===b[3]?0:a[3]==='pc'?-1:1)||(a[4]<b[4]?-1:a[4]>b[4]?1:0)||(a[0]<b[0]?-1:1); });
    let room=SCT_SLOT_SEC;
    pile.forEach(function(r){ const s=Math.min(r[2],room); if(s<=0)return; room-=s; out[i].push([r[0],r[1],s,r[3]]); });
  }
  return out;
}
// his pick for a name wins over what was written down
function sctCatOf(label,cat,kinds){ const k=kinds&&kinds[label]; return k&&label!==SCT_PRIVATE?k[0]:cat; }
/* one day's numbers → {total, byCat {kind: seconds}, rows [{label, cat, sec}] (longest first), hours [24],
   slots [96] (the kind that filled most of each quarter hour, or null; null for a folded day), pc, phone, devices [names]} */
function sctDayTotals(d,kinds){
  const t={total:0,byCat:{},rows:[],hours:new Array(24).fill(0),slots:null,pc:0,phone:0,devices:[]};
  if(!d)return t;
  const by={};
  const add=function(label,cat,sec){
    const c=sctCatOf(label,cat,kinds), k=label+'\n'+c;
    t.total+=sec; t.byCat[c]=(t.byCat[c]||0)+sec;
    if(by[k])by[k].sec+=sec; else by[k]={label:label,cat:c,sec:sec};
  };
  if(d.sum){
    d.sum.rows.forEach(function(r){ add(r[0],r[1],r[2]); });
    t.hours=d.sum.hours.slice(); t.pc=d.sum.pc; t.phone=d.sum.phone;
  } else {
    t.slots=[];
    sctDaySlots(d).forEach(function(list,i){
      const cats={}; let best=null;
      list.forEach(function(r){
        add(r[0],r[1],r[2]); t.hours[Math.floor(i/4)]+=r[2]; t[r[3]==='phone'?'phone':'pc']+=r[2];
        const c=sctCatOf(r[0],r[1],kinds); cats[c]=(cats[c]||0)+r[2];
        if(!best||cats[c]>cats[best])best=c;
      });
      t.slots.push(best);
    });
    Object.keys(d.devs).sort().forEach(function(id){ const n=d.devs[id].n||(d.devs[id].k==='phone'?'Phone':'Computer'); if(t.devices.indexOf(n)===-1)t.devices.push(n); });
  }
  t.rows=Object.keys(by).map(function(k){ return by[k]; }).sort(function(a,b){ return b.sec-a.sec||(a.label<b.label?-1:1); });
  return t;
}
// days older than three weeks keep their totals only; anything older than two years goes
function sctFold(screen,now){
  const cut=sctAddDays(sctDayKeyOf(now||Date.now()),-SCT_DETAIL_DAYS), gone=(new Date(now||Date.now()).getFullYear()-SCT_KEEP_YEARS)+'-01-01';
  let changed=false;
  Object.keys(screen.days).forEach(function(day){
    const d=screen.days[day];
    if(day<gone){ delete screen.days[day]; changed=true; return; }
    if(day>=cut||d.sum)return;
    const t=sctDayTotals(d,null); let at=0;
    Object.keys(d.devs).forEach(function(id){ at=Math.max(at,d.devs[id].at); });
    if(!t.total){ delete screen.days[day]; changed=true; return; }
    screen.days[day]={sum:{at:at,rows:t.rows.slice(0,40).map(function(r){ return [r.label,r.cat,r.sec]; }),hours:t.hours,pc:t.pc,phone:t.phone}};
    changed=true;
  });
  return changed;
}
function sctSumTotal(m){ return m.rows.reduce(function(s,r){ return s+r[2]; },0); }
/* this device's record and the synced one as one. A device only ever writes its own part of a day, so for each
   device the newer copy wins; a folded day wins over an unfolded one; his picks: the newer wins; "Delete
   everything" on any device clears what was written before it on all of them.
   → {merged, changedLocal, changedRemote} */
function sctMerge(local,remoteDoc,now){
  const a=sctNorm(local), b=sctNorm(remoteDoc), cleared=Math.max(a.cleared,b.cleared);
  const out={days:{},kinds:{},cleared:cleared};
  const live=function(x){ return x.at>cleared; };
  Object.keys(a.days).concat(Object.keys(b.days)).forEach(function(day){
    if(out.days[day])return;
    const x=a.days[day], y=b.days[day];
    const sums=[x&&x.sum,y&&y.sum].filter(function(m){ return m&&live(m); });
    if(sums.length){
      sums.sort(function(p,q){ return sctSumTotal(q)-sctSumTotal(p)||q.at-p.at; });
      out.days[day]={sum:sums[0]}; return;
    }
    const devs={};
    [x,y].forEach(function(d){ if(!d||!d.devs)return; Object.keys(d.devs).forEach(function(id){ const v=d.devs[id]; if(live(v)&&(!devs[id]||v.at>devs[id].at))devs[id]=v; }); });
    if(Object.keys(devs).length)out.days[day]={devs:devs};
  });
  [a.kinds,b.kinds].forEach(function(k){ Object.keys(k).forEach(function(label){ if(!out.kinds[label]||k[label][1]>out.kinds[label][1])out.kinds[label]=k[label]; }); });
  sctFold(out,now);
  const canon=function(s){ return JSON.stringify([s.cleared,Object.keys(s.days).sort().map(function(k){ return [k,sctStable(s.days[k])]; }),Object.keys(s.kinds).sort().map(function(k){ return [k,s.kinds[k]]; })]); };
  const m=canon(out);
  return {merged:out,changedLocal:m!==canon(a),changedRemote:m!==canon(b)};
}
function sctStable(v){
  if(Array.isArray(v))return v.map(sctStable);
  if(v&&typeof v==='object'){ const o={}; Object.keys(v).sort().forEach(function(k){ o[k]=sctStable(v[k]); }); return o; }
  return v;
}

/* ── words and the year ── */
// 5400 → "1 h 30 min"; under a minute → "under a minute"
function sctTime(sec){
  const m=Math.round(sec/60); if(m<1)return sec>0?'under a minute':'0 min';
  const h=Math.floor(m/60), r=m%60;
  return h?h+' h'+(r?' '+r+' min':''):r+' min';
}
/* the Year in review's part: → { total (hours), days, perDay (hours on a day with any), byCat [{key, name, value (hours)}]
   (biggest first), top [{name, cat, value}] (five, never "Private"), byMonth [12] (hours), busiestMonth,
   bestDay {day, hours}, phoneShare (0..1), peakHour (-1 with nothing) } */
function screenYear(screen,year){
  const s=sctNorm(screen), byCat={}, by={}, byMonth=new Array(12).fill(0), hours=new Array(24).fill(0);
  let total=0, days=0, best=null, phone=0;
  Object.keys(s.days).forEach(function(day){
    if(+day.slice(0,4)!==year)return;
    const t=sctDayTotals(s.days[day],s.kinds); if(!t.total)return;
    total+=t.total; days++; phone+=t.phone; byMonth[+day.slice(5,7)-1]+=t.total;
    t.hours.forEach(function(v,h){ hours[h]+=v; });
    Object.keys(t.byCat).forEach(function(c){ byCat[c]=(byCat[c]||0)+t.byCat[c]; });
    t.rows.forEach(function(r){ if(r.label===SCT_PRIVATE)return; const k=r.label; if(by[k])by[k].sec+=r.sec; else by[k]={name:r.label,cat:r.cat,sec:r.sec}; });
    if(!best||t.total>best.sec)best={day:day,sec:t.total};
  });
  const h=function(sec){ return Math.round(sec/360)/10; };
  let bm=-1, ph=-1;
  byMonth.forEach(function(v,i){ if(v>0&&(bm<0||v>byMonth[bm]))bm=i; });
  hours.forEach(function(v,i){ if(v>0&&(ph<0||v>hours[ph]))ph=i; });
  return {total:h(total),days:days,perDay:days?h(total/days):0,
    byCat:Object.keys(byCat).map(function(c){ return {key:c,name:sctCatName(c),value:h(byCat[c])}; }).filter(function(r){ return r.value>0; }).sort(function(x,y){ return y.value-x.value||(x.name<y.name?-1:1); }),
    top:Object.keys(by).map(function(k){ return {name:by[k].name,cat:by[k].cat,value:h(by[k].sec)}; }).filter(function(r){ return r.value>0; }).sort(function(x,y){ return y.value-x.value||(x.name<y.name?-1:1); }).slice(0,5),
    byMonth:byMonth.map(h),busiestMonth:bm,bestDay:best?{day:best.day,hours:h(best.sec)}:null,phoneShare:total?phone/total:0,peakHour:ph};
}
// a made-up year of it, for the review's sample (reviewSample in year-review.js). Same year: the same numbers
function sctSample(year,now){
  let seed=year*104729;
  const rnd=function(){ seed=(seed*1103515245+12345)%2147483648; return seed/2147483648; };
  const stop=Math.min(now||Infinity,new Date(year+1,0,1).getTime()-1), days={};
  const things=[['Canvas','school',50],['Google Docs','work',45],['Premiere Pro','make',40],['YouTube','watch',70],['Discord','talk',35],['Instagram','social',40],['Minecraft','games',30],['Google Chrome','browse',45],['Spotify','watch',20],['Private','other',6]];
  for(let d=new Date(year,0,1,12);d.getTime()<=stop;d.setDate(d.getDate()+1)){
    const rows=[], hours=new Array(24).fill(0); let pc=0, phone=0;
    const weekend=d.getDay()===0||d.getDay()===6, summer=d.getMonth()>=5&&d.getMonth()<=7;
    things.forEach(function(x){
      let m=x[2]*(0.3+rnd()*1.2);
      if(x[1]==='school')m*=weekend||summer?0.15:1.4;
      if(x[1]==='games'||x[1]==='watch')m*=weekend?1.6:0.8;
      const sec=Math.round(m)*60; if(sec<300)return;
      rows.push([x[0],x[1],sec]);
      const onPhone=x[1]==='social'||(x[1]==='talk'&&rnd()<0.5); if(onPhone)phone+=sec; else pc+=sec;
      hours[9+Math.floor(rnd()*13)]+=sec;
    });
    days[sctDayKeyOf(d.getTime())]={sum:{at:d.getTime(),rows:rows,hours:hours,pc:pc,phone:phone}};
  }
  return {days:days,kinds:{},cleared:0};
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={SCT_CATS:SCT_CATS,SCT_COLORS:SCT_COLORS,SCT_PRIVATE:SCT_PRIVATE,SCT_SLOT_SEC:SCT_SLOT_SEC,sctCatName:sctCatName,sctIsCat:sctIsCat,sctClassify:sctClassify,sctAppName:sctAppName,
    sctAskWords:sctAskWords,sctParseGuess:sctParseGuess,sctAskKey:sctAskKey,sctDayKeyOf:sctDayKeyOf,sctAddDays:sctAddDays,sctSlotOf:sctSlotOf,sctNorm:sctNorm,sctPut:sctPut,sctSlotsFrom:sctSlotsFrom,
    sctSetDay:sctSetDay,sctDaySlots:sctDaySlots,sctCatOf:sctCatOf,sctDayTotals:sctDayTotals,sctFold:sctFold,sctMerge:sctMerge,sctTime:sctTime,screenYear:screenYear,sctSample:sctSample};
}
