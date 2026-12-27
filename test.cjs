const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
process.chdir(__dirname);
const read=f=>fs.readFileSync(f,"utf8");
const ctx=vm.createContext({assert,document:{querySelector:()=>null}});
for(const f of ["menus.js","programme.js","cardio.js","app.js"])
  vm.runInContext(read(f).split('$$(".nav").forEach(b=>b.onclick')[0],ctx);
vm.runInContext(`
state.settings=defaults();
const profile=validateProfile({country:"Suisse",height:"175",smoking:"Jamais"});
state.settings.profile=profile;
const day=freshDay(localISO(),state.settings);
const legacy={format:"MyHealth",version:4,days:[day],settings:defaults()};
assert.deepEqual(validateBackup(legacy).settings.profile,profile);
const v2={format:"MyHealthV2",version:1,days:[day],settings:state.settings};
assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(v2))).settings.profile,profile);
assert.equal(validateBackup(legacy).days[0].scoreVersion,4);
assert.throws(()=>validateProfile({height:"999"}));
assert.throws(()=>validateProfile({birth:"2023-02-29"}));
assert.throws(()=>validateBackup({...v2,days:[day,day]}));
`,ctx);
const handlers={},removed=[];
vm.runInNewContext(read('sw.js'),{self:{addEventListener:(k,v)=>handlers[k]=v,clients:{claim(){}}},caches:{keys:async()=>["myhealth-v1.3.0b","mhv2-old","other"],delete:k=>removed.push(k)}});
handlers.activate({waitUntil:p=>p.then(()=>{assert.deepEqual(removed,["mhv2-old"]);console.log("Tests OK")})});
assert.match(read("db.js"),/indexedDB.open\("MyHealthV2"/);
