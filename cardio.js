"use strict";
const cardioGroups = [
  ["Mon profil", {
    birth:["Date de naissance","date"],
    sex:["Sexe",["Homme","Femme"]],
    height:["Taille (cm)","number"],
    country:["Pays de résidence",["Suisse","France","Autre"]],
    smoking:["Tabagisme",["Jamais","Ancien fumeur","Fumeur actuel"]],
    stopped:["Date d’arrêt du tabac","date"],
    saltAdded:["Sel ajouté aux repas",["J’évite d’en ajouter","Je sale modérément","Je resale régulièrement"]],
    saltFood:["Aliments salés (fromages, charcuterie, plats préparés…)",["Rarement","Occasionnellement","Fréquemment"]]
  }],
  ["Mes antécédents",{
    family:["Accident cardiovasculaire précoce dans la famille"],
    cvd:["Antécédent cardiovasculaire personnel"],
    hypertension:["Hypertension diagnostiquée"],
    diabetes:["Diabète",["Non","Type 1","Type 2","Autre","Je ne sais pas"]],
    apnea:["Apnée du sommeil"],
    inflammation:["Maladie inflammatoire chronique"],
    kidney:["Maladie rénale chronique"],
    familialLipids:["Hypercholestérolémie familiale"]
  }]
];
const cardioFields=Object.assign({},...cardioGroups.map(g=>g[1]));
function validateProfile(raw={}){
  const clean={};
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Profil invalide");
  for(const [k,[label,type=["Oui","Non","Je ne sais pas"]]] of Object.entries(cardioFields)){
    const v=raw[k];
    if(v===undefined||v==="")continue;
    if(typeof v!=="string"||!(type==="date"? validDate(v)&&v<=localISO()&&v>="1900-01-01":
      type==="number"? /^\d{2,3}(\.\d)?$/.test(v)&&+v>=50&&+v<=250:type.includes(v)))throw Error("Vérifie le champ « "+label+" ».");
    clean[k]=v;
  }
  if(clean.smoking!=="Ancien fumeur")delete clean.stopped;
  if(clean.stopped&&clean.birth&&clean.stopped<clean.birth)throw Error("La date d’arrêt précède la naissance.");
  for(const k of ["gluMin","gluMax","moveGoal"]){
    if(raw[k]===undefined||raw[k]==="")continue;
    if(typeof raw[k]!=="string"||!Number.isFinite(+raw[k])||+raw[k]<=0||+raw[k]>(k==="moveGoal"?1440:100))throw Error("Repère personnel invalide.");
    clean[k]=String(Number(raw[k]));
  }
  if(Boolean(clean.gluMin)!==Boolean(clean.gluMax)||+clean.gluMin>=+clean.gluMax)throw Error("Renseigne les deux bornes de glycémie dans l’ordre, ou laisse-les vides.");
  if(raw.records)clean.records=validateRadar(raw.records);
  return clean;
}
function renderCardio(){
  setHeading("Cardio","Profil permanent · Champs facultatifs, enregistrés sur cet appareil");
  content.innerHTML='<div class="cv-grid"></div>';
  const root=content.firstChild;
  const profile=state.settings.profile||{};
  for(const [name,fields] of cardioGroups){
    const section=document.createElement("details");
    section.className="card settings-panel";
    section.innerHTML='<summary>'+name+'<span class="settings-chevron" aria-hidden="true"></span></summary>';
    const body=document.createElement("div");
    body.className="settings-body";
    section.append(body);
    root.append(section);
    for(const [k,[caption,type=["Oui","Non","Je ne sais pas"]]] of Object.entries(fields)){
      const label=document.createElement("label");
      label.textContent=caption;
      const field=document.createElement(Array.isArray(type)?"select":"input");
      field.name=k;
      if(Array.isArray(type)){
        field.add(new Option("Non renseigné",""));
        for(const v of type)field.add(new Option(v,v));
      }else if(type==="date")Object.assign(field,{type,min:"1900-01-01",max:localISO()});
      else Object.assign(field,{type,min:"50",max:"250",step:"0.1",inputMode:"decimal"});
      field.value=profile[k]||"";
      label.append(field);body.append(label);
    }
  }
  const info=document.createElement("output");
  root.firstChild.querySelector(".settings-body").append(info);
  function refresh(){
    const p=state.settings.profile||{};
    const stop=root.querySelector('[name=stopped]');
    stop.parentElement.style.display=p.smoking==="Ancien fumeur"?"grid":"none";
    stop.value=p.stopped||"";
    const now=localISO();
    info.textContent=p.birth?"Âge actuel · "+(+now.slice(0,4)-Number(p.birth.slice(0,4))-Number(now.slice(5)<p.birth.slice(5)))+" ans":"";
  }
  root.onchange=e=>{
    const field=e.target;
    try{
      if(!field.validity.valid)throw Error("Valeur hors limites ou incomplète.");
      state.settings.profile=validateProfile({...state.settings.profile,[field.name]:field.value});
      persistSettings();refresh();redraw();
    }catch(err){alert(err.message);field.value=state.settings.profile?.[field.name]||"";}
  };
  refresh();
  const redraw=mountRadar(root);
}

