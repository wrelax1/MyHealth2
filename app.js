"use strict";
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const content=$("#content"), errorBox=$("#error"), status=$("#saveStatus");
const state={days:new Map(),settings:null,date:localISO(),view:"today",period:"day",range:"all"};
let queue=Promise.resolve(), pending=0, failed=false, chartObserver;
const esc=v=>String(v??"").replace(/[&<>"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[s]));
const fmt=n=>n===null||n===undefined?"—":Number(n).toLocaleString("fr-CH",{minimumFractionDigits:1,maximumFractionDigits:1});
const fullDate=d=>new Date(d+"T12:00:00").toLocaleDateString("fr-CH",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
const sorted=()=>[...state.days.values()].sort((a,b)=>a.date.localeCompare(b.date));
const activeDay=()=>state.days.get(state.date)||freshDay(state.date,state.settings);
function notice(msg){errorBox.textContent=msg;errorBox.classList.toggle("hidden",!msg);}
function saveStatus(txt,cls){status.textContent=txt;status.className="status "+(cls||"");}
function enqueue(fn){pending++;saveStatus("Enregistrement…");const task=queue.then(fn);queue=task.then(()=>{pending--;if(!pending&&!failed)saveStatus("✓ Enregistré","ok");},err=>{pending--;failed=true;saveStatus("Erreur de sauvegarde","bad");notice("Données non sauvegardées : "+err.message+". Ne ferme pas cette page. Réessaie ou exporte une copie JSON.");});return task;}
function persist(d){state.days.set(d.date,d);const copy=structuredClone(d);enqueue(()=>DB.putDay(copy)).catch(()=>{});}
function update(change){const d=activeDay();change(d);d.closed=false;persist(d);refreshScore();}
function upgradeTodayIfOpen(){
  const d=state.days.get(localISO());
  if(!d||d.closed)return;
  // Ne pas changer le barème des journées existantes sans décision explicite.
  if(normalizeOpenBike(d))persist(d);
}
function persistSettings(){const copy=structuredClone(state.settings);enqueue(()=>DB.putSettings(copy)).catch(()=>{});}
function setHeading(title,subtitle){$("#heading").textContent=title;$("#subHeading").textContent=subtitle;}
function nav(view){if(chartObserver){chartObserver.disconnect();chartObserver=null;}state.view=view;$$(".nav").forEach(b=>{b.classList.toggle("active",b.dataset.view===view);b.setAttribute("aria-current",b.dataset.view===view?"page":"false");});if(view==="today")renderDay();else if(view==="progress")renderProgress();else if(view==="history")renderHistory();else if(view==="cardio")renderCardio();else renderSettings();}
const fmtPoints=n=>n.toLocaleString("fr-CH",{maximumFractionDigits:3});
function scoreBreakdown(d,s){
  const labels={sleep:"Sommeil",food:"Alimentation",sport:"Sport"};
  return Object.entries(s.groups).map(([key,g])=>{
    if(key==="sport"){
      const max=4, off=Math.max(0,max-g.total);
      const earnedPct=Math.max(0,Math.min(100,g.earned/max*100));
      const restPct=off/max*100;
      const note=off>0?'<p class="score-scale sport-note">'+(g.total>0?'Objectif du jour : '+Math.round(100*g.earned/g.total)+' % · ':'Repos adapté · ')+fmtPoints(off)+' pts hors programme (repos).</p>':"";
      return '<div class="score-group"><span>Sport</span><div class="meter group-meter sport-meter" aria-hidden="true"><span style="width:'+earnedPct+'%"></span><i class="rest-meter" style="width:'+restPct+'%"></i></div><span class="group-points">'+fmtPoints(g.earned)+' / 4</span></div>'+note;
    }
    const text=g.total===0?(key==="sport"?"Repos":"Hors barème"):key==="sleep"&&!s.sleepKnown?"— / "+fmtPoints(g.total):fmtPoints(g.earned)+" / "+fmtPoints(g.total);
    const percent=g.total?Math.max(0,Math.min(100,g.earned/g.total*100)):0;
    return '<div class="score-group"><span>'+labels[key]+'</span><div class="meter group-meter" aria-hidden="true"><span style="width:'+percent+'%"></span></div><span class="group-points">'+text+'</span></div>';
  }).join("")+(s.total!==10?'<p class="score-scale">Total : '+fmtPoints(s.earned)+' / '+fmtPoints(s.total)+' pts · ramené sur 10</p>':"");
}
function sectionProgress(d,key){
  const tasks={morning:["abs","belt","breakfast","supplements","medAM"],midday:["lunch","chair","calves","core","pushups","weights","bands","bike"],evening:["dinner","medPM"]}[key];
  if(!tasks)return null;
  if(d.closed)return {label:"Clôturé",style:"complete"};
  if(key==="midday"&&scoreVersion(d)>=6)tasks.push("walkMin");
  const planned=tasks.filter(k=>applicable(d,k));
  const met=k=>scoreVersion(d)>=6&&(k==="bike"||k==="walkMin")?durationFraction(d,k)>=1:d.checks[k]===true;
  let completed=planned.filter(met).length;
  let total=planned.length;
  let started=completed>0||planned.some(k=>scoreVersion(d)>=6&&(k==="bike"||k==="walkMin")&&durationFraction(d,k)>0);
  if(key==="morning"){
    total+=2;
    completed+=Number(validSleepMinutes(d.sleepMinutes))+Number(Number.isFinite(d.weight));
    started=completed>0;
  }
  if(key==="evening"){
    // Le zéro par défaut ne prouve pas qu'une consommation a été confirmée.
    total+=2;
    const sugarKnown=[0,1,2].includes(d.sugar)&&confirmedHabit(d,"sugar");
    completed+=Number(Number.isFinite(d.wine))+Number(sugarKnown);
    started=started||Number.isFinite(d.wine)||sugarKnown||d.pressureFeeling!=null&&confirmedHabit(d,"pressureFeeling");
  }
  if(completed===total)return {label:"Terminé",style:"complete"};
  return started?{label:"En cours",style:"started"}:{label:"À faire",style:"todo"};
}
function sectionBadge(d,key){
  const p=sectionProgress(d,key);
  return p?'<span id="status-'+key+'" class="section-status '+p.style+'">'+p.label+'</span>':"";
}
function check(d,key,label,rest=false){
  const checked=d.checks[key]===true, unplanned=SPORT_KEYS.includes(key)&&!applicable(d,key);
  return '<label class="check compact-check '+(checked?"done":"")+(unplanned?' unplanned':'')+'"'+(unplanned?' title="Non prévu : saisissable, sans points"':'')+'><input type="checkbox" data-check="'+key+'" '+(checked?"checked":"")+'><span>'+esc(label)+'</span>'+(rest?'<span class="rest">Repos</span>':"")+'</label>';
}
function strengthGoal(d,key){
  const t=d.exerciseTargets??exerciseTargets(state.settings.exerciseTargets);
  const label={chair:"Squats",calves:"Pointes",core:"Gainage",pushups:"Pompes",weights:"Haltères · 3 kg",bands:"Élastiques"}[key];
  const goal={chair:t.squats+" répétitions",calves:t.pointes+" répétitions",core:t.coreSets+" × "+t.coreSeconds+" s",pushups:t.pushups+" répétitions",weights:t.weights+" mouvements / bras",bands:""}[key];
  const target=key==="bands"||(!d.exerciseTargets&&d.date!==localISO())?"":goal;
  return '<div class="strength-goal">'+check(d,key,label)+'<small class="goal-caption">'+esc(target)+'</small></div>';
}
function activityInput(d,k,title){
  const a=activityMinutes(d),v=d[k]??(k==="bikeMin"&&!d.checks.bike?0:""),suggestion=a.suggested[k];
  const hint=suggestion==null?"—":"≈"+suggestion;
  return '<label>'+title+'<input type="number" inputmode="numeric" min="0" max="1440" step="1" id="'+k+'" placeholder="'+hint+'" value="'+esc(v)+'"'+(k==="bikeMin"&&!d.checks.bike?' disabled':'')+'></label>';
}
function meal(d,key,label){
  return '<div class="meal compact-meal"><div class="meal-head">'+check(d,key,label)+
    '<button type="button" class="menu-refresh" data-menu="'+key+'" aria-label="Changer le menu : '+esc(label)+'" title="Changer le menu">↻</button></div>'+
    '<p>'+esc(d.menus[key])+'</p></div>';
}
const alcoholHint="Toutes boissons · 1 verre standard ≈ 10 g d’alcool pur. Confirme aussi les jours à zéro.";
function counter(d,key,label,desc){
  return '<div class="task compact-counter"><div class="counter-line"><label class="field-label" for="'+key+'">'+esc(label)+'</label><div class="count">'+
    '<button type="button" class="btn secondary" data-count="'+key+'" data-delta="-1" aria-label="Diminuer '+esc(label)+'">−</button>'+
    '<input id="'+key+'" data-number="'+key+'" type="number" min="0" max="99" step="'+(key==="wine"?"0.5":"1")+'" inputmode="'+(key==="wine"?"decimal":"numeric")+'" value="'+esc(d[key]??"")+'" placeholder="—">'+
    '<button type="button" class="btn secondary" data-count="'+key+'" data-delta="1" aria-label="Augmenter '+esc(label)+'">+</button>'+
    '<button type="button" class="btn subtle compact" data-zero="'+key+'" aria-label="Remettre à zéro : '+esc(label)+'">0</button></div></div>'+
    '<p class="small-line">'+esc(desc)+'</p></div>';
}
function numberField(d,key,label,min,max,step){return '<div class="field"><label class="field-label" for="'+key+'">'+esc(label)+'</label><input id="'+key+'" data-number="'+key+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" inputmode="decimal" value="'+esc(d[key]??"")+'" placeholder="—"></div>';}
function closeMessage(d){
  if(d.closed)return "Journée clôturée. Toute modification rend la note provisoire.";
  const result=scoreDetails(d);
  if(!result.sleepKnown)return "Renseigne la durée du sommeil pour pouvoir clôturer.";
  if(!result.countsKnown){
    if(!Number.isFinite(d.wine))return "Renseigne l’alcool, même à zéro.";
    if(scoreVersion(d)>=5)return "Choisis ton estimation de sucre du jour.";
    return "Ancienne donnée manquante : applique le nouveau barème pour clôturer.";
  }
  return Object.values(d.defaultHabits||{}).some(Boolean)?"Confirme tes saisies et les choix présélectionnés en clôturant.":"Confirme tes saisies en fin de journée.";
}
const DAILY_CHOICES={
  stress:[["2","Faible"],["5","Modéré"],["8","Élevé"]],
  sugar:[["0","Faible"],["1","Modérée"],["2","Élevée"]],
  pressureFeeling:[["high","Haute"],["normal","Normale"],["low","Basse"]]
};
function dailyChoice(d,key,title,description){
  const selected=key==="stress"?stressChoiceValue(d.stress===undefined?state.settings.profile?.records?.[d.date]?.stress:d.stress):d[key];
  return '<fieldset class="habit-choice"><legend>'+title+'</legend><div class="habit-options">'+DAILY_CHOICES[key].map(([value,label])=>'<label class="check"><input type="checkbox" data-habit-choice="'+key+'" value="'+value+'" '+(String(selected)===value?"checked":"")+'><span>'+label+'</span></label>').join("")+'</div>'+(description?'<p class="small-line">'+description+'</p>':"")+'</fieldset>';
}
function choiceLabel(key,value){return DAILY_CHOICES[key].find(([v])=>v===String(value))?.[1]??"";}
function renderDay(){
  if(state.date===localISO())upgradeTodayIfOpen();
  const d=activeDay(),today=localISO(),score=scoreDetails(d),version=scoreVersion(d);
  setHeading(state.date===today?"Ma journée":"Journée passée",fullDate(d.date));
  const strengthRest=d.adapted||!d.plan.strength;
  const bikeRest=d.adapted||!d.plan.bike;
  const sleepKnown=validSleepMinutes(d.sleepMinutes);
  const hours=sleepKnown?Math.floor(d.sleepMinutes/60):"";
  const minutes=sleepKnown?String(d.sleepMinutes%60).padStart(2,"0"):"";
  const section=(key,icon,title,html)=>'<section class="card section '+key+'"><div class="section-head"><span class="section-token" aria-hidden="true">'+icon+'</span><h2>'+title+'</h2>'+sectionBadge(d,key)+'</div>'+html+'</section>';
  content.innerHTML=`
    <div class="daily-overview">
      <div class="card day-summary">
        <div class="summary-pair">
          <div class="summary-block"><div class="summary-label">Note de la journée</div><div class="score"><span id="dailyScore">${fmt(score.score)}</span><span> /10</span></div><small id="scoreState">${d.closed?"Journée clôturée":"Note provisoire"}</small></div>
          <div class="summary-block summary-weight"><div class="summary-label">Poids au lever</div><div class="stat-value"><span id="weightSummary">${fmt(d.weight)}</span> <small>kg</small></div></div>
        </div>
        <div id="scoreBreakdown" class="score-breakdown">${scoreBreakdown(d,score)}</div>
        <div class="date-row"><button class="btn secondary" data-date-step="-1" aria-label="Jour précédent">‹</button><input type="date" id="dayDate" value="${d.date}" max="${today}" aria-label="Date de la journée"><button class="btn secondary" data-date-step="1" aria-label="Jour suivant" ${d.date>=today?"disabled":""}>›</button></div>
      </div>
      ${version<CURRENT_SCORE_VERSION?'<div class="notice legacy-note">Ancien barème conservé (V'+version+').'+(!d.closed?' <button type="button" class="btn secondary compact" id="upgradeScore">Appliquer le nouveau barème à ce jour</button>':"")+'</div>':""}
    </div>
    <div class="day-columns compact-day">
      ${section("morning","☀","Matin",`
        <div class="task inline-field sleep-line">
          <span class="field-label">Sommeil</span>
          <div class="sleep-inputs">
            <input id="sleepHours" data-sleep="hours" type="number" inputmode="numeric" min="0" max="24" step="1" value="${hours}" placeholder="—" aria-label="Heures de sommeil"><span>h</span>
            <input id="sleepMins" data-sleep="minutes" type="number" inputmode="numeric" min="0" max="59" step="1" value="${minutes}" placeholder="—" aria-label="Minutes de sommeil"><span>min</span>
          </div>
        </div>
        <div class="task tight-checks">${check(d,"abs","Abdominaux dans le lit",d.adapted)}${check(d,"belt","Ceinture abdominale · 20 min",d.adapted)}</div>
        <div class="task inline-field"><label class="field-label" for="weight">Poids au lever</label><div class="entry"><input type="number" id="weight" data-number="weight" min="20" max="350" step="0.1" inputmode="decimal" placeholder="—" value="${esc(d.weight??"")}"><span>kg</span></div></div>
        ${meal(d,"breakfast","Petit-déjeuner respecté")}
        <div class="task tight-checks">${check(d,"supplements","Créatine / protéines")}${check(d,"medAM","Médicaments du matin")}</div>
        <details class="exercise-details"><summary>Informations du matin</summary><p>Abdominaux : respiration douce et activation du transverse, selon tolérance. Ceinture abdominale : stimulation électrique, durée de ta routine 20 min. Respecte les consignes de ton appareil et adapte ou reporte la séance si nécessaire. Compléments selon tes besoins et les conseils de ton professionnel de santé. Médicaments selon ton ordonnance.</p></details>
      `)}
      ${section("midday","◷","Midi et après-midi",`
        ${meal(d,"lunch","Déjeuner respecté")}
        <div class="task strength-block"><div class="strength-head"><h3>Renforcement</h3>${strengthRest?'<span class="rest">'+(d.adapted?'Repos adapté':'Repos (hors gainage)')+'</span>':""}</div>
          <div class="exercise-grid">
            ${strengthGoal(d,"chair")}
            ${strengthGoal(d,"calves")}
            ${strengthGoal(d,"core")}
            ${strengthGoal(d,"pushups")}
            ${strengthGoal(d,"weights")}
            ${strengthGoal(d,"bands")}
          </div>
        </div>
        <div class="task bike-line">
          ${check(d,"bike","Vélo d’appartement")}
          <span class="bike-target ${bikeRest?"bike-rest":""}">${bikeRest?"Repos":d.plan.minutes+" min"}</span>
          <p class="small-line bike-caption">Semaine ${d.plan.week} · ${bikeRest?"récupération":esc(d.plan.intensity)} · Cardiostrong BX70i</p>
        </div>
        <div class="habits">
          <div class="habit-title">Mon activité <output id="activityTotal"></output></div>
          <small id="enduranceTotal" class="moderate-total"></small>
          <div class="minutes3">${[["bikeMin","Vélo"],["walkMin","Marche active"],["otherMin","Autre cardio"]].map(([k,title])=>activityInput(d,k,title)).join("")}</div>
          <div class="minutes3">${[["absMin","Abdos"],["strengthMin","Renforcement"],["lightMin","Mobilité / autre"]].map(([k,title])=>activityInput(d,k,title)).join("")}</div>
          <div class="habit-title"><small>Durées (min)</small><button type="button" id="restMinutes" class="btn secondary compact">Aucune · 0 min</button></div>
          <small id="activityHint"></small>
          ${version>=6?'<p class="small-line" id="enduranceScoreHint"></p>':""}
          <details class="exercise-details"><summary>Comment le total est calculé</summary><p>Les coches nouvelles proposent un temps actif estimé (≈) : 4 s par répétition, durée du gainage, 2 min pour les abdos ou les élastiques. Saisis les minutes réelles pour remplacer l’estimation. Renforcement inclut squats, pointes, gainage, pompes, haltères et élastiques. Mobilité / autre ne répète pas ces exercices. La ceinture électrique passive n’est pas une activité physique. L’axe cardiovasculaire suit le temps d’endurance (vélo, marche active et autre cardio), sans mesurer l’intensité de l’effort.</p></details>
        </div>
        <button class="btn secondary compact" data-adapt="true">${d.adapted?"Rétablir le programme du jour":"Adapter le jour : repos si nécessaire"}</button>
        ${d.adapted?'<p class="notice">Activités sportives du jour hors notation. Priorité à la récupération.</p>':""}
        <details class="exercise-details"><summary>Informations sur les exercices</summary><p>Squats peu profonds et montées sur pointes avec appui stable. Pompes adaptées au mur, gainage doux contre un mur en respirant normalement. Les haltères de 3 kg ne sont utilisés que si le mouvement est validé et confortable ; allège si nécessaire. Les objectifs sont des repères, pas des obligations. Adapte l’effort avec ton physiothérapeute et arrête en cas de douleur inhabituelle. Les jours de repos restent sans pénalité.</p></details>
      `)}
      ${section("evening","☾","Soir",`
        ${meal(d,"dinner","Dîner respecté")}
        ${counter(d,"wine","Alcool (verres)",d.alcoholAll?alcoholHint:"Ancien relevé de vin seul. Modifie ce compteur pour confirmer le total toutes boissons.")}
        ${dailyChoice(d,"stress","Stress ressenti","")}
        ${dailyChoice(d,"sugar",version>=6?"Sucre ajouté et produits sucrés":"Sucre · toutes formes",version>=6?"Estime les sucres ajoutés et les produits sucrés (miel, sirops, boissons sucrées, chocolat, desserts). Les fruits entiers et le lait nature ne sont pas à pénaliser. Ce suivi ne mesure pas la glycémie.":"Estimation personnelle du jour : sucre ajouté, miel, sirops, boissons, chocolat, desserts et autres aliments. Ce suivi ne mesure pas la glycémie.")}
        <div class="task">${check(d,"medPM","Médicaments du soir")}</div>
        ${dailyChoice(d,"pressureFeeling","Tension ressentie","Facultatif · impression personnelle, pas une mesure de tension artérielle.")}
      `)}
      ${section("optional","＋","Indicateurs facultatifs",`
        <p class="small-line">Sans incidence sur la note.</p>
        <div class="form-grid">${numberField(d,"waist","Tour de taille (cm)",30,300,.1)}${numberField(d,"bloating","Ballonnements /10",0,10,1)}${numberField(d,"pain","Douleur /10",0,10,1)}</div>
        <p class="notice">Ce journal accompagne tes habitudes ; il ne remplace pas un avis médical.</p>
      `)}
    </div>
    <div class="card section daily-close">
      <h2>Bilan du jour</h2>
      <p class="muted" id="closeInfo">${closeMessage(d)}</p>
      <button type="button" id="closeDay" class="btn full" ${d.closed||!score.ready?"disabled":""}>${d.closed?"✓ Journée clôturée":"Clôturer la journée"}</button>
      <p class="small-line">Une alternative équilibrée aux menus compte aussi. Les exercices grisés restent saisissables, sans points. La clôture confirme les données, même si tout n’a pas été effectué.</p>
    </div>`;
  bindDay();
  prepareMobileSections();
}

function prepareMobileSections() {
  const sections = [
    "morning",
    "midday",
    "evening",
    "optional"
  ];

  if (!state.mobileSections) {
    state.mobileSections = {
      morning: true,
      midday: false,
      evening: false,
      optional: false
    };
  }

  sections.forEach(key => {
    const section = document.querySelector("." + key);

    if (!section) return;

    const header = section.querySelector(".section-head");
    const button = document.createElement("button");

    button.type = "button";
    button.className = "mobile-toggle";

    function refresh() {
      const open = state.mobileSections[key];

      section.classList.toggle("mobile-collapsed", !open);

      button.textContent = open ? "▴" : "▾";

      button.setAttribute(
        "aria-expanded",
        String(open)
      );

      button.setAttribute(
        "aria-label",
        open ? "Replier la section" : "Déplier la section"
      );
    }

    button.addEventListener("click", () => {
      state.mobileSections[key] = !state.mobileSections[key];
      refresh();
    });

    header.appendChild(button);

    refresh();
  });
}
function refreshScore(){
  if(state.view!=="today")return;
  const d=activeDay(),s=scoreDetails(d);
  $("#dailyScore").textContent=fmt(s.score);
  $("#scoreBreakdown").innerHTML=scoreBreakdown(d,s);
  for(const key of ["morning","midday","evening"]){
    const badge=$("#status-"+key),p=sectionProgress(d,key);
    if(badge){badge.className="section-status "+p.style;badge.textContent=p.label;}
  }
  if(d.alcoholAll)$("#wine").closest(".compact-counter").querySelector(".small-line").textContent=alcoholHint;
  $("#scoreState").textContent=d.closed?"Journée clôturée":"Note provisoire";
  $("#weightSummary").textContent=fmt(d.weight);
  $("#closeDay").disabled=d.closed||!s.ready;
  $("#closeDay").textContent=d.closed?"✓ Journée clôturée":"Clôturer la journée";
  $("#closeInfo").textContent=closeMessage(d);
}
function dateChange(d){if(!validDate(d)||d>localISO())return;state.date=d;renderDay();}
function bindDay(){
  $("#dayDate").onchange=e=>dateChange(e.target.value);
  $$("[data-date-step]").forEach(b=>b.onclick=()=>dateChange(addDays(state.date,Number(b.dataset.dateStep))));
  const activityKeys=ACTIVITY_KEYS;
  function refreshHabits(){
    const d=activeDay(),a=activityMinutes(d);
    $("#activityTotal").textContent=a.total===null?"—":(a.estimated?"≈ ":"")+a.total+" min";
    $("#enduranceTotal").textContent=a.endurance===null?"Endurance : non renseignée":"Dont endurance : "+(d.bikeSuggested||!confirmedHabit(d,"walkMin")?"≈ ":"")+a.endurance+" min";
    for(const k of ["absMin","strengthMin"])$("#"+k).placeholder=a.suggested[k]===null?"—":"≈"+a.suggested[k];
    $("#activityHint").textContent=(a.estimated?"≈ Temps estimé ; remplace les suggestions par tes durées réelles.":a.total===null?"Saisis tes durées ou coche les exercices effectués.":"Total des durées saisies, sans doublon.")+(a.unmeasured?" Des exercices anciens sans durée restent à compléter.":"");
    $("#bikeMin").disabled=!d.checks.bike;
    if(scoreVersion(d)>=6){
      const hint=$("#enduranceScoreHint");
      if(hint)hint.textContent=d.adapted?"Repos adapté : marche et vélo hors barème.":"Points · Marche "+fmtPoints(POINTS_V6.walkMin*durationFraction(d,"walkMin"))+" / 0,75 (objectif "+WALK_TARGET_MIN+" min) · Vélo "+(applicable(d,"bike")?fmtPoints(POINTS_V6.bike*durationFraction(d,"bike"))+" / 1 (objectif "+d.plan.minutes+" min)":"repos");
    }
  }
  refreshHabits();
  $$("[data-habit-choice]").forEach(input=>input.onchange=()=>{
    const key=input.dataset.habitChoice;
    const next=input.checked?(key==="sugar"||key==="stress"?Number(input.value):input.value):null;
    const day=activeDay();
    const change=d=>{d[key]=next;if(d.defaultHabits)delete d.defaultHabits[key];};
    if(key==="stress"||(key==="sugar"&&scoreVersion(day)>=5)){
      update(change);
    }else{
      // La tension ressentie (et le sucre des anciens barèmes) ne modifie pas la note.
      change(day);persist(day);refreshScore();
    }
    $$('[data-habit-choice="'+key+'"]').forEach(el=>el.checked=String(next)===el.value);
  });
  for(const key of activityKeys){
    const field=$("#"+key);
    field.onchange=()=>{
      const n=field.value===""?null:field.valueAsNumber, d=activeDay();
      if(key==="bikeMin"&&(!d.checks.bike||n===null)){field.value=d.bikeMin??0;return;}
      if(!field.validity.valid||activityMinutes({...d,[key]:n}).total>1440){
        alert("Vérifie les minutes : nombres entiers, 1 440 min au total maximum.");field.value=d[key]??"";return;
      }
      if(key==="bikeMin"&&n===0){update(day=>setBikeChecked(day,false));renderDay();return;}
      update(day=>{day[key]=n;if(key==="bikeMin")day.bikeSuggested=false;if(key==="walkMin"&&day.defaultHabits)delete day.defaultHabits.walkMin;});refreshHabits();
    };
  }
  $("#restMinutes").onclick=()=>{
    const d=activeDay();
    if((activityMinutes(d).total>0||[...ACTIVE_EXERCISES,"bike"].some(k=>d.checks?.[k]))&&!confirm("Confirmer aucune activité ? Les durées et les coches d’exercices actifs du jour seront remises à zéro."))return;
    update(d=>{for(const k of activityKeys)d[k]=0;d.bikeSuggested=false;if(d.defaultHabits)delete d.defaultHabits.walkMin;for(const k of [...ACTIVE_EXERCISES,"bike"])d.checks[k]=false;if(d.exerciseTargets)d.activityChecks={};else delete d.activityChecks;});renderDay();
  };
  $$("[data-check]").forEach(input=>input.onchange=()=>{
    const key=input.dataset.check, d=activeDay(),next=structuredClone(d);
    next.checks[key]=input.checked;
    if(ACTIVE_EXERCISES.includes(key)){
      next.exerciseTargets??=exerciseTargets(state.settings.exerciseTargets);
      next.activityChecks??={};
      next.activityChecks[key]=input.checked;
      // Après une remise à zéro, une nouvelle séance cochée réactive la suggestion.
      const field=key==="abs"?"absMin":"strengthMin";
      if(input.checked&&next[field]===0)next[field]=null;
    }
    if(key==="bike")setBikeChecked(next,input.checked);
    if(activityMinutes(next).total>1440){alert("Le total des durées ne peut pas dépasser 1 440 min.");input.checked=!!d.checks[key];return;}
    update(day=>Object.assign(day,next));
    for(const k of ["bikeMin","absMin","strengthMin"])$("#"+k).value=next[k]??(k==="bikeMin"&&!next.checks.bike?0:"");
    input.closest("label").classList.toggle("done",input.checked);
    if(ACTIVE_EXERCISES.includes(key)&&d.date===localISO()&&input.closest(".strength-goal")){
      const wrapper=input.closest(".strength-goal");
      // Réaffiche le libellé correspondant au nouveau relevé, sans perdre le focus.
      const temp=document.createElement("div");temp.innerHTML=strengthGoal(activeDay(),key);
      wrapper.querySelector(".goal-caption").textContent=temp.querySelector(".goal-caption").textContent;
    }
    refreshHabits();
  });
  $$("[data-sleep]").forEach(input=>input.oninput=()=>{
    const h=$("#sleepHours"),m=$("#sleepMins");
    m.setCustomValidity("");
    if(!h.validity.valid||!m.validity.valid)return;
    const val=h.value===""&&m.value===""?null:(h.value===""?0:h.valueAsNumber)*60+(m.value===""?0:m.valueAsNumber);
    if(val!==null&&!validSleepMinutes(val)){m.setCustomValidity("Durée maximale : 24 heures.");m.reportValidity();return;}
    update(d=>{d.sleepMinutes=val;});
  });
  const upgrade=$("#upgradeScore");
  if(upgrade)upgrade.onclick=()=>{
    if(activeDay().closed||!confirm("Appliquer le barème V6 à cette journée non clôturée ? Sa note provisoire sera recalculée ; tes saisies seront conservées. Vérifie ensuite ton estimation des sucres ajoutés et des produits sucrés."))return;
    update(d=>{
      if(scoreVersion(d)===1)d.sleepTarget=state.settings.sleepTarget??DEFAULT_SLEEP_TARGET;
      d.scoreVersion=CURRENT_SCORE_VERSION;
      // L'ancienne estimation du sucre peut avoir utilisé une définition plus large.
      d.defaultHabits??={};
      if(d.sugar===undefined)d.sugar=HABIT_DEFAULTS.sugar;
      if([0,1,2].includes(d.sugar))d.defaultHabits.sugar=true;
      if(d.walkMin===undefined&&activityMinutes({...d,walkMin:WALK_TARGET_MIN}).total<=1440){
        d.walkMin=WALK_TARGET_MIN;d.defaultHabits.walkMin=true;
      }
      normalizeOpenBike(d);
    });
    renderDay();
  };
  $$("[data-number]").forEach(input=>input.oninput=()=>{const key=input.dataset.number,val=input.value===""?null:input.valueAsNumber;if(!input.validity.valid||val!==null&&!Number.isFinite(val))return;update(d=>{d[key]=val;if(key==="wine")d.alcoholAll=true;});});
  $$("[data-menu]").forEach(b=>b.onclick=()=>{update(d=>{const k=b.dataset.menu;d.menus[k]=nextMenu(d.menus[k],k,d.date);d.checks[k]=false;});renderDay();});
  $$("[data-count]").forEach(b=>b.onclick=()=>{const key=b.dataset.count,delta=Number(b.dataset.delta)*(key==="wine" ? .5:1);update(d=>{d[key]=Math.max(0,Math.min(99,(d[key]??0)+delta));if(key==="wine")d.alcoholAll=true;});$("#"+key).value=activeDay()[key];});
  $$("[data-zero]").forEach(b=>b.onclick=()=>{const key=b.dataset.zero;update(d=>{d[key]=0;if(key==="wine")d.alcoholAll=true;});$("#"+key).value="0";});
  $("[data-adapt]").onclick=()=>{update(d=>{d.adapted=!d.adapted;});renderDay();};
  $("#closeDay").onclick=()=>{
    const invalid=content.querySelector("input:invalid");
    if(invalid){
      invalid.closest(".mobile-collapsed")?.querySelector(".mobile-toggle")?.click();
      invalid.reportValidity();
      return;
    }
    const d=activeDay();if(!scoreDetails(d).ready)return;d.closed=true;delete d.defaultHabits;persist(d);refreshScore();refreshHabits();};
}
function progressionStats(days,today=localISO()){
  const history=days.filter(d=>d.date<=today).slice().sort((a,b)=>a.date.localeCompare(b.date));
  const recent=history.filter(d=>d.date>=addDays(today,-6));
  const weights=recent.filter(d=>Number.isFinite(d.weight)).map(d=>d.weight);
  const sleep=recent.filter(d=>validSleepMinutes(d.sleepMinutes)).map(d=>d.sleepMinutes);
  const waist=history.filter(d=>Number.isFinite(d.waist));
  const confirmedWine=history.filter(d=>d.closed&&d.alcoholAll&&Number.isFinite(d.wine)&&d.wine>=0);
  const mean=items=>items.length?items.reduce((a,b)=>a+b,0)/items.length:null;
  return {
    weightMean:mean(weights),weightCount:weights.length,
    sleepMean:sleep.length?Math.round(mean(sleep)):null,sleepCount:sleep.length,
    bikeCount:history.filter(d=>d.checks.bike===true).length,
    noWine:confirmedWine.length?confirmedWine.filter(d=>d.wine===0).length:null,wineCount:confirmedWine.length,
    waistLast:waist.at(-1)?.waist??null,waistCount:waist.length,
    waistDelta:waist.length>1?waist.at(-1).waist-waist[0].waist:null
  };
}
function progressIndicators(all){
  const a=progressionStats(all);
  const cell=(label,value,unit,caption,wide=false)=>'<div class="metric '+(wide?"metric-wide":"")+'"><div class="metric-label">'+esc(label)+'</div><div class="metric-value">'+esc(value)+(unit?' <small>'+esc(unit)+'</small>':"")+'</div><p class="small-line">'+esc(caption)+'</p></div>';
  const sleepText=a.sleepMean===null?"—":formatDuration(a.sleepMean);
  return '<section class="card section progress-indicators"><h2>Repères de suivi</h2><p class="small-line">7 derniers jours calendaires</p><div class="metrics-grid">'+
    cell("Poids moyen",fmt(a.weightMean),a.weightMean===null?"":"kg",a.weightCount+"/7 mesures")+
    cell("Sommeil moyen",sleepText,"",a.sleepCount+"/7 nuits renseignées")+
    '</div><p class="small-line metric-period">Tout l’historique</p><div class="metrics-grid">'+
    cell("Séances de vélo",a.bikeCount,"","Séances cochées")+
    cell("Jours sans alcool",a.noWine??"—","",a.wineCount?"Sur "+a.wineCount+" jours clôturés":"Aucun jour clôturé")+
    cell("Dernier tour de taille",fmt(a.waistLast),a.waistLast===null?"":"cm",a.waistDelta!==null?"Depuis la première mesure : "+(a.waistDelta>0?"+":"")+fmt(a.waistDelta)+" cm":a.waistCount?"1 mesure · évolution après 2 mesures":"Aucune mesure enregistrée",true)+
    '</div></section>';
}
function renderProgress(){
  if(chartObserver){chartObserver.disconnect();chartObserver=null;}setHeading("Ma progression","Poids et habitudes au fil du temps");
  const all=sorted(),first=all.find(d=>Number.isFinite(d.weight)),last=[...all].reverse().find(d=>Number.isFinite(d.weight)),sc=all.map(scoreForHistory).filter(x=>x!==null);
  const today=localISO(),rangeStart=state.range==="all"?null:addDays(today,-Number(state.range)+1);
  const filtered=all.filter(d=>d.date<=today&&(!rangeStart||d.date>=rangeStart));
  const priorWeight=rangeStart?[...all].reverse().find(d=>d.date<rangeStart&&Number.isFinite(d.weight))?.weight??null:null;
  const data=aggregate(filtered,state.period,{today,start:rangeStart,priorWeight});const avg=sc.length?sc.reduce((x,y)=>x+y,0)/sc.length:null;
  content.innerHTML='<div class="overview"><div class="card"><div class="summary-label muted">Dernier poids enregistré</div><div class="stat-value">'+fmt(last?.weight)+' <small>kg</small></div><small>'+(first&&last?"Depuis la première mesure : "+(last.weight-first.weight>0?"+":"")+fmt(last.weight-first.weight)+" kg":"Aucune mesure")+'</small></div><div class="card"><div class="summary-label muted">Note moyenne (tout l’historique)</div><div class="stat-value">'+fmt(avg)+' <small>/10</small></div><small>'+sc.length+' journée(s) clôturée(s)</small></div></div><section class="card section"><h2>Évolution du poids et de la note</h2><div class="chart-controls">'+[["day","Jour"],["week","Semaine"],["month","Mois"]].map(([v,l])=>'<button type="button" class="chip '+(state.period===v?"active":"")+'" data-period="'+v+'">'+l+'</button>').join("")+'<select id="range" aria-label="Période affichée">'+[["all","Tout"],["30","30 derniers jours"],["90","90 derniers jours"],["365","12 derniers mois"]].map(([v,l])=>'<option value="'+v+'" '+(state.range===v?"selected":"")+'>'+l+'</option>').join("")+'</select></div><div class="chart-wrap"><canvas id="chart" role="img" aria-label="Graphique du poids en kilogrammes et de la note sur dix. La ligne rouge est pointillée pour les données provisoires ou manquantes ; son prolongement horizontal est indicatif. Les valeurs réellement saisies figurent dans le tableau ci-dessous."></canvas></div><div class="legend"><span>Poids (kg), axe gauche</span><span>Note /10, axe droit</span></div><p class="small-line">Poids : points pleins pour les pesées clôturées, points creux pour les pesées provisoires. Pointillés pour les périodes manquantes ou provisoires ; après la dernière mesure, prolongement horizontal jusqu’à aujourd’hui. Ce prolongement ne compte pas dans les moyennes. La note n’est comptée qu’après clôture.</p></section>'+progressIndicators(all)+'<section class="card"><h2>Données du graphique</h2><div class="table-wrap"><table><thead><tr><th>Période</th><th>Poids (kg)</th><th>Note /10</th><th>Jours avec note</th></tr></thead><tbody>'+data.filter(d=>d.weights||d.scores).slice().reverse().map(d=>'<tr><td>'+esc(periodLabel(d.key,state.period))+'</td><td>'+fmt(d.weight)+'</td><td>'+fmt(d.score)+'</td><td>'+d.scores+'</td></tr>').join("")+'</tbody></table></div>'+(!data.some(d=>d.weights||d.scores)?'<p class="empty">Aucune mesure ni note clôturée sur cette période.</p>':"")+'</section>';
  $$("[data-period]").forEach(b=>b.onclick=()=>{state.period=b.dataset.period;renderProgress();});$("#range").onchange=e=>{state.range=e.target.value;renderProgress();};
  const canvas=$("#chart");const draw=()=>drawChart(canvas,data,state.period);draw();chartObserver=new ResizeObserver(draw);chartObserver.observe(canvas.parentElement);
}
function historyScore(day) {
  const score = scoreForHistory(day);

  if (score === null) {
    return '<span class="score-provisional" title="Note provisoire">'+Math.round(scoreDetails(day).score*10)+'%*</span>';
  }

  const percent = Math.round(score * 10);

  const color = percent >= 80
    ? "score-good"
    : percent >= 60
      ? "score-medium"
      : "score-low";

  return '<span class="' + color + '">' +
    percent + '%</span>';
}

function renderHistory(){
  setHeading("Historique","Consulte et corrige tes journées");const days=sorted().reverse();
  content.innerHTML='<section class="card"><div class="actions" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Journées enregistrées</h2><button class="btn secondary compact" id="historicNew">Aller à une date</button></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Poids</th><th>Note</th><th>Alcool</th><th></th></tr></thead><tbody>'+days.map(d=>'<tr class="history-row"><td>'+esc(d.date.split("-").reverse().join("."))+'</td><td>'+fmt(d.weight)+' kg</td><td>'+historyScore(d)+'</td><td>'+(d.wine==null?"—":fmt(d.wine)+(d.alcoholAll?"":" (vin seul)"))+'</td><td><button class="btn secondary compact" data-open="'+d.date+'">Modifier</button></td></tr>').join("")+'</tbody></table></div>'+(days.some(d=>scoreForHistory(d)===null)?'<p class="small-line history-foot">* Note provisoire, non incluse dans les moyennes.</p>':"")+(!days.length?'<p class="empty">Aucune journée enregistrée.</p>':"")+'</section>';
  $$("[data-open]").forEach(b=>b.onclick=()=>{state.date=b.dataset.open;nav("today");});$("#historicNew").onclick=()=>{nav("today");$("#dayDate").focus();};
}
function dl(name,body,type){const link=document.createElement("a");link.href=URL.createObjectURL(new Blob([body],{type}));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);}
function exportJSON(){dl("MyHealth-V2-"+localISO()+".json",JSON.stringify({format:"MyHealthV2",version:6,settings:state.settings,days:sorted()},null,2),"application/json");}
function exportCSV(){const sep=";",quote=v=>'"'+String(v??"").replaceAll('"','""')+'"', rows=[["Date","Poids kg","Note /10","Clôturée","Abdominaux","Petit-déjeuner","Médicaments matin","Déjeuner","Gainage","Haltères","Élastiques","Vélo","Objectif vélo min","Dîner","Alcool (verres)","Portions chocolat (historique)","Portion g (historique)","Médicaments soir","Tour de taille cm","Ballonnements /10","Douleur /10","Repos adapté","Menu matin","Menu midi","Menu soir","Barème","Sommeil (min)","Objectif sommeil (min)","Créatine / protéines","Levers de chaise / squats","Pompes","Ceinture abdominale","Pointes","Source alcool","Vélo réel min","Marche active min","Autre activité min","Stress /10","Sucre (estimation)","Tension ressentie","Objectif squats","Objectif pointes","Gainage séries","Gainage secondes","Objectif pompes","Haltères mouvements / bras","Abdos min saisis","Renforcement min saisis","Mobilité / autre léger min","Vélo modéré (ancien relevé)","Activité totale min","Endurance min","Durées estimées","Exercices nouvelle saisie","Choix par défaut non confirmés"]];
  for(const d of sorted()){const ck=k=>d.checks[k]===true?"Oui":"Non", newCheck=(k,since=2)=>scoreVersion(d)<since&&d.checks[k]===undefined?"":ck(k);rows.push([d.date,d.weight,scoreForHistory(d),d.closed?"Oui":"Non",ck("abs"),ck("breakfast"),ck("medAM"),ck("lunch"),ck("core"),ck("weights"),ck("bands"),ck("bike"),d.plan.bike?d.plan.minutes:0,ck("dinner"),d.wine,d.chocolate,d.chocGrams,ck("medPM"),d.waist,d.bloating,d.pain,d.adapted?"Oui":"Non",d.menus.breakfast,d.menus.lunch,d.menus.dinner,scoreVersion(d),d.sleepMinutes??null,scoreVersion(d)>=2?(d.sleepTarget??DEFAULT_SLEEP_TARGET):null,newCheck("supplements"),newCheck("chair"),newCheck("pushups"),newCheck("belt",3),newCheck("calves",3),d.alcoholAll?"Toutes boissons":"Vin seul (ancien)",d.bikeMin,d.walkMin,d.otherMin,d.stress===undefined?state.settings.profile?.records?.[d.date]?.stress:d.stress,choiceLabel("sugar",d.sugar),choiceLabel("pressureFeeling",d.pressureFeeling),d.exerciseTargets?.squats,d.exerciseTargets?.pointes,d.exerciseTargets?.coreSets,d.exerciseTargets?.coreSeconds,d.exerciseTargets?.pushups,d.exerciseTargets?.weights,d.absMin,d.strengthMin,d.lightMin,d.bikeModerate===undefined?"":d.bikeModerate?"Oui":"Non",activityMinutes(d).total,activityMinutes(d).endurance,activityMinutes(d).estimated?"Oui":"Non",Object.keys(d.activityChecks||{}).filter(k=>d.activityChecks[k]).join(","),d.closed?"":Object.keys(d.defaultHabits||{}).filter(k=>d.defaultHabits[k]).map(k=>({stress:"Stress",sugar:"Sucre",pressureFeeling:"Tension",walkMin:"Marche active"}[k])).join(",")]);}
  dl("MyHealth-V2-"+localISO()+".csv","\uFEFF"+rows.map(r=>r.map(quote).join(sep)).join("\r\n"),"text/csv;charset=utf-8");
}
function validCount(v,min,max,stepInt=false){return v===null||(typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max&&(!stepInt||Number.isInteger(v)));}
function validateSettings(s){
  if(!s||!validDate(s.start)||s.start>localISO()||!Number.isInteger(s.delay)||s.delay<0||s.delay>3650||!Number.isInteger(s.chocGrams)||s.chocGrams<1||s.chocGrams>250)throw Error("Paramètres invalides");
  for(const k of ["bikeDays","strengthDays"])if(!Array.isArray(s[k])||s[k].some(n=>!Number.isInteger(n)||n<0||n>6)||new Set(s[k]).size!==s[k].length)throw Error("Jours d’entraînement invalides");
  if(s.holdStart!==null&&s.holdStart!==undefined&&(!validDate(s.holdStart)||s.holdStart>localISO()||!Number.isInteger(s.holdDays)||s.holdDays<0||s.holdDays>3650))throw Error("Pause invalide");
  const target=s.sleepTarget??DEFAULT_SLEEP_TARGET;
  if(!Number.isInteger(target)||target<360||target>540||target%30!==0)throw Error("Objectif de sommeil invalide");
  return {profile:validateProfile(s.profile),exerciseTargets:exerciseTargets(s.exerciseTargets),sleepTarget:target,start:s.start,delay:s.delay,holdStart:s.holdStart??null,holdDays:s.holdDays??0,bikeDays:s.bikeDays.slice(),strengthDays:s.strengthDays.slice(),chocGrams:s.chocGrams};
}
function validateBackup(b){
  if(!b||!((b.format==="MyHealth"&&[1,2,3,4].includes(b.version))||(b.format==="MyHealthV2"&&[1,2,3,4,5,6].includes(b.version)))||!Array.isArray(b.days)||b.days.length>50000)throw Error("Format de sauvegarde non reconnu");
  const settings=validateSettings(b.settings), dates=new Set();
  if(b.format==="MyHealth") settings.profile=state.settings.profile||{};
  const days=b.days.map(d=>{
    if(!d||!validDate(d.date)||d.date>localISO()||dates.has(d.date))throw Error("Date invalide ou doublon");dates.add(d.date);
    if(!d.checks||typeof d.checks!=="object"||Array.isArray(d.checks)||CHECKS.some(k=>d.checks[k]!==undefined&&typeof d.checks[k]!=="boolean"))throw Error("Cases invalides");
    for(const [k,min,max,integer] of [["weight",20,350,false],["waist",30,300,false],["bloating",0,10,true],["pain",0,10,true],["wine",0,99,false],["chocolate",0,99,true]])if(!validCount(d[k],min,max,integer))throw Error("Valeur invalide : "+k);
    if(!d.menus||Object.keys(MENUS).some(k=>typeof d.menus[k]!=="string"||d.menus[k].length>500))throw Error("Menus invalides");
    const p=d.plan;if(!p||!Number.isInteger(p.week)||p.week<1||p.week>5000||![15,20,25,30,35,40].includes(p.minutes)||typeof p.intensity!=="string"||p.intensity.length>60||typeof p.bike!=="boolean"||typeof p.strength!=="boolean")throw Error("Programme invalide");
    if(d.scoreVersion!==undefined&&![1,2,3,4,5,6].includes(d.scoreVersion))throw Error("Version de barème invalide");
    const version=scoreVersion(d),sleep=d.sleepMinutes??null,target=d.sleepTarget??DEFAULT_SLEEP_TARGET;
    const legacyPortion=Number.isInteger(d.chocGrams)&&d.chocGrams>=1&&d.chocGrams<=250;
    if((!legacyPortion&&!(version>=5&&d.chocGrams===null))||typeof d.closed!=="boolean"||
      (d.closed&&(d.wine===null||(version<5?d.chocolate===null:![0,1,2].includes(d.sugar)))))throw Error("État de journée invalide");
    if(sleep!==null&&!validSleepMinutes(sleep))throw Error("Durée du sommeil invalide");
    if(!Number.isInteger(target)||target<360||target>540||target%30!==0)throw Error("Objectif de sommeil invalide");
    if(version>=2&&d.closed&&sleep===null)throw Error("Sommeil manquant pour une journée clôturée");
    const extra={alcoholAll:d.alcoholAll===true,bikeSuggested:d.bikeSuggested===true};
    if(d.wine!==null&&!Number.isInteger(d.wine*2))throw Error("Quantité d’alcool invalide");
    for(const k of [...ACTIVITY_KEYS,"stress"]){
      if(d[k]===undefined)continue;
      if(!validCount(d[k],0,k==="stress"?10:1440,true))throw Error("Durée ou stress invalide");
      extra[k]=d[k];
    }
    if(d.sugar!==undefined){
      if(d.sugar!==null&&![0,1,2].includes(d.sugar))throw Error("Estimation du sucre invalide");
      extra.sugar=d.sugar;
    }
    if(d.pressureFeeling!==undefined){
      if(d.pressureFeeling!==null&&!["high","normal","low"].includes(d.pressureFeeling))throw Error("Tension ressentie invalide");
      extra.pressureFeeling=d.pressureFeeling;
    }
    if(d.defaultHabits!==undefined){
      if(!d.defaultHabits||typeof d.defaultHabits!=="object"||Array.isArray(d.defaultHabits)||Object.entries(d.defaultHabits).some(([k,v])=>!Object.hasOwn(HABIT_DEFAULTS,k)||typeof v!=="boolean"))throw Error("Valeurs quotidiennes par défaut invalides");
      extra.defaultHabits=Object.fromEntries(Object.entries(d.defaultHabits));
    }
    if(d.exerciseTargets!==undefined)extra.exerciseTargets=exerciseTargets(d.exerciseTargets);
    if(d.bikeModerate!==undefined){
      if(typeof d.bikeModerate!=="boolean")throw Error("Intensité vélo invalide");
      extra.bikeModerate=d.bikeModerate;
    }
    if(d.activityChecks!==undefined){
      if(!d.exerciseTargets||!d.activityChecks||typeof d.activityChecks!=="object"||Array.isArray(d.activityChecks)||Object.entries(d.activityChecks).some(([k,v])=>!ACTIVE_EXERCISES.includes(k)||typeof v!=="boolean"))throw Error("Suivi de renforcement invalide");
      extra.activityChecks=Object.fromEntries(Object.entries(d.activityChecks));
    }
    if(activityMinutes(d).total>1440)throw Error("Total d’activité invalide");
    return {...extra,date:d.date,scoreVersion:version,sleepMinutes:sleep,sleepTarget:target,checks:Object.fromEntries(CHECKS.filter(k=>d.checks[k]!==undefined).map(k=>[k,d.checks[k]===true])),weight:d.weight,waist:d.waist,bloating:d.bloating,pain:d.pain,wine:d.wine,chocolate:d.chocolate,menus:Object.fromEntries(Object.keys(MENUS).map(k=>[k,d.menus[k]])),plan:{week:p.week,minutes:p.minutes,intensity:p.intensity,bike:p.bike,strength:p.strength},chocGrams:d.chocGrams,closed:d.closed,adapted:d.adapted===true};
  });
  return {days,settings};
}
function renderSettings(){
  const s=state.settings;setHeading("Paramètres","Ton programme et tes données locales");
  const dayNames=[[1,"L","Lundi"],[2,"M","Mardi"],[3,"M","Mercredi"],[4,"J","Jeudi"],[5,"V","Vendredi"],[6,"S","Samedi"],[0,"D","Dimanche"]];
  const choice=(key)=>dayNames.map(([n,l,name])=>'<label class="check" title="'+name+'" style="min-height:34px"><input type="checkbox" aria-label="'+name+'" data-schedule="'+key+'" value="'+n+'" '+(s[key].includes(n)?"checked":"")+'>'+l+'</label>').join("");
  const panels=state.settingsPanels??(state.settingsPanels={program:true,preferences:false,points:false,backup:false,privacy:false});
  const panel=(key,title)=>'<details class="card settings-panel" data-settings-panel="'+key+'"'+(panels[key]?" open":"")+'><summary>'+title+'<span class="settings-chevron" aria-hidden="true"></span></summary><div class="settings-body">';
  const endPanel='</div></details>';
  const targets=exerciseTargets(s.exerciseTargets);
  const targetInputs='<div class="exercise-preferences"><h3>Objectifs de renforcement</h3><div class="form-grid">'+[["squats","Squats (rép.)"],["pointes","Pointes (rép.)"],["coreSets","Gainage (séries)"],["coreSeconds","Gainage (s / série)"],["pushups","Pompes (rép.)"],["weights","Haltères 3 kg (rép. / bras)"]].map(([k,l])=>'<label>'+l+'<input type="number" inputmode="numeric" min="1" max="'+EXERCISE_LIMITS[k]+'" step="1" data-exercise-target="'+k+'" value="'+targets[k]+'"></label>').join("")+'</div><p class="small-line">Modifiables avec ton physiothérapeute. Les objectifs s’appliquent aux nouvelles journées et au jour en cours avant toute nouvelle coche de renforcement ; pas d’augmentation automatique.</p></div>';
  content.innerHTML='<div class="setting-grid settings-accordion">'+panel("program","Programme sportif")+'<div class="field"><label for="startDate" class="field-label">Date de début</label><input type="date" id="startDate" max="'+localISO()+'" value="'+s.start+'"></div><div class="field"><div class="field-label">Jours de vélo</div><div class="actions">'+choice("bikeDays")+'</div></div><div class="field"><div class="field-label">Jours de renforcement (squats, pointes, pompes, haltères, élastiques)</div><div class="actions">'+choice("strengthDays")+'</div></div><div class="notice">Semaine actuelle : '+getPlan(localISO(),s).week+' · '+getPlan(localISO(),s).minutes+' min. La progression est un repère : ne monte de niveau que si tu récupères bien.</div><button id="delay" class="btn secondary">Prolonger le niveau de 2 semaines</button><p class="small-line" style="margin-top:7px">Décalage cumulé : '+effectiveDelay(s,localISO())+' jours. Les jours déjà enregistrés restent inchangés.</p>'+targetInputs+endPanel+panel("preferences","Préférences")+' <div class="field"><label class="field-label" for="sleepTarget">Objectif de sommeil</label><select id="sleepTarget">'+[360,390,420,450,480,510,540].map(v=>'<option value="'+v+'" '+(v===(s.sleepTarget??DEFAULT_SLEEP_TARGET)?"selected":"")+'>'+formatDuration(v)+'</option>').join("")+'</select><p class="small-line">Les nouveaux jours utilisent cet objectif. Les anciens gardent le leur.</p></div><p class="small-line">Les menus sont des idées, pas des prescriptions. Ajuste les quantités à tes besoins et à ta faim. Les médicaments restent ceux prescrits par ton médecin.</p>'+endPanel+panel("points","Barème de notation")+' <div class="table-wrap score-table"><table><tbody><tr><td>Sommeil</td><td>2</td></tr><tr><td>Chaque repas</td><td>0,75</td></tr><tr><td>Alcool : 0 / 1 / 2+</td><td>0,75 / 0,375 / 0</td></tr><tr><td>Sucre ajouté : faible / modéré / élevé</td><td>1 / 0,5 / 0</td></tr><tr><td>Abdos / pointes / gainage / pompes / haltères / élastiques</td><td>0,25 chacun</td></tr><tr><td>Ceinture abdominale (20 min)</td><td>0,25</td></tr><tr><td>Squats</td><td>0,5</td></tr><tr><td>Vélo (durée réalisée / objectif du jour)</td><td>1 max.</td></tr><tr><td>Marche active (durée réalisée / 20 min)</td><td>0,75 max.</td></tr></tbody></table></div><p class="small-line">Sommeil 20 %, alimentation 40 %, sport 40 % les jours de programme complet. Poids, compléments et médicaments : suivis sans points. La note mesure le suivi de la routine, pas l’efficacité d’un exercice. Marche et vélo : points proportionnels aux minutes, plafonnés à l’objectif ; les valeurs présélectionnées de marche et de sucre sont prises en compte après confirmation ou clôture. Les exercices non prévus et les repos adaptés sont exclus du maximum, puis la note est ramenée sur 10. Les anciennes journées conservent leur barème sauf changement explicite avant clôture. La note n’est pas un indicateur médical.</p>'+endPanel+panel("backup","Sauvegarde et restauration")+' <p class="muted">'+state.days.size+' journée(s) conservée(s) dans ce navigateur.</p><div class="settings-actions"><button class="btn" id="saveJSON">Exporter une sauvegarde JSON</button><button class="btn secondary" id="saveCSV">Exporter pour Excel (CSV)</button><button class="btn secondary" id="importJSON">Restaurer une sauvegarde JSON</button><input type="file" id="backupFile" accept=".json,application/json" hidden><button class="btn secondary" id="persistent">Demander la conservation durable</button></div><p class="notice">Sauvegarde régulièrement. Effacer les données du navigateur ou changer d’appareil efface ou sépare ton historique. Les fichiers exportés contiennent des données personnelles.</p>'+endPanel+panel("privacy","Installation et confidentialité")+' <p>Aucune connexion, aucun compte et aucun transfert de tes données. Les fichiers de l’application sont mis en cache pour fonctionner hors ligne après un premier chargement réussi.</p><p class="small-line">Sur smartphone, ouvre la version HTTPS dans ton navigateur puis utilise « Ajouter à l’écran d’accueil » ou « Installer l’application ». Sur PC, utilise l’option d’installation de ton navigateur si disponible.</p>'+endPanel+'</div><p class="footer-note settings-version">Version 2.0.0-alpha.13 · Usage personnel</p>';
  $$("[data-settings-panel]").forEach(el=>el.addEventListener("toggle",()=>{panels[el.dataset.settingsPanel]=el.open;}));
  $("#startDate").onchange=e=>{if(validDate(e.target.value)&&e.target.value<=localISO()){state.settings.start=e.target.value;state.settings.delay=0;state.settings.holdStart=null;state.settings.holdDays=0;persistSettings();renderSettings();}};
  $$("[data-schedule]").forEach(input=>input.onchange=()=>{const k=input.dataset.schedule;state.settings[k]=$$('[data-schedule="'+k+'"]').filter(x=>x.checked).map(x=>Number(x.value));persistSettings();});
  $("#delay").onclick=()=>{const cfg=state.settings,today=localISO();const elapsed=cfg.holdStart?Math.max(0,daysBetween(cfg.holdStart,today)):0;const remaining=Math.max(0,(cfg.holdDays||0)-elapsed);const accumulated=effectiveDelay(cfg,today);if(accumulated+remaining+14>3650)return;cfg.delay=accumulated;cfg.holdStart=today;cfg.holdDays=remaining+14;persistSettings();renderSettings();};
  $$("[data-exercise-target]").forEach(input=>input.onchange=()=>{
    const old=exerciseTargets(state.settings.exerciseTargets),k=input.dataset.exerciseTarget;
    if(!input.validity.valid||!Number.isInteger(input.valueAsNumber)){input.value=old[k];return;}
    state.settings.exerciseTargets=exerciseTargets({...old,[k]:input.valueAsNumber});persistSettings();
    const today=state.days.get(localISO());
    if(today&&!today.closed&&!Object.values(today.activityChecks||{}).some(Boolean)){
      today.exerciseTargets=exerciseTargets(state.settings.exerciseTargets);persist(today);
    }
  });
  $("#sleepTarget").onchange=e=>{state.settings.sleepTarget=Number(e.target.value);persistSettings();};
  $("#saveJSON").onclick=exportJSON;$("#saveCSV").onclick=exportCSV;
  $("#importJSON").onclick=()=>$("#backupFile").click();
  $("#backupFile").onchange=async e=>{const file=e.target.files[0];if(!file)return;try{
    if(file.size>25*1024*1024)throw Error("Fichier trop volumineux.");
    const b=validateBackup(JSON.parse(await file.text()));
    if(!confirm("Restaurer "+b.days.length+" journée(s) ? Cette action remplace les données de la V2 uniquement. Exporte une sauvegarde avant de continuer."))return;
    await queue;await enqueue(()=>DB.restore(b.days,b.settings));state.settings=b.settings;state.days=new Map(b.days.map(d=>[d.date,d]));failed=false;upgradeTodayIfOpen();notice("");saveStatus("✓ Données restaurées","ok");renderSettings();
  }catch(err){notice("Restauration impossible : "+err.message);}};
  $("#persistent").onclick=async()=>{try{if(!navigator.storage?.persist)throw Error("Fonction indisponible dans ce navigateur.");const kept=await navigator.storage.persist();notice(kept?"Le navigateur a accordé la conservation durable. Continue à faire des sauvegardes.":"Le navigateur n’a pas accordé la conservation durable. Fais des sauvegardes régulières.");}catch(err){notice(err.message);}};
}
$$(".nav").forEach(b=>b.onclick=()=>{if(b.dataset.view==="today")state.date=localISO();nav(b.dataset.view);});
(async()=>{try{
  await DB.open();const [days,settings]=await Promise.all([DB.days(),DB.settings()]);state.days=new Map(days.map(d=>[d.date,d]));state.settings=settings?{...settings,sleepTarget:settings.sleepTarget??DEFAULT_SLEEP_TARGET}:defaults();if(!settings)await DB.putSettings(state.settings);saveStatus("✓ Base locale prête","ok");upgradeTodayIfOpen();nav("today");
  if("serviceWorker" in navigator&&(location.protocol==="https:"||location.hostname==="localhost"||location.hostname==="127.0.0.1"))navigator.serviceWorker.register("./sw.js").catch(()=>notice("Le cache hors ligne n’a pas pu être activé. La base locale reste disponible."));
}catch(err){saveStatus("Base inaccessible","bad");notice("Impossible d’ouvrir IndexedDB : "+err.message+". Vérifie que le stockage du navigateur est autorisé.");content.innerHTML="<p>Impossible d’utiliser MyHealth sans base de données locale.</p>";$$(".nav").forEach(b=>b.disabled=true);}})();
