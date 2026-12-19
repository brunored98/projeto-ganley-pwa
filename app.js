import { habits } from './habits.js';
import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const el = id => document.getElementById(id);
const LEGACY_KEY = 'ganley2028_dark_v3';
const LOCAL_PREFIX = 'ganley_pwa_v1_';
const SYNC_CODE_KEY = 'ganley_sync_code_v1';
const START = new Date(2026, 11, 20);
const DAYS = 378, PAGE_SIZE = 12;
const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(SUPABASE_URL) && /^sb_publishable_|^eyJ/.test(SUPABASE_PUBLISHABLE_KEY);
let client = null, syncCode = null, profile = 'guest', entries = {}, page = 0, syncing = false, timer = null, installPrompt = null;
let syncAgain = false;
const stamp = () => Math.max(Date.now(), ...Object.values(entries).map(x=>Number(x?.changed_at)||0)) + 1;
const storeKey = () => LOCAL_PREFIX + profile;
function status(message, warning = false) { el('syncStatus').textContent = message; el('syncStatus').classList.toggle('warning', warning); }
function readProfile() { try { const raw = JSON.parse(localStorage.getItem(storeKey()) || '{}'); return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}; } catch { return {}; } }
function writeProfile() { try { localStorage.setItem(storeKey(), JSON.stringify(entries)); return true; } catch { status('Erro ao guardar no dispositivo. Liberta espaço e exporta uma cópia.', true); return false; } }
function validKey(k) { return k === 'notes' || /^c:(?:[0-9]|[1-9][0-9]{1,2}):(?:[0-9]|1[0-9]|2[01])$/.test(k) && +k.split(':')[1] < DAYS; }
function validValue(k, v) { return k === 'notes' ? typeof v === 'string' && v.length <= 100000 : typeof v === 'boolean'; }
function validSyncCode(code) { return typeof code === 'string' && /^[A-Za-z0-9_-]{43}$/.test(code); }
function generateSyncCode() { const bytes = crypto.getRandomValues(new Uint8Array(32)); return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
async function profileForCode(code) { const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)); return 'sync_' + Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join(''); }
async function changeProfile(nextCode, includeGuest = false) {
 clearTimeout(timer);
 if(syncing && nextCode!==syncCode) { status('Aguarda a sincronização atual antes de trocar o código.',true); return false; }
 const guestEntries = includeGuest ? entries : null;
 syncCode = nextCode;
 profile = nextCode ? await profileForCode(nextCode) : 'guest';
 entries = readProfile();
 if (guestEntries) {
  for (const [k,v] of Object.entries(guestEntries)) if (validKey(k) && validValue(k,v.value) && Number.isSafeInteger(v.changed_at) && (!entries[k] || v.changed_at > entries[k].changed_at)) entries[k]=v;
 }
 try { if (nextCode) localStorage.setItem(SYNC_CODE_KEY,nextCode); else localStorage.removeItem(SYNC_CODE_KEY); }
 catch { status('Não foi possível guardar o código neste dispositivo. Mantém esta página aberta e guarda uma cópia do código.',true); }
 el('loggedOut').classList.toggle('hidden',!!nextCode);
 el('loggedIn').classList.toggle('hidden',!nextCode);
 el('syncCodeValue').textContent=nextCode||'';
 page=0;
 if (guestEntries && !writeProfile()) return;
 refresh();
 if(nextCode) queueSync(); else status('Modo sem código · guardado apenas neste dispositivo');
 return true;
}
function setEntry(k, v, schedule = true) { if (!validKey(k) || !validValue(k, v)) return; const t = stamp(); entries[k] = { value: v, changed_at: t }; if (!writeProfile()) return; stats(); if (schedule) queueSync(); }
function dateFor(i) { return new Date(START.getFullYear(), START.getMonth(), START.getDate() + i); }
function dateText(d) { return d.toLocaleDateString('pt-PT', { weekday:'long', day:'2-digit', month:'long', year:'numeric' }); }
function value(k) { return entries[k]?.value; }
function stats() { let done = 0, total = 0; for (let i=0;i<DAYS;i++) { if (dateFor(i).getDay()===0) continue; total += habits.length; for(let j=0;j<habits.length;j++) if(value(`c:${i}:${j}`)===true) done++; } const pct=total ? Math.round(done/total*100) : 0; el('done').textContent=done; el('percent').textContent=pct+'%'; el('bar').style.width=(done/total*100)+'%'; el('progress').setAttribute('aria-valuenow', pct); }
function render() { const root=el('days'); root.replaceChildren(); const q=el('search').value.trim().toLowerCase(), f=el('filter').value; const visible=[]; for(let i=0;i<DAYS;i++) { const d=dateFor(i), sunday=d.getDay()===0, complete=!sunday && habits.every((_,j)=>value(`c:${i}:${j}`)===true); if(q && !String(i+1).includes(q) && !dateText(d).toLowerCase().includes(q)) continue; if(f==='rest'&&!sunday || f==='todo'&&(sunday||complete) || f==='done'&&!complete) continue; visible.push([i,d,sunday,complete]); }
 const pages=Math.max(1,Math.ceil(visible.length/PAGE_SIZE)); page=Math.min(page,pages-1); el('pageInfo').textContent=visible.length ? `Página ${page+1} de ${pages} · ${visible.length} dias` : 'Sem resultados'; for(const id of ['prevPage','bottomPrev'])el(id).disabled=page===0; for(const id of ['nextPage','bottomNext'])el(id).disabled=page>=pages-1;
 for(const [i,d,sunday,complete] of visible.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)) { const card=document.createElement('article');card.className='day'+(complete?' complete':'');const head=document.createElement('div');head.className='dayhead'; const title=document.createElement('h3');title.textContent=`DIA ${i+1}`; const dt=document.createElement('span');dt.className='date';dt.textContent=dateText(d);head.append(title,dt);card.append(head);
 if(sunday){const rest=document.createElement('div');rest.className='rest'; const strong=document.createElement('strong');strong.textContent='DOMINGO — DESCANSO COMPLETO';rest.append(strong,document.createElement('br'),document.createTextNode('Sem tarefas obrigatórias. Descansa, diverte-te, convive se te apetecer e recupera energias.'));card.append(rest);} else {const grid=document.createElement('div');grid.className='tasks';const foot=document.createElement('p');foot.className='dayfoot'; const updateFoot=()=>{foot.textContent=habits.filter((_,j)=>value(`c:${i}:${j}`)===true).length+' de '+habits.length+' hábitos concluídos';}; habits.forEach((habit,j)=>{const k=`c:${i}:${j}`;const label=document.createElement('label');label.className='task'+(value(k)===true?' done':'');const cb=document.createElement('input');cb.type='checkbox';cb.checked=value(k)===true;cb.addEventListener('change',()=>{setEntry(k,cb.checked);label.classList.toggle('done',cb.checked);updateFoot();card.classList.toggle('complete',habits.every((_,x)=>value(`c:${i}:${x}`)===true));});const span=document.createElement('span');span.textContent=habit;label.append(cb,span);grid.append(label);});card.append(grid);updateFoot();card.append(foot);} root.append(card); }
}
function refresh() { el('notes').value=typeof value('notes')==='string'?value('notes'):''; stats();render(); }
function queueSync() { if (!syncCode || !client) { status('Guardado offline neste dispositivo.'); return; } status(navigator.onLine ? 'Guardado aqui · sincronização pendente' : 'Offline · sincronização pendente'); clearTimeout(timer); timer=setTimeout(sync, 800); }
function mergeRemote(rows) { let changed=false; for(const r of rows) {const k=r.item_key;const v=r.data_value;const t=Number(r.changed_at_ms);if(!validKey(k)||!validValue(k,v)||!Number.isSafeInteger(t)||t<0)continue; if(!entries[k] || t>entries[k].changed_at) {entries[k]={value:v,changed_at:t};changed=true;} } if(changed) {writeProfile();refresh();} }
async function readSyncRecords(code) { const rows=[]; for(let offset=0;offset<15000;offset+=500) { const {data:part,error}=await client.rpc('ganley_sync_read',{p_sync_code:code,p_offset:offset,p_limit:500}); if(error)throw error; rows.push(...(part||[])); if(!part || part.length<500)break; } return rows; }
async function sync() {
 if (!client || !syncCode || !navigator.onLine) return;
 if(syncing){syncAgain=true;return;}
 syncing=true;
 const code=syncCode;
 status('A sincronizar…');
 try {
  const rows=await readSyncRecords(code);
  if(code!==syncCode)return;
  mergeRemote(rows);
  const records=Object.entries(entries).filter(([k,v])=>validKey(k)&&validValue(k,v.value)&&Number.isSafeInteger(v.changed_at)).map(([item_key,v])=>({item_key,data_value:v.value,changed_at_ms:v.changed_at}));
  for(let offset=0;offset<records.length;offset+=250) {const {error}=await client.rpc('ganley_sync_merge',{p_sync_code:code,p_records:records.slice(offset,offset+250)});if(error)throw error;}
  const fresh=await readSyncRecords(code);
  if(code!==syncCode)return;
  mergeRemote(fresh);
  status('Sincronizado com o código · '+new Date().toLocaleTimeString('pt-PT'));
 } catch(e) { status('Guardado aqui. Falha na sincronização: '+(e.message||String(e)),true); }
 finally { syncing=false; if(syncAgain){syncAgain=false;queueSync();} }
}
function mergeImport(old) {if(!old || typeof old!=='object'||!old.checks||typeof old.checks!=='object'||Array.isArray(old.checks)) throw Error('JSON inválido: esperado checks e notes.'); const imported={};for(const [day,checks] of Object.entries(old.checks)){if(!/^(0|[1-9][0-9]*)$/.test(day)||+day>=DAYS||!Array.isArray(checks)||dateFor(+day).getDay()===0)continue;checks.slice(0,habits.length).forEach((v,j)=>{if(typeof v==='boolean')imported[`c:${+day}:${j}`]=v;});}if(typeof old.notes==='string') imported.notes=old.notes.slice(0,100000);
 const keys=Object.keys(imported);if(!keys.length)throw Error('Este ficheiro não contém dados válidos.'); if(!confirm(`Importar ${keys.length} registos para ${syncCode?'este código de sincronização':'o perfil sem conta'}? Valores importados substituem os valores correspondentes. Recomenda-se exportar os dados atuais primeiro.`)) return;
 const t=stamp();for(const [k,v] of Object.entries(imported))entries[k]={value:v,changed_at:t};writeProfile();refresh();queueSync();status('Importados '+keys.length+' registos. O original foi preservado.'); }
