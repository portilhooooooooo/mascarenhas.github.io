import { useEffect, useMemo } from 'react';
import type { ApiRequest } from './renderersLegacy';

export type TelemetryMethod = 'mouse'|'keyboard'|'touch'|'other';
export type TelemetryType = 'analysis_started'|'question_viewed'|'question_left'|'answer_selected'|'answer_changed'|'answer_clicked'|'question_next'|'question_back'|'navigation_blocked'|'question_skipped'|'preview_requested'|'preview_received'|'preview_failed'|'classification_reviewed'|'analysis_paused'|'analysis_resumed'|'analysis_submit_requested'|'analysis_completed'|'analysis_save_failed'|'analysis_skipped'|'analysis_closed';
export type TelemetryRecord = (type: TelemetryType, question?: string|null, method?: TelemetryMethod|null, duration?: number|null) => void;
type Event = {event_id:string;sequence:number;event_type:TelemetryType;question_id:string|null;elapsed_ms:number;visible_ms:number;method:TelemetryMethod|null;duration_ms:number|null};
type IdentityWindow = Window & {MBA_CURRENT_USER?:{id?:string};MBA_SESSION_GENERATION?:string;MBA_API?:{getPortfolioId?:()=>string}};
const identity = () => {const w=window as IdentityWindow;return w.MBA_CURRENT_USER?.id&&w.MBA_API?.getPortfolioId?.()? [w.MBA_CURRENT_USER.id,w.MBA_API.getPortfolioId(),w.MBA_SESSION_GENERATION||''].join(':'):'';};
const MAX_MS=86400000;
const QUEUE_PREFIX='mba-task-telemetry-v2:';
const ownerScope=()=>{const w=window as IdentityWindow;const u=w.MBA_CURRENT_USER?.id,p=w.MBA_API?.getPortfolioId?.();return u&&p?u+':'+p+':':'';};
type StoredBatch={at:number;processId:string;sessionId:string;events:Event[]};
function readQueue(key:string):StoredBatch|null{
  try{const row=JSON.parse(localStorage.getItem(key)||'null');return row&&Array.isArray(row.events)&&typeof row.sessionId==='string'&&typeof row.processId==='string'?row:null;}catch{return null;}
}
function storeQueue(key:string,row:StoredBatch){
  try{if(row.events.length)localStorage.setItem(key,JSON.stringify(row));else localStorage.removeItem(key);}catch{}
}
function queueKeys(prefix:string){try{return Object.keys(localStorage).filter(k=>k.startsWith(prefix));}catch{return [];}}
function purgeQueue(){for(const k of queueKeys(QUEUE_PREFIX))try{localStorage.removeItem(k);}catch{}}
window.addEventListener('mba:explicit-logout',purgeQueue);
window.addEventListener('mba:access-revoked',purgeQueue);
for(const event of ['mba:profile-ready','mba:authenticated'])window.addEventListener(event,()=>{
  const user=(window as IdentityWindow).MBA_CURRENT_USER?.id;
  if(user)for(const k of queueKeys(QUEUE_PREFIX))if(!k.startsWith(QUEUE_PREFIX+user+':'))try{localStorage.removeItem(k);}catch{}
});

const bounded=(n:number)=>Math.min(MAX_MS,Math.max(0,Math.round(n)));

