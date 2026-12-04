'use strict';

// A Memory Without an Owner — MPE 1.4 Memory Ecology
// Installs configurable time, forgetting and spontaneous traces.
// Works on the current MPE 1.3+ source. Does NOT reset memory.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = __dirname;
const files = ['mpe-core.js', 'mpe05.js', 'server.js'];
const edits = Object.fromEntries(files.map(n => [n, fs.readFileSync(path.join(root,n),'utf8')]));
if (edits['mpe-core.js'].includes('function memoryEcologySettings()')) {
  throw Error('MPE 1.4 is already installed. No files changed.');
}
function change(file, old, updated) {
  const s = edits[file];
  if (!s.includes(old) || s.indexOf(old)!==s.lastIndexOf(old)) {
    throw Error('Expected exactly one matching source block in '+file+': '+old.slice(0,80));
  }
  edits[file]=s.replace(old,updated);
}

// 1. The memory advances in configurable *simulated days per real day*.
// Preserve all previous state; the new settings affect only future events.
const oldEvolve=`function evolve() {
  const t = now();
  const elapsed = Math.min(3650, Math.max(0, t - memory.last) / 60000);
  memory.last = t;
  if (elapsed > 0.0001) advance(elapsed);
}`;
const newEvolve=`const ECOLOGY_DEFAULTS = Object.freeze({
  timeRate: 4, spontaneous: 'gentle', forgetting: 'natural'
});

function memoryEcologySettings() {
  const saved = memory.ecology || {};
  return {
    timeRate: Number.isFinite(saved.timeRate) && saved.timeRate >= 0 && saved.timeRate <= 12
      ? saved.timeRate : ECOLOGY_DEFAULTS.timeRate,
    spontaneous: ['off','low','gentle','active'].includes(saved.spontaneous)
      ? saved.spontaneous : ECOLOGY_DEFAULTS.spontaneous,
    forgetting: ['natural','slow','pause'].includes(saved.forgetting)
      ? saved.forgetting : ECOLOGY_DEFAULTS.forgetting
  };
}

function spawnAutonomous(realDays) {
  const settings = memoryEcologySettings();
  const rates = {off:0, low:0.3, gentle:0.85, active:1.75};
  const rate = rates[settings.spontaneous];
  if (!rate || realDays <= 0) return;

  const visible = memory.nodes.filter(n => !n.anchor && n.ready <= memory.days).length;
  const density = visible >= 30 ? 0.08 : visible >= 16 ? 0.3 : visible >= 8 ? 0.65 : 1;
  const expected = Math.min(8, realDays * rate * density);
  if (expected <= 0) return;

  // Poisson events: irregular intervals and occasional silent days.
  const threshold = Math.exp(-expected);
  let product = 1, count = 0;
  do { product *= random(); count++; } while (product > threshold && count <= 9);
  const arrivals = Math.min(8, count - 1);

  for (let i=0; i<arrivals && memory.nodes.length < 475; i++) {
    const n = {
      x: rnd(0.06,0.94), y:rnd(0.06,0.94),
      s: rnd(0.24,0.55), p:rnd(0.18,0.55), h:rnd(0,360),
      anchor:false, echo:false, autonomous:true,
      ready: memory.days + rnd(0.15,1.8)
    };
    memory.nodes.push(n);
    memory.autonomousGenerated = (memory.autonomousGenerated || 0) + 1;
    stampDeep(n.x,n.y,0.018+n.p*0.025,0.05);
  }
}

function evolve() {
  const t = now();
  const realDays = Math.min(14, Math.max(0, t - memory.last) / 86400000);
  // Update timestamp even if time is paused. Never catch up paused time later.
  memory.last = t;
  const simDays = realDays * memoryEcologySettings().timeRate;
  if (simDays > 0.000001) advance(simDays);
  spawnAutonomous(realDays);
}

function setEcology(next) {
  if (!next || typeof next !== 'object' || Array.isArray(next) ||
      !Number.isInteger(next.timeRate) || next.timeRate < 0 || next.timeRate > 12 ||
      !['off','low','gentle','active'].includes(next.spontaneous) ||
      !['natural','slow','pause'].includes(next.forgetting) ||
      Object.keys(next).sort().join(',') !== 'forgetting,spontaneous,timeRate') {
    throw Error('invalid_ecology_settings');
  }
  // Apply elapsed time under the *old* settings before changing them.
  evolve();
  memory.ecology = {timeRate:next.timeRate,spontaneous:next.spontaneous,forgetting:next.forgetting};
}
`;
change('mpe-core.js',oldEvolve,newEvolve);
change('mpe-core.js',
`  const decay = [0.7, 0.85, 1.2, 1.5, 0.9][memory.weather];`,
`  const ecologyForgetting = memoryEcologySettings().forgetting;
  const forgettingFactor = ecologyForgetting === 'pause' ? 0 : ecologyForgetting === 'slow' ? 0.35 : 1;
  const decay = [0.7, 0.85, 1.2, 1.5, 0.9][memory.weather] * forgettingFactor;`);
