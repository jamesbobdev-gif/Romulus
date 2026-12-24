/* Photos on Agent tasks, kitchen pictures and the "I'm stuck" screenshots, encrypted before they go up.
   They live in a public bucket (agent-attachments): a file is served to anyone who has its exact address, and
   the addresses sit in task history. So the bytes go up as ciphertext, AES-256-GCM under a key made from the
   agent sync key (HKDF-SHA256, the purpose as salt and info), laid out as iv (12 bytes) + ciphertext + tag.
   Every device that holds the agent key opens them; the server and anyone who finds an address cannot.
   A sealed photo is told from an older plain one by its name, which starts with 'e1_'.
   agent/file-seal.js is the same on the Node side (the Claude runner, the mini PC); test/file-seal.test.js
   holds the two together. Loads before agent-chat.js, which uploads and shows them. */
'use strict';

const ATT_INFO='romulus-attachments-v1';
const ATT_MARK='e1_';
const attKeys=new Map(); // agent sync key → Promise<CryptoKey>
function attCryptoOk(){ return typeof crypto!=='undefined'&&!!(crypto.subtle&&crypto.subtle.deriveKey); }
function attKey(syncKey){
  syncKey=String(syncKey);
  if(!attKeys.has(syncKey))attKeys.set(syncKey,(async function(){
    const enc=new TextEncoder(), s=enc.encode(ATT_INFO);
    const raw=await crypto.subtle.importKey('raw',enc.encode(syncKey),'HKDF',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:s,info:s},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  })());
  return attKeys.get(syncKey);
}
// bytes → iv + ciphertext + tag
async function attSealBytes(syncKey,bytes){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:iv},await attKey(syncKey),bytes));
  const out=new Uint8Array(12+ct.length); out.set(iv,0); out.set(ct,12);
  return out;
}
async function attOpenBytes(syncKey,sealed){
  sealed=sealed instanceof Uint8Array?sealed:new Uint8Array(sealed);
  if(sealed.length<28)throw new Error('not a sealed photo');
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:sealed.subarray(0,12)},await attKey(syncKey),sealed.subarray(12)));
}
// is this photo address a sealed one (by its file name)
function attSealed(url){
  try{ return new URL(String(url)).pathname.split('/').pop().indexOf(ATT_MARK)===0; }catch(e){ return false; }
}

if(typeof module!=='undefined'&&module.exports)module.exports={ATT_INFO,ATT_MARK,attSealBytes,attOpenBytes,attSealed};
