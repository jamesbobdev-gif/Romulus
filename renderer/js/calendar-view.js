/* The Calendar tab.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── calendar view ── */
function formatDate(d){ return dayKey(d); }

function switchTab(tab){
  closeDayPop();
  if(tab!==state.activeTab)state.selectedId=null;
  if(tab==='hours'&&state.activeTab!=='hours'&&typeof hoursEnter==='function')hoursEnter(); // the Hours tab opens on today
  if(tab==='screen'&&state.activeTab!=='screen'&&typeof screenEnter==='function')screenEnter(); // so does Screen time, with what was just recorded
  state.activeTab=tab;
  if(tab!=='ideas')ideaLeave();
  if(tab!=='finance')financeLeave();
  [['tabHome','home'],['tabList','list'],['tabAgent','agent'],['tabSchool','school'],['tabWork','work'],['tabCal','calendar'],['tabIdeas','ideas'],['tabHours','hours'],['tabKitchen','kitchen'],['tabFinance','finance'],['tabHealth','health'],['tabScreen','screen'],['tabFamily','family'],['tabApps','apps']].forEach(function(p){
    $(p[0]).classList.toggle('active',tab===p[1]);
    $(p[0]).setAttribute('aria-selected',String(tab===p[1]));
  });
  const act=document.querySelector('.tab.active'); // the bar scrolls sideways: bring the tab picked into view
  if(act&&act.scrollIntoView)act.scrollIntoView({inline:'center',block:'nearest'}); // centred, so it isn't under an edge fade
  $('listView').hidden=tab==='home'||tab==='calendar'||isViewTab(tab);
  $('homeView').hidden=tab!=='home'; // home.js; render() below draws it
  document.body.classList.toggle('home-mode',tab==='home');
  $('calView').hidden=tab!=='calendar';
  document.body.classList.toggle('cal-mode',tab==='calendar'); // the calendar takes the whole window (calendar.css)
  if(tab!=='calendar'&&typeof cvClosePop==='function')cvClosePop();
  $('ideasView').hidden=tab!=='ideas';
  $('hoursView').hidden=tab!=='hours';
  $('kitchenView').hidden=tab!=='kitchen';
  $('financeView').hidden=tab!=='finance';
  $('healthView').hidden=tab!=='health';
  $('screenView').hidden=tab!=='screen';
  $('kitchenView').hidden=tab!=='kitchen';
  $('familyView').hidden=tab!=='family';
  $('appsPanel').hidden=tab!=='apps'; // apps.js
  if(typeof drawSyncNudge==='function')drawSyncNudge(); // welcome.js: the sync line belongs to To do; the tabs that don't call render() drop it here
  document.querySelector('.composer').hidden=tab==='home'||tab==='calendar'||isViewTab(tab); // the calendar makes events and tasks itself
  document.body.classList.toggle('ideas-mode',tab==='ideas');
  if(tab==='calendar') renderCal(); else if(tab==='ideas') renderIdeas(); else if(tab==='hours') renderHours(); else if(tab==='finance') renderFinance(); else if(tab==='health') renderHealth(); else if(tab==='screen') renderScreen(); else if(tab==='kitchen') renderKitchen(); else if(tab==='family') renderFamily(); else if(tab==='apps'){ if(window.appsEnter)window.appsEnter(); } else render();
}
