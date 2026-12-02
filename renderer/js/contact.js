/* Contact: the "Questions or problems? Write to ..." line at the bottom of Settings. CONTACT_EMAIL is the one
   place the address lives; while it is empty the line stays hidden. The link is a plain mailto:, which
   main/window.js hands to the computer's mail app (agent/util.js isMailLink) and the phone hands to its own. */

const CONTACT_EMAIL='';
// one plain address only, so nothing but "who to write to" can ride in the link
function contactHref(addr){
  const a=String(addr||'').trim();
  return /^[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(a)?'mailto:'+a+'?subject=Romulus':'';
}
if (typeof module !== 'undefined' && module.exports) module.exports = { CONTACT_EMAIL, contactHref };

if (typeof document !== 'undefined') {
  const contactTo=contactHref(CONTACT_EMAIL);
  if(contactTo){
    const a=document.getElementById('contactLink');
    a.textContent=CONTACT_EMAIL.trim(); a.href=contactTo;
    document.getElementById('contactRow').hidden=false;
  }
}
