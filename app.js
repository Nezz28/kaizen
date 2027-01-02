{
'use strict';
const PC=window.kaizenPC||null, INFO=window.KAIZEN||{};
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const copy=o=>JSON.parse(JSON.stringify(o));
const num=n=>Number(n).toLocaleString('fr-FR');
const {iso,day,add,diff,wd,monday,mins,isDay,span,avg,plain,dur,dec,nb,eauAdd,eauTxt,minutes}=Calcul;

/* ---------- Dates locales (AAAA-MM-JJ) ---------- */
const today=()=>iso(new Date());
const cap=s=>s[0].toUpperCase()+s.slice(1);
const fmt=(s,o)=>cap(day(s).toLocaleDateString('fr-FR',o));
const long=s=>fmt(s,{weekday:'long',day:'numeric',month:'long'});
const dm=s=>day(s).toLocaleDateString('fr-FR',{day:'numeric',month:'short'});
const hm=m=>{m=(m+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const short=t=>t.replace(/^0(?=\d:)/,'');

/* ---------- Données ----------
   C : réglages et modèles. D : un objet par jour. Tout est vide au premier lancement. */
const blank=()=>({t:0,name:'',kcal:null,city:'',lat:null,lon:null,start:today(),tasks:[],meals:[0,1,2].map(()=>({name:'',kcal:0})),sport:Array(7).fill(null)});
let C=blank(),D={},uid='';
const KEY='kaizen-perso';
try{const o=JSON.parse(localStorage.getItem(KEY));if(o?.C?.tasks){C={...C,...o.C};D=o.D||{};uid=o.uid||''}}catch(e){}
let mark=0; // change à chaque écriture : dit aux appareils liés s'il y a du nouveau
const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify({C,D,uid}))}catch(e){}mark++;linkChanged()};
const K=Calcul.make({C:()=>C,D:()=>D,mark:()=>mark,today});
const {get,dates,meals,sport,lifts,tasks,slept,ratio,touched,kg7,serie,records}=K;

/* ---------- Écriture et synchronisation privée ---------- */
let wait=!!window.claude?.use; // vrai tant qu'on ignore si le compte a déjà des données
let col=null,ready=false,state='Enregistré sur cet appareil';
const busy=new Map();
function push(id){ // une écriture à la fois par document
  if(!col||!ready)return;
  if(busy.has(id)){busy.set(id,true);return}
  busy.set(id,false);
  const body=id=='config'?C:D[id];
  (body?col.doc(id).set(copy(body)):col.doc(id).delete()).then(()=>{state='Synchronisé dans ton compte'},e=>{state='Enregistré sur cet appareil';console.warn('sync',e?.code);if(e?.code=='invalid_argument')col=null})
    .finally(()=>{const again=busy.get(id);busy.delete(id);if(again)push(id)});
}
const write=id=>{persist();push(id)};
const setDay=(d,o,soft)=>{D[d]=Fusion.stamp(D[d],o,Date.now(),soft);write(d)};
const setConf=o=>{C={...blank(),...Fusion.stamp(C,o,Date.now())};write('config')};
const onDay=(d,fn,soft)=>{const o=copy(get(d));fn(o);setDay(d,o,soft)};
const onConf=fn=>{const o=copy(C);fn(o);setConf(o)};
/* Annuler remet seulement ce que l'action a changé, pas ce qu'un autre appareil a envoyé entre-temps */
function change(msg,fn,more){
  const c=copy(C),old=copy(D);fn();medalsCheck();render();
  const conf=Fusion.delta(C,c),back=Object.keys(D).map(k=>[k,Fusion.delta(D[k],old[k]||{})]).filter(x=>Object.keys(x[1]).length);
  toast(msg,()=>{
    for(const [k,P] of back)setDay(k,Fusion.apply(D[k]||{},P));
    if(Object.keys(conf).length)setConf(Fusion.apply(C,conf));
    won=null;medalsCheck();render();
  },more);
}
/* Intègre des données venues d'ailleurs ; renvoie vrai si quelque chose a changé ici */
function absorb(conf,days){
  let moved=false;
  if(conf&&Array.isArray(conf.tasks)){const n={...blank(),...Fusion.merge(C,conf)};if(!Fusion.same(n,C)){C=n;moved=true}}
  for(const k in days||{}){
    const v=days[k];if(!isDay(k)||!v||typeof v!='object'||(v.t||0)<=(C.wiped||0))continue;
    const n=Fusion.merge(D[k],v);if(!D[k]||!Fusion.same(n,D[k])){D[k]=n;moved=true}
  }
  prune();return moved;
}
/* Redessine sans couper une saisie en cours */
let stale=false;
const typing=()=>document.activeElement?.matches('main input:not([type=checkbox]),main textarea');
const refresh=()=>{if(typing())stale=true;else render()};
document.addEventListener('focusout',()=>setTimeout(()=>{if(stale&&!typing()){stale=false;render()}},50));
const prune=()=>{if(C.wiped)for(const k in D)if((D[k].t||0)<=C.wiped)delete D[k]};
async function sync(){
  const [db,user]=await Promise.all([claude.use('db'),claude.use('user')]);
  const id=await user?.id();if(!db||!id)return;
  if(uid&&uid!=id){C=blank();D={};render()} // autre compte sur le même navigateur : rien n'est mélangé
  uid=id;persist();
  col=db.collection('data/users/'+id+'/perso/jours');
  col.onSnapshot(s=>{
    const far={};for(const d of s.docs){const v=d.data();if(v)far[d.id]=copy(v)}
    const {config,...days}=far;let moved=absorb(config,days);
    if(!s.metadata.fromCache){
      if(!ready){ready=true;state='Synchronisé dans ton compte';if(wait){wait=false;moved=true}setTimeout(weather,500);if(route=='donnees')moved=true}
      if(C.t&&!Fusion.same(C,config))push('config');
      for(const k in D)if(!Fusion.same(D[k],far[k]))push(k);
    }
    if(moved){persist();paint();refresh()}
  },()=>{col=null;state='Enregistré sur cet appareil';if(wait){wait=false;render()}});
  return true;
}

/* ---------- Messages et fenêtres ---------- */
let timer;
/* more : [libellé, action], un second bouton qui annule puis refait l'action en plus large */
function toast(msg,undo,more){
  const b=$('toast'),m=$('toastM');b.hidden=false;b.firstChild.textContent=msg;b.lastChild.hidden=!undo;m.hidden=!more;m.textContent=more?more[0]:'';
  b.lastChild.onclick=()=>{b.hidden=true;undo()};m.onclick=()=>{b.hidden=true;undo();more[1]()};
  clearTimeout(timer);timer=setTimeout(()=>b.hidden=true,6000);
}
/* champs : [id, libellé, type, valeur] */
const DAYN=['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'];
function ask(title,fields,done,{del,ok='Enregistrer',text,link}={}){
  const g=$('dlg');if(g.open)return;
  $('dlgT').textContent=title;$('dlgOk').textContent=ok;g.querySelector('.del').hidden=!del;g.querySelector('[value=no]').hidden=ok=='Fermer';
  $('fields').innerHTML=(text?`<p>${esc(text)}</p>`:'')+(link?`<a class="btn" href="${link[1]}" target="_blank" rel="noopener">${link[0]}</a>`:'')+fields.map(([id,l,type,v,opt])=>type=='long'?`<textarea id="f-${id}" aria-label="${esc(l)}" maxlength="2000" placeholder="${esc(l)}" class="long">${esc(v)}</textarea>`:type=='area'?`<textarea id="f-${id}" aria-label="${esc(l)}" readonly>${esc(v)}</textarea>`
    :type=='icon'?`<fieldset class="pick"><legend>${esc(l)}</legend>${TI.map(k=>`<label title="${TIN[k]}"><input type="radio" name="f-${id}" value="${k}" aria-label="${TIN[k]}"${k==v?' checked':''}><i>${ic(k)}</i></label>`).join('')}</fieldset>`
    :type=='color'?`<fieldset class="pick col8"><legend>${esc(l)}</legend>${TC.map((c,i)=>`<label><input type="radio" name="f-${id}" value="${i}" aria-label="Couleur ${i+1}"${i==v?' checked':''}><i style="background:${c}"></i></label>`).join('')}</fieldset>`
    :type=='days'?`<fieldset class="pick dw"><legend>${esc(l)}</legend>${['L','M','M','J','V','S','D'].map((x,i)=>`<label><input type="checkbox" name="f-${id}" value="${i}" aria-label="${DAYN[i]}"${!v||v.includes(i)?' checked':''}><i>${x}</i></label>`).join('')}</fieldset>`
    :type=='raw'?v
    :type=='select'?`<label>${esc(l)}<select id="f-${id}">${opt.map(([k,n])=>`<option value="${esc(k)}"${k==v?' selected':''}>${esc(n)}</option>`).join('')}</select></label>`
    :type=='checkbox'?`<label class="chk"><input id="f-${id}" type="checkbox"${v?' checked':''}>${esc(l)}</label>`
    :`<label>${esc(l)}<input id="f-${id}" type="${type}" value="${esc(v)}"${opt?'':' required'}${type=='number'?' min="0" step="1"':''}${id=='kg'?' inputmode="decimal"':''}></label>`).join('');
  g.returnValue='';
  g.onclose=()=>{if(g.open)return;g.onclose=null;if(g.returnValue=='ok')done(id=>{const f=$('f-'+id);if(!f){const r=[...g.querySelectorAll(`[name="f-${id}"]:checked`)].map(x=>x.value);return r}return f.type=='checkbox'?f.checked:f.value.trim()});else if(g.returnValue=='del')del()};
  g.showModal();$('fields').scrollTop=0;$('fields').querySelector('input:not([type=checkbox]):not([type=radio]),textarea')?.focus();
}
$('dlg').addEventListener('keydown',e=>{if(e.key=='Enter'&&e.target.matches('input')){e.preventDefault();$('dlgOk').click()}});

/* ---------- Icônes ---------- */
const ICON={check:'<path d="M4 9.5l3.2 3L14 5.8"/>',
  sun:'<circle cx="9" cy="9" r="3.2"/><path d="M9 1.5v1.4M9 15.1v1.4M1.5 9h1.4M15.1 9h1.4M3.7 3.7l1 1M13.3 13.3l1 1M3.7 14.3l1-1M13.3 4.7l1-1"/>',
  cal:'<rect x="1.8" y="3.2" width="14.4" height="13" rx="2.5"/><path d="M1.8 7.3h14.4M5.6 1.5v3M12.400 1.5v3"/>',
  fork:'<path d="M3 1.8v4.4a2.2 2.2 0 0 0 4.4 0V1.8M5.2 1.8v14.4M14.5 16.2V1.8c-2.6 1-3.3 4-3.3 7.6h3.3"/>',
  bar:'<path d="M5.6 9h6.8M4.8 5.2v7.6M13.2 5.2v7.6M1.8 7v4M16.2 7v4"/>',
  up:'<path d="M1.5 13l4.8-4.8 3.2 3L16.2 4.8M11.6 4.8h4.6v4.6"/>',
  clock:'<circle cx="9" cy="9" r="7.4"/><path d="M9 4.8V9l2.8 1.6"/>',
  star:'<path d="M9 1.7l2.2 4.7 5.1.7-3.7 3.6.9 5.1L9 13.3l-4.5 2.5.9-5.1L1.7 7.1l5.1-.7z"/>',
  set:'<path d="M1.8 5.5h8.4M14 5.5h2.2M1.8 12.5H4M7.800 12.5h8.4"/><circle cx="12.100" cy="5.5" r="1.9"/><circle cx="5.9" cy="12.5" r="1.9"/>',
  db:'<ellipse cx="9" cy="4" rx="7" ry="2.5"/><path d="M2 4v10c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V4M2 9c0 1.4 3.1 2.5 7 2.5S16 10.4 16 9"/>',
  link:'<rect x="5" y="1.5" width="8" height="15" rx="2"/><path d="M8.200 13.800h1.600"/>',dots:'<circle cx="4" cy="9" r=".8"/><circle cx="9" cy="9" r=".8"/><circle cx="14" cy="9" r=".8"/>',
  get:'<path d="M9 2v9M5.5 7.800L9 11.300l3.5-3.5M2.500 15.500h13"/>',
  bell:'<path d="M4.200 12.500V8a4.800 4.800 0 0 1 9.600 0v4.500l1.400 1.300H2.800zM7.300 16a1.900 1.900 0 0 0 3.400 0"/>',
  drop:'<path d="M9 1.800c2.800 3.200 4.800 5.600 4.800 8.500a4.800 4.800 0 0 1-9.600 0C4.200 7.400 6.200 5 9 1.800z"/>',
  book:'<path d="M9 4.500C7.500 3.300 5 2.800 2 3v11.500c3-.2 5.500.3 7 1.500 1.500-1.200 4-1.700 7-1.500V3c-3-.2-5.500.3-7 1.500zM9 4.500V16"/>',
  moon:'<path d="M7 2.300a7 7 0 1 0 8.800 8.800A6.200 6.200 0 0 1 7 2.300z"/>',
  bag:'<rect x="1.800" y="5.500" width="14.400" height="10" rx="2"/><path d="M6.300 5.500V3.800c0-.8.500-1.300 1.300-1.300h2.800c.8 0 1.300.5 1.300 1.300v1.700M1.800 10h14.400"/>',
  heart:'<path d="M9 15.500S2 11.500 2 6.700A3.700 3.700 0 0 1 9 5a3.700 3.700 0 0 1 7 1.700c0 4.800-7 8.800-7 8.800z"/>',
  leaf:'<path d="M3 15C3 7 8 3 15.500 2.800 15.800 10 12 14.500 5 13.500M3 15c1.500-4 4-6 7.500-7.500"/>',
  walk:'<circle cx="10" cy="2.900" r="1.500"/><path d="M9.500 6L8 10.500l3 2 .8 4M8 10.500L5.500 16M5 8.500L9.500 6l1.500 2.500 2.500.8"/>',
  pen:'<path d="M3 15l.8-3.500L12 3.300a1.500 1.500 0 0 1 2.200 0l.5.500a1.500 1.500 0 0 1 0 2.200L6.500 14.200z"/>',
  code:'<path d="M5.500 5L1.800 9l3.700 4M12.500 5l3.700 4-3.700 4M10.200 3.500L7.800 14.500"/>',
  note:'<path d="M6.500 14V4l8-1.800v9.800"/><circle cx="4.500" cy="14" r="2"/><circle cx="12.500" cy="12" r="2"/>',
  home:'<path d="M2.500 8L9 2.500 15.500 8v7.500h-4.300v-4.500H6.800v4.500H2.500z"/>',
  bath:'<path d="M1.800 9.500h14.400c0 3.500-1.500 5.300-4 5.300H5.800c-2.500 0-4-1.800-4-5.300zM4 9.500V4.200a2 2 0 0 1 3.800-.8M5 14.800l-.8 1.700M13 14.800l.8 1.700"/>',
  pill:'<rect x="1.700" y="5.700" width="14.600" height="6.600" rx="3.300" transform="rotate(-40 9 9)"/><path d="M6.800 6.500l4.300 5"/>',
  phone:'<rect x="5" y="1.500" width="8" height="15" rx="2"/><path d="M8.200 13.800h1.600"/>',
  bolt:'<path d="M10 1.500L3.500 10.500h4.700L7.500 16.500 14.500 7.300H9.700z"/>',
  flame:'<path d="M9 1.800c.5 3 4.800 4.700 4.800 9a4.800 4.800 0 0 1-9.600 0c0-2 1-3.300 2-4.300.2 1.300.8 2 1.500 2.200C7.300 6 7.500 3.500 9 1.800z"/>',
  lock:'<rect x="3.500" y="8" width="11" height="8" rx="2"/><path d="M5.800 8V5.500a3.200 3.200 0 0 1 6.400 0V8"/>',
  copy:'<rect x="6" y="6" width="10" height="10" rx="2"/><path d="M12 6V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/>',
  key:'<rect x="1.500" y="4.500" width="15" height="9.500" rx="2"/><path d="M4.500 7.500h.1M7.500 7.500h.1M10.500 7.500h.1M13.500 7.500h.1M5.500 11h7"/>',
  target:'<circle cx="9" cy="9" r="7.300"/><circle cx="9" cy="9" r="3.800"/><circle cx="9" cy="9" r=".6"/>',
  duo:'<circle cx="6.500" cy="6" r="2.800"/><path d="M1.500 15.500c0-3 2.200-4.700 5-4.700s5 1.700 5 4.700M11.500 3.300a2.800 2.800 0 0 1 0 5.400M13.500 11.200c1.900.6 3 2.100 3 4.300"/>',
  play:'<path d="M5.500 3.500v11l8.500-5.500z"/>',pause:'<path d="M6 4v10M12 4v10"/>',stop:'<rect x="4.500" y="4.500" width="9" height="9" rx="1.500"/>',
  img:'<rect x="1.800" y="3" width="14.400" height="12" rx="2.500"/><circle cx="6" cy="7" r="1.300"/><path d="M2.500 13.500l4-3.700 3 2.700 2.500-2 4 3.200"/>',
  minus:'<path d="M4 9h10"/>',croix:'<path d="M5 5l8 8M13 5l-8 8"/>',
  plus:'<path d="M9 4v10M4 9h10"/>',l:'<path d="M11 4L6 9l5 5"/>',r:'<path d="M7 4l5 5-5 5"/>',out:'<path d="M5 13L13 5M6.5 5H13v6.5"/>'
};
const ic=n=>`<svg class="ic" viewBox="0 0 18 18" aria-hidden="true">${ICON[n]}</svg>`;
const check='<svg class="ic" viewBox="0 0 18 18" aria-hidden="true"><use href="#check"/></svg>';
const SEG=['#5f6af2','#7fd0ea','#c3b5fb','#f3a9d3','#f7aecb','#fda67e','#ff8f5e'];

