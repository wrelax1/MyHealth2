"use strict";

// Le barème de chaque journée reste associé à sa version.
const POINTS_V1={abs:.5,breakfast:1,lunch:1,core:.5,weights:.5,bands:.5,bike:2,dinner:1,wine:2,chocolate:1};
const POINTS_V2={sleep:2,abs:.25,breakfast:1,lunch:1,chair:.5,core:.5,pushups:.25,weights:.5,bands:.5,bike:1.5,dinner:1,wine:.75,chocolate:.25};
const POINTS_V3={sleep:2,abs:.25,breakfast:1,lunch:1,chair:.5,calves:.25,core:.5,pushups:.25,weights:.5,bands:.5,bike:1.25,dinner:1,wine:.75,chocolate:.25};
const POINTS_V4={...POINTS_V3,belt:.25,core:.25};
const POINTS_V5=Object.fromEntries(Object.entries(POINTS_V4).map(([key,points])=>[key==="chocolate"?"sugar":key,points]));
const CURRENT_SCORE_VERSION=6;
const POINTS_V6={...POINTS_V5,breakfast:.75,lunch:.75,dinner:.75,sugar:1,weights:.25,bands:.25,bike:1,walkMin:.75};
const WALK_TARGET_MIN=20;
const CHECKS=["abs","belt","breakfast","supplements","medAM","lunch","chair","calves","core","pushups","weights","bands","bike","dinner","medPM"];
const STRENGTH_KEYS=["chair","calves","pushups","weights","bands"];
const SPORT_KEYS=["abs","belt","core","bike","walkMin",...STRENGTH_KEYS];
const DEFAULT_SLEEP_TARGET=420;
// Repères de départ adaptables, sans progression automatique forcée.
const EXERCISE_DEFAULTS={squats:5,pointes:5,coreSets:2,coreSeconds:10,pushups:5,weights:5};
const EXERCISE_LIMITS={squats:100,pointes:100,coreSets:10,coreSeconds:120,pushups:100,weights:100};
const ACTIVE_EXERCISES=["abs","chair","calves","core","pushups","weights","bands"];
const ACTIVITY_KEYS=["bikeMin","walkMin","otherMin","absMin","strengthMin","lightMin"];
function exerciseTargets(raw){
  if(raw===undefined)return {...EXERCISE_DEFAULTS};
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Objectifs de renforcement invalides");
  const values={};
  for(const [k,max] of Object.entries(EXERCISE_LIMITS)){
    const value=raw[k];
    if(!Number.isInteger(value)||value<1||value>max)throw Error("Objectif de renforcement invalide : "+k);
    values[k]=value;
  }
  return values;
}
function exerciseEstimate(d,key){
  if(!d.exerciseTargets||d.activityChecks?.[key]!==true||d.checks?.[key]!==true)return null;
  const t=d.exerciseTargets;
  // Approximation de temps actif, pas une mesure : 4 s/répétition.
  const seconds={abs:120,chair:t.squats*4,calves:t.pointes*4,core:t.coreSets*t.coreSeconds,pushups:t.pushups*4,weights:t.weights*2*4,bands:120};
  return seconds[key]??null;
}
function activityMinutes(d){
  const read=k=>Number.isFinite(d[k])?d[k]:null;
  const abs=exerciseEstimate(d,"abs"), strength=ACTIVE_EXERCISES.filter(k=>k!=="abs").map(k=>exerciseEstimate(d,k)).filter(Number.isFinite);
  const suggested={absMin:abs===null?null:Math.ceil(abs/60),strengthMin:strength.length?Math.ceil(strength.reduce((a,b)=>a+b,0)/60):null};
  const values=Object.fromEntries(ACTIVITY_KEYS.map(k=>[k,read(k)??suggested[k]??null]));
  const known=Object.values(values).filter(Number.isFinite);
  // Volume d’endurance saisi, sans déduire l’intensité du vélo.
  const cardio=[values.bikeMin,values.walkMin,values.otherMin].filter(Number.isFinite);
  const estimated=(!confirmedHabit(d,"walkMin")&&Number.isFinite(d.walkMin))||(d.bikeSuggested===true&&Number.isFinite(d.bikeMin))||["absMin","strengthMin"].some(k=>read(k)===null&&suggested[k]!==null);
  const unmeasured=ACTIVE_EXERCISES.some(k=>d.checks?.[k]===true&&d.activityChecks?.[k]!==true&&(k==="abs"?read("absMin"):read("strengthMin"))===null);
  return {values,suggested,total:known.length?known.reduce((a,b)=>a+b,0):null,endurance:cardio.length?cardio.reduce((a,b)=>a+b,0):null,estimated,unmeasured};
}
const defaults=()=>({start:localISO(),delay:0,holdStart:null,holdDays:0,bikeDays:[1,2,4,5,6],strengthDays:[1,4,6],chocGrams:20,sleepTarget:DEFAULT_SLEEP_TARGET,exerciseTargets:exerciseTargets()});
function localISO(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");}
function daysBetween(a,b){return Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/86400000);}
function addDays(date,n){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function weekday(date){return new Date(date+"T12:00:00Z").getUTCDay();}
function effectiveDelay(s,date){return s.delay+(s.holdStart?Math.min(s.holdDays,Math.max(0,daysBetween(s.holdStart,date))):0);}
function getPlan(date,s){const elapsed=daysBetween(s.start,date);const week=Math.max(1,Math.floor((elapsed-effectiveDelay(s,date))/7)+1);const level=Math.min(5,Math.floor((week-1)/2));return {week,minutes:[15,20,25,30,35,40][level],intensity:["Très faible","Faible","Faible","Faible à modérée","Modérée","Modérée"][level],bike:elapsed>=0&&s.bikeDays.includes(weekday(date)),strength:elapsed>=0&&s.strengthDays.includes(weekday(date))};}
const DEFAULT_BIKE_MIN=15;
const HABIT_DEFAULTS={stress:5,sugar:1,pressureFeeling:"normal",walkMin:WALK_TARGET_MIN};
function setBikeChecked(d,checked){
  d.checks.bike=checked;
  d.bikeMin=checked?DEFAULT_BIKE_MIN:0;
  d.bikeSuggested=checked;
}
function normalizeOpenBike(d){
  if(d.closed)return false;
  if(!d.checks.bike&&(d.bikeMin!==0||d.bikeSuggested===true)){setBikeChecked(d,false);return true;}
  if(d.checks.bike&&(!Number.isFinite(d.bikeMin)||d.bikeMin<=0)){
    const next={...d,checks:{...d.checks}};
    setBikeChecked(next,true);
    if(activityMinutes(next).total<=1440){Object.assign(d,next);return true;}
  }
  return false;
}
function stressChoiceValue(value){
  return Number.isFinite(value)?value<=3?2:value<=6?5:8:null;
}
function confirmedHabit(d,key){return d.closed||!d.defaultHabits?.[key];}
function freshDay(date,s){
  const oldStress=s.profile?.records?.[date]?.stress;
  const defaultHabits={stress:!Number.isFinite(oldStress),sugar:true,pressureFeeling:true,walkMin:true};
  return {date,scoreVersion:CURRENT_SCORE_VERSION,sleepMinutes:null,sleepTarget:s.sleepTarget??DEFAULT_SLEEP_TARGET,checks:{},weight:null,waist:null,bloating:null,pain:null,wine:null,alcoholAll:true,chocolate:null,...HABIT_DEFAULTS,stress:Number.isFinite(oldStress)?oldStress:HABIT_DEFAULTS.stress,defaultHabits,bikeMin:0,bikeSuggested:false,menus:initialMenus(date),plan:getPlan(date,s),chocGrams:null,exerciseTargets:exerciseTargets(s.exerciseTargets),activityChecks:{},closed:false};
}
function scoreVersion(day){return [2,3,4,5,6].includes(day.scoreVersion)?day.scoreVersion:1;}
function validSleepMinutes(v){return Number.isInteger(v)&&v>=0&&v<=1440;}
function formatDuration(minutes){if(!validSleepMinutes(minutes))return "—";return Math.floor(minutes/60)+" h "+String(minutes%60).padStart(2,"0");}
function applicable(day,key){if(day.adapted&&SPORT_KEYS.includes(key))return false;if(key==="bike")return day.plan.bike;if(STRENGTH_KEYS.includes(key))return day.plan.strength;return true;}
// Les minutes présélectionnées de marche ne sont validées qu'à la saisie ou à la clôture.
function durationFraction(day,key){
  const minutes=key==="bike"?day.bikeMin:day.walkMin;
  const target=key==="bike"?day.plan.minutes:WALK_TARGET_MIN;
  const confirmed=key==="bike"?day.checks.bike===true:confirmedHabit(day,"walkMin");
  return confirmed&&Number.isFinite(minutes)&&Number.isFinite(target)&&target>0?Math.max(0,Math.min(1,minutes/target)):0;
}
function scoreDetails(day){
  const version=scoreVersion(day),points=version===6?POINTS_V6:version===5?POINTS_V5:version===4?POINTS_V4:version===3?POINTS_V3:version===2?POINTS_V2:POINTS_V1;
  const groups={sleep:{earned:0,total:0},food:{earned:0,total:0},sport:{earned:0,total:0}};
  let total=0,earned=0;
  for(const [key,max] of Object.entries(points)){
    if(!applicable(day,key))continue;
    const group=groups[key==="sleep"?"sleep":SPORT_KEYS.includes(key)?"sport":"food"];
    total+=max;group.total+=max;
    let value=0;
    if(key==="sleep"){
      if(validSleepMinutes(day.sleepMinutes))value=max*Math.min(1,day.sleepMinutes/(day.sleepTarget??DEFAULT_SLEEP_TARGET));
    }else if(key==="wine"){
      if(day.wine===0)value=max;
      else if(day.wine>0&&day.wine<2)value=max*(1-day.wine/2);
    }else if(key==="sugar"){
      if(version>=6){
        if(confirmedHabit(day,"sugar"))value=day.sugar===0?max:day.sugar===1?max/2:0;
      }else{
        // Barèmes précédents conservés.
        if(day.sugar===0||day.sugar===1)value=max;
      }
    }else if(version>=6&&(key==="bike"||key==="walkMin")){
      value=max*durationFraction(day,key);
    }else if(key==="chocolate"){
      if(day.chocolate===0)value=max;
      else if(day.chocolate===1)value=version>=2?max:max/2;
    }else if(day.checks[key])value=max;
    earned+=value;group.earned+=value;
  }
  const countsKnown=day.wine!==null&&day.wine!==undefined&&(version>=5?[0,1,2].includes(day.sugar):day.chocolate!==null&&day.chocolate!==undefined);
  const sleepKnown=version===1||validSleepMinutes(day.sleepMinutes);
  return {score:Math.round(earned/total*100)/10,total,earned,groups,countsKnown,sleepKnown,ready:countsKnown&&sleepKnown};
}
function scoreForHistory(day){const s=scoreDetails(day);return day.closed&&s.ready?s.score:null;}
function validDate(d){return typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T00:00:00Z"))&&new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;}
