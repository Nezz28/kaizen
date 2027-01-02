/* Calculs de Kaizen, sans affichage : tâches du jour, séries, niveaux, records, muscles, objectifs, courses, bilan, défi.
   La version Android (Calcul.kt) reprend ce fichier fonction par fonction ; tests/calcul.test.js fabrique les cas de comparaison. */
const Calcul=(()=>{
'use strict';
/* ---------- Dates locales (AAAA-MM-JJ) ---------- */
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const day=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d,12)};
const add=(s,n)=>{const d=day(s);d.setDate(d.getDate()+n);return iso(d)};
const diff=(a,b)=>Math.round((day(b)-day(a))/864e5);
const wd=s=>(day(s).getDay()+6)%7;
const monday=s=>add(s,-wd(s));
const mins=t=>{const [h,m]=t.split(':').map(Number);return h*60+m};
const isDay=k=>/^\d{4}-\d\d-\d\d$/.test(k);
const span=(d,n)=>Array.from({length:n},(_,i)=>add(d,i-n+1));
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const plain=s=>String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const dur=m=>{m=Math.round(m);return `${Math.floor(m/60)} h ${String(m%60).padStart(2,'0')}`};
const dec=n=>(Math.round(n*10)/10).toFixed(1).replace('.',',');
const r2=n=>Math.round(n*100)/100;
/* L'eau est notée en verres de 25 cl, avec des fractions pour les autres quantités (50 cl = 2, 33 cl = 1,32) */
const eauAdd=(n,cl)=>r2(Math.max(0,Math.min(30,n+cl/25))),eauTxt=n=>{const cl=Math.round(n*25);return cl<100?cl+' cl':nb(cl/100)+' L'};
/* 82.5 -> « 82,5 » ; 80 -> « 80 » */
const nb=n=>String(r2(n)).replace('.',',');

/* ---------- Muscles ---------- */
const MUSCLES={pecs:'Pectoraux',dos:'Dos',epaules:'Épaules',biceps:'Biceps',triceps:'Triceps',avantbras:'Avant-bras',abdos:'Abdos',trapezes:'Trapèzes',lombaires:'Lombaires',fessiers:'Fessiers',quadris:'Quadriceps',ischios:'Ischios',mollets:'Mollets'};
/* Silhouette : moitié droite de la face et du dos (repère 100 × 200, axe en x = 50), dessinée puis retournée.
   « _ » : parties neutres. */
