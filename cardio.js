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
      persistSettings();refresh();
    }catch(err){alert(err.message);field.value=state.settings.profile?.[field.name]||"";}
  };
  refresh();
}