// Échelles de représentation, sans seuils de risque.
const radarAxes=[
 ["tc","Cholestérol","Total · mmol/L",10],
 ["hdl","HDL","HDL · mmol/L",4],
 ["pas","Tension","Systolique · mmHg",240],
 ["waist","Tour de taille","Tour de taille · cm",180],
 ["salt","Sel","Sel · habitudes",15],
 ["move","Activité","Endurance · min / 7 j",120],
 ["sleep","Sommeil","Sommeil · h",12],
 ["wine","Alcool","Alcool · verres / 7 j",6],
 ["smoke","Tabac","Tabagisme actuel",1],
 ["stress","Stress","Stress · moyenne / 10",10],
 ["sugar","Sucre","Sucre · estimation moyenne / 2",2],
 ["bmi","IMC","IMC · kg/m²",50]
];
// Conserver les anciennes glycémies dans les sauvegardes, sans les afficher.
const radarManual=new Set(["tc","hdl","pas"]);
const radarStored=new Set([...radarManual,"glu"]);
function validateRadar(data){
  if(!data||typeof data!=="object"||Array.isArray(data))throw Error("Mesures invalides");
  const records={};
  for(const [date,row] of Object.entries(data)){
    if(!validDate(date)||date>localISO()||!row||typeof row!=="object")throw Error("Date de mesure invalide");
    const entry={};
    for(const [k,v] of Object.entries(row)){
      if((!radarStored.has(k)&&!["salt","move","stress"].includes(k))||!Number.isFinite(v)||v<0||v>9999||
       (["tc","hdl","pas","glu"].includes(k)&&v===0)||(k==="stress"&&v>10)||(k==="move"&&v>1440))throw Error("Mesure invalide, vérifie la valeur et son unité.");
      entry[k]=v;
    }
    if(Object.keys(entry).length)records[date]=entry;
  }
  return records;
}
function radarValues(profile,days,until,after="",current=true){
  const result={};
  function put(k,v,date){
    if(date>until||date<=after||!Number.isFinite(v)||result[k]?.date>=date)return;
    result[k]={v,date};
  }
  for(const [date,row] of Object.entries(profile.records||{}))
    for(const [k,v] of Object.entries(row))if(radarManual.has(k))put(k,v,date);
  for(const d of days){
    put("waist",d.waist,d.date);
    if(profile.height&&d.weight)put("bmi",d.weight/(+profile.height/100)**2,d.date);
    if(validSleepMinutes(d.sleepMinutes))put("sleep",d.sleepMinutes/60,d.date);

  }
  addWeek(result,profile,days,until,current);
  if(current&&profile.smoking)put("smoke",Number(profile.smoking==="Fumeur actuel"),until);
  return result;
}
function addWeek(result,p,days,until,current){
  const entries=new Map(days.map(d=>[d.date,d]));
  const move=[],wine=[],stress=[],sugar=[];
  let wineOpen=0,moveOpen=0;
  let legacy=0;
  for(let i=0;i<7;i++){
    const date=addDays(until,-i),d=entries.get(date)||{},old=p.records?.[date]||{};
    // Ne pas enregistrer une marche simplement présélectionnée comme réalisée.
    const walkConfirmed=confirmedHabit(d,"walkMin");
    const minutes=activityMinutes(walkConfirmed?d:{...d,walkMin:null}).endurance;
    if(minutes!==null&&(minutes>0||d.closed||d.checks?.bike===true||(walkConfirmed&&Number.isFinite(d.walkMin))||Number.isFinite(d.otherMin))){move.push(minutes);if(!d.closed)moveOpen++;}
    else if(Number.isFinite(old.move))move.push(old.move);
    if(Number.isFinite(d.wine)){
      if(d.alcoholAll){wine.push(d.wine);if(!d.closed)wineOpen++;}
      else legacy++;
    }
    if(confirmedHabit(d,"sugar")&&[0,1,2].includes(d.sugar))sugar.push(d.sugar);
    const value=d.stress===undefined?old.stress:d.stress;
    if(confirmedHabit(d,"stress")&&Number.isFinite(value))stress.push(value);
  }
  const sum=a=>a.reduce((s,x)=>s+x,0);
  if(move.length)result.move={v:sum(move),date:until,n:move.length,open:moveOpen};
  if(stress.length)result.stress={v:sum(stress)/stress.length,date:until,n:stress.length};
  if(wine.length)result.wine={v:sum(wine),date:until,n:wine.length,peak:Math.max(...wine),dry:wine.filter(v=>v===0).length,legacy,open:wineOpen};
  if(sugar.length)result.sugar={v:sum(sugar)/sugar.length,date:until,n:sugar.length};
  if(current&&p.saltAdded&&p.saltFood){
    result.salt={v:cardioFields.saltAdded[1].indexOf(p.saltAdded)+cardioFields.saltFood[1].indexOf(p.saltFood),date:until};
  }
}
// Sur moins de sept jours, positionner le repère selon le rythme observé, sans inventer de minutes.
function activityPace(r){return r.n>0&&r.n<7?r.v*7/r.n:r.v;}
function statusOf(k,r,p){
  if(!r)return null;
  if(k==="wine"){
    if(r.v>10||r.peak>2||r.n-r.dry>5)return 0;
    return r.n<7||r.open?null:r.v===0?2:1;
  }
  if(k==="move")return ringLevel(k,activityPace(r),p);
  return ringLevel(k,r.v,p);
}
// Repères visuels adultes. Les rayons ne sont pas des probabilités.
function ringLevel(k,v,p={}){
  if(!Number.isFinite(v))return null;
  const male=p.sex==="Homme", female=p.sex==="Femme";
  switch(k){
    case "waist":
      if(v>=102)return 0;
      if(!male&&!female)return null;
      return v>=(male?102:88)?0:v>=(male?94:80)?1:2;
    case "smoke":return v===1?0:2;
    case "bmi":return v<18.5||v>=30?0:v>=25?1:2;
    case "tc":return v>=5?0:2;
    case "hdl":return male||female?(v<=(male?1:1.2)?0:2):null;
    case "pas":return v<90||v>=140?0:v>=120?1:2;
    case "salt":return v>=3?0:v>=1?1:2;
    case "wine":return v===0?2:v<=10?1:0;
    case "stress":return v>6?0:v>3?1:2;
    case "sleep":return v<7?0:v<=9?2:1;
    case "move":return v>=150?2:v>=60?1:0;
    // Convention de suivi subjective, pas un seuil nutritionnel ou médical.
    case "sugar":return v<=0.5?2:v<1.5?1:0;
    default:return null;
  }
}
function ringRadius(k,v,p={},r={v},partial=false){
  const known=statusOf(k,r,p);
  if(k==="move")v=activityPace(r);
  const level=known===null&&partial?ringLevel(k,v,p):known;
  if(level===null)return null;
  // Interpolation uniquement graphique à l’intérieur de chaque zone.
  const up=(a,b)=>Math.max(0,Math.min(1,(v-a)/(b-a)));
  const band=(a,b,c)=>[a,b,c][level];
  const edge=p.sex==="Femme"?88:102;
  let f=0.5;
  switch(k){
    case "waist": f=band(1-up(edge,edge+42),1-up(edge-8,edge),1-up(edge-27,edge-8));break;
    case "wine": f=level===0?1-Math.min(1,Math.max((v-10)/20,(r.peak-2)/6,(r.n-r.dry-5)/3)):level===1?1-v/11:1;break;
    case "stress":f=band(1-up(6,10),1-up(3,6),1-up(0,3));break;
    case "move":f=band(up(0,60),up(60,150),up(150,300));break;
    case "salt":f=1-v/4;break;
    case "bmi":f=band(v<18.5?up(12,18.5):1-up(30,45),1-up(25,30),0.65);break;
    case "tc":f=1-(level===0?up(5,10):up(3,5));break;
    case "hdl":f=up(0,2);break;
    case "pas":f=v<90?up(60,90):band(1-up(140,200),1-up(120,140),0.6);break;
    case "sleep":f=level===0?up(0,7):level===1?1-up(9,14):0.65;break;
    case "sugar":f=0.5;break;
  }
  // Les zones sont inversées : favorable au centre, défavorable vers le bord.
  return 1-([0.12,0.43,0.74][level]+[0.245,0.235,0.225][level]*Math.max(0,Math.min(1,f)));
}