/* Une icône et une couleur par tâche : devinées d'après le nom, modifiables dans la fenêtre de la tâche */
const TI=['star','drop','book','bar','walk','moon','sun','fork','bag','heart','leaf','pen','code','note','home','bath','pill','phone','bolt','clock'];
const TIN={star:'Étoile',drop:'Eau',book:'Lecture',bar:'Muscu',walk:'Marche',moon:'Nuit',sun:'Matin',fork:'Repas',bag:'Travail',heart:'Cœur',leaf:'Calme',pen:'Écriture',code:'Code',note:'Musique',home:'Maison',bath:'Toilette',pill:'Santé',phone:'Téléphone',bolt:'Énergie',clock:'Horloge'};
const TC=['#7fd4ee','#8fa2ff','#c3b5fb','#f5aed2','#ffab85','#ff8f5e','#f2d479','#8fdcb0'];
const GUESS=[['drop',/\b(eau|boire|hydrat)/],['book',/\b(lire|lecture|livre|pages?|revis|etud|cours|apprendre|langue|anglais)/],['bar',/\b(sport|muscu|gym|salle|pompes|traction|abdos|seance|entrain)/],['walk',/\b(march|courir|course|footing|run|pas\b|velo|promen|sortir)/],['moon',/\b(dormir|coucher|sommeil|lit\b|nuit|dodo)/],['sun',/\b(reveil|lever|matin|soleil)/],['fork',/\b(manger|repas|cuisin|dejeuner|diner|petit.dej|proteine)/],['bag',/\b(travail|boulot|bosser|emploi|offres?|cv\b|candidat|entretien|bureau|projet)/],['leaf',/\b(medit|respir|calme|yoga|etir|gratitude|relax)/],['pen',/\b(ecri|journal|noter|dessin|planif|bilan)/],['code',/\b(code|coder|program|dev\b)/],['note',/\b(musique|guitare|piano|chant|basse|batterie)/],['home',/\b(menage|ranger|vaisselle|lessive|linge|courses|maison|poubelle)/],['bath',/\b(douche|dents|bain|skincare|visage|toilette|rasage)/],['pill',/\b(vitamine|medic|complement|creatine|magnesium|omega)/],['phone',/\b(telephone|ecran|reseaux|appel|insta|tiktok)/],['heart',/\b(famille|ami|copine|copain|maman|papa|parents)/]];
const tIc=t=>t.kind=='sport'?'bar':TI.includes(t.ic)?t.ic:(GUESS.find(g=>g[1].test(plain(t.name||'')))||['star'])[0];
const tCol=t=>TC[Number.isInteger(t.col)&&TC[t.col]?t.col:({drop:0,bath:0,book:1,code:1,phone:1,moon:2,leaf:7,pen:2,heart:3,note:3,bar:5,walk:4,bolt:6,sun:6,fork:4,bag:2,home:7,pill:7,clock:1,star:6})[tIc(t)]];
const badge=t=>`<i class="tic" style="--c:${tCol(t)}">${ic(tIc(t))}</i>`;

/* ---------- Navigation ---------- */
const PAGES={aujourdhui:['sun',"Aujourd'hui"],semaine:['cal','Semaine'],repas:['fork','Repas'],sport:['bar','Sport'],progres:['up','Progrès'],routines:['clock','Routines'],objectifs:['target','Objectifs'],defi:['duo','Défi'],succes:['star','Succès'],reglages:['set','Réglages'],donnees:['db','Données'],rappels:['bell','Rappels'],lien:['link','Mon téléphone']};
const fx={};
let route='aujourdhui',V=today(),W=monday(V),last=V,prep=false,range=30,app=null;
const LINK=!!PC,NOTI=!!PC?.notify;
function read(){const h=location.hash.slice(1);route=PAGES[h]&&(h!='lien'||LINK)&&(h!='rappels'||NOTI)?h:'aujourdhui'}
function go(r){if(route==r)return render();route=r;fx.page=true;try{location.hash=r}catch(e){}render();scrollTo(0,0)}
const weekNo=d=>Math.floor(diff(monday(C.start),d)/7)+1;
const weekT=d=>weekNo(d)>0?'Semaine '+weekNo(d):'Avant le départ';

