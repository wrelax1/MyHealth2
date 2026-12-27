"use strict";

function chartPeriodKey(date,period){
  return period==="month"?date.slice(0,7):period==="week"?addDays(date,-((weekday(date)+6)%7)):date;
}
function nextChartPeriod(key,period){
  if(period==="month"){
    const date=new Date(key+"-01T12:00:00Z");
    date.setUTCMonth(date.getUTCMonth()+1);
    return date.toISOString().slice(0,7);
  }
  return addDays(key,period==="week"?7:1);
}

function aggregate(days,period,{today=localISO(),start=null,priorWeight=null}={}){
  const groups=new Map();
  for(const d of days){
    if(d.date>today||(start&&d.date<start))continue;
    const key=chartPeriodKey(d.date,period);
    if(!groups.has(key))groups.set(key,{key,w:[],s:[],provisional:false});
    const g=groups.get(key);
    if(Number.isFinite(d.weight)){
      g.w.push(d.weight);
      if(!d.closed)g.provisional=true;
    }
    const score=scoreForHistory(d);
    if(score!==null)g.s.push(score);
  }
  const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
  const known=[...groups.values()].sort((a,b)=>a.key.localeCompare(b.key)).filter(g=>g.w.length||g.s.length);
  const hasPrior=Boolean(start)&&Number.isFinite(priorWeight);
  if(!known.length&&!hasPrior)return [];
  const hasWeight=hasPrior||known.some(g=>g.w.length);
  const result=[];
  let key=hasPrior?chartPeriodKey(start,period):known[0].key;
  const last=hasWeight?chartPeriodKey(today,period):known.at(-1).key;
  while(key<=last){
    const g=groups.get(key)||{key,w:[],s:[],provisional:false};
    result.push({
      key,
      weight:mean(g.w),
      score:mean(g.s),
      weights:g.w.length,
      scores:g.s.length,
      weightProvisional:g.provisional,
      // Référence visuelle avant la période, jamais une nouvelle mesure.
      referenceWeight:!result.length&&hasPrior&&!g.w.length?priorWeight:null
    });
    key=nextChartPeriod(key,period);
  }
  return result;
}

function periodLabel(key,period){
  if(period==="month")return new Date(key+"-15T12:00:00").toLocaleDateString("fr-CH",{month:"short",year:"2-digit"});
  const s=new Date(key+"T12:00:00").toLocaleDateString("fr-CH",{day:"2-digit",month:"2-digit"});
  return period==="week"?"Sem. "+s:s;
}

function weightSeries(data){
  // Seuls les points réellement mesurés (ou moyennes de mesures) portent un marqueur.
  const points=[],segments=[];
  let previous=null;
  for(let i=0;i<data.length;i++){
    const d=data[i],actual=Number.isFinite(d.weight);
    if(!actual&&!Number.isFinite(d.referenceWeight))continue;
    const point={i,value:actual?d.weight:d.referenceWeight,actual,provisional:!actual||Boolean(d.weightProvisional)};
    if(previous){
      segments.push({
        from:previous,to:point,
        dashed:previous.provisional||point.provisional||i>previous.i+1
      });
    }
    if(actual)points.push(point);
    previous=point;
  }
  // Prolongement horizontal uniquement après le dernier point connu.
  if(previous&&previous.i<data.length-1){
    segments.push({
      from:previous,to:{i:data.length-1,value:previous.value,actual:false,provisional:true},
      dashed:true
    });
  }
  return {points,segments,singleReference:data.length===1&&!points.length&&previous?previous.value:null};
}

