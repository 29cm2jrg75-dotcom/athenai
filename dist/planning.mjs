import {validateWorkspace as validateCoreWorkspace,escapeMarkdownText} from './core.mjs';
import {createApiState,validateApi,summarizeApi} from './telemetry.mjs';

const iso=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));
const md=value=>escapeMarkdownText(value??'—');
export function validateWorkspace(input){
  const result=validateCoreWorkspace(input);
  if(!result.ok)return result;
  const errors=[];
  if(Object.hasOwn(input,'api')){
    const apiResult=validateApi(input.api,{tasks:input.tasks});
    errors.push(...apiResult.errors);
    if(!apiResult.ok)return {ok:false,errors};
  }
  for(const t of input.tasks){
    if(t.model_id!=null&&(typeof t.model_id!=='string'||(t.model_id!==''&&!(input.api?.models||[]).some(m=>m.model_id===t.model_id))))errors.push(t.task_id+': плановая модель отсутствует в реестре.');
    if(t.planned_minutes!=null&&(!Number.isFinite(t.planned_minutes)||t.planned_minutes<0))errors.push(t.task_id+': некорректное плановое время.');
    if(t.due_at!=null&&t.due_at!==''&&!iso(t.due_at))errors.push(t.task_id+': срок должен быть ISO 8601 с часовым поясом.');
  }
  return {ok:errors.length===0,errors};
}

export function resourceSpecification(state){
  const result=validateWorkspace(state);
  if(!result.ok)throw new Error('Экспорт отклонён: '+result.errors.join(' '));
  const api=state.api||createApiState();
  const lines=['','## Модели, токены, время и бюджет','',
    state.public_demo?'Публичный учебный набор: все операционные записи, модели, суммы, токены и время синтетические. Реальные тарифы, API, баланс и расчёт оплаты не подключены.':'API не подключены. Оценки, ручные и синтетические записи не подтверждают сведения о расчёте оплаты.','',
    'Суммы учебного набора вымышлены. Они не являются разрешением на расходы, балансом или лимитом реального провайдера. Внешние вызовы не реализованы.','',
    `Текущий локальный лимит: ${api.budget_usd==null?'unknown':api.budget_usd+' USD'}.`,'',
    'Формула USD: ((input − cached_input) × input_rate + cached_input × cached_rate + output × output_rate) / 1 000 000. Кэшированные входные токены включены в общее число входных токенов. Поле calls описывает число вызовов в агрегированной записи, поэтому стоимость не умножается на calls повторно. Ставки берутся из pricing_snapshot записи; изменение профиля не переписывает прошлый расчёт. Отсутствие нужной ставки означает неизвестную стоимость (unknown). Запись кэша, инструменты, изображения и иные единицы не включены.','',
    '| Тип данных | Записей | Входные токены | Из кэша | Выходные токены | Вызовы | Расчёт в USD |','| --- | --- | --- | --- | --- | --- | --- |'];
  for(const kind of (state.public_demo?['synthetic']:['estimate','manual','synthetic'])){
    const s=summarizeApi(api,{tasks:state.tasks,kind});
    lines.push(`| ${kind} | ${s.entries} | ${s.entries?s.input_tokens:'unknown'} | ${s.entries?s.cached_input_tokens:'unknown'} | ${s.entries?s.output_tokens:'unknown'} | ${s.entries?s.calls:'unknown'} | ${s.cost_usd??'unknown'} |`);
  }
  lines.push('','### План ресурсов задач','','| task_id | Плановая модель | План, минуты | Срок ISO |','| --- | --- | --- | --- |',
    ...state.tasks.map(t=>`| ${md(t.task_id)} | ${md(t.model_id||'unknown')} | ${md(t.planned_minutes)} | ${md(t.due_at||'unknown')} |`),'',
    'Выбор модели является планом и не выполняет запрос. Прогресс — число выполненных критериев с подтверждёнными доказательствами текущей ревизии; прошедшее время само по себе не повышает прогресс.','',
    '### Профили моделей и источники тарифов','',...api.models.map(m=>'- '+md(JSON.stringify(m))),
    '','### Журнал использования (usage) и исторические ставки','',...api.usage.map(u=>'- '+md(JSON.stringify(u))),
    '','Поле agent_id в новой записи использования фиксирует назначение на момент записи. В старых записях без этого поля группировка может опираться на текущего исполнителя. recorded_at отражает ручной ввод, at — заявленное время наблюдения; подлинность источника приложение не проверяет.','',
    '### Локальные сессии проектирования','',...api.timers.map(t=>'- '+md(JSON.stringify(t))),
    '','В публичном демо таймер использует виртуальное время сценария 2030, не время устройства. Допускается одна учебная сессия. Длительности и ресурсы синтетические и не измеряют работу человека, агента или API.','');
  return lines.join('\n');
}

export function budgetRatio(budget,cost){
  if(budget==null||cost==null)return null;
  if(budget===0)return cost>0?1:0;
  return Math.min(1,Math.max(0,cost/budget));
}

export function historyChanges(before,after){
  return [...new Set([...Object.keys(before),...Object.keys(after)])]
    .filter(field=>JSON.stringify(before[field])!==JSON.stringify(after[field]))
    .map(field=>({field,before:before[field]??null,after:after[field]??null}));
}

export function taskContentSignature(task){
  const content=structuredClone(task);
  delete content.updated_at;
  for(const key of ['model_id','due_at','planned_minutes'])if(content[key]===undefined||content[key]===null||content[key]==='')delete content[key];
  return JSON.stringify(content);
}

export function normalizeReportFilters(api,tasks,filters={}){
  return {
    model_id:filters.model_id==='all'||api.models.some(m=>m.model_id===filters.model_id)?filters.model_id:'all',
    task_id:filters.task_id==='all'||tasks.some(t=>t.task_id===filters.task_id)?filters.task_id:'all',
    kind:['estimate','manual','synthetic','all'].includes(filters.kind)?filters.kind:'estimate',
    period:['all','7d','30d'].includes(filters.period)?filters.period:'all',
  };
}