change('mpe-core.js',
`  for (let i = 0; i < Math.min(18, Math.floor(available.length / 5)); i++) {`,
`  for (let i = 0; i < (ecologyForgetting === 'pause' ? 0 : Math.min(18, Math.floor(available.length / 5))); i++) {`);
change('mpe-core.js',
`    regenerations: memory.regenerations,
    echoes: memory.nodes.filter(n => n.echo && n.ready <= memory.days).length,`,
`    regenerations: memory.regenerations,
    autonomousGenerated: memory.autonomousGenerated || 0,
    ecology: memoryEcologySettings(),
    echoes: memory.nodes.filter(n => n.echo && n.ready <= memory.days).length,`);
change('mpe-core.js',
`  currentState,
  tick,
  offer,`,
`  currentState,
  tick,
  setEcology,
  offer,`);

// 2. Atomic persistence through existing MySQL transactions.
change('mpe05.js',
`  } else if (action === 'tick') {
    e.tick();`,
`  } else if (action === 'ecology') {
    e.setEcology(value);
  } else if (action === 'tick') {
    e.tick();`);
change('mpe05.js',
`    regenerations: d.regenerations,
    visible: d.visible,`,
`    regenerations: d.regenerations,
    autonomousGenerated: d.autonomousGenerated,
    ecology: d.ecology,
    visible: d.visible,`);