/* ---------- Météo (Open-Meteo, dans l'appli installée) ---------- */
let desk=null,wxState='',wxBusy=false,tries=0;
const SKY=c=>c==0?['su','Dégagé']:c<3?['mo','Peu nuageux']:c==3?['cl','Couvert']:c<50?['fo','Brouillard']:c<70?['ra','Pluie']:c<80?['sn','Neige']:c<83?['ra','Averses']:c<90?['sn','Averses de neige']:['ra','Orage'];
const sky=(c,night)=>{const [i]=SKY(c);return `<svg class="cloud" viewBox="0 0 34 26" aria-hidden="true"><use href="#${i=='su'&&night?'nu':i}"/></svg>`};
async function load(url){
  if(desk?.childProcess){
    const r=await desk.childProcess.exec(`curl -sS --max-time 20 "${url}"`,{timeout:25000});
    if(r.code!==0)throw Error(r.stderr||'curl');return JSON.parse(r.stdout);
  }
  const r=await fetch(url);if(!r.ok)throw Error(r.status);return r.json();
}
const canLoad=()=>!!desk?.childProcess||!window.claude;
async function weather(asked){
  if(wxBusy||!canLoad())return;
  if(!C.city)return;
  if(desk){
    let p=await desk.permissions.state('full-access').catch(()=>'unavailable');
    if(asked&&p=='denied'){await desk.permissions.manage().catch(()=>{});p=await desk.permissions.state('full-access').catch(()=>'unavailable')}
    if(p=='unavailable'||p=='denied'||(p=='prompt'&&!asked)){if(p=='unavailable'&&tries++<6)setTimeout(weather,5000);wxState=p=='unavailable'?'none':'ask';return render()}
  }
  wxBusy=true;wxState='load';render();
  try{
    if(!Number.isFinite(C.lat)){
      const q=encodeURIComponent(C.city).replace(/[!'()*~]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
      const g=(await load(`https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=1&language=fr`)).results?.[0];
      if(!g){wxState='city';return}
      onConf(c=>{c.lat=+g.latitude;c.lon=+g.longitude;c.city=String(g.name)});
    }
    const j=await load(`https://api.open-meteo.com/v1/forecast?latitude=${Number(C.lat)}&longitude=${Number(C.lon)}&current=temperature_2m,apparent_temperature,weather_code,is_day&hourly=temperature_2m,weather_code,is_day,precipitation&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=2`);
    const H=j.hourly,now=j.current.time,i0=Math.max(0,H.time.findIndex(t=>t.slice(0,13)==now.slice(0,13))),h24={};
    for(let i=0;i<24;i++)h24[i]=[Math.round(H.temperature_2m[i]),H.precipitation[i]];
    const wx={city:C.city,temp:Math.round(j.current.temperature_2m),code:j.current.weather_code,night:j.current.is_day?0:1,feel:Math.round(j.current.apparent_temperature),min:Math.round(j.daily.temperature_2m_min[0]),max:Math.round(j.daily.temperature_2m_max[0]),at:hm(new Date().getHours()*60+new Date().getMinutes()),h24,
      hours:[0,1,2,3,4,5].map(k=>{const i=i0+k;return [k?Number(H.time[i].slice(11,13))+' h':'Maint.',H.weather_code[i],Math.round(H.temperature_2m[i]),H.is_day[i]?0:1]})};
    onDay(today(),o=>{o.wx=wx});wxState='';
  }catch(e){console.warn('météo',e?.message);wxState=String(e?.message).startsWith('EPERM')?'ask':'fail'}
  finally{wxBusy=false;render()}
}

/* ---------- Page Aujourd'hui ---------- */
function advice(){
  const N=span(V,7).filter(d=>get(d).bed),late=N.filter(d=>get(d).bed<'12:00').length,t=C.tasks.filter(t=>t.at>='20:00').sort((a,b)=>a.at<b.at?-1:1).at(-1);
  if(late<4||!t||(C.sugNo&&Math.abs(diff(C.sugNo,today()))<7))return null;
  return {late,n:N.length,t,to:hm(mins(t.at)-15)};
}
function wxCard(){
  const w=get(V).wx,T=tasks(V).find(t=>t.kind=='sport');
  if(!w&&!C.city&&!canLoad())return '';
  if(!w){
    const now=V==today();
    const [msg,btn,to]=!now?['Pas de météo enregistrée ce jour-là.']
      :!C.city?['Ajoute ta ville pour voir la météo du jour.','Choisir ma ville','data-go="reglages"']
      :wxState=='none'?["La météo n'est pas disponible dans cette version de l'appli."]
      :wxState=='load'?['Chargement de la météo…']
      :wxState=='city'?[`Ville introuvable : ${C.city}. Change-la dans Réglages.`]
      :wxState=='fail'?["La météo n'a pas pu être chargée.",'Réessayer']
      :wxState=='ask'?["Pour lire Open-Meteo, l'appli te demandera un accès complet à cet ordinateur. Elle ne s'en sert que pour charger la météo.",'Activer la météo']
      :["La météo en direct se charge dans l'appli installée. Elle apparaîtra aussi ici ensuite."];
    return `<section class="card sky"><div class="top"><h2>Météo</h2><span>${esc(C.city)}</span></div><div class="empty"><svg class="cloud" viewBox="0 0 34 26" style="width:68px;stroke-width:1.35;color:var(--ink3)" aria-hidden="true"><use href="#cl"/></svg><p>${esc(msg)}</p>${btn?`<button class="btn w" id="wxGo" ${to||'data-act="wx"'}>${btn}</button>`:''}</div></section>`;
  }
  const h=T&&w.h24?.[+T.at.slice(0,2)];
  return `<section class="card sky"><div class="top"><h2>Météo</h2><span>${esc(w.city)}</span></div>
    <div class="now"><div><strong>${esc(w.temp)} <span>°C</span></strong><p>${SKY(w.code)[1]}</p><p>Ressenti ${esc(w.feel)} °C · ${esc(w.min)} °C / ${esc(w.max)} °C</p></div>${sky(w.code,w.night)}</div>
    <ul class="hours">${w.hours.map(x=>`<li>${esc(x[0])}${sky(x[1],x[3])}<b>${esc(x[2])}°</b></li>`).join('')}</ul>
    ${T?`<p class="gym"><b>Séance</b> <span>${esc(T.at)} · ${esc(T.name.replace(/^Sport · /,''))}${h?` · ${esc(h[0])} °C · ${h[1]>.1?'pluie':'sec'}`:''}</span></p>`:''}
    <p class="hint">Open-Meteo · mis à jour à ${esc(w.at)}</p></section>`;
}
function spark(){
  const P=span(V,8).map((d,i)=>[i,get(d).kg]).filter(p=>Number.isFinite(p[1]));
  if(!P.length)return '';
  const lo=Math.min(...P.map(p=>p[1])),hi=Math.max(...P.map(p=>p[1])),a=P[0][0],b=P.at(-1)[0];
  const X=i=>b>a?5+(i-a)/(b-a)*160:165,Y=v=>hi>lo?5+(hi-v)/(hi-lo)*25:18;
  return `<svg class="trend" viewBox="0 0 170 40" role="img" aria-label="Pesées des 8 derniers jours"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="4" y1="0" x2="166" y2="0">${accent().map((c,i)=>`<stop offset="${[0,.45,.7,1][i]}" stop-color="${c}"/>`).join('')}</linearGradient></defs><path d="M${P.map(p=>X(p[0]).toFixed(1)+' '+Y(p[1]).toFixed(1)).join('L')}" fill="none" stroke="url(#g)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${X(b)}" cy="${Y(P.at(-1)[1])}" r="4.5" fill="#fff"/></svg>`;
}
/* Anneau de progression */
const ring=(p,in_='',cls='')=>`<span class="ring ${cls}${p>=1?' full':''}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17"/>${p>0?`<circle class="v" cx="20" cy="20" r="17" pathLength="100" stroke-dasharray="${Math.min(100,p*100).toFixed(1)} 100"/>`:''}</svg><b>${in_}</b></span>`;
const seg=i=>(ACC[C.accent]&&C.accent!='iris')?accent()[i%4]:SEG[i%7];
const nowM=()=>{const d=new Date();return d.getHours()*60+d.getMinutes()};
/* « dans 25 min », pour la prochaine étape */
function rel(at){
  if(V!=today())return '';
  const n=mins(at)-nowM();
  return n==0?'maintenant':n>0?(n<60?`dans ${n} min`:`dans ${Math.floor(n/60)} h${n%60?' '+String(n%60).padStart(2,'0'):''}`):'à rattraper';
}
const salut=()=>{const h=new Date().getHours();return h>=18||h<4?'Bonsoir':'Bonjour'};
function strip(){
  const t0=today(),A=Array.from({length:7},(_,i)=>add(monday(V),i));
  return `<nav class="strip" aria-label="Jours de la semaine">${A.map(d=>`<button id="j-${d}" data-act="open" data-d="${d}"${d>t0?' disabled':''}${d==V?' aria-current="date"':''} class="${d==t0?'now-d':''}" aria-label="${long(d)}, ${Math.round(ratio(d)*100)} %"><small>${fmt(d,{weekday:'short'}).slice(0,3)}</small>${ring(d>t0?0:ratio(d),day(d).getDate())}</button>`).join('')}</nav>`;
}
let hide=false;try{hide=localStorage.getItem('kaizen-masque')=='1'}catch(e){}
function taskList(T){
  const late=t=>V==today()&&!t.on&&mins(t.at)<nowM(),part=t=>t.at<'12:00'?'Matin':t.at<'18:00'?'Après-midi':'Soir';
  const L=hide?T.filter(t=>!t.on||fx.task==t.id):T,heads=T.length>3&&new Set(T.map(part)).size>1;let was='';
  return L.map(t=>{const h=heads&&part(t)!=was?`<li class="part" aria-hidden="true">${was=part(t)}</li>`:'';
    return h+`<li data-id="${esc(t.id)}" class="${t.on?'on':''}${late(t)?' late':''}${fx.task==t.id?' pop':''}" style="--c:${tCol(t)}"><label><input type="checkbox" id="t-${esc(t.id)}"${t.on?' checked':''}>${badge(t)}<span>${esc(t.name)}</span></label><small>${play(t,'l')&&/^\d+ ?min$/.test(t.note)?'':esc(t.note)}</small>${play(t,'l')}<button id="b-${esc(t.id)}" data-act="edit" data-id="${esc(t.id)}" title="Ajuster" aria-label="Ajuster ${esc(t.name)}, ${esc(t.at)}">${esc(t.at)}</button><button class="sup" id="x-${esc(t.id)}" data-act="delTask" data-id="${esc(t.id)}" title="Supprimer" aria-label="Supprimer ${esc(t.name)}">${ic('croix')}</button></li>`}).join('')||'<li class="part">Tout est fait, bravo.</li>';
}
const MOOD=[['Très bas','M6 14.500c1.800-2.500 6.200-2.500 8 0'],['Bas','M6.500 13.800c1.600-1.300 5.400-1.300 7 0'],['Moyen','M6.500 13h7'],['Bien','M6.500 12.300c1.600 1.500 5.400 1.500 7 0'],['Super','M5.800 11.500c1 4 7.400 4 8.400 0z']];
const face=i=>`<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.300"/><path d="${MOOD[i][1]}M7.300 7.500v.6M12.700 7.500v.6"/></svg>`;
function track(){
  if(C.noTrack)return '';
  const o=get(V),n=o.eau||0,g=C.water||8,h=x=>Math.min(1,x/g)*100,from=fx.water??h(n);
  return `<div class="trio track3">
    <section class="card water"><div><p>Eau</p><strong>${eauTxt(n)}<small>sur ${eauTxt(g)}</small></strong><div class="sw"><button id="w-" data-act="water" data-n="-25" aria-label="Un verre de moins"${n?'':' disabled'}>${ic('minus')}</button><button class="plus" id="w+" data-act="water" data-n="25" aria-label="Un verre de plus, 25 cl" title="Un verre, 25 cl">${ic('plus')}</button><button id="w+x" class="autre" data-act="eau">Autre</button></div></div><div class="glass" aria-hidden="true"><i style="--from:${from}%;--to:${h(n)}%"></i></div></section>
    <section class="card"><p>Humeur</p><strong>${o.mood?MOOD[o.mood-1][0]:'—'}</strong><div class="mood" role="group" aria-label="Humeur">${MOOD.map((m,i)=>`<button id="h${i}" data-act="mood" data-n="${i+1}" aria-pressed="${o.mood==i+1}" aria-label="${m[0]}" title="${m[0]}"${fx.mood==i+1&&o.mood==i+1?' class="pop"':''}>${face(i)}</button>`).join('')}</div></section>
    <section class="card"><p>Note du jour</p><button class="memo" id="memo" data-act="memo">${o.memo?esc(o.memo):'<span>Une victoire, une idée, un souvenir…</span>'}</button></section></div>`;
}
const VIEW={};
VIEW.aujourdhui=()=>{
  const T=tasks(V),n=T.filter(t=>t.on).length,next=T.find(t=>!t.on),o=get(V),s=slept(V),S=advice(),M=meals(V),k=M.reduce((a,m)=>a+Number(m.kcal||0),0),kg=kg7(V),before=kg7(add(V,-7)),dk=kg!=null&&before!=null?kg-before:null;
  return `<header><div><div class="date"><p>${long(V)} · ${weekT(V)}</p><button id="prev" data-act="day" data-n="-1" aria-label="Jour précédent">${ic('l')}</button><button id="next" data-act="day" data-n="1" aria-label="Jour suivant"${V>=today()?' disabled':''}>${ic('r')}</button>${V!=today()?`<button class="back" id="back" data-act="today">Revenir à aujourd'hui</button>`:''}</div><h1>${salut()}${C.name?' '+esc(C.name):''}</h1></div>
    <div class="sw">${C.t?lvl():''}<button class="pill btn" id="toRoutines" data-go="routines">Routines <i>${ic('out')}</i></button></div></header>
  ${C.t?strip():''}${recap()}${NOTI&&!B.on&&!B.asked&&C.tasks.length?`<section class="card maj">${'<i class="tic" style="--c:var(--lilac)">'+ic('bell')+'</i>'}<p><b>Envie d'un rappel à l'heure de chaque tâche ?</b></p><div class="acts"><button class="btn" id="bn" data-act="bellNo">Non merci</button><button class="btn w" id="by" data-act="bellOn">Activer</button></div></section>`:''}
  ${C.t?'':`<section class="card hello"><div><h2>Bienvenue dans Kaizen</h2><p class="lead">Tout est vide : c'est toi qui remplis. Seul le prénom est utile pour commencer, le reste se change dans Réglages.</p></div><form id="hello"><label>Prénom<input id="h-name" maxlength="30" autocomplete="given-name"></label><label>Ville, pour la météo<input id="h-city" maxlength="60" placeholder="Facultatif"></label><label>Objectif en kcal par jour<input id="h-kcal" type="number" min="500" max="9000" placeholder="Facultatif"></label><button class="btn w">Commencer</button></form></section>`}
  <div class="two">
    <section class="hero" aria-label="Journée"><img src="art.webp" alt="">
      <div class="day"><p>Journée</p><b${fx.task?' class="bump"':''}>${n}<span>/${T.length}</span></b></div>
      <div class="segs" aria-hidden="true">${T.map((t,i)=>`<i${i<n?` style="background:${seg(i)}"${fx.task&&i==n-1?' class="grow"':''}`:''}></i>`).join('')}</div>
      <div class="step">${next?`<p class="irid">Prochaine étape · ${esc(next.at)}<span id="rel" data-at="${esc(next.at)}">${V==today()?' · '+rel(next.at):''}</span></p><h2>${esc(next.name)}</h2><p>${esc(next.note||'À toi de jouer')}</p>${play(next,'h')}<button class="pill w" id="done" data-act="done" data-id="${esc(next.id)}">C'est fait <i>${check}</i></button>`:T.length?`<p class="irid">${n} sur ${T.length}</p><h2>Journée terminée</h2><p>${V==today()&&serie().n>1?`${serie().n} journées complètes d'affilée.`:'Tout est coché.'}</p>`:`<p class="irid">Pour commencer</p><h2>Ta première routine</h2><p>Une habitude et son heure</p><button class="pill w" id="first" data-act="addTask">Ajouter <i>${ic('plus')}</i></button>`}</div>
    </section>
    <div class="col stats">
      <section class="card stat"><div><p>Sommeil</p><strong>${s==null?'—':dur(s)}</strong><p>${s==null?'':`Couché ${esc(short(o.bed))} · levé ${esc(short(o.up))} `}<button id="sleep" data-act="sleep">${s==null?'Noter ma nuit':'Modifier'}</button></p></div>
        <div class="nights"><div aria-hidden="true">${span(V,7).map(d=>{const m=slept(d);return `<i style="height:${m==null?6:Math.max(8,Math.min(100,m/4.7))}%"></i>`}).join('')}</div><p>7 dernières nuits</p></div></section>
      <section class="card stat"><div><p>Poids · moyenne 7 jours</p><strong>${kg==null?'—':`${dec(kg)}<small>kg</small>`}</strong><p>${dk==null?'':`<span class="irid">${Math.abs(dk)<.05?'Stable':(dk<0?'−':'+')+dec(Math.abs(dk))+' kg'} cette semaine</span> `}<button id="weight" data-act="weight">${o.kg?'Modifier':'Noter mon poids'}</button></p></div>${spark()}</section>
    </div>
  </div>
  ${S?`<section class="card sug"><div class="top"><h2>Suggestions</h2><span>à toi de voir</span></div><div><p><b>Couché après minuit ${S.late} soirs sur ${S.n}.</b> Avancer « ${esc(S.t.name)} » de ${esc(S.t.at)} à ${S.to} ?</p><div class="acts"><button class="pill w" id="yes" data-act="yes">Avancer <i>${check}</i></button><button class="no" id="no" data-act="no">Non merci</button></div></div></section>`:''}
  <div class="two"${S?'':' style="margin-top:24px"'}>
    <section class="card tasks"><div class="top"><h2>Tâches du jour</h2><div class="sw">${n?`<button class="link2" id="hide" data-act="hide">${hide?'Tout afficher':'Masquer les faites'}</button>`:''}${C.t?`<button id="addH" data-act="addTask" aria-label="Ajouter une tâche" title="Ajouter une tâche">${ic('plus')}</button>`:''}</div></div>
      <ul id="list">${T.length?taskList(T):''}</ul>
      ${T.length?`<p class="hint">Appui long sur une tâche pour l'ajuster.</p>`:`<div class="empty"><p>Aucune tâche pour l'instant. Tes routines apparaîtront ici chaque jour, à cocher une par une.</p><button class="btn" id="first2" data-act="addTask">Ajouter une routine</button></div>`}</section>
    <div class="col">${wxCard()}
      <section class="card food"><div class="top"><h2>Repas</h2><button id="toMeals" data-go="repas">Voir les menus</button></div>
        <strong>${k?'≈ ':''}${num(k)}<small>kcal${C.kcal?' sur '+num(C.kcal):''}</small></strong>${C.kcal?`<div class="track"><div class="bar" style="width:${Math.min(100,k/C.kcal*100)}%"></div></div>`:''}
        <ul>${M.map((m,i)=>`<li><button id="mm${i}" data-act="meal" data-d="${V}" data-i="${i}">${MEAL[i]} · <b>${esc(m.name||'à prévoir')}</b></button>${m.kcal?num(m.kcal):'–'}</li>`).join('')}</ul></section></div>
  </div>${C.t?track():''}`;
};
const MEAL=['Petit-déj','Midi','Soir'];

/* ---------- Autres pages ---------- */
const headW=(t,extra='')=>`<header><div><p>Du ${dm(W)} au ${dm(add(W,6))}</p><h1>${t}</h1></div><div class="sw"><button id="wp" data-act="week" data-n="-7" aria-label="Semaine précédente">${ic('l')}</button>${weekT(W)}<button id="wn" data-act="week" data-n="7" aria-label="Semaine suivante">${ic('r')}</button>${extra}</div></header>`;
const head=(t,sub,extra='')=>`<header><div><p>${sub}</p><h1>${t}</h1></div>${extra}</header>`;
const days=()=>Array.from({length:7},(_,i)=>add(W,i));
VIEW.semaine=()=>{
  const A=days(),all=new Map(),L=A.map(tasks),t0=today();
  L.flat().forEach(t=>{if(!all.has(t.id))all.set(t.id,t.kind=='sport'?{...t,name:'Sport'}:t)});
  const R=[...all.values()].sort((a,b)=>a.at<b.at?-1:1);
  const pc=w=>{const X=w.filter(d=>d<=t0&&touched(d));return X.length?Math.round(avg(X.map(ratio))*100):null},p1=pc(A),p0=pc(A.map(d=>add(d,-7))),N=A.map(slept).filter(x=>x!=null),sp=A.filter(d=>tasks(d).some(t=>t.kind=='sport'&&t.on)).length,pl=A.filter(d=>tasks(d).some(t=>t.kind=='sport')).length;
  return headW('Ta semaine',p1==null?'':`<button class="btn cw" id="img" data-act="recap">${ic('img')}Résumé en image</button>`)+`<div class="page">${R.length?`<div class="trio"><section class="card mini">${ring((p1||0)/100,'','big')}<div><p>Tâches cochées</p><strong>${p1==null?'—':p1+' %'}</strong><p>${p1!=null&&p0!=null?(p1==p0?'Comme la semaine d’avant':`${p1>p0?'+':'−'}${Math.abs(p1-p0)} points sur la semaine d’avant`):'Jours suivis'}</p></div></section><section class="card mini">${ring(N.length?Math.min(1,avg(N)/480):0,ic('moon'),'big')}<div><p>Nuit moyenne</p><strong>${N.length?dur(avg(N)):'—'}</strong><p>${N.length} nuit${N.length>1?'s':''} notée${N.length>1?'s':''}</p></div></section><section class="card mini">${ring(pl?sp/pl:0,ic('bar'),'big')}<div><p>Sport</p><strong>${sp}<small>sur ${pl}</small></strong><p>séance${pl>1?'s':''} prévue${pl>1?'s':''}</p></div></section></div>`:''}${R.length?'':`<section class="card empty"><p>Aucune routine pour l'instant. Ajoute-en une pour remplir ta semaine.</p><button class="btn w" id="first3" data-act="addTask">Ajouter une routine</button></section>`}<section class="card"><div class="scroll"><table class="week"><thead><tr><th>Routine</th>${A.map(d=>`<th class="${d==t0?'now-d':''}"><button id="d-${d}" data-act="open" data-d="${d}"${d>t0?' disabled':''}>${fmt(d,{weekday:'short'})}<b>${day(d).getDate()}</b></button></th>`).join('')}</tr></thead><tbody>
    ${R.map(t=>`<tr style="--c:${tCol(t)}"><th scope="row"><span class="rt">${badge(t)}${esc(t.name)}</span></th>${A.map((d,i)=>{const x=L[i].find(y=>y.id==t.id);return `<td>${x?`<button class="tick" id="k-${esc(t.id)}-${d}" data-act="tick" data-id="${esc(t.id)}" data-d="${d}" aria-pressed="${x.on}" aria-label="${esc(x.name)}, ${long(d)}"${d>t0?' disabled':''}><i>${check}</i></button>`:'–'}</td>`}).join('')}</tr>`).join('')}
    <tr><th scope="row">Sommeil</th>${A.map(d=>`<td>${slept(d)==null?'–':dur(slept(d))}</td>`).join('')}</tr>
    <tr><th scope="row">Total</th>${A.map((d,i)=>`<td>${d>t0?'–':`${L[i].filter(t=>t.on).length}/${L[i].length}`}</td>`).join('')}</tr></tbody></table></div></section></div>`;
};
const copyW=k=>days().some(d=>k=='meals'?(get(add(d,-7)).meals||[]).some(m=>m.name):sport(add(d,-7)))?`<button class="btn cw" id="cw" data-act="copyW" data-k="${k}">${ic('copy')}Reprendre la semaine d'avant</button>`:'';
const flow=r=>prep?`<button class="btn w" id="flow" data-act="flow">${r=='repas'?'Suite : le sport':'Semaine prête'}</button>`:'';
VIEW.repas=()=>headW('Repas',flow('repas'))+tabs('repas',{menu:'Menus',courses:'Courses'})+(tab.repas=='courses'?shopV():`<section class="card"><ul class="plan">${days().map(d=>{const M=meals(d),k=M.reduce((a,m)=>a+Number(m.kcal||0),0);return `<li class="${d==today()?'now-d':''}"><b>${fmt(d,{weekday:'long'})}<small>${dm(d)}</small></b>${M.map((m,i)=>`<button class="slot" id="m-${d}-${i}" data-act="meal" data-d="${d}" data-i="${i}">${esc(m.name||'À prévoir')}<small>${MEAL[i]}${m.kcal?` · ${num(m.kcal)} kcal`:''}</small></button>`).join('')}<em>${k?'≈ '+num(k):'–'}${k&&C.kcal?`<span class="track"><span class="bar" style="width:${Math.min(100,k/C.kcal*100)}%"></span></span>`:''}</em></li>`}).join('')}</ul></section><p class="lead" style="margin-top:16px">${C.kcal?`Objectif : ${num(C.kcal)} kcal par jour, modifiable dans Réglages.`:'Tu peux fixer un objectif de calories dans Réglages.'}</p><div class="line">${copyW('meals')}</div>`);
const slot=d=>{
  const F=lifts(d),s=sport(d),T=tasks(d).find(t=>t.kind=='sport');
  return `<li class="${d==today()?'now-d':''}"><b>${fmt(d,{weekday:'long'})}<small>${dm(d)}</small></b><button class="slot" id="s-${d}" data-act="${F.length?'lift':'sport'}" data-d="${d}">${T?esc(F.length?F.map(x=>x.name).join(' + '):s.name):'Repos'}<small>${F.length?esc(liftSub(F)):s?(s.min?esc(s.min)+' min · ':'')+esc(T.at):'Ajouter une séance'}</small></button>${T?`<button class="tick" id="k-sport-${d}" data-act="tick" data-id="${esc(T.id)}" data-d="${d}" aria-pressed="${T.on}" aria-label="Séance faite, ${long(d)}"${d>today()?' disabled':''}><i>${check}</i></button>`:'<span class="tick"></span>'}</li>`;
};
const big=n=>Math.round(n).toLocaleString('fr-FR');
const liftSub=F=>[F.reduce((n,x)=>n+x.min,0)+' min',...(F.some(x=>x.vol)?[big(F.reduce((n,x)=>n+x.vol,0))+' '+(F[0].unit||'kg')]:[]),'Lyfta'].join(' · ');
let more=8;
function lyftaCard(){
  const A=dates().filter(d=>lifts(d).length).reverse();
  if(!LYF&&!A.length)return '';
  if(!Y&&!A.length)return `<section class="card"><h2>Tu utilises Lyfta ?</h2><p class="lead">Récupère toutes tes séances, même les anciennes, avec les exercices et les poids. Les prochaines arriveront toutes seules.</p><div class="line"><button class="btn w" id="lyOn" data-act="lyOn">Relier Lyfta</button></div></section>`;
  const n=A.reduce((n,d)=>n+lifts(d).length,0),m=today().slice(0,7),now=A.filter(d=>d.startsWith(m)).reduce((n,d)=>n+lifts(d).length,0);
  return `<section class="card"><div class="top"><h2>Mes séances Lyfta</h2><span>${big(n)} au total, ${now} ce mois-ci</span></div>${yerr?`<p class="warn">${esc(yerr)}</p>`:''}<ul class="rows lifts">${A.slice(0,more).map(d=>`<li><button id="l-${d}" data-act="lift" data-d="${d}"><b>${dm(d)}<small>${d.slice(0,4)}</small></b><span>${esc(lifts(d).map(x=>x.name).join(' + '))}<small>${esc(liftSub(lifts(d)))}</small></span>${ic('r')}</button></li>`).join('')||`<li>${ybusy?'Récupération des séances…':'Aucune séance trouvée dans Lyfta.'}</li>`}</ul><div class="line">${A.length>more?'<button class="btn" id="lyMore" data-act="lyMore">Voir plus</button>':''}${Y?`<button class="btn" id="lyNow" data-act="lyNow"${ybusy?' disabled':''}>${ybusy?'Récupération…':'Actualiser'}</button><button class="btn" id="lyOff" data-act="lyOff">Délier Lyfta</button>`:LYF?'<button class="btn" id="lyOn" data-act="lyOn">Relier Lyfta ici</button>':''}</div></section>`;
}
VIEW.sport=()=>headW('Sport',flow('sport'))+tabs('sport',{plan:'Séances',records:'Records',muscles:'Muscles'})+(tab.sport=='records'?recordsV():tab.sport=='muscles'?musclesV():`<div class="page"><section class="card"><ul class="plan s">${days().map(slot).join('')}</ul><div class="line">${copyW('sport')}</div></section>${lyftaCard()}</div>`);
const IDEAS=[["Boire un verre d'eau",'07:30',''],['Faire mon lit','07:45',''],['Étirements','08:00','5 min'],['Marcher','12:30','20 min'],['Lire 10 pages','21:30',''],['Écrire 3 lignes','22:00','Journal'],['Méditer','07:40','5 min'],['Ranger 10 minutes','18:30',''],['Poser le téléphone','22:30',''],['Dormir','23:00','']];
const when7=t=>{const w=t.days;return !w?'Tous les jours':w.join()=='0,1,2,3,4'?'Du lundi au vendredi':w.join()=='5,6'?'Le week-end':w.map(i=>DAYN[i].slice(0,3)).join(', ')};
const ideas=()=>{const H=new Set(C.tasks.map(t=>plain(t.name))),I=IDEAS.filter(x=>!H.has(plain(x[0])));return I.length?`<section class="card"><h2>Idées à ajouter</h2><p class="lead">Un toucher suffit, tu ajustes ensuite.</p><div class="chips">${I.map((x,i)=>`<button id="i${i}" data-act="quick" data-name="${esc(x[0])}" data-at="${x[1]}" data-note="${esc(x[2])}">${badge({name:x[0]})}${esc(x[0])}</button>`).join('')}</div></section>`:''};
VIEW.routines=()=>head('Routines','Le modèle de chaque journée',`<button class="btn w" id="addT" data-act="addTask">Ajouter une routine</button>`)+`<div class="page"><section class="card"><ul class="rows">${[...C.tasks].sort((a,b)=>a.at<b.at?-1:1).map(t=>`<li>${badge(t)}<b>${esc(t.at)}</b><span>${esc(t.name)}<small>${esc([when7(t),t.note].filter(Boolean).join(' · '))}</small></span><button class="btn" id="r-${esc(t.id)}" data-act="editT" data-id="${esc(t.id)}" aria-label="Modifier ${esc(t.name)}">Modifier</button></li>`).join('')||'<li>Aucune routine pour l’instant. Ajoute la première avec le bouton en haut, ou pioche une idée.</li>'}</ul></section>${ideas()}</div>`;
VIEW.progres=()=>{
  const A=span(today(),range),S=A.map(slept).filter(x=>x!=null),K=A.filter(touched);
  const card=(id,t,s)=>`<section class="card"><div class="top"><h2>${t}</h2><span>${s}</span></div><div class="chart"><svg id="${id}" role="img" aria-label="${t}, ${range} derniers jours"></svg></div></section>`;
  return head('Progrès',`${range} derniers jours`,`<div class="sw">${[7,30,90].map(n=>`<button class="btn${n==range?' w':''}" id="g-${n}" data-act="range" data-n="${n}" aria-pressed="${n==range}">${n} jours</button>`).join('')}</div>`)+`<div class="page">
  <div class="trio"><section class="card flame${serie().n?' hot':''}"><p>Journées complètes d'affilée</p><strong>${ic('flame')}${serie().n}</strong><p>Record : ${serie().top}${joker()}</p></section><section class="card"><p>Nuit moyenne</p><strong>${S.length?dur(avg(S)):'—'}</strong></section><section class="card"><p>Tâches cochées, jours suivis</p><strong>${K.length?Math.round(avg(K.map(ratio))*100)+' %':'—'}</strong></section></div>
  ${heat()}${linksV()}
  ${card('cK','Poids','kg, pesées')}${card('cS','Sommeil','heures par nuit')}${card('cT','Tâches cochées','% de la journée')}
  <section class="card"><details><summary>Voir les chiffres en tableau</summary><div class="scroll"><table class="log"><tr><th>Jour</th><th>Tâches</th><th>Nuit</th><th>Poids</th></tr>${A.filter(d=>touched(d)||slept(d)!=null||get(d).kg).reverse().map(d=>`<tr><td>${dm(d)}</td><td>${tasks(d).filter(t=>t.on).length}/${tasks(d).length}</td><td>${slept(d)==null?'–':dur(slept(d))}</td><td>${get(d).kg?dec(get(d).kg):'–'}</td></tr>`).join('')}</table></div></details></section></div>`;
};
/* Calendrier des dernières semaines : plus la case est vive, plus la journée est remplie */
function heat(){
  const n=innerWidth<700?17:30,t0=today(),s=add(monday(t0),-7*(n-1)),A=Array.from({length:n*7},(_,i)=>add(s,i)),k=A.filter(d=>d<=t0&&touched(d)).length;
  return `<section class="card"><div class="top"><h2>Régularité</h2><span>${k} jour${k>1?'s':''} suivi${k>1?'s':''}</span></div><div class="heat" style="--n:${n}">${A.map(d=>{const r=d<=t0&&touched(d)?ratio(d):0;return `<i${d>t0?' class="off"':` data-act="open" data-d="${d}" data-tip="${esc(dm(d)+' · '+(touched(d)?Math.round(ratio(d)*100)+' %':'rien de noté'))}"`}>${r?`<u style="opacity:${(.28+.72*r).toFixed(2)}"></u>`:''}</i>`}).join('')}</div><p class="hint key">Moins <u style="opacity:.28"></u><u style="opacity:.5"></u><u style="opacity:.75"></u><u></u> Plus</p></section>`;
}
function charts(){
  if(route!='progres'||!$('cK'))return;
  const A=span(today(),range);
  const plot=(id,vals,{lo,hi,ticks,line,show})=>{
    const el=$(id),w=el.clientWidth,h=190,L=34,B=24,iw=w-L-6,bw=iw/A.length,X=i=>L+bw*(i+.5),Y=v=>8+(hi-v)/(hi-lo)*(h-B-8);
    let s=ticks.map(v=>`<line x1="${L}" x2="${w}" y1="${Y(v)}" y2="${Y(v)}" stroke="#202024"/><text x="0" y="${Y(v)+4}">${esc(String(v).replace('.',','))}</text>`).join('');
    const P=vals.map((v,i)=>[i,v]).filter(p=>p[1]!=null);
    if(line){if(P.length>1)s+=`<path d="M${P.map(p=>X(p[0])+' '+Y(p[1])).join('L')}" fill="none" stroke="var(--lilac)" stroke-width="2" stroke-linejoin="round"/><path d="M${P.map(p=>X(p[0])+' '+Y(p[1])).join('L')}V${h-B}H${X(P[0][0])}z" fill="var(--lilac)" opacity=".1"/>`;s+=P.map(p=>`<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4.5" fill="var(--lilac)" stroke="#0e0e10" stroke-width="2"/>`).join('')}
    else{const b=Math.max(2,Math.min(24,bw-2));s+=P.filter(p=>p[1]>lo).map(p=>{const x=X(p[0])-b/2,y=Y(p[1]),r=Math.min(4,b/2,Y(lo)-y);return `<path d="M${x} ${Y(lo)}V${y+r}q0 ${-r} ${r} ${-r}h${b-2*r}q${r} 0 ${r} ${r}V${Y(lo)}z" fill="${A[p[0]]==today()?'#f6f5f8':'var(--lilac)'}"${A[p[0]]==today()?'':' opacity=".62"'}/>`}).join('')}
    const step=Math.ceil(A.length/Math.max(2,Math.floor(iw/90)));
    for(let i=A.length-1;i>=0;i-=step)s+=`<text x="${Math.min(X(i),w-22)}" y="${h-4}" text-anchor="middle">${dm(A[i])}</text>`;
    if(!P.length)s+=`<text x="${w/2}" y="${h/2}" text-anchor="middle">Rien de noté sur cette période</text>`;
    s+=P.map(p=>`<rect class="h" x="${X(p[0])-Math.max(bw,14)/2}" y="0" width="${Math.max(bw,14)}" height="${h-B}" data-tip="${esc(dm(A[p[0]])+' · '+show(p[1]))}"/>`).join('');
    el.innerHTML=s;
  };
  const K=A.map(d=>get(d).kg??null),k=K.filter(x=>x!=null),lo=k.length?Math.floor(Math.min(...k)-.5):0,hi=k.length?Math.ceil(Math.max(...k)+.5):1;
  plot('cK',K,{lo,hi,ticks:k.length?[lo,(lo+hi)/2,hi]:[],line:true,show:v=>dec(v)+' kg'});
  plot('cS',A.map(d=>slept(d)==null?null:slept(d)/60),{lo:0,hi:12,ticks:[0,4,8,12],show:v=>dur(v*60)});
  plot('cT',A.map(d=>touched(d)?Math.round(ratio(d)*100):null),{lo:0,hi:100,ticks:[0,50,100],show:v=>v+' %'});
}
const medals=K.medals;
VIEW.succes=()=>{
  const L=medals(),got=L.filter(x=>x[2]>=x[3]),todo=L.filter(x=>x[2]<x[3]).sort((a,b)=>b[2]/b[3]-a[2]/a[3]);
  const list=A=>`<div class="medals">${A.map(([t,s,v,g,m])=>`<section class="card${v>=g?' got':''}">${ring(Math.min(1,v/g),ic(m),'big')}<div><h2>${t}</h2><p>${s}</p><small>${v>=g?'Obtenu':(g>1?`${v} sur ${g}, encore ${g-v} · `:'')+'+100 XP'}</small></div></section>`).join('')}</div>`;
  return head('Niveau et succès',`${got.length} succès sur ${L.length} obtenus`)+`<div class="page">${levelV()}${todo.length?`<div class="sec"><h2>Succès à décrocher</h2><p>Des défis à réussir une seule fois. Chacun rapporte 100 XP.</p></div>${list(todo)}`:''}${got.length?`<div class="sec"><h2>Succès obtenus</h2></div>${list(got)}`:''}</div>`;
};
VIEW.reglages=()=>head('Réglages','Enregistrés dès que tu modifies un champ')+`<div class="page"><section class="card"><h2>Ambiance</h2><div class="amb" role="group" aria-label="Couleurs">${Object.entries(ACC).map(([k,[n,A,,l]])=>{const no=l>K.level().l&&C.accent!=k;return `<button id="a-${k}" data-act="accent" data-k="${k}" aria-pressed="${(C.accent||'iris')==k}"${no?' disabled':''}><i style="background:linear-gradient(120deg,${A.join()})">${no?ic('lock'):''}</i>${no?'Niveau '+l:n}</button>`}).join('')}</div></section>
  <section class="card set"><label>Prénom<input id="c-name" maxlength="30" value="${esc(C.name)}"></label><label>Objectif par jour, en kcal<input id="c-kcal" type="number" min="500" max="9000" placeholder="Aucun" value="${esc(C.kcal)}"></label><label>Verres d'eau par jour, de 25 cl<input id="c-water" type="number" min="1" max="30" value="${esc(C.water||8)}"></label><label>Ville pour la météo<input id="c-city" maxlength="60" value="${esc(C.city)}"></label><label>Début de la semaine 1<input id="c-start" type="date" value="${esc(C.start)}"></label><label>Eau, humeur et note sur l'accueil<input class="switch" id="c-track" type="checkbox"${C.noTrack?'':' checked'}></label><label><span>Joker<small>Un jour raté par semaine ne casse pas ta série</small></span><input class="switch" id="c-joker" type="checkbox"${C.noJoker?'':' checked'}></label></section>
  <section class="card"><h2>Raccourcis clavier</h2><p class="lead">Change de page, de jour ou coche une étape sans la souris.</p><div class="line"><button class="btn" id="keys" data-act="keys">Voir la liste</button></div></section></div>`;
VIEW.donnees=()=>head('Données',esc(state))+`<div class="page"><section class="card"><h2>Sauvegarde</h2><p class="lead">${window.claude?'Copie toutes tes données en texte, ou recharge une copie depuis un fichier.':'Enregistre toutes tes données dans un fichier, ou recharge une sauvegarde.'}</p><div class="line"><button class="btn w" id="exp" data-act="export">${window.claude?'Copier mes données':'Enregistrer un fichier'}</button><button class="btn" id="imp" data-act="import">Recharger une copie</button><input type="file" id="file" accept=".json,.txt,application/json" hidden></div></section>
  <section class="card"><h2>Tout effacer</h2><p class="lead">Efface tes journées${window.claude?' sur tous tes appareils':''}. Tes routines et réglages restent.</p><div class="line"><button class="btn" id="wipe" data-act="wipe">Effacer mes journées</button></div></section></div>`;

/* ---------- Rendu ---------- */
/* Une page qui plante affiche un message au lieu de rester vide */
let broke=false;
function view(){
  try{const h=VIEW[route]();broke=false;return h}
  catch(e){console.error('page',route,e);broke=true;return head(PAGES[route][1],'Un problème est survenu')+`<section class="card"><h2>Cette page n'a pas pu s'afficher</h2><p class="lead">Tes données sont intactes. Les autres pages marchent toujours.</p><p class="hint" style="margin-top:12px">${esc(String(e?.message||e).slice(0,200))}${INFO.version?' · Kaizen '+esc(INFO.version):''}</p></section>`}
}
function render(){
  const f=document.activeElement?.id;
  const link=r=>`<button id="n-${r}" data-go="${r}"${r==route?' aria-current="page"':''}>${ic(PAGES[r][0])}${PAGES[r][1]}</button>`;
  $('nav').innerHTML=['aujourdhui','semaine','repas','sport','progres'].map(link).join('')+'<span>MON ANNÉE</span>'+['routines','objectifs','defi','succes'].map(link).join('');
  $('low').innerHTML=(app?`<button id="install" data-act="install">${ic('get')}${app=='installed'?"Ouvrir l'appli":"Installer l'appli"}</button>`:'')+[...(NOTI?['rappels']:[]),...(LINK?['lien']:[]),'reglages','donnees'].map(link).join('');
  const nx=weekNo(today())+1;$('prepT').textContent=nx>0?'Préparer la semaine '+nx:'Préparer la semaine';
  $('main').innerHTML=wait&&!C.t?'<p class="lead" role="status">Chargement de tes données…</p>':(maj?`<section class="card maj"><p>${esc(maj.text)}</p><button class="btn w" id="majGo" data-act="maj">${esc(maj.go)}</button></section>`:'')+view();
  if(fx.page){const m=$('main');m.classList.remove('in');void m.offsetWidth;m.classList.add('in')}
  for(const k in fx)delete fx[k];
  linkDrawn();
  $('tip').hidden=true;charts();xpSeen=K.xp();
  if(f)$(f)?.focus({preventScroll:true});
}

/* Repas déjà notés : proposés à la saisie, avec leurs calories */
function mealHelp(){
  const K=new Map();for(const d of dates())for(const m of get(d).meals||[])if(m?.name)K.set(m.name,m);
  const f=$('f-name');if(!f||!K.size)return;
  const l=document.createElement('datalist');l.id='mealsL';[...K.keys()].slice(-60).reverse().forEach(n=>{const o=document.createElement('option');o.value=n;l.append(o)});
  f.after(l);f.setAttribute('list','mealsL');f.addEventListener('input',()=>{const m=K.get(f.value);if(m?.kcal)$('f-kcal').value=m.kcal;if(m?.ing&&!$('f-ing').value.trim())$('f-ing').value=m.ing});
}

/* ---------- Onglets dans une page ---------- */
const tab={repas:'menu',sport:'plan'};
const tabs=(r,o)=>prep?'':`<div class="tabs" role="group" aria-label="Vue">${Object.entries(o).map(([k,n])=>`<button id="o-${k}" data-act="tab" data-r="${r}" data-k="${k}" aria-pressed="${tab[r]==k}">${n}</button>`).join('')}</div>`;
const ago=d=>{const n=diff(d,today());return n<=0?"aujourd'hui":n==1?'hier':n<60?`il y a ${n} jours`:`le ${dm(d)} ${d.slice(0,4)}`};

/* ---------- Niveaux, joker, liens ---------- */
const lvl=()=>{const L=K.level();return `<button class="lvl" id="lvl" data-go="succes" aria-label="Niveau ${L.l}, ${L.title}">${ring((L.x-L.at)/(L.next-L.at),L.l)}<span>${L.title}<small>${num(L.x)} XP</small></span></button>`};
function joker(){const S=serie();return !S.on?'':S.used?` · joker utilisé ${fmt(S.used,{weekday:'long'}).toLowerCase()}`:' · joker disponible'}
function levelV(){
  const L=K.level(),U=Object.values(ACC).filter(a=>a[3]),n=U.find(a=>a[3]>L.l),t=today(),w=K.week(monday(t)).xp,rest=L.next-L.x,k=Math.ceil(rest/10),p=(L.x-L.at)/(L.next-L.at);
  const how=[['check','Tu avances, tu gagnes des XP',"Chaque tâche cochée rapporte 10 points, appelés XP. Le sport, l'eau et tes notes en rapportent aussi."],['up','Les XP font monter ton niveau','La barre se remplit. Quand elle est pleine, tu passes au niveau suivant.'],['lock','Les niveaux débloquent des couleurs',n?`Prochaine ambiance : « ${n[0]} », au niveau ${n[3]}.`:'Tu as débloqué toutes les ambiances, bravo.']];
  return `<section class="card level">${ring(p,L.l,'huge')}<div><p>Niveau ${L.l}</p><h2>${L.title}</h2><p>${num(L.x)} XP en tout${w?`, dont ${num(w)} cette semaine`:''}</p></div><div class="xpb"><div><i style="width:${Math.max(p?2:0,p*100).toFixed(1)}%"></i></div><p><span>Niveau ${L.l}</span><span>Niveau ${L.l+1}</span></p><strong>Encore ${num(rest)} XP pour le niveau ${L.l+1}, soit ${k==1?'une tâche cochée':num(k)+' tâches cochées'}.</strong></div></section>
  <div class="xp2"><section class="card"><h2>Comment ça marche</h2><ul class="how">${how.map((x,i)=>`<li><span class="tic" style="--c:${TC[[0,2,4][i]]}">${ic(x[0])}</span><div><b>${x[1]}</b><p>${x[2]}</p></div></li>`).join('')}</ul><div class="unl">${U.map(a=>`<span><i class="${a[3]<=L.l?'':'no'}" style="background:linear-gradient(120deg,${a[1].join()})" data-tip="${a[0]} · niveau ${a[3]}">${a[3]<=L.l?'':ic('lock')}</i>${a[3]}</span>`).join('')}</div><p class="hint">Le chiffre est le niveau à atteindre. Tu choisis ton ambiance dans Réglages.</p></section>
  <section class="card"><h2>Tes XP aujourd'hui<em>${K.xpDay(t)?'+':''}${K.xpDay(t)} XP</em></h2><ul class="how gains">${K.gains(t).map(([a,x,m,s,i])=>`<li class="${x?'got':''}"><span class="tic">${ic(i)}</span><div><b>${a}</b><p>${s}</p></div><strong>+${x||(m==100?10:m)}</strong></li>`).join('')}</ul></section></div>`;
}
function linksV(){
  const {A,n}=K.links();
  if(!A.length)return `<section class="card"><h2>Ce que disent tes notes</h2><p class="lead">${n<14?`Note tes nuits, ton humeur et tes tâches : Kaizen cherchera ce qui va ensemble. ${n} jour${n>1?'s':''} suivi${n>1?'s':''}, il en faut une quinzaine.`:'Rien de net pour le moment : tes journées se ressemblent, quoi que tu notes.'}</p></section>`;
  return `<section class="card"><div class="top"><h2>Ce que disent tes notes</h2><span>90 derniers jours</span></div><div class="links">${A.map(x=>{const m=Math.max(x.a[3],x.b[3])||1,b=y=>`<li><span>${y[0]}<small>${y[2]} jours</small></span><div class="track"><div style="width:${y[3]/m*100}%"></div></div><b>${y[1]}</b></li>`;return `<div><h3>${x.t}</h3><ul>${b(x.a)}${b(x.b)}</ul></div>`}).join('')}</div><p class="hint">Des moyennes sur tes journées : ça va ensemble, ça ne prouve pas que l'un cause l'autre.</p></section>`;
}

/* ---------- Records et muscles ---------- */
let recN=12;
const curve=(P,w,h,pad=5)=>{const V=P.map(p=>p.v),lo=Math.min(...V),hi=Math.max(...V),a=day(P[0].d),b=day(P.at(-1).d),X=d=>b>a?pad+(day(d)-a)/(b-a)*(w-2*pad):w/2,Y=v=>hi>lo?pad+(hi-v)/(hi-lo)*(h-2*pad):h/2;return {X,Y,lo,hi,d:'M'+P.map(p=>X(p.d).toFixed(1)+' '+Y(p.v).toFixed(1)).join('L')}};
const noLift=t=>`<section class="card"><h2>${t}</h2><p class="lead">Ils viennent de tes séances Lyfta, avec les exercices et les poids.</p>${LYF&&!Y?'<div class="line"><button class="btn w" id="lyOn" data-act="lyOn">Relier Lyfta</button></div>':''}</section>`;
function recordsV(){
  const R=records();if(!R.length)return noLift('Tes records');
  const N=K.beaten(add(today(),-29),today());
  return `<div class="page">${N.length?`<section class="card"><div class="top"><h2>Battus ces 30 derniers jours</h2><span>${N.length}</span></div><div class="chips">${N.slice(0,12).map(r=>`<button id="n-${esc(r.k)}" data-act="record" data-k="${esc(r.k)}"><i class="tic" style="--c:var(--lilac)">${ic('up')}</i>${esc(r.name)} · ${K.recV(r,r.best.v)}</button>`).join('')}</div></section>`:''}
  <section class="card"><div class="top"><h2>Meilleur ${R.some(r=>r.w)?'poids':'score'} par exercice</h2><span>${R.length} exercice${R.length>1?'s':''}</span></div><ul class="rows recs">${R.slice(0,recN).map(r=>{const c=curve(r.P,120,34);return `<li><button id="e-${esc(r.k)}" data-act="record" data-k="${esc(r.k)}"><span>${esc(r.name)}<small>${dm(r.best.d)} · ${r.P.length} séance${r.P.length>1?'s':''}</small></span><svg viewBox="0 0 120 34" aria-hidden="true">${r.P.length>1?`<path d="${c.d}"/>`:''}<circle cx="${c.X(r.best.d).toFixed(1)}" cy="${c.Y(r.best.v).toFixed(1)}" r="3.500"/></svg><b>${K.recV(r,r.best.v)}<small>${r.w&&r.best.reps?'× '+nb(r.best.reps):''}</small></b></button></li>`}).join('')}</ul>${R.length>recN?'<div class="line"><button class="btn" id="recMore" data-act="recMore">Voir plus</button></div>':''}</section></div>`;
}
function musclesV(){
  const {M,other}=K.muscles(W,add(W,6)),k=Object.keys(M),top=Math.max(6,...k.map(x=>M[x].n)),on=k.filter(x=>M[x].last>=W),t=today();
  if(!k.some(x=>M[x].last))return noLift('Tes muscles');
  const tip=x=>`${Calcul.MUSCLES[x]} · ${M[x].n?nb(M[x].n)+' série'+(M[x].n>=2?'s':''):M[x].last>=W?'travaillé':M[x].last?ago(M[x].last):'pas encore travaillé'}`;
  const body=A=>`<svg viewBox="8 0 84 196" aria-hidden="true">${A.map(([m,d])=>{const a=m=='_'?'class="n"':`data-tip="${esc(tip(m))}"${M[m].last>=W?` class="y" style="opacity:${(.4+.6*Math.min(1,M[m].n/top)).toFixed(2)}"`:''}`;return `<path d="${d}" ${a}/><path d="${d}" transform="translate(100) scale(-1 1)" ${a}/>`}).join('')}</svg>`;
  const L=[...k].sort((a,b)=>M[b].n-M[a].n||(M[a].last<M[b].last?1:M[a].last>M[b].last?-1:0)),lost=W<=t?k.filter(x=>M[x].last<W):[];
  return `<div class="page"><section class="card body"><div class="figs"><figure>${body(Calcul.BODY.face)}<figcaption>Face</figcaption></figure><figure>${body(Calcul.BODY.dos)}<figcaption>Dos</figcaption></figure></div><div><h2>${on.length} muscle${on.length>1?'s':''} sur ${k.length} cette semaine</h2><p class="lead">${lost.length?`À ne pas oublier : ${lost.slice(0,4).map(x=>Calcul.MUSCLES[x].toLowerCase()).join(', ')}${lost.length>4?'…':'.'}`:'Tout y est passé, bien joué.'}</p><ul class="mus">${L.map(x=>`<li class="${M[x].last>=W?'':'no'}"><span>${Calcul.MUSCLES[x]}</span><div class="track"><div style="width:${M[x].n/top*100}%"></div></div><small>${M[x].n?nb(M[x].n)+' série'+(M[x].n>=2?'s':''):M[x].last>=W?'travaillé':M[x].last?ago(M[x].last):'jamais'}</small></li>`).join('')}</ul></div></section><p class="hint">Un muscle qui aide compte pour une demi-série.${other.length?` Exercices non reconnus : ${esc(other.slice(0,6).join(', '))}${other.length>6?'…':'.'}`:''}</p></div>`;
}
/* Après un import : fête les records battus depuis la dernière fois */
function fete(old){
  const N=records().filter(r=>old.has(r.k)&&r.best.v>old.get(r.k)&&r.best.d>=add(today(),-14));if(!N.length)return;
  toast(N.length==1?`Nouveau record : ${N[0].name}, ${K.recV(N[0],N[0].best.v)}`:`${N.length} nouveaux records, dont ${N[0].name} à ${K.recV(N[0],N[0].best.v)}`);party();
  if(PC?.notify&&!document.hasFocus())PC.notify({title:'Nouveau record',body:N.slice(0,3).map(r=>`${r.name} : ${K.recV(r,r.best.v)}`).join('\n'),d:today(),task:''});
}

/* ---------- Courses ---------- */
function shopV(){
  const A=K.shop(W),n=A.filter(x=>x.on).length;
  return `<section class="card"><div class="top"><h2>Liste de courses</h2><span>${A.length?`${n} sur ${A.length}`:''}</span></div>${A.length?`<ul class="shop">${[...A.filter(x=>!x.on),...A.filter(x=>x.on)].map(x=>`<li class="${x.on?'on':''}"><button class="tick" id="u-${x.k}" data-act="buy" data-k="${x.k}" aria-pressed="${x.on}" aria-label="${esc(x.n)}"><i>${check}</i></button><span>${esc(x.n)}</span><small>${esc(x.q)}</small>${x.mine?`<button class="x" id="z-${x.k}" data-act="unbuy" data-k="${x.k}" aria-label="Retirer ${esc(x.n)}">${ic('minus')}</button>`:''}</li>`).join('')}</ul>`:`<p class="lead" style="margin-top:8px">Vide pour l'instant. Dans « Menus », ouvre un repas et note ses ingrédients, un par ligne : ils s'additionnent ici pour toute la semaine.</p>`}<form id="shopF"><input id="shopN" maxlength="80" placeholder="Ajouter autre chose" aria-label="Ajouter un article"><button class="btn w">Ajouter</button></form>${A.length?`<div class="line"><button class="btn cw" id="shopC" data-act="shopCopy">${ic('copy')}Copier la liste</button></div>`:''}</section>`;
}

/* ---------- Objectifs ---------- */
const GOALS={poids:['heart','Un poids','75 kg en mars'],compteur:['plus','Un compteur','12 livres cette année'],record:['bar','Un record','100 kg au développé couché'],seances:['flame','Des séances','20 séances ce mois-ci'],routine:['clock','Une routine','Méditer 50 fois']};
const when2=n=>n==null?'':n<0?`date passée de ${-n} jour${n<-1?'s':''}`:n==0?"c'est aujourd'hui":n<60?`encore ${n} jour${n>1?'s':''}`:`encore ${Math.round(n/30.4)} mois`;
VIEW.objectifs=()=>{
  const G=K.goals(),new_=`<section class="card"><h2>${G.length?'Nouvel objectif':'Vise quelque chose'}</h2><p class="lead">Le poids, les records, les séances et les routines avancent tout seuls. Le compteur, c'est toi qui l'augmentes.</p><div class="chips">${Object.entries(GOALS).map(([k,[i,n,s]])=>`<button id="g+${k}" data-act="goalNew" data-k="${k}"><i class="tic">${ic(i)}</i><span>${n}<small>${s}</small></span></button>`).join('')}</div></section>`;
  return head('Objectifs',G.length?`${G.filter(g=>g.done).length} atteint${G.filter(g=>g.done).length>1?'s':''} sur ${G.length}`:'Une cible, une date')+`<div class="page">${G.length?`<div class="goals">${G.map(x=>`<section class="card${x.done?' got':''}">${ring(x.p,x.done?check:Math.round(x.p*100)+'<small>%</small>','huge')}<div><h2>${esc(x.g.n)}</h2><p>${x.v==null?'Pas encore de mesure':`${nb(x.v)} sur ${nb(x.to)} ${esc(x.unit)}`}</p><p class="${x.state=='En retard'||x.state=='Date passée'?'late':''}">${[x.state,x.done?'':when2(x.left)].filter(Boolean).filter((v,i,A)=>!(i&&A[0]=='Date passée')).join(' · ')}</p><div class="line">${x.g.k=='compteur'?`<button class="btn w" id="gp${x.id}" data-act="goalAdd" data-id="${x.id}" data-n="1">+ 1</button>${x.v?`<button class="btn" id="gm${x.id}" data-act="goalAdd" data-id="${x.id}" data-n="-1" aria-label="Retirer 1">− 1</button>`:''}`:''}<button class="btn" id="ge${x.id}" data-act="goalEdit" data-id="${x.id}">Modifier</button></div></div></section>`).join('')}</div>`:''}${new_}</div>`;
};
function goalAsk(k,id){
  const g=id?C[id]:{},f=parseFloat,n=v=>f(String(v).replace(',','.')),R=records().slice(0,80),T=C.tasks;
  if(k=='record'&&!R.length&&!id)return toast('Il faut d’abord des séances Lyfta avec des poids.');
  if(k=='routine'&&!T.length&&!id)return toast('Ajoute d’abord une routine.');
  const F={poids:[['to','Poids visé, en kg','text',g.to?nb(g.to):'']],compteur:[['n','Nom','text',g.n||''],['to','Combien','text',g.to?nb(g.to):''],['u','Unité (facultatif) : livres, km, €…','text',g.u||'',1]],record:[['ex','Exercice','select',g.ex||R[0]?.name,R.map(r=>[r.name,r.name]).concat(id&&!R.some(r=>r.name==g.ex)?[[g.ex,g.ex]]:[])],['to','À atteindre (kg, lb ou répétitions)','text',g.to?nb(g.to):'']],seances:[['to','Nombre de séances','text',g.to?nb(g.to):'']],routine:[['ex','Routine','select',g.ex||T[0]?.id,T.map(t=>[t.id,t.name])],['to','Combien de fois','text',g.to?nb(g.to):'']]}[k];
  ask(id?"Modifier l'objectif":GOALS[k][1],[...F,['by','Pour le (facultatif)','date',g.by||'',1]],v=>{
    const to=Math.round(n(v('to'))*100)/100;if(!(to>0&&to<1e7))return toast('Entre un nombre plus grand que zéro.');
    const x={...g,k,to,at:g.at||today()};if(v('by'))x.by=v('by');else delete x.by;
    if(k=='poids'){x.n=`Atteindre ${nb(to)} kg`;if(!id){const w=kg7(today());if(w!=null)x.from=Math.round(w*10)/10}}
    if(k=='compteur'){x.n=v('n').slice(0,60);x.u=v('u').slice(0,20)}
    if(k=='record'){x.ex=v('ex');const r=records().find(r=>r.name==x.ex),u=r?.unit=='lb'?0.45359237:1;x.n=`${x.ex} : ${nb(to)}${r?' '+r.unit:''}`;if(!id||g.ex!=x.ex)x.from=r?Math.round(r.P[0].v/u*100)/100:0}
    if(k=='seances')x.n=`${nb(to)} séances de sport`;
    if(k=='routine'){x.ex=v('ex');x.n=`${T.find(t=>t.id==x.ex)?.name||'Routine'} · ${nb(to)} fois`}
    if(id)change('Objectif mis à jour',()=>onConf(c=>{c[id]=x}));else{const b='but_'+Date.now().toString(36);change('Objectif ajouté',()=>onConf(c=>{c[b]=x}))}
  },{ok:id?'Enregistrer':'Ajouter',del:id?()=>change('Objectif supprimé',()=>onConf(c=>{delete c[id]})):null});
}

/* ---------- Défi entre amis ---------- */
VIEW.defi=()=>{
  const B=K.board(),w=monday(today()),alone=B.length<2;
  const row=(x,i)=>{const old=x.w!=w;return `<li class="${x.me?'me':''}${old?' old':''}">${old?'<b>–</b>':`<b>${i+1}</b>`}<div class="who"><h3>${esc(x.n)}${x.me?' <small>toi</small>':''}</h3><p>Niveau ${x.l} · ${x.s} jour${x.s>1?'s':''} d'affilée${old?` · semaine du ${dm(x.w)}`:''}</p></div><div class="pts" aria-hidden="true">${x.p.map(p=>`<i style="--h:${p<0?0:Math.max(6,p)}%" class="${p<0?'no':p==100?'full':''}"></i>`).join('')}</div><strong>${num(x.x)}<small>XP</small></strong>${x.me?'<span class="x"></span>':`<button class="x" id="v-${x.id}" data-act="amiDel" data-id="${x.id}" aria-label="Retirer ${esc(x.n)}">${ic('minus')}</button>`}</li>`};
  return head('Défi',`Semaine du ${dm(w)} au ${dm(add(w,6))}`)+`<div class="page">${alone?'':`<section class="card"><ul class="board">${B.map(row).join('')}</ul></section>`}<section class="card"><h2>${alone?'Défie tes potes':'Mets le classement à jour'}</h2><p class="lead">${alone?'Copie ton code et envoie-le sur Discord ou par message. Ils font pareil, tu colles le leur ici, et le classement de la semaine apparaît. Pas de compte, pas de serveur.':'Les scores datent du moment où chacun a copié son code. Renvoie le tien quand tu veux, et colle les nouveaux.'}</p><div class="line"><button class="btn w cw" id="amiMe" data-act="amiMe">${ic('copy')}Copier mon code</button><button class="btn" id="amiAdd" data-act="amiAdd">Coller un code reçu</button></div><p class="hint" style="margin-top:14px">Ton code contient ton prénom, ton niveau, ta série, tes XP et le pourcentage de chaque jour de la semaine. Rien d'autre.</p></section></div>`;
};

/* ---------- Minuteur ---------- */
const TKEY='kaizen-minuteur';
let TM=null,tmI;try{TM=JSON.parse(localStorage.getItem(TKEY))}catch(e){}
const saveT=()=>{try{TM?localStorage.setItem(TKEY,JSON.stringify(TM)):localStorage.removeItem(TKEY)}catch(e){}};
const play=(t,k)=>{const n=V==today()&&!t.on&&t.kind!='sport'?minutes(t):0;return n?`<button class="run" id="${k}p-${esc(t.id)}" data-act="timer" data-id="${esc(t.id)}" aria-label="Lancer le minuteur, ${n} minutes" title="Lancer le minuteur">${ic(TM?.id==t.id&&TM.d==V?'clock':'play')}${n} min</button>`:''};
const left=()=>TM?Math.max(0,TM.end?TM.end-Date.now():TM.left):0;
function timerGo(){clearInterval(tmI);timerDraw(true);if(TM){timerTick();if(TM)tmI=setInterval(timerTick,250)}}
function timerDraw(full){
  const b=$('timer');b.hidden=!TM;document.body.classList.toggle('timing',!!TM);if(!TM)return;
  const s=Math.ceil(left()/1000),p=1-left()/TM.tot,t=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
  if(full)b.innerHTML=`${ring(Math.max(.001,p),'')}<div><p>${esc(TM.name)}</p><strong></strong></div><button data-act="timerP" aria-label="${TM.end?'Pause':'Reprendre'}">${ic(TM.end?'pause':'play')}</button><button data-act="timerM" aria-label="Ajouter 5 minutes">+5</button><button data-act="timerX" aria-label="Arrêter le minuteur">${ic('stop')}</button>`;
  b.querySelector('strong').textContent=t;b.querySelector('.v')?.setAttribute('stroke-dasharray',`${(p*100).toFixed(2)} 100`);
}
function timerTick(){
  if(!TM)return clearInterval(tmI);
  if(TM.end&&left()<=0){
    const t=TM,w=ratio(t.d),late=Date.now()-t.end>5000;TM=null;saveT();clearInterval(tmI);timerDraw();
    if(tasks(t.d).some(x=>x.id==t.id&&!x.on))change(`Minuteur terminé : « ${t.name} » est cochée`,()=>{toggle(t.d,t.id,true);ticked(t.d,t.id,w)});else render();
    if(!late){chime();if(PC?.notify)PC.notify({title:'Minuteur terminé',body:t.name,d:t.d,task:''})}
    return;
  }
  timerDraw();
}
function chime(){try{const a=new AudioContext();[660,880,1320].forEach((f,i)=>{const o=a.createOscillator(),g=a.createGain(),t=a.currentTime+i*.18;o.frequency.value=f;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.18,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.9);o.connect(g).connect(a.destination);o.start(t);o.stop(t+1)});setTimeout(()=>a.close(),2000)}catch(e){}}

/* ---------- Résumé de la semaine en image ---------- */
let recapNo='';try{recapNo=localStorage.getItem('kaizen-resume')||''}catch(e){}
const recapW=()=>{const t=today(),h=new Date().getHours();return wd(t)==6&&h>=17?monday(t):wd(t)==0?add(t,-7):''};
function recap(){const w=recapW();return !w||recapNo==w||V!=today()||K.week(w).pct==null?'':`<section class="card maj"><i class="tic" style="--c:var(--lilac)">${ic('img')}</i><p><b>Ta semaine en image est prête</b></p><div class="acts"><button class="btn" id="rn" data-act="recapNo">Plus tard</button><button class="btn w" id="ry" data-act="recap" data-w="${w}">Voir</button></div></section>`}
const spanT=w=>{const a=day(w),b=day(add(w,6)),m=d=>d.toLocaleDateString('fr-FR',{month:'long'});return a.getMonth()==b.getMonth()?`${a.getDate()} – ${b.getDate()} ${m(b)}`:`${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)}`};
function poster(w){
  const S=K.week(w),L=K.level(),A=accent(),c=document.createElement('canvas'),x=c.getContext('2d');c.width=1080;c.height=1350;
  const T=(s,X,Y,z,o={})=>{x.font=`${o.w||600} ${z}px Inter,system-ui,sans-serif`;x.letterSpacing=(o.ls??-.04)*z+'px';x.textAlign=o.a||'left';x.fillStyle=o.c||'#f6f5f8';x.fillText(s,X,Y);return x.measureText(s).width};
  const grad=(a,b,y=0)=>{const g=x.createLinearGradient(a,y,b,y);A.forEach((k,i)=>g.addColorStop([0,.38,.66,1][i],k));return g};
  x.fillStyle='#000';x.fillRect(0,0,1080,1350);
  [[930,120,620,A[1]],[1080,430,460,A[3]],[560,-60,480,A[0]],[860,300,300,A[2]]].forEach(([X,Y,r,k])=>{const g=x.createRadialGradient(X,Y,0,X,Y,r);g.addColorStop(0,k+'8c');g.addColorStop(1,k+'00');x.fillStyle=g;x.fillRect(0,0,1080,1350)});
  const sh=x.createLinearGradient(0,150,0,680);sh.addColorStop(0,'#0000');sh.addColorStop(1,'#000');x.fillStyle=sh;x.fillRect(0,0,1080,1350);
  T('Kaizen',72,118,44);T('Semaine du '+spanT(w),1008,116,30,{a:'right',w:500,c:'#e6e5ea'});
  const n=T(S.pct==null?'—':String(S.pct),66,420,300,{ls:-.06});T('%',66+n+24,420,120,{c:'#ffffff99'});T('de mes tâches cochées',74,486,38,{w:500,c:'#d6d5db'});
  ['L','M','M','J','V','S','D'].forEach((d,i)=>{const X=72+60+i*136,Y=620,p=S.p[i];x.lineWidth=11;x.lineCap='round';x.strokeStyle='#ffffff1f';x.beginPath();x.arc(X,Y,48,0,7);x.stroke();if(p>0){x.strokeStyle=grad(X-48,X+48);x.beginPath();x.arc(X,Y,48,-Math.PI/2,-Math.PI/2+Math.PI*2*p/100);x.stroke()}T(d,X,Y+13,36,{a:'center',c:p<0?'#77767c':'#f6f5f8',ls:0})});
  const B=[['Journées complètes',`${S.full} sur 7`],['Série en cours',`${serie().n} jour${serie().n>1?'s':''}`],['Séances de sport',String(S.sport)],['Nuit moyenne',S.sleep==null?'—':dur(S.sleep)],['Tâches cochées',num(S.done)],['XP gagnés',num(S.xp)]];
  B.forEach(([l,v],i)=>{const X=72+(i%3)*320,Y=740+Math.floor(i/3)*176;x.fillStyle='#ffffff12';x.beginPath();x.roundRect(X,Y,296,152,30);x.fill();T(l,X+28,Y+50,25,{w:500,c:'#b4b3b9',ls:-.02});T(v,X+28,Y+116,52)});
  let y=1128;const R=S.rec.slice(0,2);
  if(R.length){T(R.length>1||S.rec.length>1?'Records battus':'Record battu',72,y,28,{w:500,c:'#b4b3b9'});R.forEach((r,i)=>{let s=r.name;x.font='600 36px Inter,system-ui,sans-serif';x.letterSpacing='-1.4px';while(s.length>4&&x.measureText(s).width>660)s=s.slice(0,-2);if(s!=r.name)s=s.trim()+'…';T(s,72,y+48+i*47,36);T(r.v,1008,y+48+i*47,36,{a:'right',c:grad(850,1008)})})}
  x.fillStyle='#ffffff1a';x.fillRect(72,1262,936,2);T(C.name||'Ma semaine',72,1310,30);T(`Niveau ${L.l} · ${L.title}`,1008,1310,30,{a:'right',w:500,c:'#b4b3b9'});
  return c;
}

/* ---------- Actions des pages ci-dessus ---------- */
let pic=null;
const PLUS={
  tab:b=>{tab[b.dataset.r]=b.dataset.k;fx.page=true;render()},
  recMore:()=>{recN+=30;render()},
  record:b=>{const r=records().find(r=>r.k==b.dataset.k);if(!r)return;
    const w=360,h=150,c=curve(r.P,w,h,10),P=r.P,first=P[0],up=r.best.v-first.v;
    ask(r.name,[['x','','raw',`<div class="recT"><strong>${K.recV(r,r.best.v)}</strong><span>${r.w&&r.best.reps?nb(r.best.reps)+' répétitions, ':''}${dm(r.best.d)} ${r.best.d.slice(0,4)}</span></div>${P.length>1?`<svg class="curve" viewBox="0 0 ${w} ${h}" role="img" aria-label="Meilleure série à chaque séance"><path d="${c.d}"/>${P.map(p=>`<circle cx="${c.X(p.d).toFixed(1)}" cy="${c.Y(p.v).toFixed(1)}" r="${p==r.best?5.5:P.length>40?1.5:3}"${p==r.best?' class="b"':''}/><circle class="h" cx="${c.X(p.d).toFixed(1)}" cy="${c.Y(p.v).toFixed(1)}" r="11" data-tip="${esc(dm(p.d)+' · '+K.recV(r,p.v)+(p.reps?' × '+nb(p.reps):''))}"/>`).join('')}</svg><div class="axe"><span>${dm(first.d)} ${first.d.slice(0,4)}</span><span>${dm(P.at(-1).d)} ${P.at(-1).d.slice(0,4)}</span></div>`:''}<p>${P.length>1&&up>0?`+${K.recV(r,up)} depuis ta première séance notée, en ${P.length} séances.`:`${P.length} séance${P.length>1?'s':''} notée${P.length>1?'s':''}.`}</p>`]],()=>{},{ok:'Fermer'})},
  buy:b=>{const k=b.dataset.k,on=b.getAttribute('aria-pressed')!='true';onDay(W,o=>{if(k[0]=='x')o[k]={...o[k],on:on?1:0};else if(on)o[k]=1;else delete o[k]});render()},
  unbuy:b=>change('Article retiré',()=>onDay(W,o=>{delete o[b.dataset.k]})),
  shopAdd:()=>{const v=$('shopN').value.trim();if(!v)return;onDay(W,o=>{o['x_'+Date.now().toString(36)]={n:v.slice(0,80),on:0}});render();$('shopN')?.focus()},
  shopCopy:()=>{const s=K.shop(W).filter(x=>!x.on).map(x=>`- ${x.n}${x.q?` (${x.q})`:''}`).join('\n');if(!s)return toast('Tout est déjà pris.');navigator.clipboard.writeText(s).then(()=>toast('Liste copiée, sans ce qui est déjà coché.'),()=>ask('Liste de courses',[['x','Liste','area',s]],()=>{},{ok:'Fermer'}))},
  goalNew:b=>goalAsk(b.dataset.k),
  goalEdit:b=>goalAsk(C[b.dataset.id].k,b.dataset.id),
  goalAdd:b=>{const id=b.dataset.id,n=+b.dataset.n;onConf(c=>{c[id]={...c[id],v:Math.max(0,Math.round(((c[id].v||0)+n)*100)/100)}});medalsCheck();render()},
  amiMe:()=>{if(!C.moi)onConf(c=>{c.moi=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>(x%36).toString(36)).join('')});
    const s=`Mon défi Kaizen : ${K.code(C.moi,C.name)}`;navigator.clipboard.writeText(s).then(()=>toast('Code copié. Colle-le à tes potes.'),()=>ask('Mon code',[['x','Code','area',s]],()=>{},{ok:'Fermer'}))},
  amiAdd:()=>ask('Code reçu',[['c','Colle ici le message de ton pote','long','']],v=>{
    const x=Calcul.readCode(v('c'));if(!x)return toast(Calcul.badCode(v('c')));
    if(x.id==C.moi)return toast("C'est ton propre code : envoie-le à un pote.");
    const k='ami_'+x.id;if(C[k]&&C[k].w>x.w)return toast(`Tu as déjà un code plus récent de ${x.n}.`);
    change(`${x.n} est dans le classement`,()=>onConf(c=>{const {id,...r}=x;c[k]=r}))},{ok:'Ajouter'}),
  amiDel:b=>change(`${C[b.dataset.id].n} retiré du classement`,()=>onConf(c=>{delete c[b.dataset.id]})),
  timer:b=>{const t=tasks(V).find(t=>t.id==b.dataset.id),n=t&&minutes(t);if(!n)return;
    const go=()=>{TM={id:t.id,d:V,name:t.name,tot:n*60000,end:Date.now()+n*60000};saveT();timerGo();render()};
    if(TM&&TM.id==t.id&&TM.d==V)return;
    TM?ask('Changer de minuteur ?',[],go,{ok:'Changer',text:`« ${TM.name} » est en cours.`}):go()},
  timerP:()=>{if(!TM)return;if(TM.end){TM.left=left();TM.end=null}else{TM.end=Date.now()+TM.left;delete TM.left}saveT();timerGo()},
  timerM:()=>{if(!TM)return;TM.tot+=300000;if(TM.end)TM.end+=300000;else TM.left+=300000;saveT();timerGo()},
  timerX:()=>{const t=TM;TM=null;saveT();timerGo();render();if(t)toast('Minuteur arrêté.',()=>{TM=t.end?{...t,end:null,left:Math.max(1000,t.end-Date.now())}:t;saveT();timerGo();render()})},
  recapNo:()=>{recapNo=recapW();try{localStorage.setItem('kaizen-resume',recapNo)}catch(e){}render()},
  recap:b=>{const w=b?.dataset?.w||W;document.fonts.load('600 40px Inter').catch(()=>{}).then(()=>{
    const c=poster(w);pic={c,name:`kaizen-semaine-${w}.png`};if(recapW()==w){recapNo=w;try{localStorage.setItem('kaizen-resume',w)}catch(e){}}
    ask('Ta semaine',[['x','','raw',`<img class="poster" alt="Résumé de la semaine" src="${c.toDataURL('image/png')}"><button type="button" class="btn cw" data-act="picCopy">${ic('copy')}Copier l'image</button>`]],()=>pic.c.toBlob(b=>{const a=document.createElement('a'),u=URL.createObjectURL(b);a.href=u;a.download=pic.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000)}),{ok:"Enregistrer l'image"});render()})},
  picCopy:()=>pic.c.toBlob(b=>navigator.clipboard.write([new ClipboardItem({'image/png':b})]).then(()=>toast('Image copiée. Colle-la où tu veux.'),()=>toast("La copie n'a pas marché. Enregistre plutôt l'image.")))
};

/* ---------- Retours visuels ---------- */
const still=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;

/* Après avoir coché : petite animation ; journée finie : la fête */
function ticked(d,id,was){
  const on=tasks(d).find(t=>t.id==id)?.on;if(!on)return;
  fx.task=id;
  if(was<1&&ratio(d)==1){if(d==today())setTimeout(party,120)}
  medalsCheck();
}
function party(){
  if(still())return;
  const c=document.createElement('canvas'),x=c.getContext('2d'),k=Math.min(2,devicePixelRatio||1),w=innerWidth,h=innerHeight;c.id='party';c.width=w*k;c.height=h*k;x.scale(k,k);document.body.append(c);
  const A=accent(),P=Array.from({length:110},(_,i)=>{const a=-Math.PI/2+(Math.random()-.5)*1.5,v=9+Math.random()*13;return {x:w/2+(Math.random()-.5)*w*.3,y:h*.72,vx:Math.cos(a)*v*1.1,vy:Math.sin(a)*v,r:Math.random()*6.3,s:(Math.random()-.5)*.3,l:8+Math.random()*12,c:A[i%A.length]}});
  let t=0,last=performance.now();
  const f=now=>{const dt=Math.min(3,(now-last)/16.7);last=now;t+=dt;x.clearRect(0,0,w,h);x.globalAlpha=Math.max(0,1-Math.max(0,t-80)/50);
    for(const p of P){p.vy+=.34*dt;p.vx*=.985**dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.r+=p.s*dt;x.save();x.translate(p.x,p.y);x.rotate(p.r);x.scale(1,Math.cos(t/9+p.l));x.fillStyle=p.c;x.beginPath();x.roundRect(-p.l/2,-2.5,p.l,5,2.5);x.fill();x.restore()}
    if(t<130)requestAnimationFrame(f);else c.remove()};requestAnimationFrame(f);
}
/* Couleurs d'ambiance */
const ACC={iris:['Irisé',['#7fd4ee','#c3b5fb','#f5aed2','#ff8f5e'],0],ocean:['Océan',['#8af0dc','#6fc6f5','#7f9bff','#b3a4ff'],-70],braise:['Braise',['#ffd27a','#ff9f6b','#ff7a8a','#d98bff'],45],foret:['Forêt',['#d8ef8e','#8fe0a8','#63cfc0','#7fc4ee'],-125],mono:['Argent',['#ffffff','#d5d5dc','#a9a9b3','#e9e9ef'],null],
  aurore:['Aurore',['#a6ffcb','#5be7c4','#7aa8ff','#c58bff'],-95,3],peche:['Pêche',['#ffe3b3','#ffc3a0','#ff9eb5','#e0a3ff'],25,5],neon:['Néon',['#5cf2ff','#7b7dff','#d760ff','#ff5fa8'],-20,8],or:['Or',['#fff0b8','#ffd36b','#f0a83c','#ffefc7'],75,12],rubis:['Rubis',['#ffb3c1','#ff6b8b','#e23e68','#ff9f7a'],65,16],galaxie:['Galaxie',['#9ad0ff','#8f7bff','#5f4bd8','#f29bff'],-40,20],legende:['Légende',['#fff3a6','#8ef7d0','#8ab8ff','#ff9ee5'],160,30]};
const accent=()=>(ACC[C.accent]||ACC.iris)[1];
function paint(){
  const [,A,h]=ACC[C.accent]||ACC.iris,r=document.documentElement.style;
  ['sky','lilac','pink','coral'].forEach((k,i)=>r.setProperty('--'+k,A[i]));
  r.setProperty('--art',h===null?'grayscale(1)':h?`hue-rotate(${h}deg)`:'none');
}
/* Prévient quand un succès vient d'être obtenu */
let won=null,lev=0,aims=null,xpSeen=0,calme=false; // calme : une suppression ne fête rien, et garde « Annuler » visible
function medalsCheck(){
  const now=medals().filter(x=>x[2]>=x[3]).map(x=>x[0]),L=K.level(),G=K.goals().filter(g=>g.done).map(g=>g.id);let say='';
  if(won){
    const n=now.find(x=>!won.includes(x)),g=G.find(x=>!aims.includes(x));
    if(L.x>xpSeen&&!calme)gagne(L.x-xpSeen);
    if(n)say=`Succès obtenu : ${n} (+100 XP)`;
    if(L.l>lev){const u=Object.values(ACC).find(a=>a[3]>lev&&a[3]<=L.l);say=`Niveau ${L.l} !${u?` Ambiance « ${u[0]} » débloquée dans Réglages.`:''}`}
    if(g)say=`Objectif atteint : ${C[g].n}`;
    if(say&&!calme)setTimeout(()=>{toast(say);party()},700);
  }
  won=now;lev=L.l;aims=G;xpSeen=L.x;
}
/* « +10 XP », un court moment en haut de la page */
let gT;
function gagne(n){const g=$('gagne');g.textContent=`+${num(n)} XP`;g.hidden=true;void g.offsetWidth;g.hidden=false;clearTimeout(gT);gT=setTimeout(()=>g.hidden=true,1800)}

/* ---------- Actions ---------- */
/* Modifie une tâche ce jour-là, et dans le modèle si demandé */
function saveTask(id,fn,all){
  hold(V);onDay(V,o=>{const t=o.tasks.find(t=>t.id==id);if(t)fn(t)});
  if(all)template(id,fn,V);
}
function template(id,fn,skip){
  onConf(c=>{const t=c.tasks.find(t=>t.id==id);if(t)fn(t)});
  const d=today();if(d!=skip&&get(d).tasks)onDay(d,o=>{const t=o.tasks.find(t=>t.id==id);if(t)fn(t)});
}
/* Une journée commencée garde ses tâches, repas et séance, même si le modèle change ensuite */
const freeze=(d,o)=>{o.tasks=o.tasks||copy(C.tasks);o.meals=o.meals||copy(C.meals);if(!('sport' in o))o.sport=copy(sport(d))};
const hold=d=>onDay(d,o=>freeze(d,o),true);
const toggle=(d,id,on)=>{hold(d);onDay(d,o=>{o.done={...o.done,[id]:on?1:0}})};
const fieldsOf=t=>[['name','Nom','text',t.name],['at','Heure','time',t.at],['note','Détail (facultatif)','text',t.note,1],['min','Minuteur, en minutes (facultatif)','number',t.min||'',1],['ic','Icône','icon',tIc(t)],['col','Couleur','color',TC.indexOf(tCol(t))],['days','Jours','days',t.days],...(NOTI?[['bell','Me le rappeler','checkbox',!t.mute]]:[])];
/* Icône et couleur ne sont retenues que si elles diffèrent de celles devinées */
const fill=v=>t=>{
  const i=v('ic')[0],c=+v('col')[0],w=v('days').map(Number);
  t.name=v('name')||t.name;t.at=v('at');t.note=v('note');
  const n=Math.min(600,Math.round(+v('min')||0));if(n>0)t.min=n;else delete t.min;
  delete t.ic;delete t.col;if(i&&i!=tIc(t))t.ic=i;if(TC[c]&&c!=TC.indexOf(tCol(t)))t.col=c;
  if(w.length&&w.length<7)t.days=w;else delete t.days;
  if(NOTI){if(v('bell'))delete t.mute;else t.mute=1}
};
/* L'icône suit le nom, et la couleur suit l'icône, tant qu'on ne les choisit pas soi-même */
function iconHelp(t){
  const g=$('fields'),n=$('f-name'),set=(k,x)=>{const r=g.querySelector(`[name="f-${k}"][value="${x}"]`);if(r)r.checked=true},cur=()=>g.querySelector('[name="f-ic"]:checked')?.value;
  if(!n||!cur())return;
  let a=!!t.ic,b=Number.isInteger(t.col);const color=()=>{if(!b)set('col',TC.indexOf(tCol({ic:cur(),name:n.value})))};
  n.addEventListener('input',()=>{if(!a){set('ic',tIc({name:n.value}));color()}});
  g.querySelectorAll('[name="f-ic"]').forEach(x=>x.addEventListener('change',()=>{a=true;color()}));
  g.querySelectorAll('[name="f-col"]').forEach(x=>x.addEventListener('change',()=>{b=true}));
}
/* Suppression directe depuis la liste : ce jour-là d'abord, puis tous les jours si on le demande dans le message */
function delTask(id){calme=true;try{retirer(id)}finally{calme=false}}
function retirer(id){
  const d=V,t=tasks(d).find(t=>t.id==id);if(!t)return;
  const n=`« ${t.name.length>28?t.name.slice(0,27).trim()+'…':t.name} »`,jour=d==today()?"aujourd'hui":'ce jour-là';
  hold(d); // avant l'action, sinon « Annuler » n'aurait pas de liste à remettre
  if(id=='sport')return change(`${n} supprimée pour ${jour}`,()=>{onDay(d,o=>{o.sport=null})});
  const cut=()=>{onDay(d,o=>{o.tasks=o.tasks.filter(t=>t.id!=id)})};
  change(`${n} supprimée pour ${jour}`,cut,C.tasks.some(t=>t.id==id)?['Tous les jours',()=>{calme=true;try{change(`${n} supprimée de tous les jours`,()=>{cut();dropTask(id)})}finally{calme=false}}]:null);
}
function dropTask(id){onConf(c=>{c.tasks=c.tasks.filter(t=>t.id!=id)});const d=today();if(get(d).tasks)onDay(d,o=>{o.tasks=o.tasks.filter(t=>t.id!=id)})}
function editTask(id){
  if($('dlg').open)return;
  if(id=='sport')return ACT.sport({dataset:{d:V}});
  const t=(get(V).tasks||C.tasks).find(t=>t.id==id);
  ask('Ajuster la tâche',[...fieldsOf(t),['all','Aussi les autres jours','checkbox',V==today()]],v=>{hold(V);change('Tâche mise à jour',()=>saveTask(id,fill(v),v('all')))},{del:()=>delTask(id)});iconHelp(t);
}
const ACT={
  ...PLUS,
  day:b=>{const d=add(V,+b.dataset.n);if(d<=today())V=d;render()},
  today:()=>{V=today();render()},
  week:b=>{W=add(W,+b.dataset.n);render()},
  open:b=>{V=b.dataset.d;go('aujourdhui')},
  tick:b=>{const w=ratio(b.dataset.d);toggle(b.dataset.d,b.dataset.id,b.getAttribute('aria-pressed')!='true');ticked(b.dataset.d,b.dataset.id,w);render()},
  done:b=>{const w=ratio(V);change('Étape cochée',()=>{toggle(V,b.dataset.id,true);ticked(V,b.dataset.id,w)})},
  edit:b=>editTask(b.dataset.id),
  delTask:b=>delTask(b.dataset.id),
  sleep:()=>{const o=get(V);ask('Ma nuit',[['bed','Couché à','time',o.bed||'23:30'],['up','Levé à','time',o.up||'07:30']],v=>change('Nuit enregistrée',()=>onDay(V,o=>{o.bed=v('bed');o.up=v('up')})))},
  weight:()=>{const o=get(V);ask('Mon poids',[['kg','Poids en kg','text',o.kg?dec(o.kg):'']],v=>{const n=parseFloat(v('kg').replace(',','.'));if(!(n>=20&&n<=400))return toast('Entre un poids entre 20 et 400 kg.');change('Poids enregistré',()=>onDay(V,o=>{o.kg=Math.round(n*10)/10}))},{del:o.kg?()=>change('Pesée supprimée',()=>onDay(V,o=>{delete o.kg})):null})},
  yes:()=>{const s=advice();if(s)hold(V),change(`« ${s.t.name} » passe à ${s.to}`,()=>{saveTask(s.t.id,t=>{t.at=s.to},true);onConf(c=>{c.sugNo=today()})})},
  no:()=>change('Suggestion écartée pour 7 jours',()=>onConf(c=>{c.sugNo=today()})),
  wx:()=>weather(true),
  prep:()=>{prep=true;W=add(monday(today()),7);go('repas')},
  flow:()=>{if(route=='repas')go('sport');else{prep=false;W=monday(today());go('aujourdhui');toast('Semaine prête.')}},
  meal:b=>{const d=b.dataset.d,i=+b.dataset.i,m=meals(d)[i];
    ask(`${MEAL[i]}, ${day(d).toLocaleDateString('fr-FR',{weekday:'long',day:'numeric'})}`,[['name','Repas','text',m.name,1],['kcal','Calories estimées','number',m.kcal||'',1],['ing','Ingrédients pour la liste de courses, un par ligne : 200 g riz, 2 œufs…','long',m.ing||'',1],['all','Par défaut tous les jours','checkbox',false]],v=>{onDay(d,o=>{o.meals=o.meals||copy(C.meals)},true);change('Repas enregistré',()=>{
      const x={name:v('name'),kcal:Math.max(0,Math.round(+v('kcal')||0))},g=v('ing').slice(0,2000);if(g)x.ing=g;
      onDay(d,o=>{o.meals[i]=x});if(v('all'))onConf(c=>{c.meals[i]=x})})});mealHelp()},
  sport:b=>{const d=b.dataset.d,s=sport(d),w=day(d).toLocaleDateString('fr-FR',{weekday:'long'}),all=()=>$('f-all').checked;
    const put=(x,a)=>{onDay(d,o=>{o.sport=x});if(a)onConf(c=>{c.sport[wd(d)]=x})};
    ask(`Séance, ${w} ${day(d).getDate()}`,[['name','Séance','text',s?.name||''],['at','Heure','time',s?.at||'18:00'],['min','Durée en minutes','number',s?.min||45],['all',`Chaque ${w}`,'checkbox',false]],v=>change('Séance enregistrée',()=>put({name:v('name')||'Séance',at:v('at'),min:Math.round(+v('min')||0)},v('all'))),{del:s?()=>{const a=all();change('Jour de repos',()=>put(null,a))}:null})},
  editT:b=>{const id=b.dataset.id,t=C.tasks.find(t=>t.id==id);ask('Modifier la routine',fieldsOf(t),v=>change('Routine mise à jour',()=>template(id,fill(v))),
    {del:()=>change('Routine supprimée',()=>dropTask(id))});iconHelp(t)},
  addTask:b=>{const t0={name:b?.dataset?.name||'',at:b?.dataset?.at||'08:00',note:'',kind:''};
    ask('Nouvelle routine',[...fieldsOf(t0),['one',V==today()||route!='aujourdhui'?"Seulement aujourd'hui":'Seulement ce jour-là','checkbox',false]],v=>change('Routine ajoutée',()=>{
      const t={id:'r'+Date.now().toString(36),name:v('name'),at:t0.at,note:'',kind:''};fill(v)(t);
      if(v('one')){delete t.days;const d=route=='aujourdhui'?V:today();hold(d);onDay(d,o=>{o.tasks.push(t)});return}
      onConf(c=>{c.tasks.push(t)});const d=today();if(get(d).tasks)onDay(d,o=>{o.tasks.push({...t})})}),{ok:'Ajouter'});iconHelp(t0)},
  quick:b=>change(`« ${b.dataset.name} » ajoutée`,()=>{const t={id:'r'+Date.now().toString(36),name:b.dataset.name,at:b.dataset.at,note:b.dataset.note||'',kind:''};onConf(c=>{c.tasks.push(t)});const d=today();if(get(d).tasks)onDay(d,o=>{o.tasks.push({...t})})}),
  hide:()=>{hide=!hide;try{localStorage.setItem('kaizen-masque',hide?'1':'0')}catch(e){}render()},
  eau:()=>ask('Tu as bu combien ?',[['cl','Quantité, en cl','number','']],v=>{const cl=Math.round(+v('cl'));if(!(cl>=1&&cl<=300))return toast('Entre une quantité entre 1 et 300 cl.');change(`${eauTxt(cl/25)} d'eau en plus`,()=>onDay(V,o=>{o.eau=eauAdd(o.eau||0,cl)}))},{ok:'Ajouter',text:'Une canette : 33 cl. Une petite bouteille : 50 cl. Une gourde : 75 cl. Une bouteille SodaStream : 84 cl.'}),
  water:b=>{const g=C.water||8,old=Math.min(1,(get(V).eau||0)/g)*100,n=eauAdd(get(V).eau||0,+b.dataset.n);onDay(V,o=>{if(n)o.eau=n;else delete o.eau});fx.water=old;medalsCheck();render()},
  mood:b=>{const n=+b.dataset.n;onDay(V,o=>{if(o.mood==n)delete o.mood;else o.mood=n});fx.mood=n;medalsCheck();render()},
  memo:()=>ask('Note du jour',[['memo','Ce que tu veux retenir','long',get(V).memo||'',1]],v=>change('Note enregistrée',()=>onDay(V,o=>{const x=v('memo').slice(0,2000);if(x)o.memo=x;else delete o.memo}))),
  copyW:b=>{const k=b.dataset.k,A=days();
    ask(k=='meals'?'Reprendre les repas ?':'Reprendre les séances ?',[],()=>change('Semaine précédente reprise',()=>{for(const d of A){const p=add(d,-7);if(k=='meals'){const m=copy(meals(p));onDay(d,o=>{o.meals=m})}else{const x=copy(sport(p));onDay(d,o=>{o.sport=x})}}}),{ok:'Reprendre',text:`Le programme de la semaine précédente remplace celui du ${dm(W)} au ${dm(add(W,6))}.`})},
  accent:b=>{onConf(c=>{c.accent=b.dataset.k});paint();render()},
  keys:()=>ask('Raccourcis clavier',[],()=>{},{ok:'Fermer',text:'1 à 9 : changer de page\n← et → : jour ou semaine d’avant, d’après\nT : revenir à aujourd’hui\nEspace ou Entrée : cocher la tâche choisie\nN : nouvelle routine\nC : cocher la prochaine étape\nP : noter le poids · S : noter la nuit\n? : cette liste'}),
  bellOn:()=>bellOn(),
  bellNo:()=>{B={...B,asked:1};saveB();render()},
  bellTest:()=>bellTest(),
  range:b=>{range=+b.dataset.n;render()},
  export:()=>{const s=JSON.stringify({kaizen:1,C,D:Object.fromEntries(dates().map(d=>[d,get(d)]))});
    if(!window.claude){ // hors de Claude : un vrai fichier de sauvegarde
      const a=document.createElement('a'),u=URL.createObjectURL(new Blob([s],{type:'application/json'}));
      a.href=u;a.download=`kaizen-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);return;
    }
    (navigator.clipboard?.writeText(s)||Promise.reject()).then(()=>toast('Données copiées. Colle-les dans un fichier .json.'),()=>ask('Mes données',[['x','Données','area',s]],()=>{},{ok:'Fermer',text:'Sélectionne le texte et copie-le.'}))},
  import:()=>$('file').click(),
  lift:b=>{const d=b.dataset.d;ask(lifts(d).map(x=>x.name).join(' + '),[],()=>{},{ok:'Fermer',text:[long(d)+' · '+liftSub(lifts(d)),...lifts(d).flatMap(x=>x.ex||[])].join('\n\n')})},
  lyMore:()=>{more+=30;render()},
  lyNow:()=>lyfta(true),
  lyOn:()=>ask('Relier Lyfta',[['key','Clé Lyfta','password','']],v=>{setY({key:v('key').replace(/^Bearer\s+/i,'')});lyfta(true)},{ok:'Relier',link:['Ouvrir la page de Lyfta','https://my.lyfta.app/community/api'],text:"1. Ouvre la page de Lyfta et connecte-toi.\n2. Touche « Generate API Key » et copie la clé.\n3. Colle-la ici.\n\nElle reste sur cet appareil et Kaizen s'en sert seulement pour lire tes séances. Ne la partage pas. Inutile de le refaire sur ton autre appareil : les séances suivent par le Wi‑Fi."}),
  lyOff:()=>ask('Délier Lyfta ?',[],()=>{setY(null);render();toast('Lyfta délié.')},{ok:'Délier',text:'Les séances déjà récupérées restent dans Kaizen.'}),
  pcOn:()=>linkStart(),
  pcCopy:()=>navigator.clipboard.writeText(linkCode()).then(()=>toast('Code copié.'),()=>ask('Code de liaison',[['x','Code','area',linkCode()]],()=>{},{ok:'Fermer'})),
  pcOff:()=>ask('Dissocier les téléphones ?',[],()=>{PC.stop();setLink(null);render();toast('Téléphones dissociés.')},{ok:'Dissocier',text:'Ils garderont leurs données, mais ne se synchroniseront plus avec ce PC.'}),

  maj:()=>maj?.act(),
  wipe:()=>ask('Effacer toutes tes journées ?',[],()=>{const ids=Object.keys(D);onConf(c=>{c.wiped=Date.now()});D={};persist();ids.forEach(push);mark++;render();toast('Journées effacées.')},{ok:'Effacer',text:'Tâches cochées, nuits, pesées et repas planifiés seront supprimés. Impossible de revenir en arrière.'}),
  install:()=>desk?.install&&desk.install[app=='installed'&&desk.install.open?'open':'request']().then(s=>{if(s=='installed'){app='installed';render()}},()=>toast("L'installation n'a pas pu démarrer."))
};
let press,held=false;
document.addEventListener('click',e=>{
  if(held){held=false;if(e.target.closest('#list')){e.preventDefault();return}}
  const g=e.target.closest('[data-go]');if(g){prep=false;if(g.dataset.go=='aujourdhui')V=today();else W=monday(g.id=='toMeals'?V:today());return go(g.dataset.go)}
  const b=e.target.closest('[data-act]');if(b)ACT[b.dataset.act](b);
});
const M=$('main');
M.addEventListener('change',e=>{
  const x=e.target,li=x.closest('#list li');
  if(li){const w=ratio(V);toggle(V,li.dataset.id,x.checked);ticked(V,li.dataset.id,w);return render()}
  if(x.dataset.bell)return bellSet(x);
  if(x.id=='file'){const f=x.files[0];x.value='';if(f)f.text().then(s=>{const o=JSON.parse(s);if(!Array.isArray(o?.C?.tasks)||typeof o.D!='object')throw 0;change('Copie rechargée',()=>{setConf({...C,...o.C,wiped:C.wiped||0});for(const d in o.D)if(/^\d{4}-\d\d-\d\d$/.test(d))setDay(d,o.D[d])})}).catch(()=>toast("Ce fichier n'est pas une copie de Kaizen."));return}
  if(x.id=='c-track'||x.id=='c-joker'){onConf(c=>{c[x.id=='c-track'?'noTrack':'noJoker']=x.checked?0:1});return toast('Réglage enregistré')}
  const k=x.id.slice(2),v=x.value.trim();if(!x.id.startsWith('c-'))return;
  if((!v&&k=='start')||!x.checkValidity()){x.value=C[k]??'';return toast('Valeur non valide.')}
  onConf(c=>{c[k]=k=='kcal'||k=='water'?(v?Math.round(+v):null):v;if(k=='city'){c.lat=c.lon=null}});toast('Réglage enregistré');
  if(k=='city'){onDay(today(),o=>{delete o.wx});weather()}
});
M.addEventListener('submit',e=>{e.preventDefault();if(e.target.id=='shopF')return PLUS.shopAdd();if(e.target.id!='hello')return;
  const v=i=>$('h-'+i).value.trim();onConf(c=>{c.name=v('name');c.city=v('city');c.kcal=+v('kcal')||null});render();weather()});
M.addEventListener('contextmenu',e=>{const l=e.target.closest('#list li');if(l){e.preventDefault();clearTimeout(press);editTask(l.dataset.id)}});
M.addEventListener('pointerdown',e=>{held=false;const l=e.target.closest('#list li');if(l&&e.pointerType!='mouse')press=setTimeout(()=>{held=true;editTask(l.dataset.id)},550)});
for(const k of ['pointerup','pointercancel','pointermove'])M.addEventListener(k,e=>{if(k!='pointermove'||Math.hypot(e.movementX,e.movementY)>4)clearTimeout(press)});
document.addEventListener('pointermove',e=>{const r=e.target.closest?.('[data-tip]'),t=$('tip');t.hidden=!r;if(r){t.textContent=r.dataset.tip;t.style.left=Math.max(70,Math.min(innerWidth-70,e.clientX))+'px';t.style.top=Math.max(50,e.clientY)+'px'}});
addEventListener('hashchange',()=>{const r=route;read();if(r!=route)render()});
let wide=0;const ro=new ResizeObserver(()=>{if(M.clientWidth!=wide){wide=M.clientWidth;charts()}});ro.observe(M);
/* Passage à minuit et météo toutes les 30 minutes */
let tick=0;
setInterval(()=>{const t=today();if(t!=last){if(V==last)V=t;last=t;if(!$('dlg').open)render()}const r=$('rel');if(r&&V==today())r.textContent=' · '+rel(r.dataset.at);if(++tick%30==0)weather()},60000);

/* ---------- Liaison téléphone <-> PC sur le réseau local ----------
   Le PC écoute sur le Wi‑Fi ; le téléphone le trouve grâce au QR code, qui contient aussi la clé de chiffrement.
   Tout ce qui circule est chiffré (AES-GCM) : sans la clé, impossible de lire ou d'écrire. */
const LKEY='kaizen-lien';
let L=null,lsec=null,lerr='',net={ips:[],port:0};
try{L=JSON.parse(localStorage.getItem(LKEY))}catch(e){}
const b64=u=>{let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const url64=u=>b64(u).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const saveLink=()=>{try{L?localStorage.setItem(LKEY,JSON.stringify(L)):localStorage.removeItem(LKEY)}catch(e){}};
function setLink(v){L=v;lsec=null;lerr='';saveLink()}
async function secret(){
  if(!lsec){
    const raw=un64(L.key);if(raw.length!=32)throw Error('clé');
    const h=new Uint8Array(await crypto.subtle.digest('SHA-256',raw));
    lsec={key:await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']),id:[...h.slice(0,8)].map(x=>x.toString(16).padStart(2,'0')).join('')};
  }
  return lsec;
}
const aad=way=>new TextEncoder().encode('kaizen1'+way); // une réponse ne peut pas servir de demande
async function seal(o,way){const {key}=await secret(),iv=crypto.getRandomValues(new Uint8Array(12));return b64(iv)+'.'+b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(way)},key,new TextEncoder().encode(JSON.stringify(o)))))}
async function unseal(s,way){const {key}=await secret(),[iv,ct]=s.split('.').map(un64);return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(way)},key,ct)))}
const when=t=>{const d=new Date(t),h=d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});return iso(d)==today()?`aujourd'hui à ${h}`:`le ${dm(iso(d))} à ${h}`};

/* Côté PC */
const linkCode=()=>['KZ1',net.ips.join(','),net.port,L.key].join('|');
async function linkStart(){
  if(!L)setLink({key:url64(crypto.getRandomValues(new Uint8Array(32)))});
  try{net=await PC.start((await secret()).id);PC.rev(String(Date.now())+mark);lerr=net.ips.length?'':"Ce PC n'est relié à aucun réseau local."}
  catch(e){lerr="Impossible d'ouvrir la liaison sur ce PC."}
  if(route=='lien')render();
}
async function pcAnswer(body){
  const q=await unseal(body,'>'),moved=absorb(q.C,q.D);
  if(moved){persist();refresh()}
  L.last=Date.now();L.who=String(q.who||'Téléphone').slice(0,40);saveLink();if(route=='lien'&&!moved)refresh();
  const rev=String(Date.now())+mark;PC.rev(rev);
  return seal({C,D,rev},'<');
}

/* Appelé à chaque modification locale */
function linkChanged(){
  if(PC&&typeof L!='undefined'&&L&&net.port)PC.rev(String(Date.now())+mark);
}
VIEW.lien=()=>{
  const seen=L?.last?`Dernier échange ${when(L.last)}${PC&&L.who?', avec '+esc(L.who):''}`:'Aucun échange pour le moment';
  return head('Mon téléphone',L?seen:'Relie ton téléphone à ce PC')+`<div class="page">${L?`<section class="card pair"><div id="qr" role="img" aria-label="QR code de liaison"></div><div><h2>Scanne ce code</h2><ol><li>Ouvre Kaizen sur ton téléphone, relié au même Wi‑Fi que ce PC.</li><li>Va dans Plus, puis Mon PC, et touche « Scanner le QR code ».</li><li>Vise ce code. C'est tout, le reste se fait tout seul.</li></ol>${lerr?`<p class="warn">${esc(lerr)}</p>`:''}<p class="lead">Ce code donne accès à tes données : ne le partage pas. La synchro marche quand Kaizen est ouvert ici.</p><div class="line"><button class="btn" id="pcCopy" data-act="pcCopy">Copier le code</button><button class="btn" id="pcOff" data-act="pcOff">Dissocier</button></div></div></section>`
    :`<section class="card"><h2>Les mêmes données partout</h2><p class="lead">Ton téléphone et ce PC s'échangent tes données par le Wi‑Fi, chiffrées, sans passer par Internet ni créer de compte.</p><div class="line"><button class="btn w" id="pcOn" data-act="pcOn">Afficher le QR code</button></div></section>`}</div>`;
};
function linkDrawn(){
  const q=$('qr');if(!q||!net.ips.length)return;
  const g=qrcode(0,'M');g.addData(linkCode());g.make();const n=g.getModuleCount();let d='';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(g.isDark(y,x))d+=`M${x+3} ${y+3}h1v1h-1z`;
  q.innerHTML=`<svg viewBox="0 0 ${n+6} ${n+6}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n+6}v${n+6}H0z"/><path d="${d}"/></svg>`;
}

/* ---------- Séances Lyfta ----------
   API officielle, en lecture seule, avec la clé personnelle de l'utilisateur. La clé reste sur cet appareil :
   elle n'est ni dans les sauvegardes, ni envoyée à l'autre appareil. */
const YKEY='kaizen-lyfta',LYF=!!PC?.lyfta;
let Y=null,ybusy=false,yerr='';
try{Y=JSON.parse(localStorage.getItem(YKEY))}catch(e){}
const saveY=()=>{try{Y?localStorage.setItem(YKEY,JSON.stringify(Y)):localStorage.removeItem(YKEY)}catch(e){}};
function setY(v){Y=v;yerr='';saveY()}
const txt=(s,n)=>String(s??'').trim().slice(0,n);
/* Une séance Lyfta -> [jour, identifiant, résumé] */
function lift(w){
  const p=/^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d))?(.*)$/.exec(String(w.workout_perform_date||'')),id=String(w.id??'').replace(/\W/g,'');
  if(!p||!id)return null;
  let d=p[1],at=p[2]||'00:00';
  if(p[2]&&/(Z|[+-]\d\d:?\d\d)$/.test(p[3])){const x=new Date(w.workout_perform_date);if(!isNaN(x)){d=iso(x);at=hm(x.getHours()*60+x.getMinutes())}}
  const unit=w.weight_unit=='lb'?'lb':'kg',T=String(w.workout_duration||'').split(':').map(Number),f=s=>String(Math.round(parseFloat(s)*100)/100).replace('.',',');
  const ex=(Array.isArray(w.exercises)?w.exercises:[]).slice(0,40).map(e=>{
    const S=(Array.isArray(e.sets)?e.sets:[]).filter(s=>s.is_completed!==false).map(s=>{
      const kg=parseFloat(s.weight)>0?f(s.weight)+' '+unit:'',n=parseFloat(s.reps)>0?f(s.reps):'';
      return n&&kg?n+' × '+kg:n?n+' rép.':[kg,txt(s.duration,10).replace(/^0$/,''),parseFloat(s.distance)>0?f(s.distance):''].filter(Boolean).join(' · ');
    }).filter(Boolean);
    return txt(e.excercise_name||e.exercise_name,80)+(S.length?'\n'+S.join(', '):'');
  }).filter(Boolean);
  return [d,id,{name:txt(w.title,80)||'Séance',at,min:T.length==3&&T.every(Number.isFinite)?Math.round(T[0]*60+T[1]+T[2]/60):0,vol:Math.round(parseFloat(w.totalLiftedWeight||w.total_volume)||0),unit,ex}];
}
async function lyPage(page,from){
  const r=await PC.lyfta(Y.key,page,from);
  if(r.status!=200)throw Object.assign(Error('Lyfta '+r.status),{status:r.status});
  const o=typeof r.data=='string'?JSON.parse(r.data):r.data;if(!Array.isArray(o?.workouts))throw Error('réponse');
  return o;
}
/* Première fois ou bouton « Actualiser » : tout l'historique. Ensuite : les deux dernières semaines. */
async function lyfta(all){
  if(!LYF||!Y||ybusy)return;
  ybusy=true;yerr='';if(all&&route=='sport')render();
  const me=Y,from=all||!Y.last?'':add(today(),-14),got={},old=Y.last?new Map(records().map(r=>[r.k,r.best.v])):null;let n=0;
  try{
    for(let p=1,end=1;p<=end&&p<=200;p++){
      const o=await lyPage(p,from);if(Y!=me)return;
      end=Number(o.total_pages)||1;
      for(const w of o.workouts){const x=lift(w);if(x){(got[x[0]]=got[x[0]]||{})[x[1]]=x[2];n++}}
      if(!o.workouts.length)break;
      if(p%50==0)await new Promise(r=>setTimeout(r,60000)); // 60 demandes par minute au plus
    }
    // Une séance supprimée ou déplacée dans Lyfta l'est aussi ici ; le premier jour, à cheval sur deux fuseaux, est laissé tel quel
    const low=from?add(from,1):'',ids=new Set(Object.values(got).flatMap(Object.keys)),moved=[];
    for(const d of new Set([...Object.keys(got),...dates().filter(d=>get(d).lyfta&&d>low)])){
      const was=get(d).lyfta||{},now={...(d>low?{}:Object.fromEntries(Object.entries(was).filter(([k])=>!ids.has(k)))),...got[d]};
      if(Fusion.same({lyfta:was},{lyfta:now})||(!Object.keys(now).length&&!get(d).lyfta))continue;
      const o=copy(get(d));if(Object.keys(now).length)o.lyfta=now;else delete o.lyfta;
      D[d]=Fusion.stamp(D[d],o,Date.now());moved.push(d);
    }
    if(moved.length){persist();moved.forEach(push)}
    Y.last=Date.now();saveY();if(all)toast(n?`${big(n)} séance${n>1?'s':''} Lyfta à jour.`:'Aucune séance trouvée dans Lyfta.');
    if(old&&moved.length)fete(old);
  }catch(e){
    console.warn('lyfta',e?.message);
    yerr=e?.status==401||e?.status==403?'Lyfta refuse la clé. Délie Lyfta, puis relie-le avec une nouvelle clé.':e?.status==429?'Trop de demandes à Lyfta. Réessaie dans quelques minutes.':"Lyfta ne répond pas. Vérifie ta connexion, puis actualise.";
    if(all&&route!='sport')toast(yerr);
  }finally{ybusy=false;refresh()}
}

/* ---------- Rappels ----------
   Réglés séparément sur chaque appareil. Sur Android, ils sont programmés pour les 7 prochains jours :
   ils arrivent même si l'appli est fermée, sans Internet. Sur PC, tant que Kaizen est ouvert. */
const BKEY='kaizen-rappels';
let B={on:0,tasks:1,lead:0,m:0,mAt:'08:00',e:1,eAt:'21:30',w:1,r:1,asked:0},blast=Date.now();
try{B={...B,...JSON.parse(localStorage.getItem(BKEY))}}catch(e){}
const saveB=()=>{try{localStorage.setItem(BKEY,JSON.stringify(B))}catch(e){}};
/* Tous les rappels à venir après « from » */
function bells(from,n){
  const out=[],put=(d,at,k,title,body,id)=>{const x=day(d);x.setHours(0,mins(at),0,0);if(k=='t')x.setMinutes(x.getMinutes()-B.lead);if(+x>from)out.push({at:x,title,body,d,task:id||''})};
  for(let i=0;i<n;i++){
    const d=add(today(),i),T=tasks(d),left=T.filter(t=>!t.on);
    if(B.tasks)for(const t of left)if(!t.mute)put(d,t.at,'t',t.name,[B.lead?`Dans ${B.lead} min, à ${t.at}`:'',t.note].filter(Boolean).join(' · ')||"C'est le moment",t.id);
    if(B.m&&T.length)put(d,B.mAt,'m',C.name?`Bonjour ${C.name}`:'Bonjour',`${T.length} tâche${T.length>1?'s':''} aujourd'hui. Pour commencer : ${T[0].name}, à ${T[0].at}.`);
    if(B.e&&left.length)put(d,B.eAt,'e',left.length==1?'Plus qu’une tâche':`Encore ${left.length} tâches`,left.slice(0,3).map(t=>t.name).join(', ')+(left.length>3?'…':''));
    if(B.w&&wd(d)==6)put(d,'18:00','w','Prépare ta semaine','Repas et séances, en un quart d’heure.');
    if(B.r&&wd(d)==6)put(d,'20:00','r','Ta semaine en image','Ton résumé est prêt, à garder ou à partager.','resume');
  }
  return out.sort((a,b)=>a.at-b.at);
}
function bellOn(){B.asked=1;B.on=1;saveB();render();toast('Rappels activés tant que Kaizen est ouvert.')}
function bellSet(x){
  const k=x.dataset.bell;
  if(k=='on'&&x.checked)return bellOn();
  if(x.type=='checkbox')B[k]=x.checked?1:0;else if(k=='lead')B.lead=+x.value;else if(x.value)B[k]=x.value;
  saveB();render();
}
function bellTest(){
  PC.notify({title:'Kaizen',body:'Tes rappels ressembleront à ça.',d:today(),task:''});
}
/* Notification touchée : « C'est fait » coche la tâche, sinon on ouvre le jour */
function bellHit(x,done){
  if(!isDay(x?.d||''))return;
  if(x.task=='resume'){if($('dlg').open)return;W=monday(x.d);go('semaine');return PLUS.recap()}
  V=x.d>today()?today():x.d;
  if(done&&x.task&&tasks(x.d).some(t=>t.id==x.task&&!t.on)){const w=ratio(x.d);change('Tâche cochée',()=>{toggle(x.d,x.task,true);ticked(x.d,x.task,w)})}
  if($('dlg').open)return;
  go('aujourdhui');
}
VIEW.rappels=()=>{
  const sw=(k,l,sub)=>`<label><span>${l}${sub?`<small>${sub}</small>`:''}</span><input class="switch" type="checkbox" id="q-${k}" data-bell="${k}"${B[k]?' checked':''}></label>`,at=(k,l)=>`<label class="sub">${l}<input type="time" id="q-${k}" data-bell="${k}" value="${esc(B[k])}"></label>`,nx=B.on?bells(Date.now(),7)[0]:null;
  return head('Rappels',nx?`Prochain : ${esc(nx.title)}, ${nx.d==today()?'':fmt(iso(nx.at),{weekday:'long'}).toLowerCase()+' '}à ${hm(nx.at.getHours()*60+nx.at.getMinutes())}`:B.on?'Rien de prévu pour le moment':'Désactivés sur cet appareil')+`<div class="page"><section class="card set">${sw('on','Activer les rappels',"Sur ce PC, tant que Kaizen est ouvert, même réduit. Sur le téléphone, ils arrivent aussi l'appli fermée")}</section>
  ${B.on?`<section class="card set">${sw('tasks','À chaque tâche','Pour en couper une seule, ouvre-la et décoche « Me le rappeler »')}${B.tasks?`<label class="sub">Prévenir<select id="q-lead" data-bell="lead">${[[0,"à l'heure"],[5,'5 min avant'],[10,'10 min avant'],[15,'15 min avant'],[30,'30 min avant']].map(([v,l])=>`<option value="${v}"${v==B.lead?' selected':''}>${l}</option>`).join('')}</select></label>`:''}${sw('m','Le programme du matin','')}${B.m?at('mAt','Heure'):''}${sw('e','Ce qui reste le soir','Seulement si tout n’est pas coché')}${B.e?at('eAt','Heure'):''}${sw('w','Préparer la semaine','Le dimanche à 18 h')}${sw('r','Résumé de la semaine','Le dimanche à 20 h')}</section><section class="card"><h2>Essayer</h2><p class="lead">Une notification s’affiche tout de suite.</p><div class="line"><button class="btn" id="bt" data-act="bellTest">Envoyer un essai</button></div></section>`:''}</div>`;
};
if(PC?.notify){
  PC.onNotify((d,task)=>bellHit({d,task}));
  setInterval(()=>{
    const now=Date.now(),from=Math.max(blast,now-15*60e3);blast=now;
    if(B.on)for(const x of bells(from,2))if(+x.at<=now)PC.notify({title:x.title,body:x.body,d:x.d,task:x.task});
  },10000);
}

/* ---------- Gestes et clavier ---------- */
const shift=n=>{if(route=='aujourdhui'){const d=add(V,n);if(d<=today()){V=d;fx.page=true;render()}}else if(['semaine','repas','sport'].includes(route)){W=add(W,7*n);fx.page=true;render()}};
let sx=null;
document.addEventListener('touchstart',e=>{const t=e.touches[0];sx=e.touches.length==1&&!$('dlg').open&&!e.target.closest('.scroll,input,select,.heat,.chart')?[t.clientX,t.clientY,Date.now()]:null},{passive:true});
document.addEventListener('touchend',e=>{if(!sx)return;const t=e.changedTouches[0],x=t.clientX-sx[0],y=t.clientY-sx[1],ok=Math.abs(x)>70&&Math.abs(y)<45&&Date.now()-sx[2]<600;sx=null;if(ok)shift(x<0?1:-1)},{passive:true});
document.addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey||e.repeat||$('dlg').open||e.target.matches('input:not([type=checkbox]),textarea,select'))return;
  const k=e.key.toLowerCase(),P=['aujourdhui','semaine','repas','sport','progres','routines','objectifs','defi','succes'];
  if(/^[1-9]$/.test(k)){if(k=='1')V=today();else W=monday(today());prep=false;return go(P[k-1])}
  if(k=='arrowleft')return shift(-1);if(k=='arrowright')return shift(1);
  if(k=='t'){V=today();return go('aujourdhui')}
  if(k=='n'){e.preventDefault();return ACT.addTask()}
  if(k=='?')return ACT.keys();
  if(route!='aujourdhui')return;
  if(k=='p'){e.preventDefault();return ACT.weight()}if(k=='s'){e.preventDefault();return ACT.sleep()}
  if(k=='c')$('done')?.click();
});