const BODY={
 face:[['_','M50 2C56.500 2 59.200 6.500 58.800 13C58.400 19 54.500 24 50 24z'],['_','M50 23.500L54.300 22C54.300 25 55 27.500 57 29.200L50 31.500z'],['trapezes','M55.600 25.500C57 28.500 60.500 30.300 65 31.300C61 32.300 56.500 32.300 53.500 31.600z'],
  ['epaules','M62.500 33.200C68.500 30.800 75 33.500 76.300 40.500C76.900 44 76.500 47.500 75.300 50.500C73.500 47 70.500 43.500 66.500 40.500C65.500 37.500 64.300 35 62.500 33.200z'],
  ['pecs','M50.800 33.600C54.500 32.500 58.500 32.600 61.300 33.600C63.500 36 65 39 66 42C67.500 43.600 69 45.200 70.200 47C67.500 52.500 57 54 50.800 50.800z'],
  ['biceps','M72.300 48.300C74 49.500 75.500 51 76.600 52.600C78.500 56.500 79.300 61.500 78.600 66.800C77 68.300 74.800 68 73.600 66.200C71.800 61.500 71 54 72.300 48.300z'],
  ['avantbras','M73.600 68.600C75.500 69.800 77.600 69.600 79.300 68.200C82.600 72.500 85 81 85.800 91.800L82 92.800C78 86 74 77.500 73.600 68.600z'],['_','M82.200 94.200L86.200 93.200C88.500 96 89.600 100.500 88.800 105.500C87.800 108.500 85.300 108.500 84.300 105.500C83 102 82 98 82.200 94.200z'],
  ['abdos','M50.700 53.200C53.800 54.300 57 54.600 59.600 54.300C61 60 61.200 70 60.200 79C58.500 86 54.500 91.500 50.700 94z'],['abdos','M61.300 54C64 53.300 66.500 52 68.500 50.200C68 57.500 66.300 64 66.200 70C66.500 75.500 68.300 79.500 69.300 84C66.500 85 63.500 84.500 61.500 82C62.700 73 62.800 62 61.300 54z'],
  ['quadris','M51.300 96.500C55.500 92.500 60 87.500 69.800 86.500C73.300 96 74 109 71.500 122C70.300 129 67.500 134.500 63.800 135.500C59 134 55.300 125 53.500 114C52.300 107 51.600 101 51.300 96.500z'],
  ['_','M59.300 136.500C62.500 138 66.500 138 69 134.800C70.300 138.500 70.300 142 69.300 145L60 145C59 142 58.800 139 59.300 136.500z'],['mollets','M59.800 146.800L69.600 146.800C72.300 153 72 164 68.600 178.500L63 178.500C61 168 59 157 59.800 146.800z'],['_','M63 180.200L68.600 180.200C69 184 72.500 187 73.500 190.500C73.800 193 63 193 62.500 190.500C62 187 62.800 184 63 180.200z']],
 dos:[['_','M50 2C56.500 2 59.200 6.500 58.800 13C58.400 18 56.500 21 54 22.500L50 22.500z'],['trapezes','M50.700 24L54.300 23.500C54.600 27.500 58.500 30 65.500 31.500C62.500 36 59.500 40 57.500 45C55.800 50 53.500 55.500 50.700 59.500z'],
  ['epaules','M66.500 32C72 31.500 75.500 35 76.300 40.500C76.900 44 76.500 47.500 75.300 50.500C72.500 48.500 69.500 45 67.500 41.500C65.500 39.500 63.500 38 62.600 37z'],
  ['dos','M61.600 38.500C63.500 40.500 66 42.600 67.600 44.500C69 46.800 70.300 48.800 71 50.800C70.500 58.500 68.300 65.500 65.800 71.500C60.500 69.500 55 65.800 51.600 61.500C55.500 56 57 50.500 58.800 45.500C59.600 43 60.500 40.500 61.600 38.500z'],
  ['triceps','M72.600 50C74.200 51.200 75.500 52 76.600 53C78.700 57 79.400 61.500 78.600 66.800C77 68.300 74.800 68 73.600 66.200C72 61.500 71.500 55.500 72.600 50z'],
  ['avantbras','M73.600 68.600C75.500 69.800 77.600 69.600 79.300 68.200C82.600 72.500 85 81 85.800 91.800L82 92.800C78 86 74 77.500 73.600 68.600z'],['_','M82.200 94.200L86.200 93.200C88.500 96 89.600 100.500 88.800 105.500C87.800 108.500 85.300 108.500 84.300 105.500C83 102 82 98 82.200 94.200z'],
  ['lombaires','M50.700 62.800C55 67.800 60 71.300 65.500 73.300C66 77 67.600 80 68.600 83C62.500 83 56 84.300 50.700 87.500z'],['fessiers','M50.700 89.300C56 85.800 62.500 84.600 69.200 84.800C72.800 90.500 73.600 98.500 71.300 106.500C64.500 111.500 55.500 111.500 50.700 106.500z'],
  ['ischios','M51.500 110C57 113.800 65.500 113.500 71.600 109C73 117.500 72 127.500 69.300 137L60 138.500C55.500 130 52.500 120 51.500 110z'],['mollets','M60 140.300L69.300 138.800C73.300 147 73 158.500 69.300 169C68.800 172.500 68.700 175.500 68.600 178.500L63 178.500C61.500 171.500 57 154 60 140.300z'],['_','M63 180.200L68.600 180.200C69.500 183.500 71 186.500 71 189.500C71 191.500 63 191.500 62.700 189.500C62.500 186.500 62.800 183.500 63 180.200z']]
};
/* Premier motif reconnu : [motif, muscles visés, muscles aidants] */
const EXO=[
  [/leg curl|hamstring|ischio|nordic|good ?morning/,'ischios','fessiers'],
  [/romanian|\brdl\b|stiff|souleve.*(roumain|tendu)/,'ischios fessiers','lombaires'],
  [/deadlift|souleve de terre|rack pull/,'dos ischios fessiers','lombaires trapezes avantbras'],
  [/calf|calves|mollet/,'mollets',''],
  [/crunch|sit ?-?up|plank|gainage|planche|abdo|\babs?\b|leg raise|knee raise|releve.*(jambe|genou)|elevation.*(jambe|genou)|russian|hollow|roll ?-?out|roue|mountain climber|oblique|side bend|toes to bar|v-?up\b|dead bug/,'abdos',''],
  [/tricep|skull|push ?-?down|barre au front|jm press|\bdips?\b|close ?-?grip.*(bench|press)|couche.*serre|serre.*couche/,'triceps','pecs epaules'],
  [/hip thrust|glute|fessier|kick ?-?back|\babduct|frog|swing/,'fessiers','ischios'],
  [/leg extension|extension.*(jambe|genou)|sissy|\badduct/,'quadris',''],
  [/squat|leg press|presse|lunge|fente|step ?-?up|\bhack\b|bulgar|pistol/,'quadris fessiers','ischios'],
  [/\bclean\b|snatch|thruster|arrache|epaule.?jete/,'quadris epaules','dos trapezes'],
  [/lateral raise|front raise|elevation|face ?-?pull|rear delt|reverse (fly|pec)|oiseau|upright row|tirage menton/,'epaules','trapezes'],
  [/shrug|haussement|\btraps?\b|trapeze/,'trapezes',''],
  [/back extension|hyper ?-?extension|lombaire|superman|extension.*(dos|lombaire)/,'lombaires','fessiers ischios'],
  [/pull ?-?up|chin ?-?up|traction|pull ?-?down|\blats?\b|tirage|\brow(s|ing)?\b|pull ?-?over|t-?bar/,'dos','biceps'],
  [/shoulder|overhead press|military|militaire|developpe.*(epaule|nuque|arnold|debout)|arnold|deltoid|epaule|\bohp\b|push press/,'epaules','triceps'],
  [/bench|developpe|chest|\bpecs?\b|pecto|push ?-?up|pompe|\bfly|flye|ecarte|butterfly|crossover|cross-over|vis.a.vis|(incline|decline).*press/,'pecs','triceps epaules'],
  [/wrist|poignet|avant.bras|forearm|farmer/,'avantbras',''],
  [/curl|bicep/,'biceps','avantbras'],
  [/\bdos\b|\bback\b/,'dos',''],
  [/press/,'epaules','triceps']
];
const CARDIO=/\brun|treadmill|tapis|velo|\bbike|cycl|rower|rameur|ellipt|course|courir|marche|walk|jump|corde|stair|escalier|hiit|swim|natation|cardio|burpee|stretch|etirement|warm|echauffement|yoga/;
/* Séance notée sans détail : muscles devinés d'après son nom */
const SEANCE=[
  [/\bpush\b|pousse/,'pecs epaules triceps'],[/\bpull\b|tirage/,'dos biceps trapezes'],[/\blegs?\b|jambe|cuisse|lower|bas du corps/,'quadris ischios fessiers mollets'],
  [/full|corps entier|complet/,'pecs dos epaules quadris ischios fessiers abdos'],[/upper|haut du corps/,'pecs dos epaules biceps triceps'],[/chest|pec/,'pecs'],[/\bdos\b|\bback\b/,'dos'],
  [/\bbras\b|\barms?\b/,'biceps triceps'],[/epaule|shoulder/,'epaules'],[/abdo|gainage|\babs\b|core/,'abdos'],[/fessier|glute/,'fessiers'],[/bicep/,'biceps'],[/tricep/,'triceps'],[/mollet|calves/,'mollets']
];
const words=s=>s?s.split(' '):[];
/* Exercice -> {a: muscles visés, b: muscles aidants}, ou null si inconnu, ou {cardio:1} */
function exo(name){
  const p=plain(name),x=EXO.find(e=>e[0].test(p));
  return x&&!(CARDIO.test(p)&&/jump ?rope|burpee/.test(p))?{a:words(x[1]),b:words(x[2])}:CARDIO.test(p)?{a:[],b:[],cardio:1}:null;
}
/* « Nom\n8 × 80 kg, 6 × 85 kg » -> {name, sets, kg, reps, n} : la meilleure série de l'exercice */
function parseEx(s){
  const i=s.indexOf('\n'),name=(i<0?s:s.slice(0,i)).trim(),rest=i<0?'':s.slice(i+1),S=rest?rest.split(', '):[],f=x=>parseFloat(x.replace(',','.'));
  let kg=0,reps=0,n=0;
  for(const x of S){
    let m=/^(\d+(?:,\d+)?) × (\d+(?:,\d+)?) (kg|lb)$/.exec(x);
    if(m){const w=f(m[2])*(m[3]=='lb'?0.45359237:1),r=f(m[1]);if(w>kg+1e-9||(Math.abs(w-kg)<1e-9&&r>reps)){kg=w;reps=r}continue}
    m=/^(\d+(?:,\d+)?) rép\.$/.exec(x);if(m)n=Math.max(n,f(m[1]));
  }
  return {name,sets:S.length,kg:r2(kg),reps,n};
}

