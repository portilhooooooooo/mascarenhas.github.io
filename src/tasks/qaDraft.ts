import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

// Rascunhos ficam isolados por usuário/carteira/tarefa/processo.
// Apenas respostas estruturadas V8 têm cópia recuperável entre abas (24h).
// Nenhuma resposta em cache é enviada à API antes de "Salvar e próximo".
function read(key: string): Record<string, unknown> {
  if (!key || !canRestore(key)) return {};
  try {
    let raw = sessionStorage.getItem(key);
    const durable = readRecovery(key);
    if (raw === null && durable) raw = JSON.stringify(durable);
    // This hook is mounted only after the scoped task/process API authorizes the
    // renderer. Legacy drafts have no wallet: never hydrate them during bootstrap.
    const prefix = draftPrefix();
    if (raw === null && prefix && key.startsWith(prefix)) {
      const parts=key.split(':');
      if(parts.length===5){
        const legacy='mba-qa-v1:'+parts[1]+':'+parts[3]+':'+parts[4];
        const old=sessionStorage.getItem(legacy);
        if(old!==null){
          const parsed:unknown=JSON.parse(old);
          if(parsed && typeof parsed==='object' && !Array.isArray(parsed)){
            raw=old;
            // Remove only after a durable replacement, so quota failure loses no work.
            try{sessionStorage.setItem(key,old);sessionStorage.removeItem(legacy);}catch{}
          }
        }
      }
    }
    const data: unknown = raw ? JSON.parse(raw) : {};
    return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function useQaField<T>(key: string, field: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const cached = read(key);
    return Object.prototype.hasOwnProperty.call(cached, field) ? cached[field] as T : initial;
  });
  useEffect(() => {
    if (!key || !canRestore(key)) return;
    try {
      const next = { ...read(key), [field]: value };
      if (field === V8_FIELD) saveRecovery(key, value);
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Quota ou armazenamento privado: o React mantém o rascunho em memória.
    }
  }, [key, field, value]);
  return [value, setValue];
}

export function clearQaDraft(key: string) {
  if (!key) return;
  try { sessionStorage.removeItem(key); } catch { /* armazenamento indisponível */ }
  try { localStorage.removeItem(RECOVERY_PREFIX + key); } catch {}
}

// Draft lifetime follows business access, rather than an API/schema version.
function draftContext(){
 const env=window as Window & {MBA_CURRENT_USER?:{id?:string;role?:string;is_master_admin?:boolean;access_kind?:string;allowed_modules?:string[];permissions?:Record<string,boolean>};MBA_API?:{getPortfolioId?:()=>string}};
 return {user:env.MBA_CURRENT_USER,wallet:env.MBA_API?.getPortfolioId?.()};
}
function draftPrefix(){const {user,wallet}=draftContext();return user?.id&&wallet?'mba-qa-v2:'+user.id+':'+wallet+':':'';}
function canRestore(key:string){const {user}=draftContext();const prefix=draftPrefix();return !!prefix&&key.startsWith(prefix)&&user?.permissions?.['tasks.view']===true;}
function draftAccessScope(){
 const {user,wallet}=draftContext();
 return user?JSON.stringify([user.id,user.role,user.is_master_admin,user.access_kind,[...(user.allowed_modules||[])].sort(),Object.entries(user.permissions||{}).sort(([a],[b])=>a.localeCompare(b))]):'';
}
const RECOVERY_PREFIX='mba-qa-recovery:';
const V8_FIELD='closing.v8.semantic.answers';
const TTL=24*60*60*1000;
// No free text, documents or credentials are copied to persistent storage.
const structuredFields=new Set('sentence_outcome had_appeal appellant appeal_outcome appeal_effect merits_outcome reform_scope dmt dmo obf costs_status transit_confirmed final_judgment_on execution_requested execution_status task_full_payment'.split(' '));
function saveRecovery(key:string,value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))return;
  const allowed=Object.fromEntries(Object.entries(value).filter(([k,v])=>structuredFields.has(k)&&(v===null||typeof v==='boolean'||(typeof v==='string'&&/^[a-z0-9_-]{0,64}$/i.test(v))||(Array.isArray(v)&&v.every(x=>typeof x==='string'&&/^[a-z0-9_-]{1,64}$/i.test(x))))));
  try{localStorage.setItem(RECOVERY_PREFIX+key,JSON.stringify({at:Date.now(),answers:allowed}));}catch{}
}
function readRecovery(key:string):Record<string,unknown>|null{
  try{
    const entry=JSON.parse(localStorage.getItem(RECOVERY_PREFIX+key)||'null');
    if(!entry||!Number.isFinite(entry.at)||entry.at>Date.now()||Date.now()-entry.at>TTL||!entry.answers||typeof entry.answers!=='object'){localStorage.removeItem(RECOVERY_PREFIX+key);return null;}
    return {[V8_FIELD]:entry.answers};
  }catch{return null;}
}
let draftScope=draftAccessScope();
let lastUser=draftContext().user?.id;
function reconcileDrafts(event:string){
 const next=draftAccessScope();
 const {user}=draftContext();
 // A session reset is not a logout. Restore only after an authorized renderer
 // mounts under the same actor and wallet. Explicit logout/revocation purges.
 const prefix=draftPrefix();
 const denied=!!user&&(user.permissions?.['tasks.view']!==true||user.permissions?.['tasks.execute']!==true);
 const changedUser=!!user?.id&&!!lastUser&&user.id!==lastUser;
 const changedAccess=!!user?.id&&!!draftScope&&next!==draftScope;
 const purgeAll=event==='mba:explicit-logout'||event==='mba:access-revoked'||denied||changedUser||changedAccess;
 try{for(const key of Object.keys(sessionStorage)){
   if(!key.startsWith('mba-qa-v1:')&&!key.startsWith('mba-qa-v2:'))continue;
   if(purgeAll || (user?.id && !key.startsWith('mba-qa-v2:'+user.id+':')&&!key.startsWith('mba-qa-v1:'+user.id+':')))sessionStorage.removeItem(key);
 }}catch{}
 try{for(const key of Object.keys(localStorage)){
   if(!key.startsWith(RECOVERY_PREFIX))continue;
   const scopedKey=key.slice(RECOVERY_PREFIX.length);
   if(purgeAll||(user?.id&&!scopedKey.startsWith('mba-qa-v2:'+user.id+':'))){localStorage.removeItem(key);continue;}
   readRecovery(scopedKey);
 }}catch{}
 if(user?.id){lastUser=user.id;draftScope=next;}
}
for(const event of ['mba:explicit-logout','mba:access-revoked','mba:session-expired','mba:portfolio-changed','mba:profile-ready','mba:authenticated'])window.addEventListener(event,()=>reconcileDrafts(event));
reconcileDrafts('bootstrap');
