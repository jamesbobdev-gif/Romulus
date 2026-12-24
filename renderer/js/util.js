/* Small helpers that page scripts each used to write for themselves: the local date as "2026-11-16",
   escaping text for HTML, bytes to and from base64, and shrinking a picture before it is sent or saved.
   Loaded first, so every other page script can use them. agent/util.js has the same date and escape
   helpers for agent/ and main/ (test/util.test.js checks the two agree).
   A file a test loads on its own reaches these with
   (typeof dayKey==='function'?dayKey:require('./util').dayKey), as finance-bills.js does for its costs. */

function utilPad2(n){ return String(n).padStart(2,'0'); }
// a Date or a time in ms → "YYYY-MM-DD" on this device's clock (not UTC)
function dayKey(d){ const t=d instanceof Date?d:new Date(d); return t.getFullYear()+'-'+utilPad2(t.getMonth()+1)+'-'+utilPad2(t.getDate()); }
/* the page was drawn on day `was`: has midnight passed since? → the new "YYYY-MM-DD", or '' on the same day.
   A computer left on (or asleep) overnight kept yesterday's date at the top and yesterday as "today" in Hours
   and the Calendar until Romulus was restarted (init.js pageDayCheck) */
function pageNewDay(was,now){ const k=dayKey(now); return k!==was?k:''; }
// a Date or a time in ms → "YYYY-MM"
function monthKey(d){ const t=d instanceof Date?d:new Date(d); return t.getFullYear()+'-'+utilPad2(t.getMonth()+1); }
function escapeHtml(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
// a link → its hostname, lowercase ("www." kept); '' when it isn't a link
function hostOf(u){ try{ return new URL(String(u)).hostname.toLowerCase().replace(/\.$/,''); }catch(e){ return ''; } }
// text → the same text safe to put inside a RegExp, so it matches itself and nothing else
function escapeRe(s){ return String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }
// bytes (Uint8Array or ArrayBuffer) → base64, in chunks so a big picture doesn't overflow the call stack
function bytesToB64(bytes){
  const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes); let s='';
  for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));
  return btoa(s);
}
// base64 (or base64url, padding optional) → Uint8Array
function b64ToBytes(s){
  const t=String(s).replace(/-/g,'+').replace(/_/g,'/'), bin=atob(t+'==='.slice((t.length+3)%4)), out=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);
  return out;
}

/* a picture file → a canvas at most maxSide px on its long side. Rejects with Error(badText) when the
   file isn't a picture the browser can read. */
function pictureCanvas(file,maxSide,badText){
  return new Promise(function(ok,fail){
    const url=URL.createObjectURL(file), im=new Image();
    im.onload=function(){
      const k=Math.min(1,maxSide/Math.max(im.naturalWidth,im.naturalHeight));
      const c=document.createElement('canvas'); c.width=Math.max(1,Math.round(im.naturalWidth*k)); c.height=Math.max(1,Math.round(im.naturalHeight*k));
      c.getContext('2d').drawImage(im,0,0,c.width,c.height); URL.revokeObjectURL(url);
      ok(c);
    };
    im.onerror=function(){ URL.revokeObjectURL(url); fail(new Error(badText||'not a picture')); };
    im.src=url;
  });
}
// → {mime:'image/jpeg', b64}, for sending to an AI
function pictureB64(file,maxSide,badText){
  return pictureCanvas(file,maxSide,badText).then(function(c){ return {mime:'image/jpeg',b64:c.toDataURL('image/jpeg',0.85).split(',')[1]}; });
}
// → a JPEG Blob, for uploading or saving
function pictureBlob(file,maxSide,badText){
  return pictureCanvas(file,maxSide,badText).then(function(c){
    return new Promise(function(ok,fail){ c.toBlob(function(b){ if(b)ok(b); else fail(new Error(badText||'not a picture')); },'image/jpeg',0.85); });
  });
}

/* A link or picture address that came from outside (the AI's answer, a synced row, a backup file) → the address when
   it is a plain web one, else ''. Anything else never goes into an href or a src: "javascript:" runs as the page on
   a phone (no Content-Security-Policy there), and a file or \\server\share address makes Windows sign in to it. */
function webUrl(u){ u=String(u==null?'':u).trim(); return /^https?:\/\/[^\s/?#\\]+/i.test(u)?u:''; }
function webPicture(u){ u=String(u==null?'':u).trim(); return /^(https:\/\/[^\s/?#\\]+|data:image\/(png|jpe?g|webp|gif);base64,|blob:)/i.test(u)?u:''; }
/* Custom theme CSS as it may be put on the page. A theme travels between devices in a synced row, and CSS that can
   fetch an address can send what is on the page away one piece at a time (a rule per input value, each with its own
   background picture). So a theme never fetches: no url(), image-set(), src() or @import, and no backslash, which
   is how CSS spells those in disguise. Colors, sizes and fonts already on the device are all a theme needs. */
function themeSafeCss(css){
  return String(css==null?'':css).replace(/\\/g,'').replace(/@import\b/gi,'@x-import').replace(/\b(url|image-set|-webkit-image-set|src|image|cross-fade|element)\s*\(/gi,'none(');
}
/* The last line of defence for the same thing: a click on any link whose address is not a web page, a mail address,
   a file this page made (blob:) or a place on this page goes nowhere, wherever on the page the link was built. */
if (typeof document !== 'undefined') document.addEventListener('click', function(e){
  const a=e.target&&e.target.closest?e.target.closest('a[href]'):null;
  if(a&&!/^(https?:|mailto:|blob:|#)/i.test(String(a.getAttribute('href')||'').trim()))e.preventDefault();
}, true);
if (typeof module !== 'undefined' && module.exports) module.exports = { webUrl, webPicture, themeSafeCss, dayKey, pageNewDay, monthKey, escapeHtml, hostOf, escapeRe, bytesToB64, b64ToBytes, pictureCanvas, pictureB64, pictureBlob };