/* ---------- Mises à jour (GitHub) ---------- */
let maj=null;

/* ---------- Appli de bureau ---------- */
function icon(){
  const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');
  x.fillStyle='#0b0b0d';x.beginPath();x.roundRect(12,12,232,232,54);x.fill();
  const g=x.createLinearGradient(70,60,200,200);[['#7fd4ee',0],['#c3b5fb',.4],['#f5aed2',.68],['#ff8f5e',1]].forEach(([k,o])=>g.addColorStop(o,k));
  x.strokeStyle=g;x.lineWidth=30;x.lineCap=x.lineJoin='round';
  x.beginPath();x.moveTo(88,66);x.lineTo(88,190);x.moveTo(178,66);x.lineTo(96,136);x.moveTo(122,116);x.lineTo(180,190);x.stroke();
  return c.toDataURL('image/png');
}
async function desktop(){
  desk=await claude.use('desktop');
  if(desk?.childProcess){
    desk.app.dock.setIcon(icon()).catch(console.warn);
    desk.window.setOptions({width:1440,height:960,minWidth:400,minHeight:560,backgroundColor:'#000000'}).catch(console.warn);
    weather();
  }else if(desk?.install){const s=await desk.install.state();if(s=='available'||s=='installed'&&desk.install.open){app=s;render()}}
}
/* ========== Version iPhone (ajoutée par web/assembler_web.py, dans le même bloc que app.js) ========== */
const IOS='standalone' in navigator, POSEE=navigator.standalone===true||matchMedia('(display-mode:standalone)').matches;
Object.assign(ICON,{points:'<path d="M4 9h.01M9 9h.01M14 9h.01" stroke-width="2.800"/>',partage:'<path d="M9 11V2M6 4.800L9 2l3 2.800M6 7.500H4.500v8h9v-8H12"/>',carre:'<rect x="3" y="3" width="12" height="12" rx="3.500"/><path d="M9 6.200v5.600M6.200 9h5.600"/>',ok:'<path d="M4 9.500l3.200 3L14 5.800"/>'});
PAGES.plus=['points','Plus'];
const ONGLETS=['aujourdhui','semaine','repas','sport','plus'],SOUS=['progres','routines','objectifs','defi','succes','reglages','donnees'];
let quandMeme=false;
const porte=()=>IOS&&!POSEE&&!C.t&&!quandMeme;