/* ---------- Niveaux ---------- */
const need=l=>100*(l-1)+25*(l-1)*(l-2); // XP totale pour atteindre le niveau l
const TITRES=[[1,'Débutant'],[3,'Curieux'],[5,'Régulier'],[8,'Solide'],[12,'Discipliné'],[16,'Acharné'],[20,'Maître'],[25,'Sage'],[30,'Légende']];
const niveau=x=>{let l=1;while(need(l+1)<=x&&l<999)l++;return {l,x,at:need(l),next:need(l+1),title:TITRES.filter(t=>t[0]<=l).at(-1)[1]}};

/* ---------- Courses ---------- */
const UNITS={kg:['g',1000],g:['g',1],l:['ml',1000],cl:['ml',10],ml:['ml',1]};
/* « 200 g de riz » -> {n:'Riz', q:200, u:'g', k:'riz'} */
function ingredient(s){
  s=String(s).trim().replace(/^[-•*]\s*/,'').replace(/\s+/g,' ');if(!s)return null;
  const m=/^(\d+(?:[.,]\d+)?)\s*(?:(kg|g|cl|ml|l)\b\.?|x\b)?\s*(?:de |d'|d’)?\s*(.+)$/i.exec(s);
  let q=null,u='',n=s;
  if(m){q=parseFloat(m[1].replace(',','.'));n=m[3];const U=UNITS[(m[2]||'').toLowerCase()];if(U){u=U[0];q=r2(q*U[1])}}
  const k=plain(n).replace(/œ/g,'oe').replace(/[^a-z0-9]+/g,' ').trim().split(' ').map(w=>w.length>3?w.replace(/[sx]$/,''):w).join('_').slice(0,40);
  return k?{n:n[0].toUpperCase()+n.slice(1,80),q,u,k}:null;
}
const qty=(q,u)=>q==null?'':u=='g'?(q>=1000?nb(q/1000)+' kg':nb(q)+' g'):u=='ml'?(q>=1000?nb(q/1000)+' l':q>=10&&q%10==0?nb(q/10)+' cl':nb(q)+' ml'):nb(q);

/* ---------- Défi : un code texte à s'envoyer ---------- */
const decd=s=>new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)));
const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max;
/* Les messageries abîment les codes : caractères invisibles, tirets changés, lignes coupées, majuscule automatique */
const tidy=s=>String(s).slice(0,5000).replace(/[­​-‏⁠﻿]/g,'').replace(/—/g,'--').replace(/[‐-–−]/g,'-').replace(/ | /g,' ');
/* KZD2 : taille, identifiant, semaine, scores, prénom et contrôle, écrits sans I, L, O ni U (trop faciles à confondre).
   Les minuscules, espaces, tirets et retours à la ligne ne comptent pas. Même calcul dans Calcul.kt. */