function exportData() {const checks={};for(const [k,x] of Object.entries(entries)){if(k==='notes'||!validKey(k))continue;const [,i,j]=k.split(':').map((v,n)=>n?Number(v):v);if(!checks[i])checks[i]=[];checks[i][j]=x.value;}const data={checks,notes:value('notes')||''};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='progresso-projeto-ganley.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function resetProfile() {
 if(!confirm('Apagar TODOS os dados deste perfil? Exporta uma cópia antes.'))return;
 if(syncCode) {
  if(!navigator.onLine){status('Para repor a sincronização precisas de Internet.',true);return;}
  if(syncing){status('Não é possível repor enquanto sincroniza. Tenta novamente.',true);return;}
  if(!confirm('CONFIRMAÇÃO FINAL: apagar os dados deste código no Supabase e neste dispositivo?'))return;
  try { clearTimeout(timer); const {error}=await client.rpc('ganley_sync_clear',{p_sync_code:syncCode}); if(error)throw error; entries={}; writeProfile(); refresh(); status('Dados apagados no dispositivo e no Supabase. O código continua ativo.'); }
  catch(e) { status('A reposição falhou: '+e.message,true); }
  return;
 }
 entries={};writeProfile();refresh();status('Dados locais sem código repostos.');
}
function updateNetwork(){el('network').textContent=navigator.onLine?'● Online':'● Offline';if(navigator.onLine && syncCode)queueSync();}
async function createSyncCode() {
 if(!client){status('A configuração Supabase não está disponível.',true);return;}
 if(!navigator.onLine){status('É necessária Internet para criar o código.',true);return;}
 const button=el('createCode');button.disabled=true;
 try {
  let code,created=false;
  for(let attempt=0;attempt<3&&!created;attempt++) {
   code=generateSyncCode();
   const {data,error}=await client.rpc('ganley_sync_create',{p_sync_code:code});
   if(error)throw error;
   created=data===true;
  }
  if(!created)throw Error('Não foi possível gerar um código único. Tenta novamente.');
  if(!await changeProfile(code,true))return;
  status('Código criado. Guarda-o num local seguro e usa-o nos teus outros dispositivos.');
 } catch(e) { status('Não foi possível criar o código: '+e.message,true); }
 finally {button.disabled=false;}
}
async function connectSyncCode(event) {
 event.preventDefault();
 if(!client){status('A configuração Supabase não está disponível.',true);return;}
 if(!navigator.onLine){status('É necessária Internet para validar o código.',true);return;}
 const code=el('syncCodeInput').value.trim();
 if(!validSyncCode(code)){status('O código deve ter 43 caracteres. Confirma se o copiaste completo.',true);return;}
 const button=el('useCode');button.disabled=true;
 try {
  const {data,error}=await client.rpc('ganley_sync_code_exists',{p_sync_code:code});
  if(error)throw error;
  if(data!==true)throw Error('Código não encontrado. Verifica-o ou cria um código novo noutro dispositivo.');
  if(await changeProfile(code))status('Código ligado. A sincronizar o progresso…');
 } catch(e) { status('Não foi possível usar o código: '+e.message,true); }
 finally {button.disabled=false;}
}
async function revokeSyncCode() {
 if(!syncCode||!client)return;
 if(!navigator.onLine){status('É necessária Internet para revogar o código.',true);return;}
 if(syncing){status('Aguarda a sincronização terminar antes de revogar o código.',true);return;}
 if(!confirm('Revogar este código apaga os dados online e impede que outros dispositivos voltem a sincronizar. A cópia deste dispositivo será mantida.'))return;
 if(!confirm('CONFIRMAÇÃO FINAL: revogar o código e apagar todos os dados associados no Supabase?'))return;
 try {
  const {error}=await client.rpc('ganley_sync_revoke',{p_sync_code:syncCode});
  if(error)throw error;
  await changeProfile(null,true);
  status('Código revogado. Os dados online foram apagados; a cópia local foi mantida.');
 } catch(e) { status('Não foi possível revogar o código: '+e.message,true); }
}
window.addEventListener('online',updateNetwork);window.addEventListener('offline',updateNetwork);
el('search').addEventListener('input',()=>{page=0;render();});el('filter').addEventListener('change',()=>{page=0;render();}); for(const id of ['prevPage','bottomPrev'])el(id).addEventListener('click',()=>{page=Math.max(0,page-1);render();el('days').scrollIntoView({block:'start'});});for(const id of ['nextPage','bottomNext'])el(id).addEventListener('click',()=>{page++;render();el('days').scrollIntoView({block:'start'});});
el('notes').addEventListener('input',e=>setEntry('notes',e.target.value));el('export').addEventListener('click',exportData);el('reset').addEventListener('click',resetProfile);el('legacy').addEventListener('click',()=>{try{const raw=localStorage.getItem(LEGACY_KEY);if(!raw)throw Error('Não foi encontrado progresso antigo nesta origem. Exporta o JSON na aplicação antiga e importa-o aqui.');mergeImport(JSON.parse(raw));}catch(e){status(e.message,true);}});
el('importFile').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>3_000_000)throw Error('O ficheiro excede 3 MB.');mergeImport(JSON.parse(await file.text()));}catch(err){status('Importação falhou: '+err.message,true);}finally{e.target.value='';}});
el('syncNow').addEventListener('click',sync);
el('createCode').addEventListener('click',createSyncCode);
el('syncCodeForm').addEventListener('submit',connectSyncCode);
el('copyCode').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(syncCode);status('Código copiado. Guarda-o num local seguro.');}catch{status('Não foi possível copiar automaticamente. Seleciona o código e copia-o manualmente.',true);}});
el('logout').addEventListener('click',async()=>{if(syncing){status('Aguarda a sincronização terminar antes de desligar.',true);return;}if(!confirm('Desligar este dispositivo do código? Os dados online e o código continuam ativos.'))return;await changeProfile(null);});
el('revokeCode').addEventListener('click',revokeSyncCode);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});el('install').addEventListener('click',async()=>{if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;}else alert('No PC/Android, usa a opção Instalar na barra ou menu do navegador. No iPhone, abre no Safari, toca em Partilhar e escolhe Adicionar ao ecrã principal.');});
if('serviceWorker' in navigator && location.protocol!=='file:') navigator.serviceWorker.register('./sw.js').catch(console.warn);
async function initialize() {
 updateNetwork();
 try {
  if(configured)client=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
  const savedCode=localStorage.getItem(SYNC_CODE_KEY);
  await changeProfile(validSyncCode(savedCode)?savedCode:null);
  if(!configured)status('Modo local disponível. Configura o Supabase para criar ou usar um código.',true);
 } catch(e) { status('Configuração Supabase inválida: '+e.message,true); }
}
initialize();