// 3. Studio only. Existing public form/artwork remain unchanged.
const controls=`
<div style="margin-top:22px;border-top:1px solid #506b77;padding-top:16px">
  <p><strong>MPE 1.4 — Memory Ecology</strong></p>
  <label for="ecoRate">Simulated days per real day (0–12)</label>
  <input id="ecoRate" type="number" min="0" max="12" step="1" value="4">
  <label for="ecoSpontaneous">Spontaneous memory activity</label>
  <select id="ecoSpontaneous"><option value="off">Off</option><option value="low">Low</option><option value="gentle" selected>Gentle</option><option value="active">Active</option></select>
  <label for="ecoForgetting">Forgetting</label>
  <select id="ecoForgetting"><option value="natural" selected>Natural</option><option value="slow">Slow</option><option value="pause">Pause fading</option></select>
  <p style="color:#aebdc5;font-size:12px">New settings only affect the future. Memory is never reset. Autonomous events do not count as participant offerings.</p>
  <button id="ecoRead" class="secondary">Read Ecology</button>
  <button id="ecoSave">Save Ecology</button>
</div>
`;
change('server.js', '<pre id="result">Ready.</pre>',controls+'<pre id="result">Ready.</pre>');
change('server.js',
`button:disabled { opacity: .5; cursor: default; }`,
`button:disabled { opacity: .5; cursor: default; }
select { width:100%;padding:12px;border:1px solid #506b77;border-radius:8px;background:#0c1924;color:#eee8df; }`);
const jsControls=`
async function ecologyAction(save) {
  const secret=document.getElementById('key').value;
  document.getElementById('key').value='';
  buttons.forEach(b=>b.disabled=true);
  output.textContent='Contacting memory ecology…';
  try {
    const settings={
      timeRate:Number(document.getElementById('ecoRate').value),
      spontaneous:document.getElementById('ecoSpontaneous').value,
      forgetting:document.getElementById('ecoForgetting').value
    };
    const response=await fetch(save?'/api/ecology/set':'/api/ecology/view',{
      method:'POST',cache:'no-store',
      headers:{'X-MPE-Admin-Key':secret,'Content-Type':'application/json'},
      body:save?JSON.stringify(settings):'{}'
    });
    const result=await response.json();
    output.textContent=JSON.stringify(result,null,2);
    if(response.ok && result.ecology){
      document.getElementById('ecoRate').value=result.ecology.timeRate;
      document.getElementById('ecoSpontaneous').value=result.ecology.spontaneous;
      document.getElementById('ecoForgetting').value=result.ecology.forgetting;
    }
  } catch(e){output.textContent='Ecology request failed: '+e.message;}
  finally{buttons.forEach(b=>b.disabled=false);}
}
document.getElementById('ecoRead').onclick=()=>ecologyAction(false);
document.getElementById('ecoSave').onclick=()=>ecologyAction(true);
`;
change('server.js',
`document.getElementById('read').onclick =`,
jsControls+`\ndocument.getElementById('read').onclick =`);
const api=`
  // All ecology controls are administrator-only. Public memory endpoints unchanged.
  if (p === '/api/ecology/view' || p === '/api/ecology/set') {
    if (req.method !== 'POST') return json(res,405,{error:'method_not_allowed'});
    if (!sameOrigin(req)) return json(res,403,{error:'origin_rejected'});
    if (!authorized(req)) return json(res,401,{error:'admin_key_required'});
    if (p === '/api/ecology/view') {
      try {
        const state=await mpe05.read();
        if(!state) return json(res,503,{error:'not_initialized'});
        const report=mpe05.summary(state);
        return json(res,200,{ecology:report.ecology,revision:report.revision,days:report.days,visible:report.visible,autonomousGenerated:report.autonomousGenerated,offers:report.offers});
      } catch(e){console.error('Ecology read:',e.code||e.message);return json(res,503,{error:'ecology_unavailable'});}
    }
    let body='',tooLarge=false;
    req.on('data',chunk=>{if(tooLarge)return;if(Buffer.byteLength(body)+chunk.length>512){tooLarge=true;return;}body+=chunk.toString('utf8');});
    req.on('end',async()=>{
      if(tooLarge)return json(res,413,{error:'request_too_large'});
      let settings;
      try{settings=JSON.parse(body);}catch{return json(res,400,{error:'invalid_json'});}
      if(!settings || typeof settings!=='object' || Array.isArray(settings) ||
         !Number.isInteger(settings.timeRate) || settings.timeRate<0 || settings.timeRate>12 ||
         !['off','low','gentle','active'].includes(settings.spontaneous) ||
         !['natural','slow','pause'].includes(settings.forgetting) ||
         Object.keys(settings).sort().join(',')!=='forgetting,spontaneous,timeRate'){
        return json(res,400,{error:'invalid_ecology_settings'});
      }
      try{
        const state=await mpe05.change('ecology',settings);
        const report=mpe05.summary(state);
        return json(res,200,{saved:true,ecology:report.ecology,revision:report.revision,days:report.days,visible:report.visible,autonomousGenerated:report.autonomousGenerated});
      }catch(e){console.error('Ecology save:',e.code||e.message);return json(res,503,{error:'ecology_save_failed'});}
    });
    return;
  }

`;
change('server.js',
`  if (req.method === 'GET' && p === '/api/test/marker') {`,
api+`  if (req.method === 'GET' && p === '/api/test/marker') {`);
change('server.js',`version: '1.2.0-experiment'`,`version: '1.4.0-ecology'`);

// Validate entire script and embedded Studio JavaScript, then commit changes to disk.
for (const n of files) new vm.Script(edits[n],{filename:n});
const embedded=edits['server.js'].match(/<script>([\s\S]*?)<\/script>/);
if(!embedded)throw Error('Studio script not found');
new vm.Script(embedded[1],{filename:'studio-inline.js'});
for(const n of files){
  fs.copyFileSync(path.join(root,n),path.join(root,n+'.before-mpe14'));
}
for(const n of files)fs.writeFileSync(path.join(root,n),edits[n]);
console.log('MPE 1.4 Memory Ecology installed.');
console.log('Studio controls: time, forgetting, spontaneous activity.');
console.log('Existing artwork, source forms, MySQL data and receipts untouched.');
console.log('DEFAULT: 4 simulated days / real day, gentle spontaneous, natural forgetting.');