function drawChart(canvas,data,period){
  const rect=canvas.getBoundingClientRect(), w=Math.max(1,rect.width), h=Math.max(1,rect.height), scale=window.devicePixelRatio||1;
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);const c=canvas.getContext("2d");c.scale(scale,scale);
  const left=46,right=w-40,top=18,bottom=h-39;const red="#c62828",green="#39836c",gray="#61746e";
  if(!data.length){c.fillStyle=gray;c.font="14px system-ui";c.textAlign="center";c.fillText("Aucune donnée à afficher",w/2,h/2);return;}
  const weights=data.flatMap(d=>[d.weight,d.referenceWeight]).filter(Number.isFinite);
  let lo=weights.length?Math.floor(Math.min(...weights)-.5):0,hi=weights.length?Math.ceil(Math.max(...weights)+.5):4;
  if(hi-lo<2){hi+=1;lo-=1;}
  const x=i=>data.length===1?(left+right)/2:left+(right-left)*i/(data.length-1);
  const yw=v=>bottom-(v-lo)/(hi-lo)*(bottom-top),ys=v=>bottom-v/10*(bottom-top);
  c.font="11px system-ui";
  for(let i=0;i<=5;i++){const y=bottom-(bottom-top)*i/5;c.strokeStyle="#dce5de";c.lineWidth=1;c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.textAlign="right";c.fillStyle=red;if(weights.length)c.fillText((lo+(hi-lo)*i/5).toFixed(1),left-7,y+4);c.textAlign="left";c.fillStyle=green;c.fillText(String(i*2),right+7,y+4);}
  c.fillStyle=red;c.textAlign="left";c.fillText("kg",2,10);c.fillStyle=green;c.textAlign="right";c.fillText("/10",w-3,10);

  const series=weightSeries(data);
  const radius=data.length>40?2:3.4;
  c.strokeStyle=red;c.fillStyle=red;c.lineWidth=2.5;c.lineJoin="round";
  // Regrouper les segments adjacents de même style pour garder les pointillés continus.
  let previous=null,style=null;
  for(const segment of series.segments){
    if(style!==segment.dashed||!previous||previous.i!==segment.from.i){
      if(style!==null)c.stroke();
      c.setLineDash(segment.dashed?[5,4]:[]);
      c.beginPath();c.moveTo(x(segment.from.i),yw(segment.from.value));
      style=segment.dashed;
    }
    c.lineTo(x(segment.to.i),yw(segment.to.value));
    previous=segment.to;
  }
  if(style!==null)c.stroke();
  if(series.singleReference!==null){
    c.setLineDash([5,4]);c.beginPath();
    c.moveTo(left,yw(series.singleReference));c.lineTo(right,yw(series.singleReference));c.stroke();
  }
  c.setLineDash([]);
  for(const point of series.points){
    c.beginPath();c.arc(x(point.i),yw(point.value),radius,0,2*Math.PI);
    if(point.provisional){
      c.fillStyle="#fff";c.fill();c.strokeStyle=red;c.lineWidth=1.5;c.stroke();
    }else{
      c.fillStyle=red;c.fill();
    }
  }

  // La courbe des notes reste inchangée, sans interpolation des jours manquants.
  function plot(key,y,color){c.strokeStyle=color;c.fillStyle=color;c.lineWidth=2.5;c.lineJoin="round";c.beginPath();let last=false;data.forEach((p,i)=>{if(p[key]===null){last=false;return;}if(last)c.lineTo(x(i),y(p[key]));else c.moveTo(x(i),y(p[key]));last=true;});c.stroke();for(let i=0;i<data.length;i++){if(data[i][key]===null)continue;c.beginPath();c.arc(x(i),y(data[i][key]),radius,0,2*Math.PI);c.fill();}}
  plot("score",ys,green);

  const labels=Math.max(2,Math.floor((right-left)/70)),stride=Math.max(1,Math.ceil((data.length-1)/(labels-1)));c.textAlign="center";c.fillStyle=gray;
  data.forEach((d,i)=>{if(i%stride===0||i===data.length-1){if(i!==data.length-1&&data.length-1-i<stride/2)return;c.fillText(periodLabel(d.key,period),x(i),bottom+20);}});
}