const B32='0123456789ABCDEFGHJKMNPQRSTVWXYZ',W0='1970-01-05';
const crc=b=>{let c=65535;for(const x of b){c^=x<<8;for(let i=0;i<8;i++)c=(c&32768?c<<1^4129:c<<1)&65535}return c};
function writeCode(id,name,w,nums,p){
  const te=new TextEncoder(),a=te.encode(id),v=diff(W0,w)/7,b=[a.length,...a,v>>8,v&255];
  for(let q of nums){while(q>127){b.push(q&127|128);q>>=7}b.push(q)}
  b.push(...p.map(x=>x+1),...te.encode([...name].slice(0,20).join('')));b.unshift(b.length+2);const c=crc(b);b.push(c>>8,c&255);
  let out='',n=0,k=0;for(const x of b){n=(n<<8|x)&0xfffff;k+=8;while(k>=5){k-=5;out+=B32[n>>k&31]}}if(k)out+=B32[n<<5-k&31];
  return 'KZD2-'+out.match(/.{1,4}/g).join('-');
}
function open2(s){
  const b=[];let n=0,k=0;for(const x of s.toUpperCase().replace(/[IL|]/g,'1').replace(/O/g,'0')){const v=B32.indexOf(x);if(v<0)continue;n=(n<<5|v)&0xfffff;k+=5;if(k>=8){k-=8;b.push(n>>k&255);if(b.length>b[0])break}}
  if(b.length<16||b.length!=b[0]+1||crc(b.slice(0,-2))!=(b.at(-2)<<8|b.at(-1)))return null;
  const td=new TextDecoder('utf-8',{fatal:true}),e=b.length-2;let i=2+b[1];
  try{
    const id=td.decode(Uint8Array.from(b.slice(2,i))),w=add(W0,(b[i]<<8|b[i+1])*7);i+=2;
    const num=()=>{let q=0,z=0,x;do{if(i>=e||z>14)throw 0;x=b[i++];q|=(x&127)<<z;z+=7}while(x&128);return q},st=num(),l=num(),x=num();
    if(i+7>e)return null;const p=b.slice(i,i+7).map(v=>v-1);
    return check([id,td.decode(Uint8Array.from(b.slice(i+7,e))),w,st,l,x,p]);
  }catch(e){return null}
}
/* Lit un code reçu ; tout ce qui n'a pas la forme attendue est refusé */
function readCode(s){
  const t=tidy(s);for(const m of t.matchAll(/KZD2/gi)){const x=open2(t.slice(m.index+4));if(x)return x}
  // KZD1 : l'ancien format, jusqu'à la version 2.0.1
  for(const m of t.matchAll(/Wy[IJ][\w-][\s\S]*/g)){
    let q='';for(const w of m[0].trim().split(/\s+/).slice(0,40)){q+=w;const x=open1(/^[\w-]*/.exec(q)[0]);if(x)return x}
  }
  return null;
}
function open1(t){if(t.length<20||t.length>600)return null;try{return check(JSON.parse(decd(t)))}catch(e){return null}}
function check([id,n,w,st,l,x,p]){
  if(!/^[a-z0-9]{6,12}$/.test(id)||typeof n!='string'||!isDay(w)||monday(w)!=w||!int(st,99999)||!int(l,999)||!int(x,99999)||!Array.isArray(p)||p.length!=7||!p.every(v=>v===-1||int(v,100)))return null;
  return {id,n:n.replace(/[\u0000-\u001f‪-‮⁦-⁩]/g,'').trim().slice(0,30)||'Ami',w,s:st,l,x,p};
}
/* Pourquoi un texte n'est pas un code de défi */
const badCode=s=>/KZ1\s*\|/i.test(s)?"C'est le code pour relier ton PC. Pour le défi, il faut celui de la page Défi.":/KZD2/i.test(s)?'Ce code est incomplet, ou une lettre a changé. Recopie-le en entier.':/KZD1|Wy[IJ][\w-]{8}/i.test(s)?'Cet ancien code est abîmé. Ton pote doit mettre Kaizen à jour, puis renvoyer son code.':'Je ne trouve pas de code Kaizen dans ce texte.';

