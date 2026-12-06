import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createTask,attemptHandoff} from '../dist/core.mjs';
import {validatePublicWorkspace} from '../dist/public-demo.mjs';

const at='2030-01-15T12:00:00.000Z';
const stamp=attempt=>({...attempt,created_at:at});
const task=(task_id='TEST-ORDER',revision=1)=>createTask({
  task_id,revision,title:'Учебный порядок истории',scope:'Читать синтетический образец.',
  knowledge:'confirmed',status:'assigned',created_at:at,updated_at:at,
  acceptance_criteria:[{criterion_id:'AC-1',text:'Описаны поля.',met:false,evidence_ids:[]}],
});
function fixture(){
  const r1=task(),r2={...r1,revision:2},r3={...r1,revision:3};
  const h1=stamp(attemptHandoff(r1).attempt);
  const h2=stamp(attemptHandoff(r2,{handoffs:[h1],priorAttemptId:h1.attempt_id,retryReason:'Учебное уточнение.'}).attempt);
  return {r1,r2,r3,h1,h2};
}
const workspace=(tasks,handoffs)=>({
  schema_version:1,mode:'design-only',public_demo:true,tasks,handoffs,
  events:[],decisions:[],claims:[],test_runs:[],
});

// Execute the actual UI handler with a small controlled dialog surface. This
// checks preprocessing of an imported history, not browser layout or rendering.
const appSource=await readFile(new URL('../dist/app.mjs',import.meta.url),'utf8');
const handlerSource=appSource.match(/^function startHandoff\(\)[\s\S]*?(?=\nfunction smallTop\()/m)?.[0];
assert.ok(handlerSource,'the actual startHandoff handler must be available');
function openHandoff(state,current){
  const dialog={innerHTML:''}; let shown=false,immediateCalls=0;
  runInNewContext(handlerSource+'\nstartHandoff();',{
    state,currentTask:()=>current,smallDialog:dialog,icon:()=>'',esc:value=>String(value),
    showDialog:element=>{assert.equal(element,dialog);shown=true;},
    modelHandoff:()=>{immediateCalls++;},
  },{timeout:1000});
  const prior=dialog.innerHTML.match(/id="prior-attempt"[^>]*value="([^"]*)"/)?.[1];
  return {shown,immediateCalls,prior};
}

test('retry form uses the newest accepted revision after either valid import order',()=>{
  const {r3,h1,h2}=fixture();
  for(const handoffs of [[h1,h2],[h2,h1]]){
    const state=workspace([r3],handoffs),before=JSON.stringify(state);
    assert.deepEqual(validatePublicWorkspace(state),{ok:true,errors:[]});
    const form=openHandoff(state,r3);
    assert.deepEqual(form,{shown:true,immediateCalls:0,prior:h2.attempt_id});
    assert.equal(attemptHandoff(r3,{handoffs,priorAttemptId:form.prior,retryReason:'Учебное уточнение r3.'}).kind,'accepted');
    assert.equal(attemptHandoff(r3,{handoffs,priorAttemptId:h1.attempt_id,retryReason:'Учебное уточнение r3.'}).kind,'blocked','core must still reject a skipped predecessor');
    assert.equal(JSON.stringify(state),before,'opening the form must not reorder or mutate imported history');
  }
});

test('retry form ignores other tasks, duplicates, and blocked attempts in shuffled history',()=>{
  const {r2,r3,h1,h2}=fixture(),other=task('OTHER-TASK',9);
  const otherAccepted=stamp(attemptHandoff(other).attempt);
  const duplicate=stamp(attemptHandoff(r2,{handoffs:[h1,h2]}).attempt);
  const blocked=stamp(attemptHandoff(r3,{handoffs:[h1,h2,duplicate]}).attempt);
  const handoffs=[h2,otherAccepted,blocked,duplicate,h1],state=workspace([r3,other],handoffs);
  assert.equal(duplicate.kind,'duplicate');assert.equal(blocked.kind,'blocked');
  assert.deepEqual(validatePublicWorkspace(state),{ok:true,errors:[]});
  assert.deepEqual(openHandoff(state,r3),{shown:true,immediateCalls:0,prior:h2.attempt_id});
});

test('first handoff and an exact replay need no retry dialog',()=>{
  const {r1,r2,h1,h2}=fixture();
  for(const [current,handoffs] of [[r1,[]],[r2,[h2,h1]]]){
    const state=workspace([current],handoffs);
    assert.deepEqual(validatePublicWorkspace(state),{ok:true,errors:[]});
    assert.deepEqual(openHandoff(state,current),{shown:false,immediateCalls:1,prior:undefined});
  }
});
