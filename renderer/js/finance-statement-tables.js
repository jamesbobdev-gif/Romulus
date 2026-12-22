/* Finance tab, the statements card: the income statement and the balance sheet that finance-statements.js
   works out, drawn as accountant-style tables. A line opens to the transactions behind it.
   One of the page scripts in renderer/js: they share one global scope and load in the order index.html lists them. */
'use strict';

/* ── statements (finance-statements.js): an income statement and a balance sheet, accountant-style ── */
// accounting style: negatives in parentheses, nothing as a dash
function finAcct(n,cur){
  if(!n||Math.abs(n)<0.005)return '—';
  const s=finMoney(Math.abs(n),cur);
  return n<0?'('+s+')':s;
}
// onMark: he changed a payee's tag from here (the tab redraws what depends on it)
function finStatements(d,cur,onMark){
  const card=el('div','fin-card fin-statements');
  let which='income'; try{ which=localStorage.getItem('finStmt')||'income'; }catch(e){}
  const views=el('div','fin-views');
  const body=el('div','fin-stmt-wrap');
  const draw=function(){
    views.querySelectorAll('button').forEach(function(b){ b.classList.toggle('on',b.dataset.v===which); });
    body.textContent='';
    if(which==='balance')finBalanceTable(body,balanceSheet(d.accounts),cur);
    else finIncomeTable(body,incomeStatement(d.accounts,d.kinds),cur,d,onMark);
  };
  [['income','Income statement'],['balance','Balance sheet']].forEach(function(p){
    const b=el('button','ghost mono',p[1]); b.dataset.v=p[0];
    b.addEventListener('click',function(){ which=p[0]; try{ localStorage.setItem('finStmt',which); }catch(e){} draw(); });
    views.appendChild(b);
  });
  card.appendChild(views); card.appendChild(body);
  draw();
  // folded: last full month's net income
  const inc=incomeStatement(d.accounts,d.kinds), last=inc.net.length-2;
  return finFoldable(card,'statements','Statements',last>=0?inc.cols[last].label+' net income '+finAcct(inc.net[last],cur):'');
}
// one statement table: [kind, label, values, items] rows. kind: 'head' (a section name), 'line', 'sub' (a subtotal),
// 'total' (underlined twice), 'pct', 'gap'. A line with items opens to list the transactions behind it.
function finStmtTable(host,cols,rows,cur,title,note,itemTools){
  host.appendChild(el('div','fin-stmt-title',title));
  const wrap=el('div','fin-stmt-scroll');
  const t=el('table','fin-stmt');
  const hr=el('tr');
  hr.appendChild(el('th',null,''));
  cols.forEach(function(c){ hr.appendChild(el('th','mono'+(c.partial?' partial':''),c.label+(c.partial?' so far':''))); });
  const thead=el('thead'); thead.appendChild(hr); t.appendChild(thead);
  const tb=el('tbody');
  rows.forEach(function(r){
    const tr=el('tr','st-'+r[0]);
    if(r[0]==='gap'){ const td=el('td'); td.colSpan=cols.length+1; tr.appendChild(td); tb.appendChild(tr); return; }
    const name=el('td','st-name',r[1]); name.title=r[1]; tr.appendChild(name);
    cols.forEach(function(c,i){
      const v=r[2]?r[2][i]:null;
      tr.appendChild(el('td','st-num'+(c.partial?' partial':''),r[0]==='head'||r[0]==='subhead'?'':r[0]==='pct'?(v==null?'—':(v<0?'('+Math.abs(v*100).toFixed(0)+'%)':(v*100).toFixed(0)+'%')):finAcct(v,cur)));
    });
    tb.appendChild(tr);
    if(r[3]&&r[3].length){
      tr.classList.add('st-open'); tr.title='Show the transactions behind this line';
      let detail=null;
      tr.addEventListener('click',function(){
        if(detail){ detail.remove(); detail=null; tr.classList.remove('shown'); return; }
        detail=el('tr','st-detail'); const td=el('td'); td.colSpan=cols.length+1;
        td.appendChild(finStmtItems(r[3],cols,cur,itemTools&&itemTools(r)));
        detail.appendChild(td); tr.after(detail); tr.classList.add('shown');
      });
    }
  });
  t.appendChild(tb); wrap.appendChild(t); host.appendChild(wrap);
  if(note)host.appendChild(el('p','fin-note',note));
}
// the transactions behind a statement line, newest first (tool: an extra button for each, or nothing)
function finStmtItems(items,cols,cur,tool){
  const box=el('div','fin-stmt-items');
  items.slice().sort(function(a,b){ return b.t.posted-a.t.posted; }).slice(0,200).forEach(function(x){
    const row=el('div','fin-stmt-item');
    row.appendChild(el('span','mono fin-date',finDate(x.t.posted)));
    const what=el('span','fin-desc'); what.appendChild(el('span',null,x.t.description||'(no description)'));
    const raw=[x.t.bank,x.t.memo].filter(Boolean).join(' · ');
    what.appendChild(el('span','fin-sub',(raw?raw+' · ':'')+x.account));
    row.appendChild(what);
    if(tool)row.appendChild(tool(x));
    row.appendChild(el('span','fin-amt'+(x.t.amount>0?' pos':''),(x.t.amount>0?'+':'')+finMoney(x.t.amount,cur)));
    box.appendChild(row);
  });
  if(items.length>200)box.appendChild(el('p','fin-note','And '+(items.length-200)+' more.'));
  return box;
}
function finIncomeTable(host,s,cur,d,onMark){
  const rows=[['head','Income']];
  s.income.forEach(function(r){ rows.push(['line',r.name,r.vals,r.items]); });
  if(!s.income.length)rows.push(['line','No income in these months',null]);
  rows.push(['sub','Total income',s.incomeTotal],['gap'],['head','Variable costs']);
  s.variable.forEach(function(r){ rows.push(['line',r.name,r.vals,r.items]); });
  rows.push(['sub','Total variable costs',s.variableTotal],['gap'],['head','Fixed costs']);
  s.fixed.forEach(function(r){ rows.push(['line',r.name,r.vals,r.items]); });
  rows.push(['sub','Total fixed costs',s.fixedTotal],['gap'],
    ['total','Net income',s.net],['pct','Savings rate',s.savingsRate]);
  finStmtTable(host,s.cols,rows,cur,'Income statement',
    'Tap a line to see its transactions.',
    // money in: a "not income" button on each, so a transfer counted as income can be taken out
    function(r){ return s.income.indexOf(s.income.find(function(x){ return x.items===r[3]; }))===-1?null:function(x){ return finIncomeTag(x.t,'income',onMark); }; });
}
function finBalanceTable(host,b,cur){
  const rows=[['head','Assets']];
  if(b.cash.length){ rows.push(['subhead','Cash']); b.cash.forEach(function(r){ rows.push(['line',r.name,r.vals]); }); rows.push(['sub','Total cash',b.cashTotal]); }
  if(b.investments.length){ rows.push(['subhead','Investments']); b.investments.forEach(function(r){ rows.push(['line',r.name,r.vals]); }); rows.push(['sub','Total investments',b.investTotal]); }
  rows.push(['sub','Total assets',b.assetTotal],['gap'],['head','Liabilities']);
  b.liabilities.forEach(function(r){ rows.push(['line',r.name,r.vals]); });
  if(!b.liabilities.length)rows.push(['line','Nothing owed',null]);
  rows.push(['sub','Total liabilities',b.liabilityTotal],['gap'],
    ['margin','Working capital',b.workingCapital],['gap'],['total','Net worth',b.netWorth]);
  finStmtTable(host,b.cols,rows,cur,'Balance sheet',
    'Cash minus cards and short-term debt.');
}