/* Minutes d'une tâche : champ « min », sinon « 20 min » ou « 1 h 30 » dans son nom ou son détail */
function minutes(t){
  if(t.min>0)return Math.min(600,Math.round(t.min));
  const s=plain((t.name||'')+' '+(t.note||''));
  let m=/(\d{1,2})\s*h(?:eures?)?\s*(\d{2})?\b/.exec(s);if(m&&+m[1]>0&&+m[1]<=10)return +m[1]*60+(+m[2]||0);
  m=/(\d{1,3})\s*(?:min|mn|minutes?)\b/.exec(s);return m&&+m[1]>0&&+m[1]<=600?+m[1]:0;
}

/* ---------- Calculs sur les données ----------
   env : {C(), D(), mark(), today()} ; tout est gardé en mémoire tant que « mark » ne change pas */
function make(env){
  let seen='',memo=new Map();
  const keep=(k,f)=>{const s=env.mark()+'|'+env.today();if(s!=seen){seen=s;memo=new Map()}if(!memo.has(k))memo.set(k,f());return memo.get(k)};
  const get=d=>env.D()[d]||{};
  const dates=()=>keep('dates',()=>Object.keys(env.D()).sort());
  const meals=d=>get(d).meals||env.C().meals;
  const sport=d=>{const o=get(d);return 'sport' in o?o.sport:env.C().sport[wd(d)]};
  /* Séances faites dans Lyfta ce jour-là, de la première à la dernière */
  const lifts=d=>Object.entries(get(d).lyfta||{}).sort((a,b)=>a[1].at<b[1].at?-1:a[1].at>b[1].at?1:a[0]<b[0]?-1:1).map(x=>x[1]);
  /* La séance prévue dans Sport devient une tâche du jour ; faite dans Lyfta, elle est cochée toute seule */
  function tasks(d){
    const o=get(d),F=lifts(d),s=F.length?{name:F.map(x=>x.name).join(' + '),at:F[0].at,min:F.reduce((n,x)=>n+x.min,0)}:sport(d);
    return [...(o.tasks||env.C().tasks).filter(t=>!t.days||t.days.includes(wd(d))),...(s?[{id:'sport',kind:'sport',name:'Sport · '+s.name,note:s.min?s.min+' min':'',at:s.at||'18:00'}]:[])]
      .map(t=>({...t,on:!!(o.done?.[t.id]??(t.kind=='sport'&&F.length))})).sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
  }
  const slept=d=>{const o=get(d);return o.bed&&o.up?(mins(o.up)-mins(o.bed)+1440)%1440:null};
  const touched=d=>Object.values(get(d).done||{}).some(Boolean)||(d>=env.C().start&&lifts(d).length>0);
  const ratio=d=>keep('r'+d,()=>{if(d<env.C().start&&!touched(d))return 0;const T=tasks(d);return T.length?T.filter(t=>t.on).length/T.length:0});
  const planned=d=>keep('p'+d,()=>tasks(d).length>0);
  const sported=d=>tasks(d).some(t=>t.kind=='sport'&&t.on);
  const kg7=d=>avg(span(d,7).map(x=>get(x).kg).filter(Number.isFinite));
  function best(test){let b=0,n=0,p='';for(const d of dates())if(test(d)){n=p&&diff(p,d)==1?n+1:1;p=d;b=Math.max(b,n)}return b}

  /* Journées complètes d'affilée. Un jour sans rien de prévu ne compte pas.
     Avec le joker, un jour raté par semaine (lundi à dimanche) ne casse pas la série. */
  function scan(joker){
    const t=env.today(),D=dates().filter(d=>touched(d)&&d<=t);
    let n=0,top=0,since=0,miss='';
    if(D.length)for(let d=D[0];d<=t;d=add(d,1)){
      if(!planned(d))continue;
      if(ratio(d)==1){n++;since++;top=Math.max(top,n);continue}
      if(d==t)continue; // la journée n'est pas finie
      n=!joker?0:miss&&monday(miss)==monday(d)?since:n;since=0;miss=n?d:'';
    }
    return {n,top,used:miss&&monday(miss)==monday(t)?miss:''};
  }
  const serie=()=>keep('serie',()=>({on:!env.C().noJoker,...scan(!env.C().noJoker),strict:scan(false).top}));

  /* ---------- Records ---------- */
  /* Nom de l'exercice -> {name, w (au poids ou aux répétitions), P:[{d,v,reps}], best, unit} */
  const records=()=>keep('rec',()=>{
    const R=new Map();let unit='kg';
    for(const d of dates())for(const s of lifts(d)){unit=s.unit=='lb'?'lb':'kg';for(const x of s.ex||[]){
      const e=parseEx(x),k=plain(e.name);if(!e.name||(!e.kg&&!e.n))continue;
      if(!R.has(k))R.set(k,{k,name:e.name,L:[]});
      R.get(k).L.push({d,kg:e.kg,reps:e.reps,n:e.n});
    }}
    const out=[];
    for(const {k,name,L} of R.values()){
      const w=L.some(x=>x.kg>0),P=[];
      for(const x of L){if(w&&!x.kg)continue;
        const v=w?x.kg:x.n,reps=w?x.reps:0,p=P.at(-1);
        if(p&&p.d==x.d){if(v>p.v||(v==p.v&&reps>p.reps)){p.v=v;p.reps=reps}}else P.push({d:x.d,v,reps})}
      let b=P[0];for(const p of P)if(p.v>b.v||(p.v==b.v&&p.reps>b.reps))b=p;
      out.push({k,name,w,P,best:b,unit:w?unit:'rép.'});
    }
    return out.sort((a,b)=>a.P.at(-1).d<b.P.at(-1).d?1:a.P.at(-1).d>b.P.at(-1).d?-1:b.P.length-a.P.length||(a.k<b.k?-1:1));
  });
  const recV=(r,v)=>nb(r.unit=='lb'?v/0.45359237:v)+' '+r.unit;
  /* Records battus un jour donné : il faut avoir déjà fait l'exercice avant */
  const beaten=(a,b)=>records().filter(r=>{const P=r.P.filter(p=>p.d<a),Q=r.P.filter(p=>p.d>=a&&p.d<=b);return P.length&&Q.length&&Math.max(...Q.map(p=>p.v))>Math.max(...P.map(p=>p.v))});

  /* ---------- Muscles travaillés entre deux jours ---------- */
  function muscles(a,b){
    const M={},other=new Set();for(const k in MUSCLES)M[k]={n:0,last:''};
    for(const d of dates()){
      if(d>b)break;const F=lifts(d),hit=(k,n)=>{M[k].last=d;if(d>=a)M[k].n+=n};
      if(F.some(s=>(s.ex||[]).length)){for(const s of F)for(const x of s.ex||[]){const e=parseEx(x),m=exo(e.name),n=e.sets||1;if(!m){if(d>=a)other.add(e.name)}else{m.a.forEach(k=>hit(k,n));m.b.forEach(k=>hit(k,n/2))}}}
      else if(sported(d)){const p=plain(F.length?F.map(x=>x.name).join(' '):sport(d)?.name||'');for(const k of new Set(SEANCE.filter(s=>s[0].test(p)).flatMap(s=>words(s[1]))))hit(k,0)}
    }
    return {M,other:[...other].sort()};
  }

  /* ---------- Objectifs : un champ « but_… » par objectif ---------- */
  const goals=()=>keep('goals',()=>Object.keys(env.C()).filter(k=>/^but_\w+$/.test(k)&&env.C()[k]).map(k=>goal(k,env.C()[k])).sort((a,b)=>(a.done?1:0)-(b.done?1:0)||((a.g.by||'9')<(b.g.by||'9')?-1:(a.g.by||'9')>(b.g.by||'9')?1:a.id<b.id?-1:1)));
  function goal(id,g){
    const t=env.today();let v=null,from=0,unit='';
    if(g.k=='poids'){const A=dates().filter(d=>d<=t&&Number.isFinite(get(d).kg));unit='kg';v=kg7(t)??(A.length?get(A.at(-1)).kg:null);const f=A.find(d=>d>=g.at);from=g.from??(f?get(f).kg:v)}
    else if(g.k=='record'){const r=records().find(r=>r.k==plain(g.ex||''));unit=r?r.unit:'kg';const u=unit=='lb'?0.45359237:1;v=r?r2(r.best.v/u):null;from=g.from??0}
    else if(g.k=='seances'){v=dates().filter(d=>d>=g.at&&d<=t&&sported(d)).length;unit='séances'}
    else if(g.k=='routine'){v=dates().filter(d=>d>=g.at&&d<=t&&get(d).done?.[g.ex]).length;unit='fois'}
    else{v=g.v||0;unit=g.u||''}
    const to=g.to,p=v==null||from==null?0:to==from?(v==to?1:0):Math.max(0,Math.min(1,(v-from)/(to-from))),done=v!=null&&(to>=(from??0)?v>=to-1e-9:v<=to+1e-9);
    const left=g.by?diff(t,g.by):null,all=g.by?diff(g.at,g.by):0,due=all>0?Math.min(1,diff(g.at,t)/all):0;
    return {id,g,v:v==null?null:r2(v),from,to,unit,p:done?1:p,done,left,state:done?'Atteint':left==null?'':left<0?'Date passée':due<.1?'':p>=due?'Dans les temps':'En retard'};
  }

  /* ---------- Succès et niveaux ---------- */
  const medals=()=>keep('medals',()=>{
    const A=dates(),full=A.filter(d=>touched(d)&&ratio(d)==1).length,S=serie(),k=A.filter(touched).length;
    return [['Premier pas','Cocher une première tâche',A.some(touched)?1:0,1,'walk'],['Journée pleine',"Cocher toutes les tâches d'une journée",full,1,'star'],['Trois de suite',"Trois journées pleines d'affilée",S.strict,3,'flame'],['Semaine parfaite',"Sept journées pleines d'affilée, sans joker",S.strict,7,'bolt'],
      ['Bon dormeur',"Cinq nuits de 7 h ou plus d'affilée",best(d=>slept(d)>=420),5,'moon'],['Avant minuit','Se coucher avant minuit dix fois',A.filter(d=>get(d).bed>='12:00').length,10,'clock'],['Régulier','Faire dix séances de sport',A.filter(sported).length,10,'bar'],['Sur la balance','Se peser huit fois',A.filter(d=>get(d).kg).length,8,'heart'],['Un mois de Kaizen','Suivre trente journées',k,30,'cal'],['Bien hydraté',"Atteindre ton objectif d'eau sept jours",A.filter(d=>(get(d).eau||0)>=(env.C().water||8)).length,7,'drop'],['Cent jours','Suivre cent journées',k,100,'leaf'],
      ['Plus fort','Battre un record de musculation',records().some(r=>r.P.some((p,i)=>i&&p.d>=env.C().start&&p.v>Math.max(...r.P.slice(0,i).map(x=>x.v))))?1:0,1,'up'],['Visé, touché','Atteindre un objectif',goals().filter(g=>g.done).length,1,'target'],['Série de trente',"Trente journées pleines d'affilée",S.top,30,'flame']];
  });
  /* Ce que rapporte une journée : [nom, XP gagnés, XP possibles, comment, icône] */
  const gains=d=>keep('g'+d,()=>{
    const o=get(d),C=env.C(),si=(x,n)=>x?n:0;
    return [['Tâches cochées',Math.min(10,tasks(d).filter(t=>t.on).length)*10,100,"10 XP par tâche, jusqu'à 10 tâches",'check'],['Journée complète',si(ratio(d)==1,30),30,'Quand toutes les tâches du jour sont cochées','star'],
      ['Séance de sport',si(sported(d),20),20,'Quand ta séance du jour est cochée','bar'],["Objectif d'eau",si((o.eau||0)>=(C.water||8),10),10,'Quand tu as bu assez dans la journée','drop'],
      ['Sommeil',si(slept(d)!=null,5),5,'Quand ta nuit est notée','moon'],['Poids',si(o.kg,5),5,'Quand tu notes ton poids','heart'],['Humeur',si(o.mood,5),5,'Quand tu choisis ton humeur','sun'],['Note du jour',si(o.memo,5),5,'Quand tu écris une note','pen']];
  });
  const xpDay=d=>keep('x'+d,()=>{
    if(d>env.today()||(d<env.C().start&&!Object.values(get(d).done||{}).some(Boolean)))return 0;
    return gains(d).reduce((n,g)=>n+g[1],0);
  });
  const xp=()=>keep('xp',()=>dates().reduce((n,d)=>n+xpDay(d),0)+medals().filter(m=>m[2]>=m[3]).length*100);
  const level=()=>niveau(xp());

  /* ---------- Courses de la semaine ----------
     Coches et ajouts à la main sont rangés dans le document du lundi, un champ par article. */
  function shop(mon){
    const K=new Map(),o=get(mon);
    for(let i=0;i<7;i++)for(const m of meals(add(mon,i))||[])for(const s of String(m?.ing||'').split('\n')){
      const x=ingredient(s);if(!x)continue;
      const k=x.k+(x.u?'_'+x.u:''),e=K.get(k)||{k:'c_'+k,n:x.n,q:null,u:x.u,f:0};
      e.f++;if(x.q!=null)e.q=r2((e.q||0)+x.q);K.set(k,e);
    }
    const A=[...K.values()].map(e=>({k:e.k,n:e.n,q:e.q==null&&e.f>1?e.f+' repas':qty(e.q,e.u),on:!!o[e.k]}));
    for(const k of Object.keys(o))if(/^x_\w+$/.test(k)&&o[k]?.n)A.push({k,n:String(o[k].n),q:'',on:!!o[k].on,mine:1});
    return A.sort((a,b)=>{const x=plain(a.n),y=plain(b.n);return x<y?-1:x>y?1:a.k<b.k?-1:1});
  }

  /* ---------- Bilan d'une semaine ---------- */
  function week(mon){
    const t=env.today(),A=Array.from({length:7},(_,i)=>add(mon,i)),X=A.filter(d=>d<=t&&touched(d)),N=A.map(slept).filter(x=>x!=null),H=A.map(d=>get(d).mood).filter(Boolean),a=kg7(add(mon,-1)),K=A.map(d=>get(d).kg).filter(Number.isFinite);
    return {p:A.map(d=>d>t?-1:Math.round(ratio(d)*100)),pct:X.length?Math.round(avg(X.map(ratio))*100):null,full:A.filter(d=>d<=t&&planned(d)&&ratio(d)==1).length,done:A.reduce((n,d)=>n+(d<=t?tasks(d).filter(x=>x.on).length:0),0),
      sleep:N.length?avg(N):null,sport:A.filter(d=>d<=t&&sported(d)).length,vol:A.reduce((n,d)=>n+lifts(d).reduce((m,s)=>m+(s.vol||0),0),0),mood:H.length?avg(H):null,kg:a!=null&&K.length?r2(avg(K)-a):null,
      water:r2(A.reduce((n,d)=>n+(get(d).eau||0),0)),xp:A.reduce((n,d)=>n+xpDay(d),0),rec:beaten(mon,add(mon,6)).map(r=>({name:r.name,v:recV(r,Math.max(...r.P.filter(p=>p.d>=mon&&p.d<=add(mon,6)).map(p=>p.v)))}))};
  }

  /* ---------- Liens entre les données ----------
     Moyennes de deux groupes de jours ; montrées seulement avec 5 jours de chaque côté et un écart net. */
  function links(){return keep('links',()=>{
    const t=env.today(),A=span(t,90).filter(d=>d<t||ratio(d)==1),T=A.filter(touched),out=[];
    const cmp=(id,days,test,val,min,show,up,down,la,lb)=>{
      const G=[[],[]];for(const d of days){const x=test(d),v=val(d);if(x!=null&&v!=null)G[x?0:1].push(v)}
      if(G[0].length<5||G[1].length<5)return;
      const a=avg(G[0]),b=avg(G[1]);if(Math.abs(a-b)<min)return;
      out.push({id,t:a>b?up:down,s:Math.abs(a-b)/min,a:[la,show(a),G[0].length,a],b:[lb,show(b),G[1].length,b]});
    };
    const pc=d=>ratio(d)*100,P=v=>Math.round(v)+' %',mood=d=>get(d).mood||null,H=v=>nb(Math.round(v*10)/10)+' / 5',late=d=>get(d).bed?get(d).bed>='12:00':null,long=d=>slept(d)==null?null:slept(d)>=420;
    cmp('nuit',T,long,pc,8,P,'Tu coches plus après une nuit de 7 h ou plus','Tu coches moins après une nuit de 7 h ou plus','7 h ou plus','Moins de 7 h');
    cmp('minuit',T,late,pc,8,P,'Tu coches plus quand tu te couches avant minuit','Tu coches moins quand tu te couches avant minuit','Avant minuit','Après minuit');
    cmp('humeur',A,long,mood,.4,H,"Ton humeur est meilleure après 7 h de sommeil ou plus","Ton humeur est moins bonne après 7 h de sommeil ou plus",'7 h ou plus','Moins de 7 h');
    cmp('sport',T,sported,mood,.4,H,'Ton humeur est meilleure les jours de sport','Ton humeur est moins bonne les jours de sport','Avec sport','Sans sport');
    cmp('dodo',T,sported,d=>slept(add(d,1)),20,dur,'Tu dors plus après une séance de sport','Tu dors moins après une séance de sport','Après le sport','Sans sport');
    cmp('eau',T,d=>get(d).eau?get(d).eau>=(env.C().water||8):null,mood,.4,H,"Ton humeur est meilleure quand tu bois assez","Ton humeur est moins bonne quand tu bois assez",'Objectif d’eau atteint','Pas atteint');
    cmp('weekend',T,d=>wd(d)>4,pc,8,P,'Tu coches plus le week-end','Tu coches moins le week-end','Week-end','Semaine');
    return {A:out.sort((a,b)=>b.s-a.s||(a.id<b.id?-1:1)).slice(0,4),n:T.length};
  })}

  /* ---------- Défi ---------- */
  function code(id,name){const w=monday(env.today()),W=week(w);return writeCode(id,String(name||'Ami'),w,[Math.min(99999,serie().n),Math.min(999,level().l),Math.min(99999,W.xp)],W.p)}
  /* Classement de la semaine : les codes d'une autre semaine passent à la fin */
  function board(){
    const C=env.C(),w=monday(env.today()),W=week(w),me={id:'',n:C.name||'Toi',w,s:serie().n,l:level().l,x:W.xp,p:W.p,me:1};
    return [me,...Object.keys(C).filter(k=>/^ami_\w+$/.test(k)&&C[k]).map(k=>({...C[k],id:k}))].sort((a,b)=>(b.w==w)-(a.w==w)||b.x-a.x||(b.me||0)-(a.me||0)||(a.id<b.id?-1:1));
  }
  return {get,dates,meals,sport,lifts,tasks,slept,touched,ratio,planned,sported,kg7,best,serie,records,recV,beaten,muscles,goals,medals,gains,xpDay,xp,level,shop,week,links,code,board};
}
return {BODY,iso,day,add,diff,wd,monday,mins,isDay,span,avg,plain,dur,dec,nb,eauAdd,eauTxt,MUSCLES,exo,parseEx,niveau,need,TITRES,ingredient,qty,readCode,badCode,minutes,make};
})();
if(typeof module!='undefined')module.exports=Calcul;