const priorityAxes=new Set(["wine","move"]);
function provisionalRadar(k,r){return !!r&&priorityAxes.has(k)&&(r.n<7||!!r.open);}
function pressureSummary(days,until){
  const latest=days.filter(d=>d.date<=until&&confirmedHabit(d,"pressureFeeling")&&["high","normal","low"].includes(d.pressureFeeling)).sort((a,b)=>b.date.localeCompare(a.date))[0];
  return latest?({high:"Haute",normal:"Normale",low:"Basse"}[latest.pressureFeeling]+" · "+latest.date.split("-").reverse().join(".")):"Non renseignée";
}
function radarSVG(now,old,demo,profile={}){
  const pt=(i,v)=>[245+147*v*Math.sin(i*Math.PI/6),197-147*v*Math.cos(i*Math.PI/6)];
  const coords=(p)=>p.map(n=>n.toFixed(2)).join(",");
  const rings=[{r:147,color:"#ed7078"},{r:2.42*36.75,color:"#f5a23c"},{r:1.21*36.75,color:"#a9dfb4"}];
  let s='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 490 394" role="img" aria-label="Profil sur douze axes. Vert au centre, orange intermédiaire, rouge au bord. Valeurs détaillées sous le graphique." style="width:100%;display:block">';
  // Trois aplats distincts. Les limites et les positions restent identiques.
  for(const [i,ring] of rings.entries())s+='<circle cx="245" cy="197" r="'+ring.r+'" fill="'+ring.color+'"'+(i?' stroke="white" stroke-width="1.4"':'')+'/>';
  radarAxes.forEach(([k,name],i)=>{
    const [x,y]=pt(i,k==="waist"?1.035:1.062);
    const a=i===0||i===6?"middle":i<6?"start":"end";
    s+='<polyline points="245,197 '+coords(pt(i,1))+'" stroke="#173a46" stroke-opacity=".38"/><text font-family="Arial,sans-serif" font-size="'+(k==="waist"?13:17)+'" font-weight="600" fill="#163e44" text-anchor="'+a+'" x="'+x+'" y="'+(y+(i===0?-4:i===6?15:6))+'">'+name+(!demo&&priorityAxes.has(k)&&!now[k]?' · —':'')+'</text>';
  });
  for(const [values,color,prev] of [[old,"white",true],[now,"#143e79",false]]){
    const points=radarAxes.map(([k,,,max],i)=>{
      if(!values[k])return null;
      const partial=!demo&&provisionalRadar(k,values[k]);
      const radius=demo ? 1-(.07+.93*Math.min(1,values[k].v/max)):ringRadius(k,values[k].v,profile,values[k],partial);
      return radius===null?null:{xy:pt(i,radius),partial};
    });
    points.forEach((p,i)=>{
      const q=points[(i+1)%12];
      if(p&&q)s+='<polyline points="'+coords(p.xy)+' '+coords(q.xy)+'" fill="none" stroke="'+color+'" stroke-width="'+(prev?2.5:3.2)+'" '+(prev||p.partial||q.partial?'stroke-dasharray="5 4"':'')+'/>';
    });
    points.forEach(p=>{if(p)s+='<circle cx="'+p.xy[0]+'" cy="'+p.xy[1]+'" r="'+(prev?8:6)+'" fill="'+(p.partial?"white":color)+'" stroke="'+(p.partial?"#143e79":"white")+'" stroke-width="2.6"/>';});
  }
  return s+'</svg>';
}
function mountRadar(root){
  const box=document.createElement("section");
  box.className="card mh-radar";
  root.before(box);
  box.innerHTML=`<style>
  .mh-radar{margin-bottom:18px;color:#163f39}
  .mh-radar h2{font-size:clamp(19px,3vw,24px);margin:0 0 12px}
  .mh-radar .measurements{border-top:1px solid #dae6e2;margin-top:12px}
  .mh-radar .plot{max-width:620px;margin:auto;width:100%}
  .mh-radar .tools,.mh-radar .keys{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
  .mh-radar .keys{justify-content:center;font-size:13px}
  .mh-radar .tools{justify-content:space-between}
  .mh-radar :is(button,select,input){border-radius:10px;border:1px solid #b5cec6;background:white;color:#174538;font:inherit;min-height:42px;padding:8px 10px;max-width:100%;min-width:0}
  .mh-radar button[aria-pressed=true],.mh-radar button[type=submit]{background:#184a40;color:white}
  .mh-radar p{font-size:14px;line-height:1.45;margin:10px 0}
  .mh-radar .read{display:grid;grid-template-columns:1.6fr 1fr 1fr;gap:3px;align-items:center;border-bottom:1px solid #dae6e2;padding:6px 0;font-size:13px}
  .mh-radar .read span{text-align:right;font-variant-numeric:tabular-nums}
  .mh-radar small{display:block;color:#506961;font-size:11px}
  .mh-radar .cardio-summaries{border-top:1px solid #dce5de;margin-top:12px;padding-top:8px;font-size:13px;line-height:1.45}
  .mh-radar .cardio-summaries p{margin:6px 0}
  .mh-radar summary{cursor:pointer;font-weight:700;padding:12px 0}
  .mh-radar form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr));gap:12px;align-items:end}
  .mh-radar label{display:grid;gap:4px;font-size:14px}
  .mh-radar form input{width:100%;font-size:16px}
  .mh-radar .msg{font-weight:600}
  @media(max-width:520px){.mh-radar .tools{font-size:13px}.mh-radar .read{font-size:12px}.mh-radar .plot{width:calc(100% + 12px);margin-left:-6px}}
  </style>
  <h2>Mon profil cardiovasculaire</h2>
  <div class="tools"><select aria-label="Comparer avec une date passée"><option value="30">Il y a 30 jours</option><option value="90" selected>Il y a 90 jours</option><option value="180">Il y a 180 jours</option><option value="365">Il y a 365 jours</option></select>
  <button type="button" aria-pressed="false">Voir la démo</button></div>
  <p class="msg" role="status"></p>
  <div class="plot"></div><div class="keys"></div>
  <div class="cardio-summaries"><p class="pressure-measured"></p><p class="pressure-summary"></p><p class="activity-summary"></p></div>
  <details class="measurements"><summary>Mesures cardio</summary>
  <div class="readings"></div></details>
  <details><summary>Ajouter ou corriger mes mesures</summary>
  <p>Choisis la date du relevé. Effacer une valeur puis enregistrer la retire de cette date.</p>
  <form><label>Date du relevé<input name="date" type="date" required max="${localISO()}" value="${localISO()}"></label>
  ${radarAxes.filter(([k])=>radarManual.has(k)).map(([k,,title])=>'<label>'+title+'<input type="number" inputmode="decimal" step="any" min="0" name="'+k+'"></label>').join("")}
  <button type="submit">Enregistrer</button></form><p role="status" class="saved"></p></details>
  <details><summary>Comment lire le graphique ?</summary><p>Les trois zones indiquent des catégories, sans calcul de risque : favorable (vert) au centre, à surveiller (orange) en zone intermédiaire, défavorable (rouge) vers le bord. Plus un point s’écarte du centre, moins son repère est favorable. Le rayon varie aussi dans les anneaux selon la mesure. Les écarts graphiques sont indicatifs. Les valeurs réelles restent dans le tableau. Les repères généraux pour adultes peuvent différer de tes objectifs médicaux.</p>
  <p>Activité, alcool, stress et sucre couvrent les 7 jours terminant à la date indiquée. Les autres mesures utilisent le dernier relevé disponible. Le sel et le tabac proviennent du profil actuel. L’IMC utilise la taille actuelle du profil. Le tabagisme actuel est affiché sans historique. Les axes sans données restent sans point ; alcool et activité affichent « — » près de leur nom si aucun relevé n’est disponible.</p>
  <p>Tour de taille · orange dès 94 cm chez l’homme ou 80 chez la femme, rouge dès 102 ou 88 cm. Sans sexe renseigné, seul un tour ≥ 102 cm est classé. Repères européens indicatifs, variables selon l’origine. IMC · orange de 25 à moins de 30, rouge en dessous de 18,5 ou dès 30.</p>
  <p>Cholestérol total · rouge dès 5 mmol/L. HDL · rouge à 1 mmol/L ou moins chez l’homme et 1,2 ou moins chez la femme. Systolique seule · rouge sous 90 ou dès 140 mmHg, orange de 120 à moins de 140. Une mesure isolée ne permet pas de diagnostiquer une hypertension.</p>
  <p>Sel · les deux réponses du profil valent chacune 0, 1 ou 2 dans l’ordre. Somme 0 en vert, 1–2 en orange, 3–4 en rouge. Ce repère d’habitudes ne mesure pas les grammes. Tabac actuel en rouge. Sommeil · rouge sous 7 h, orange au-delà de 9 h.</p>
  <p>Activité · cumul de 7 jours de vélo, marche active et autre cardio. Le renforcement, les abdos et les autres activités douces figurent dans Mon activité sans compter automatiquement pour l’endurance. Repère de durée : moins de 60 min en rouge, 60 à moins de 150 en orange, dès 150 en vert. L’intensité n’est plus vérifiée dans la saisie : le vert ne confirme donc pas l’atteinte des 150 minutes d’intensité modérée recommandées. Si moins de 7 jours sont renseignés, le point creux indique le rythme observé, projeté sur 7 jours (minutes réelles × 7 / jours renseignés). Cette projection est provisoire et ne confirme pas un total hebdomadaire réalisé. Les jours non clôturés restent également provisoires. Une journée sans activité se déclare avec le bouton 0 min. Une durée saisie suffit à renseigner la journée. Les 20 min de marche présélectionnées ne sont comptabilisées qu’après modification ou clôture.</p>
  <p>Alcool · verres toutes boissons renseignés, même sans clôture. Les points creux et les traits pointillés signalent un cumul incomplet ou provisoire. Les jours manquants ne sont pas comptés comme zéro. Rouge au-delà de 10 verres en 7 jours, de 2 dans une journée ou de 5 jours avec alcool. Semaine confirmée à zéro en vert, autre consommation en orange hors dépassement. Les anciens relevés de vin seul restent dans l’historique.</p>
  <p>Stress · moyenne des jours renseignés sur 7. Faible = 2, modéré = 5, élevé = 8. Les anciens relevés sur 10 restent inchangés. Les choix par défaut de stress, sucre et tension sont pris en compte après confirmation ou clôture. Vert jusqu’à 3, orange au-delà de 3 et jusqu’à 6, rouge au-delà. Les couleurs sont des conventions de suivi, pas des seuils diagnostiques. Sucre · estimation personnelle du jour (faible = 0, modérée = 1, élevée = 2), moyenne des jours renseignés. À partir du barème V6, l’estimation vise les sucres ajoutés et produits sucrés, sans pénaliser les fruits entiers ou le lait nature. Les estimations antérieures, plus larges, sont conservées. Couleurs de suivi : vert jusqu’à 0,5, orange au-delà et sous 1,5, rouge dès 1,5. Ce n’est ni une mesure du sucre en grammes ni une glycémie. Tension ressentie : information séparée, jamais convertie en mmHg ou utilisée pour positionner l’axe Tension. Le vert ne garantit pas une bonne santé.</p></details>
`;
  const el=q=>box.querySelector(q), form=el("form"), date=form.elements.date, toggle=el("button"), period=el("select");
  let demo=false;
  function fill(){
    const row=state.settings.profile?.records?.[date.value]||{};
    for(const k of radarManual)form.elements[k].value=row[k]??"";
    el(".saved").textContent="";
  }
  function redraw(){
    const p=state.settings.profile||{},days=sorted(),today=localISO(),cut=addDays(today,-Number(period.value));
    const now=radarValues(p,days,today),old=radarValues(p,days,cut,"",false);
    for(const k in old)if(old[k].date===now[k]?.date)delete old[k];
    const sample=a=>Object.fromEntries(a.map((v,i)=>[radarAxes[i][0],{v:v*radarAxes[i][3]/119}]));
    const placed=radarAxes.filter(([k])=>now[k]&&(statusOf(k,now[k],p)!==null||provisionalRadar(k,now[k]))).length;
    const count=Object.keys(now).length, compare=Object.keys(old).length>0;
    toggle.textContent=demo?"Mes données":"Voir la démo";
    toggle.setAttribute("aria-pressed",String(demo));period.disabled=demo;
    el(".msg").textContent=demo?"Démonstration · Données fictives, sans valeur clinique.":count?placed+" axes sur 12 affichés · Vert au centre, rouge au bord.":"Aucune mesure disponible. Ajoute tes mesures ci-dessous ou complète ton profil.";
    el(".cardio-summaries").hidden=demo;
    el(".pressure-measured").textContent="Tension mesurée (radar) : "+(now.pas?now.pas.v.toLocaleString("fr-CH")+" mmHg (systolique) · "+now.pas.date.split("-").reverse().join("."):"Non renseignée");
    el(".pressure-summary").textContent="Tension ressentie : "+pressureSummary(days,today)+" (hors radar)";
    const m=now.move;
    el(".activity-summary").textContent="Endurance : "+(m?m.v.toLocaleString("fr-CH",{maximumFractionDigits:1})+" min · "+m.n+"/7 j renseignés"+(m.n<7?" · rythme ≈ "+activityPace(m).toLocaleString("fr-CH",{maximumFractionDigits:1})+" min/7 j (projection provisoire)":m.open?" · cumul provisoire":""):"Non renseignée");
    el(".plot").innerHTML=demo?radarSVG(sample([83,91,88,53,78,97,88,64,108,78,84,62]),sample([69,82,77,43,65,70,75,45,108,62,75,53]),true):radarSVG(now,old,false,p);
    el(".keys").innerHTML='<strong style="color:#143e79">━ Actuel</strong>'+(demo||compare?'<span>┄ Il y a '+(demo?90:period.value)+' jours</span>':'');
    if(!demo)el(".keys").innerHTML+='<div style="width:100%;text-align:center;font-size:12px"><b style="color:#08624b">● Favorable</b>　<b style="color:#985000">● À surveiller</b>　<b style="color:#ac1934">● Défavorable</b></div>';
    if(!demo)el(".keys").innerHTML+='<small style="width:100%;text-align:center">○ Trait pointillé : données partielles / provisoires.</small>';
    const label=(k,r)=>["Défavorable","À surveiller","Favorable"][statusOf(k,r,p)]??"Sans repère";
    const tint=(k,r)=>["#ac1934","#985000","#08624b"][statusOf(k,r,p)]??"#52636b";
    const cell=(r,k)=>{
      if(!r)return '<span>—<small>Non renseigné</small></span>';
      const value=k==="smoke"?(r.v?"Oui":"Non"):k==="salt"?["Très peu","Peu","Modéré","Fréquent","Très fréquent"][r.v]:r.v.toLocaleString("fr-CH",{maximumFractionDigits:2});
      const detail=r.n? r.n+"/7 j"+(k==="move"&&r.n<7?" · rythme ≈ "+activityPace(r).toLocaleString("fr-CH",{maximumFractionDigits:1})+" min/7 j":"")+(k==="wine"?" · "+r.dry+" sans alcool · max. "+r.peak.toLocaleString("fr-CH")+(r.legacy?" · "+r.legacy+" vin seul excl.":""):""):["smoke","salt"].includes(k)?"Profil":r.date.split("-").reverse().join(".");
      const status=provisionalRadar(k,r)?(k==="move"?label(k,r)+" · provisoire":r.open?"Provisoire":"Partiel"):r.n&&statusOf(k,r,p)===null?"Incomplet":label(k,r);
      return '<span><b>'+value+'</b><small>'+detail+'</small><small style="color:'+(provisionalRadar(k,r)&&k!=="move"?"#52636b":tint(k,r))+'">'+status+'</small></span>';
    };
    el(".readings").innerHTML=demo?'<p>Les deux tracés illustrent la maquette. Aucune donnée fictive n’est enregistrée.</p>':'<div class="read"><b>Mesure</b><span>Actuel</span><span>J−'+period.value+'</span></div>'+radarAxes.map(([k,,title])=>'<div class="read"><div>'+title+'</div>'+cell(now[k],k)+cell(old[k],k)+'</div>').join("")+'<p>Les cumuls excluent les jours non renseignés. L’alcool et l’activité sont visibles dès la saisie. La colonne J−'+period.value+' montre uniquement les relevés antérieurs distincts.</p>';
  }
  toggle.onclick=()=>{demo=!demo;redraw();};
  period.onchange=redraw;date.onchange=fill;
  form.onsubmit=async e=>{
    e.preventDefault();
    const day=date.value,row={...state.settings.profile?.records?.[day]};
    for(const k of radarManual)delete row[k];
    for(const k of radarManual)if(form.elements[k].value!=="")row[k]=form.elements[k].valueAsNumber;
    const p=state.settings.profile||{};
    const save=el("button[type=submit]");
    try{
      const profile=validateProfile({...p,records:{...p.records,[day]:row}});
      save.disabled=true;
      state.settings.profile=profile;const cfg=structuredClone(state.settings);
      await enqueue(()=>DB.putSettings(cfg));
      demo=false;redraw();
      el(".saved").textContent="Mesures enregistrées · "+day.split("-").reverse().join(".");
    }catch(err){if(save.disabled){state.settings.profile=p;redraw();}el(".saved").textContent=err.message;}
    finally{save.disabled=false;}
  };
  fill();redraw();return redraw;
}
