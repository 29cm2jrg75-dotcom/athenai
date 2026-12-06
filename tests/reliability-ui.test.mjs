import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState} from '../dist/seed.mjs';
import {createReliabilityPanel,RELIABILITY_LABELS} from '../dist/reliability-ui.mjs';
import {getProgressSummary} from '../dist/progress.mjs';

const AT='2030-02-01T12:00:00.000Z';
const esc=value=>String(value??'').replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function harness({defer=false,accept=true,rootRerender=false}={}) {
 let state=createInitialState(),revision=3,authoritativeRevision=3,confirmed=true,count=0,pending=null;
 const notifications=[],openTasks=[],changes=[];
 const fields={taskId:{value:'HND-004',selectedOptions:[{dataset:{revision:'1'}}]},costStatus:{value:'unknown'},costUsd:{value:''},costSource:{value:'fixture:manual-synthetic'},holdThreshold:{value:'2'},note:{value:''},uncertainty:{value:''},independent:{checked:false},reviewerId:{value:''},reference:{value:''},purpose:{value:''}};
 const form={querySelector(selector){return fields[selector.match(/name="([^"]+)"/)?.[1]] ?? null;}};
 const button=action=>({dataset:{action},disabled:false,closest(){return form;}});
 const panel=createReliabilityPanel({getState:()=>state,now:()=>AT,uid:prefix=>prefix+'-'+(++count),esc,icon:()=>'',notify:(message,error)=>notifications.push({message,error}),openTask:id=>openTasks.push(id),getStorageStatus:()=>({revision,authoritativeRevision,confirmed}),change:async(mutator,message)=>{
  changes.push({message});
  if(defer)await new Promise(resolve=>{pending=resolve;});
  if(!accept){if(rootRerender)panel.render();return false;}
  const next=structuredClone(state),result=mutator(next);state=result ?? next;revision++;authoritativeRevision=revision;
  // Root only announces after its persistence and readback boundary succeeds.
  notifications.push({message,error:false});return true;
 }});
 panel.render();
 return {panel,fields,button,notifications,openTasks,changes,get state(){return state;},replaceState:value=>{state=value;},setStorage:value=>{({revision=revision,authoritativeRevision=authoritativeRevision,confirmed=confirmed}=value);},release:()=>pending?.()};
}

test('panel renders an owner read model, explicit synthetic limits and unknown money',()=>{
 const h=harness(),before=JSON.stringify(h.state),html=h.panel.render();
 assert.ok(html.includes(RELIABILITY_LABELS.title));assert.ok(html.includes(RELIABILITY_LABELS.boundary));assert.ok(html.includes(RELIABILITY_LABELS.noConfirmation));assert.ok(html.includes(RELIABILITY_LABELS.noHistory));
 assert.ok(html.includes('name="costStatus"'));assert.ok(html.includes('value="unknown"'));assert.ok(html.includes('>Неизвестно<'));
 assert.equal(h.changes.length,0);assert.equal(JSON.stringify(h.state),before);
 const compact=h.panel.renderOverview();assert.equal((compact.match(/class="reliability-owner-item/g)||[]).length,3);assert.ok(compact.includes('data-action="reliability-open"'));
});

test('a record is a synthetic baseline and subsequent clicks reach the configured HOLD',async()=>{
 const h=harness();
 for(let i=0;i<3;i++){h.panel.render();await h.panel.handleAction(h.button('reliability-record'));}
 const summary=getProgressSummary(h.state);assert.equal(summary.passes.length,3);assert.equal(summary.passes[0].baseline,true);assert.equal(summary.passes.at(-1).assessment.mode,'HOLD');
 assert.equal(summary.costs.totalUsd,null);assert.equal(h.changes.length,3);assert.equal(h.notifications.filter(item=>item.error).length,0);
 assert.ok(h.panel.render().includes('mode-HOLD'));assert.ok(h.panel.render().includes(RELIABILITY_LABELS.noDeltaDecision));
});

test('missing numeric input is not converted into a measured zero and form contents remain',async()=>{
 const h=harness();h.fields.costStatus.value='measured';h.fields.costUsd.value='';h.fields.note.value='Keep this input';
 await h.panel.handleAction(h.button('reliability-record'));
 assert.equal(h.changes.length,0);assert.equal(h.state.progress,undefined);assert.equal(h.fields.note.value,'Keep this input');assert.equal(h.notifications.at(-1).error,true);
 h.fields.costStatus.value='unknown';h.fields.costUsd.value='1';await h.panel.handleAction(h.button('reliability-record'));assert.equal(h.changes.length,0);
});

test('explicit measurement of zero is distinct from an unknown cost',async()=>{
 const h=harness();h.fields.costStatus.value='measured';h.fields.costUsd.value='0';
 await h.panel.handleAction(h.button('reliability-record'));
 assert.equal(h.state.progress.passes[0].cost.usd,0);assert.equal(h.state.progress.passes[0].cost.status,'measured');
 assert.equal(h.state.progress.passes[0].cost.provenance,'synthetic');
});

test('duplicate clicks during async persistence produce one journal write',async()=>{
 const h=harness({defer:true}),button=h.button('reliability-record');const first=h.panel.handleAction(button);await flush();
 assert.equal(button.disabled,true);await h.panel.handleAction(h.button('reliability-record'));assert.equal(h.changes.length,1);
 h.release();await first;assert.equal(h.state.progress.passes.length,1);assert.equal(button.disabled,false);
});

test('a rejected write leaves the form intact and never announces a saved result',async()=>{
 const h=harness({accept:false,rootRerender:true});h.fields.note.value='Unsaved input';h.fields.costSource.value='Keep this source';h.fields.costStatus.value='estimated';h.fields.costUsd.value='0.25';
 const before=JSON.stringify(h.state);await h.panel.handleAction(h.button('reliability-record'));
 assert.equal(JSON.stringify(h.state),before);assert.equal(h.fields.note.value,'Unsaved input');assert.equal(h.notifications.filter(item=>!item.error).length,0);
 const html=h.panel.render();assert.ok(html.includes('>Unsaved input</textarea>'));assert.ok(html.includes('value="Keep this source"'));assert.ok(html.includes('<option value="estimated" selected>'));assert.ok(html.includes('value="0.25"'));
});

test('unknown or changed storage revision blocks a write and keeps synthetic source data',async()=>{
 const h=harness();h.setStorage({authoritativeRevision:4});
 await h.panel.handleAction(h.button('reliability-record'));assert.equal(h.changes.length,0);assert.equal(h.notifications.at(-1).message,RELIABILITY_LABELS.storageChanged);
 h.setStorage({authoritativeRevision:3,confirmed:false});await h.panel.handleAction(h.button('reliability-suite'));assert.equal(h.changes.length,0);
});

test('a task revision changed since rendering cannot receive a pass with old form selection',async()=>{
 const h=harness(),state=structuredClone(h.state);state.tasks.find(item=>item.task_id==='HND-004').revision=2;h.replaceState(state);
 await h.panel.handleAction(h.button('reliability-record'));assert.equal(h.state.progress,undefined);assert.equal(h.notifications.at(-1).error,true);
});

test('an independent check cannot be recorded before its baseline and does not change task fields',async()=>{
 const h=harness(),before=JSON.stringify(h.state.tasks);h.fields.independent.checked=true;h.fields.reviewerId.value='guardian';h.fields.reference.value='fixture:unavailable';h.fields.purpose.value='A synthetic question';
 await h.panel.handleAction(h.button('reliability-record'));assert.equal(h.changes.length,0);assert.equal(h.notifications.at(-1).message,RELIABILITY_LABELS.baselineFirst);assert.equal(JSON.stringify(h.state.tasks),before);
});

test('suite action persists only a bounded report and does not execute or replace registry tasks',async()=>{
 const h=harness(),before=JSON.stringify(h.state.tasks);
 await h.panel.handleAction(h.button('reliability-suite'));
 assert.equal(h.state.progress.suiteRuns.length,1);assert.equal(h.state.progress.suiteRuns[0].synthetic,true);assert.equal(h.state.progress.suiteRuns[0].boundary,'simulation-only');assert.equal(JSON.stringify(h.state.tasks),before);
 assert.ok(h.panel.render().includes(RELIABILITY_LABELS.suiteBound));
});

test('render escapes untrusted task titles, reasons, uncertainty, source and report detail',async()=>{
 const h=harness(),markup='<img src=x onerror=syntheticFailure()>',state=structuredClone(h.state);
 state.tasks[0].title=markup;state.tasks.find(item=>item.status==='blocked').block_reason=markup;h.replaceState(state);h.fields.note.value=markup;h.fields.uncertainty.value=markup;h.fields.costSource.value=markup;
 await h.panel.handleAction(h.button('reliability-record'));h.panel.render();await h.panel.handleAction(h.button('reliability-suite'));
 const altered=structuredClone(h.state);altered.progress.suiteRuns[0].cases[0].detail=markup;altered.progress.suiteRuns[0].scenario[0].detail=markup;h.replaceState(altered);
 const html=h.panel.render();assert.equal(html.includes(markup),false);assert.ok(html.includes('&lt;img src=x onerror=syntheticFailure()&gt;'));assert.equal(html.includes('<script'),false);
});

test('task links open only existing IDs and leave navigation to the root router',async()=>{
 const h=harness();assert.equal(await h.panel.handleAction({dataset:{action:'reliability-task',taskId:'HND-004'}}),true);assert.deepEqual(h.openTasks,['HND-004']);
 await h.panel.handleAction({dataset:{action:'reliability-task',taskId:'MISSING'}});assert.equal(h.openTasks.length,1);
 assert.equal(await h.panel.handleAction({dataset:{action:'reliability-open'}}),false);assert.equal(await h.panel.handleAction({dataset:{action:'elsewhere'}}),false);
});