export function createTaskTelemetry(api:ApiRequest, processId:string) {
  const owner=identity(), scopedOwner=ownerScope();
  const key=()=>QUEUE_PREFIX+scopedOwner+sessionId;
  const persist=()=>{if(sessionId&&scopedOwner&&identity()===owner)storeQueue(key(),{at:Date.now(),processId,sessionId,events:pending});};
  let sessionId:string|null=null, start=0, sequence=0, shownAt:number|null=null, visible=0;
  let pending:Event[]=[], running=false, closed=false, disabled=false, failures=0;
  const isVisible=()=>!document.hidden && document.getElementById('tarefas')?.classList.contains('active')===true;
  const flush=async()=>{
    if(running||disabled||!pending.length)return;
    if(identity()!==owner){disabled=true;return;}
    running=true;
    const batch=pending.slice(0,50);
    try {
      await api('/api/task-processes/'+processId+'/telemetry',{method:'POST',body:JSON.stringify({session_id:sessionId,workflow_version:8,events:batch}),keepalive:true});
      pending=pending.slice(batch.length);persist();failures=0;
    } catch(cause:any) {
      failures++;
      // Preserve the batch even on permanent rejection for diagnosis.
      if(cause?.code==='STALE_IDENTITY'||[400,401,403,404,413].includes(cause?.status))disabled=true;
    } finally {
      running=false;
      if(!disabled&&pending.length&&(closed||pending.length>=50)&&failures===0)void flush();
    }
  };
  const append:TelemetryRecord=(type,question=null,method=null,duration=null)=>{
    if(disabled||!sessionId||sequence>=100000||identity()!==owner)return;
    const now=performance.now(), elapsed=bounded(now-start);
    // Keep lifecycle/save events even if a long outage fills the navigation buffer.
    if(pending.length>=500&&!type.startsWith('analysis_'))return;
    pending.push({event_id:crypto.randomUUID(),sequence:++sequence,event_type:type,question_id:question,elapsed_ms:elapsed,
      visible_ms:Math.min(elapsed,bounded(visible+(shownAt===null?0:now-shownAt))),method,
      duration_ms:duration===null?null:Math.min(elapsed,bounded(duration))});
    persist();
    if(pending.length>=50)void flush();
  };
  let recovering=false;
  const recover=async()=>{
    if(recovering||!scopedOwner||identity()!==owner)return;
    recovering=true;
    try{
      for(const storedKey of queueKeys(QUEUE_PREFIX+scopedOwner)){
        if(storedKey===key()||identity()!==owner)continue;
        const row=readQueue(storedKey);
        if(!row?.events.length)continue;
        const batch=row.events.slice(0,50);
        try{
          await api('/api/task-processes/'+row.processId+'/telemetry',{method:'POST',body:JSON.stringify({session_id:row.sessionId,workflow_version:8,events:batch}),keepalive:true});
          const latest=readQueue(storedKey);
          if(latest){const confirmed=new Set(batch.map(e=>e.event_id));storeQueue(storedKey,{...latest,events:latest.events.filter(e=>!confirmed.has(e.event_id))});}
        }catch{/* no business replay; retain for a future authorized attempt */}
      }
    }finally{recovering=false;}
  };
  const begin=()=>{
    if(sessionId||disabled)return;
    if(typeof crypto.randomUUID!=='function'||!owner||owner===':'){disabled=true;return;}
    sessionId=crypto.randomUUID();start=performance.now();shownAt=isVisible()?start:null;
    append('analysis_started');
  };
  const record:TelemetryRecord=(...args)=>{if(closed)return;begin();append(...args);};
  const syncVisibility=()=>{
    if(closed||disabled)return;
    begin();const now=performance.now();
    if(isVisible()&&shownAt===null){shownAt=now;append('analysis_resumed');}
    else if(!isVisible()&&shownAt!==null){visible+=now-shownAt;shownAt=null;append('analysis_paused');void flush();}
  };
  const pageHide=()=>{if(shownAt!==null){visible+=performance.now()-shownAt;shownAt=null;append('analysis_paused');}void flush();};
  const attach=()=>{
    begin();
    const page=document.getElementById('tarefas');
    const observer=new MutationObserver(syncVisibility);
    if(page)observer.observe(page,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',syncVisibility);
    window.addEventListener('pagehide',pageHide);
    const retry=()=>{void flush();void recover();};
    window.addEventListener('online',retry);
    const interval=window.setInterval(retry,10000);
    void recover();
    return ()=>{
      observer.disconnect();document.removeEventListener('visibilitychange',syncVisibility);window.removeEventListener('pagehide',pageHide);window.removeEventListener('online',retry);window.clearInterval(interval);
      append('analysis_closed');closed=true;void flush();
    };
  };
  return {record,attach,flush};
}

export function useTaskTelemetry(api:ApiRequest, processId:string, enabled:boolean) {
  const telemetry=useMemo(()=>enabled?createTaskTelemetry(api,processId):null,[api,processId,enabled]);
  useEffect(()=>telemetry?.attach(),[telemetry]);
  return telemetry;
}