VIEW.plus=()=>{
  const L=K.level(),nx=weekNo(today())+1,l=r=>`<button id="p-${r}" data-go="${r}"><i class="tic" style="--c:var(--lilac)">${ic(PAGES[r][0])}</i><span>${PAGES[r][1]}</span>${ic('r')}</button>`;
  return head('Plus',`Niveau ${L.l} · ${L.title}`)+`<div class="page"><section class="card menu">${SOUS.slice(0,5).map(l).join('')}</section>
  <section class="card prepa"><p>${nx>0?'Préparer la semaine '+nx:'Préparer la semaine'}<small>Repas et sport, 15 min</small></p><button class="btn w" id="p-prep" data-act="prep">Commencer</button></section>
  <section class="card menu">${SOUS.slice(5).map(l).join('')}</section></div>`;
};
const pose=()=>`<div class="pose"><img src="icone-180.png" alt=""><h1>Installe Kaizen</h1><p class="lead">Ajoute-la à ton écran d'accueil avant de commencer : elle s'ouvrira en plein écran, même sans Internet, et tes données y seront mieux gardées que dans Safari.</p>
  <ol class="card"><li>${ic('partage')}<p>Touche <b>Partager</b>. S'il n'est pas visible, touche d'abord les trois points.</p></li><li>${ic('carre')}<p>Choisis <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</p></li><li>${ic('ok')}<p>Ouvre Kaizen depuis sa nouvelle icône.</p></li></ol><button class="link" data-act="quandMeme">Continuer dans Safari</button></div>`;
