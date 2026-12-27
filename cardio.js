"use strict";
const cardioGroups = [
  ["Mon profil", {
    birth:["Date de naissance","date"],
    sex:["Sexe",["Homme","Femme"]],
    height:["Taille (cm)","number"],
    country:["Pays de résidence",["Suisse","France","Autre"]],
    smoking:["Tabagisme",["Jamais","Ancien fumeur","Fumeur actuel"]],
    stopped:["Date d’arrêt du tabac","date"]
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
  if(raw.records)clean.records=validateRadar(raw.records);
  return clean;
}
function renderCardio(){
  setHeading("Cardio","Profil permanent · Champs facultatifs, enregistrés sur cet appareil");
  content.innerHTML='<div class="cv-grid"></div>';
  const root=content.firstChild;
  const profile=state.settings.profile||{};
  for(const [name,fields] of cardioGroups){
    const section=document.createElement("section");
    section.className="card";
    section.innerHTML="<h2>"+name+"</h2>";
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
      label.append(field);section.append(label);
    }
  }
  const info=document.createElement("output");
  root.firstChild.append(info);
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
 ["waist","Taille","Tour de taille · cm",180],
 ["salt","Sel","Sel · g/jour",15],
 ["move","Activité","Activité · min/jour",120],
 ["sleep","Sommeil","Sommeil · h",12],
 ["wine","Vin","Vin · verres/jour",6],
 ["smoke","Tabac","Tabagisme actuel",1],
 ["stress","Stress","Stress · sur 10",10],
 ["glu","Glycémie","Glycémie · mmol/L",15],
 ["bmi","IMC","IMC · kg/m²",50]
];
const radarManual=new Set(["tc","hdl","pas","salt","move","stress","glu"]);
function validateRadar(data){
  if(!data||typeof data!=="object"||Array.isArray(data))throw Error("Mesures invalides");
  const records={};
  for(const [date,row] of Object.entries(data)){
    if(!validDate(date)||date>localISO()||!row||typeof row!=="object")throw Error("Date de mesure invalide");
    const entry={};
    for(const [k,v] of Object.entries(row)){
      if(!radarManual.has(k)||!Number.isFinite(v)||v<0||v>9999||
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
    for(const [k,v] of Object.entries(row))put(k,v,date);
  for(const d of days){
    put("waist",d.waist,d.date);
    if(profile.height&&d.weight)put("bmi",d.weight/(+profile.height/100)**2,d.date);
    if(validSleepMinutes(d.sleepMinutes))put("sleep",d.sleepMinutes/60,d.date);
    if(d.closed)put("wine",d.wine,d.date);
  }
  if(current&&profile.smoking)put("smoke",Number(profile.smoking==="Fumeur actuel"),until);
  return result;
}
function radarSVG(now,old,demo){
  const pt=(i,v)=>[245+147*v*Math.sin(i*Math.PI/6),197-147*v*Math.cos(i*Math.PI/6)];
  const coords=(p)=>p.map(n=>n.toFixed(2)).join(",");
  const colors=demo?["#df4545","#ed7770","#eac08a","#76be9b","#299e81"]:["#e1edf8","#d8eaf6","#c9e6ee","#b3e1dc","#96d4c8"];
  let s='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 490 394" role="img" aria-label="Profil sur douze axes. Valeurs détaillées sous le graphique." style="width:100%;display:block"><defs><radialGradient id="mhRad">'+colors.map((c,i)=>'<stop offset="'+[0,32,57,80,100][i]+'%" stop-color="'+c+'"/>').join("")+'</radialGradient></defs><circle cx="245" cy="197" r="147" fill="url(#mhRad)"/>';
  for(const r of [1,2,3])s+='<circle cx="245" cy="197" r="'+r*36.75+'" fill="none" stroke="white" stroke-width="1.4"/>';
  radarAxes.forEach(([k,name],i)=>{
    const [x,y]=pt(i,1.062);
    const a=i===0||i===6?"middle":i<6?"start":"end";
    s+='<polyline points="245,197 '+coords(pt(i,1))+'" stroke="#173a46" stroke-opacity=".38"/><text font-family="Arial,sans-serif" font-size="17" font-weight="600" fill="#163e44" text-anchor="'+a+'" x="'+x+'" y="'+(y+(i===0?-4:i===6?15:6))+'">'+name+'</text>';
  });
  for(const [values,color,prev] of [[old,demo?"white":"#59667a",true],[now,"#143e79",false]]){
    const points=radarAxes.map(([k,,,max],i)=>values[k]?pt(i,.07+.93*Math.min(1,values[k].v/max)):null);
    points.forEach((p,i)=>{
      const q=points[(i+1)%12];
      if(p&&q)s+='<polyline points="'+coords(p)+' '+coords(q)+'" fill="none" stroke="'+color+'" stroke-width="'+(prev?2.5:3.2)+'" '+(prev?'stroke-dasharray="5 4"':'')+'/>';
    });
    points.forEach(p=>{if(p)s+='<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+(prev?5:5.5)+'" fill="'+color+'" stroke="white" stroke-width="1.8"/>';});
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
  .mh-radar .parts{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(310px,1fr);align-items:center;gap:20px}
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
  .mh-radar summary{cursor:pointer;font-weight:700;padding:12px 0}
  .mh-radar form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr));gap:12px;align-items:end}
  .mh-radar label{display:grid;gap:4px;font-size:14px}
  .mh-radar form input{width:100%;font-size:16px}
  .mh-radar .msg{font-weight:600}
  @media(max-width:1010px){.mh-radar .parts{grid-template-columns:minmax(0,1fr);gap:8px}}
  @media(max-width:520px){.mh-radar .tools{font-size:13px}.mh-radar .read{font-size:12px}.mh-radar .plot{width:calc(100% + 12px);margin-left:-6px}}
  </style>
  <h2>Mon profil cardiovasculaire</h2>
  <div class="tools"><select aria-label="Comparer avec une date passée"><option value="30">Il y a 30 jours</option><option value="90" selected>Il y a 90 jours</option><option value="180">Il y a 180 jours</option><option value="365">Il y a 365 jours</option></select>
  <button type="button" aria-pressed="false">Voir la démo</button></div>
  <p class="msg" role="status"></p>
  <div class="parts"><div><div class="plot"></div><div class="keys"></div></div><div class="readings"></div></div>
  <details><summary>Ajouter ou corriger mes mesures</summary>
  <p>Choisis la date du relevé. Effacer une valeur puis enregistrer la retire de cette date.</p>
  <form><label>Date du relevé<input name="date" type="date" required max="${localISO()}" value="${localISO()}"></label>
  ${radarAxes.filter(([k])=>radarManual.has(k)).map(([k,,title])=>'<label>'+title+'<input type="number" inputmode="decimal" step="any" min="0" name="'+k+'"></label>').join("")}
  <button type="submit">Enregistrer</button></form><p role="status" class="saved"></p></details>
  <details><summary>Comment lire le graphique ?</summary><p>Chaque axe part de zéro et augmente vers le bord. Une valeur plus élevée ne signifie pas forcément une amélioration. Les limites graphiques ne sont pas des objectifs médicaux. Les dépassements sont affichés au bord, avec la valeur exacte dans le tableau.</p>
  <p>Dernière valeur disponible à chaque date, sans moyenne. Le tour de taille, le sommeil, le vin des journées clôturées et le poids viennent du journal. L’IMC utilise la taille actuelle du profil. Le tabagisme actuel est affiché sans historique. Les axes vides restent sans point.</p>
  <p>Échelles maximales · ${radarAxes.map(([k,,title,max])=>title+' ('+max+')').join(' · ')}. Tabac 0 = non, 1 = oui.</p></details>`;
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
    const count=Object.keys(now).length, compare=Object.keys(old).length>0;
    toggle.textContent=demo?"Mes données":"Voir la démo";
    toggle.setAttribute("aria-pressed",String(demo));period.disabled=demo;
    el(".msg").textContent=demo?"Démonstration · Données fictives, sans valeur clinique.":count?count+" axes sur 12 renseignés · Plus loin du centre = valeur plus élevée, pas forcément meilleure.":"Aucune mesure disponible. Ajoute tes mesures ci-dessous ou complète ton profil.";
    el(".plot").innerHTML=demo?radarSVG(sample([83,91,88,53,78,97,88,64,108,78,84,62]),sample([69,82,77,43,65,70,75,45,108,62,75,53]),true):radarSVG(now,old,false);
    el(".keys").innerHTML='<strong style="color:#143e79">━ Actuel</strong>'+(demo||compare?'<span>┄ Il y a '+(demo?90:period.value)+' jours</span>':'');
    const cell=(r,k)=>r?'<span><b>'+(k==="smoke"?(r.v?"Oui":"Non"):r.v.toLocaleString("fr-CH",{maximumFractionDigits:2}))+'</b><small>'+(k==="smoke"?"Profil":r.date.split("-").reverse().join("."))+'</small></span>':'<span>—</span>';
    el(".readings").innerHTML=demo?'<p>Les deux tracés illustrent la maquette. Aucune donnée fictive n’est enregistrée.</p>':'<div class="read"><b>Mesure</b><span>Actuel</span><span>J−'+period.value+'</span></div>'+radarAxes.map(([k,,title])=>'<div class="read"><div>'+title+'</div>'+cell(now[k],k)+cell(old[k],k)+'</div>').join("")+'<p>La colonne J−'+period.value+' montre uniquement les relevés antérieurs distincts.</p>';
  }
  toggle.onclick=()=>{demo=!demo;redraw();};
  period.onchange=redraw;date.onchange=fill;
  form.onsubmit=async e=>{
    e.preventDefault();
    const row={},day=date.value;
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
