/* Fusion des données entre appareils, champ par champ.
   Chaque document (une journée, ou les réglages) garde dans « m » l'heure de modification de chaque champ :
   cocher une tâche sur le téléphone et noter son poids sur le PC ne s'écrasent donc pas. */
const Fusion=(()=>{
  'use strict';
  const SKIP=new Set(['t','m','fresh','__proto__','constructor','prototype']);
  const LISTS=['tasks','meals','sport'];
  const canon=v=>Array.isArray(v)?'['+v.map(canon).join()+']':v&&typeof v=='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join()+'}':v===undefined?'':JSON.stringify(v);
  const clone=v=>v===undefined?v:JSON.parse(JSON.stringify(v));
  /* Document -> champs indépendants ; « #tasks » retient qu'une liste existe même vide */
  function flat(o){
    const F=Object.create(null);
    for(const [k,v] of Object.entries(o||{})){
      if(SKIP.has(k)||v===undefined)continue;
      if(k=='done'&&v&&typeof v=='object'){for(const i in v)if(!SKIP.has(i))F['done.'+i]=v[i]?1:0}
      else if(LISTS.includes(k)&&Array.isArray(v)){F['#'+k]=1;v.forEach((x,i)=>{F[k+'.'+(k=='tasks'?x.id:i)]=x})}
      else F[k]=v;
    }
    return F;
  }
  function unflat(F){
    const o={};
    for(const k of LISTS)if(F['#'+k])o[k]=[];
    for(const p of Object.keys(F).sort()){
      const v=clone(F[p]),i=p.indexOf('.');
      if(p[0]=='#'||v===undefined)continue;
      if(i<0){o[p]=v;continue}
      const k=p.slice(0,i),r=p.slice(i+1);
      if(k=='done')(o.done=o.done||{})[r]=v;
      else if(k=='tasks'){if(o.tasks)o.tasks.push(v)}
      else if(Array.isArray(o[k])&&/^\d$/.test(r))o[k][+r]=v;
    }
    if(o.meals)for(let i=0;i<3;i++)o.meals[i]=o.meals[i]||{name:'',kcal:0};
    if(Array.isArray(o.sport))for(let i=0;i<7;i++)o.sport[i]=o.sport[i]??null;
    return o;
  }
  const time=(o,p,F)=>o.m?.[p]??(p in F?(o.m?0:o.t||0):-1);
  /* Enregistre une modification : seuls les champs changés sont datés.
     « soft » : valeur recopiée du modèle, qui ne doit jamais l'emporter sur un vrai choix. */
  function stamp(prev,next,now,soft){
    prev=prev||{};const A=flat(prev),B=flat(next),m={};
    for(const p of new Set([...Object.keys(A),...Object.keys(prev.m||{})])){const t=time(prev,p,A);if(t>0)m[p]=t}
    for(const p of new Set([...Object.keys(A),...Object.keys(B)]))
      if(canon(A[p])!=canon(B[p]))m[p]=soft?(m[p]||0)+1:Math.max(now,(m[p]||0)+1);
    return {...unflat(B),t:Math.max(now,prev.t||0),m};
  }
  function merge(a,b){
    a=a||{t:0,m:{}};b=b||{t:0,m:{}};
    const A=flat(a),B=flat(b),F=Object.create(null),m={};
    for(const p of new Set([...Object.keys(A),...Object.keys(B),...Object.keys(a.m||{}),...Object.keys(b.m||{})])){
      if(SKIP.has(p))continue;
      const x=time(a,p,A),y=time(b,p,B),ca=canon(A[p]),cb=canon(B[p]);
      /* à égalité, le même choix des deux côtés ; pour le début de la semaine 1, la date la plus ancienne */
      const first=x!=y?x>y:p=='start'&&ca&&cb?ca<=cb:ca>=cb;
      const v=first?A[p]:B[p];if(v!==undefined)F[p]=v;
      const t=Math.max(x,y);if(t>0)m[p]=t;
    }
    return {...unflat(F),t:Math.max(a.t||0,b.t||0),m};
  }
  const same=(a,b)=>!!a&&!!b&&canon({...flat(a)})==canon({...flat(b)})&&canon(a.m||{})==canon(b.m||{});
  /* Ce qu'il faut remettre pour annuler, sans toucher à ce qui est arrivé entre-temps */
  function delta(now,before){
    const A=flat(now),B=flat(before),P={};
    for(const p of new Set([...Object.keys(A),...Object.keys(B)]))if(canon(A[p])!=canon(B[p])&&!(now.m?.[p]<1000))P[p]=B[p];
    return P;
  }
  function apply(o,P){const F=flat(o);for(const p in P)if(P[p]===undefined)delete F[p];else F[p]=P[p];return unflat(F)}
  return {flat,unflat,stamp,merge,same,delta,apply};
})();
if(typeof module!='undefined')module.exports=Fusion;