ACT.quandMeme=()=>{quandMeme=true;render()};

/* Barre d'onglets */
const dock=document.createElement('div');dock.className='dock';dock.setAttribute('role','navigation');dock.setAttribute('aria-label','Pages');
dock.innerHTML='<i></i>'+ONGLETS.map(r=>`<button id="d-${r}" data-go="${r}" aria-label="${PAGES[r][1]}">${ic(PAGES[r][0])}<span>${r=='aujourdhui'?'Jour':PAGES[r][1]}</span></button>`).join('');
const haut=document.createElement('div');haut.className='haut';document.body.append(haut,dock);
const renduPC=render;
render=function(){
  renduPC();
  const p=porte(),n=Math.max(0,ONGLETS.indexOf(SOUS.includes(route)?'plus':route));
  document.body.classList.toggle('porte',p);if(p)return void($('main').innerHTML=pose());
  dock.style.setProperty('--i',n);dock.querySelectorAll('button').forEach((b,i)=>i==n?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  if(SOUS.includes(route))$('main').insertAdjacentHTML('afterbegin',`<button class="retour" data-go="plus">${ic('l')}Plus</button>`);
  const h=$('main').querySelector('.hello');if(h)h.insertAdjacentHTML('afterend','<section class="card maj"><p><b>Tu as déjà Kaizen ailleurs ?</b><br>Enregistre une copie dans sa page Données, envoie-la sur ton iPhone, puis recharge-la ici.</p><div class="acts"><button class="btn" id="dejaLa" data-go="donnees">Recharger une copie</button></div></section>');
};
/* La barre se réduit en descendant, revient en remontant */
let hautY=0;
addEventListener('scroll',()=>{const y=Math.max(0,scrollY),d=y-hautY,bas=innerHeight+y>document.documentElement.scrollHeight-60;if(Math.abs(d)<8&&!bas)return;hautY=y;dock.classList.toggle('mini',d>0&&y>90&&!bas)},{passive:true});
/* Le bord gauche est au geste « retour » d'iOS */
document.addEventListener('touchstart',e=>{if(e.touches[0].clientX<26||e.target.closest('.dock,#timer'))sx=null},{passive:true});

/* Feuilles : au-dessus du clavier, et on les ferme en les tirant vers le bas */
const vue=window.visualViewport;
if(vue){const f=()=>document.documentElement.style.setProperty('--clavier',Math.max(0,$('dlg').open?Math.round(innerHeight-vue.height-vue.offsetTop):0)+'px');vue.addEventListener('resize',f);vue.addEventListener('scroll',f);$('dlg').addEventListener('close',f)}
{const g=$('dlg');let y0=null,dy=0;
  g.addEventListener('touchstart',e=>{const t=e.touches[0];y0=t.clientY-g.getBoundingClientRect().top<64&&!e.target.closest('button,input')?t.clientY:null;dy=0},{passive:true});
  g.addEventListener('touchmove',e=>{if(y0==null)return;e.preventDefault();dy=Math.max(0,e.touches[0].clientY-y0);g.style.transition='none';g.style.translate=`0 ${dy}px`},{passive:false});
  const fin=()=>{if(y0==null)return;y0=null;g.style.transition='translate .25s';g.style.translate='';if(dy>90)g.close('no')};g.addEventListener('touchend',fin);g.addEventListener('touchcancel',fin)}

/* Enregistrer un fichier : la feuille de partage d'iOS (« Enregistrer dans Fichiers », « Enregistrer l'image », AirDrop) */
function garder(blob,nom){
  const f=new File([blob],nom,{type:blob.type});
  const lien=()=>{const a=document.createElement('a'),u=URL.createObjectURL(blob);a.href=u;a.download=nom;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000)};
  if(IOS&&navigator.canShare?.({files:[f]}))navigator.share({files:[f]}).catch(e=>{if(e.name!='AbortError')lien()});else lien();
}
ACT.export=()=>garder(new Blob([JSON.stringify({kaizen:1,C,D:Object.fromEntries(dates().map(d=>[d,get(d)]))})],{type:'application/json'}),`kaizen-${today()}.json`);
ACT.recap=PLUS.recap=b=>{const w=b?.dataset?.w||W,c=poster(w);pic={c,name:`kaizen-semaine-${w}.png`};
  if(recapW()==w){recapNo=w;try{localStorage.setItem('kaizen-resume',w)}catch(e){}}
  c.toBlob(img=>{ask('Ta semaine',[['x','','raw',`<img class="poster" alt="Résumé de la semaine" src="${c.toDataURL('image/png')}">`]],()=>garder(img,pic.name),{ok:IOS?'Partager':"Enregistrer l'image"});render()})};

/* Retour dans l'appli : bon jour, météo fraîche, et nouvelle version s'il y en a une */
let vu=Date.now(),sw=null;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return void(vu=Date.now());
  const t=today();if(t!=last){if(V==last)V=t;last=t;if(!$('dlg').open)render()}
  if(Date.now()-vu>10*60000){weather();sw?.update().catch(()=>{})}
});
if('serviceWorker' in navigator&&isSecureContext){
  let demande=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(demande)location.reload()});
  navigator.serviceWorker.register('sw.js').then(r=>{sw=r;
    const pret=()=>{if(!r.waiting||!navigator.serviceWorker.controller)return;maj={text:'Une nouvelle version de Kaizen est prête.',go:'Mettre à jour',act:()=>{demande=true;r.waiting?.postMessage('maj')}};refresh()};
    pret();r.addEventListener('updatefound',()=>r.installing?.addEventListener('statechange',pret));
  }).catch(e=>console.warn('hors ligne',e?.message));
}
navigator.storage?.persist?.().catch(()=>{});


read();prune();paint();won=null;medalsCheck();timerGo();
render();
if(PC){
  PC.onSync(pcAnswer);if(L)linkStart();
  PC.onUpdate(v=>{maj={text:`Kaizen ${v} est prêt. Il s'installera aussi tout seul à la prochaine ouverture.`,go:'Redémarrer',act:()=>PC.restart()};refresh()});
}
if(LYF){lyfta();setInterval(lyfta,30*60000)}
if(window.claude?.use){const open=()=>{if(wait){wait=false;render()}};setTimeout(open,10000);sync().then(ok=>ok||open(),e=>{console.warn('sync',e);open()});desktop().catch(e=>console.warn('bureau',e))}else weather();
}
