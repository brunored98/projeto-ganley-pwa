import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const PROGRESS_KEY = 'ganley378ProgressV1';
const SHOPPING_KEY = 'ganleyFoodShoppingV1';
const SYNC_CODE_KEY = 'ganley_private_sync_code_v1';
const CACHE_PREFIX = 'ganley_private_page_v2_';
const MAX_HTML_SIZE = 250000;
const el = id => document.getElementById(id);
const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(SUPABASE_URL) && /^(sb_publishable_|eyJ)/.test(SUPABASE_PUBLISHABLE_KEY);
let client = null;
let syncCode = null;
let profile = 'guest';
let htmlContent = '';
let entries = {};
let timer = null;
let syncing = false;
let syncAgain = false;
let frameToken = '';

function status(message, warning = false) {
  el('status').textContent = message;
  el('status').classList.toggle('warning', warning);
}

function validCode(code) {
  return typeof code === 'string' && /^[A-Za-z0-9_-]{43}$/.test(code);
}

function validKey(key) {
  if (key === 'html') return true;
  let match = /^a:(\d+):(\d+)$/.exec(key);
  if (match) return Number(match[1]) < 378 && Number(match[2]) < 16;
  match = /^s:(\d+)$/.exec(key);
  return !!match && Number(match[1]) < 10;
}

function validValue(key, value) {
  return key === 'html'
    ? typeof value === 'string' && value.length > 0 && value.length <= MAX_HTML_SIZE
    : typeof value === 'boolean';
}

function normalizedEntries(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (validKey(key) && entry && validValue(key, entry.value) &&
        Number.isSafeInteger(entry.changed_at) && entry.changed_at >= 0) {
      result[key] = { value: entry.value, changed_at: entry.changed_at };
    }
  }
  return result;
}

function mergeEntries(first, second) {
  const result = { ...normalizedEntries(first) };
  for (const [key, entry] of Object.entries(normalizedEntries(second))) {
    if (!result[key] || entry.changed_at > result[key].changed_at) result[key] = entry;
  }
  return result;
}

async function profileForCode(code) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return 'code_' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function cacheKey(forProfile = profile) {
  return CACHE_PREFIX + forProfile;
}

function readCache(forProfile = profile) {
  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey(forProfile)) || '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch {
    return {};
  }
}

function writeCache() {
  try {
    localStorage.setItem(cacheKey(), JSON.stringify({ html_content: htmlContent, progress_state: entries }));
    return true;
  } catch {
    status('Não foi possível guardar a cópia local. Verifica o espaço disponível no navegador.', true);
    return false;
  }
}

function setCodeUi() {
  const connected = validCode(syncCode);
  el('codeLoggedOut').classList.toggle('hidden', connected);
  el('codeLoggedIn').classList.toggle('hidden', !connected);
  el('syncCodeValue').textContent = connected ? syncCode : '';
  el('revokeCode').classList.toggle('hidden', !connected);
}

function snapshots() {
  const checks = {};
  const shopping = Array(10).fill(false);
  for (const [key, entry] of Object.entries(entries)) {
    if (key.startsWith('a:')) {
      const [, day, task] = key.split(':').map(Number);
      if (!checks[day]) checks[day] = Array(16).fill(false);
      checks[day][task] = entry.value;
    } else if (key.startsWith('s:')) {
      shopping[Number(key.slice(2))] = entry.value;
    }
  }
  return {
    [PROGRESS_KEY]: JSON.stringify(checks),
    [SHOPPING_KEY]: JSON.stringify(shopping)
  };
}

function bridgeScript(token) {
  const initial = JSON.stringify(snapshots()).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return `<script>(()=>{const values=${initial};const token=${JSON.stringify(token)};const map=new Map(Object.entries(values));const store={get length(){return map.size},key(i){return Array.from(map.keys())[i]??null},getItem(k){return map.has(String(k))?map.get(String(k)):null},setItem(k,v){k=String(k);v=String(v);map.set(k,v);parent.postMessage({type:"ganley-storage",token,key:k,value:v},"*")},removeItem(k){k=String(k);map.delete(k);parent.postMessage({type:"ganley-storage",token,key:k,value:null},"*")},clear(){map.clear();parent.postMessage({type:"ganley-clear",token},"*")}};try{Object.defineProperty(window,"localStorage",{configurable:true,value:store})}catch(error){parent.postMessage({type:"ganley-storage-error",token,message:error.message},"*");throw error}parent.postMessage({type:"ganley-ready",token},"*")})();</script>`;
}

function renderPage() {
  if (!htmlContent) {
    el('pagePanel').classList.add('hidden');
    el('uploadPanel').classList.toggle('hidden', !syncCode);
    return;
  }
  const frame = el('pageFrame');
  frameToken = Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(36)).join('-');
  frame.srcdoc = htmlContent.replace(/<\/head>/i, bridgeScript(frameToken) + '</head>');
  el('uploadPanel').classList.add('hidden');
  el('pagePanel').classList.remove('hidden');
}

function ingestSnapshot(key, raw) {
  let parsed;
  try {
    parsed = raw === null ? null : JSON.parse(raw);
  } catch {
    status('O progresso recebido pela página não pôde ser interpretado.', true);
    return;
  }
  let changed = false;
  const now = Date.now();
  if (key === PROGRESS_KEY && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    for (let day = 0; day < 378; day++) {
      const values = Array.isArray(parsed[day]) ? parsed[day] : [];
      for (let task = 0; task < 16; task++) {
        const next = values[task] === true;
        const itemKey = `a:${day}:${task}`;
        const previous = entries[itemKey]?.value === true;
        if (next !== previous) {
          entries[itemKey] = { value: next, changed_at: Math.max(now, (entries[itemKey]?.changed_at || 0) + 1) };
          changed = true;
        }
      }
    }
  } else if (key === SHOPPING_KEY && Array.isArray(parsed) && parsed.length === 10) {
    for (let index = 0; index < 10; index++) {
      const next = parsed[index] === true;
      const itemKey = `s:${index}`;
      const previous = entries[itemKey]?.value === true;
      if (next !== previous) {
        entries[itemKey] = { value: next, changed_at: Math.max(now, (entries[itemKey]?.changed_at || 0) + 1) };
        changed = true;
      }
    }
  }
  if (changed) {
    writeCache();
    queueSync();
  }
}

window.addEventListener('message', event => {
  if (event.source !== el('pageFrame').contentWindow || event.origin !== 'null' || event.data?.token !== frameToken) return;
  const message = event.data;
  if (message?.type === 'ganley-storage' && (message.key === PROGRESS_KEY || message.key === SHOPPING_KEY)) {
    ingestSnapshot(message.key, message.value);
  } else if (message?.type === 'ganley-clear') {
    entries = Object.fromEntries(Object.entries(entries).filter(([key]) => key === 'html'));
    writeCache();
    queueSync();
  } else if (message?.type === 'ganley-storage-error') {
    status('O navegador não permitiu ligar o armazenamento privado: ' + message.message, true);
  }
});

async function readRemote(code) {
  const rows = [];
  for (let offset = 0; offset < 15000; offset += 500) {
    const { data, error } = await client.rpc('ganley_sync_read', {
      p_sync_code: code, p_offset: offset, p_limit: 500
    }, { auth: false });
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 500) break;
  }
  return rows;
}

function mergeRemote(rows) {
  let changed = false;
  for (const row of rows) {
    const key = row.item_key;
    const value = row.data_value;
    const timestamp = Number(row.changed_at_ms);
    if (!validKey(key) || !validValue(key, value) ||
        !Number.isSafeInteger(timestamp) || timestamp < 0) continue;
    if (!entries[key] || timestamp > entries[key].changed_at) {
      entries[key] = { value, changed_at: timestamp };
      if (key === 'html') htmlContent = value;
      changed = true;
    }
  }
  return changed;
}

async function syncNow() {
  if (!client || !validCode(syncCode)) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  clearTimeout(timer);
  if (!navigator.onLine) {
    status('Guardado neste dispositivo. A sincronização retoma quando houver Internet.');
    return;
  }
  const code = syncCode;
  syncing = true;
  status('A sincronizar HTML e progresso…');
  try {
    const previousHtml = htmlContent;
    let changed = mergeRemote(await readRemote(code));
    if (code !== syncCode) return;
    if (changed) writeCache();
    const records = Object.entries(entries)
      .filter(([key, entry]) => validKey(key) && validValue(key, entry.value) && Number.isSafeInteger(entry.changed_at))
      .map(([item_key, entry]) => ({ item_key, data_value: entry.value, changed_at_ms: entry.changed_at }));
    for (let offset = 0; offset < records.length; offset += 250) {
      const { error } = await client.rpc('ganley_sync_merge', {
        p_sync_code: code, p_records: records.slice(offset, offset + 250)
      }, { auth: false });
      if (error) throw error;
    }
    changed = mergeRemote(await readRemote(code)) || changed;
    if (code !== syncCode) return;
    writeCache();
    if (changed || previousHtml !== htmlContent) renderPage();
    status(htmlContent
      ? 'HTML e progresso sincronizados. Podes usar este código noutro dispositivo.'
      : 'Código pronto. Escolhe o HTML original para o guardar e sincronizar.');
  } catch (error) {
    if (code === syncCode) status('A sincronização falhou: ' + (error?.message || String(error)), true);
  } finally {
    syncing = false;
    if (syncAgain) {
      syncAgain = false;
      if (validCode(syncCode)) queueSync();
    }
  }
}

function queueSync() {
  clearTimeout(timer);
  if (!writeCache()) return;
  if (!validCode(syncCode)) {
    status('Guardado apenas neste dispositivo. Liga um código para sincronizar.');
    return;
  }
  if (!navigator.onLine) {
    status('Guardado neste dispositivo. A sincronização retoma quando houver Internet.');
    return;
  }
  timer = setTimeout(syncNow, 900);
}

async function activateCode(code, includeCurrent = false, synchronize = true) {
  const currentHtml = htmlContent;
  const currentEntries = entries;
  clearTimeout(timer);
  syncCode = code;
  profile = await profileForCode(code);
  const cached = readCache();
  htmlContent = typeof cached.html_content === 'string' ? cached.html_content : '';
  entries = normalizedEntries(cached.progress_state);
  if (includeCurrent) {
    if (!htmlContent) htmlContent = currentHtml;
    entries = mergeEntries(entries, currentEntries);
    if (htmlContent && !entries.html) {
      entries.html = { value: htmlContent, changed_at: Date.now() };
    }
  }
  localStorage.setItem(SYNC_CODE_KEY, code);
  setCodeUi();
  writeCache();
  renderPage();
  if (synchronize) await syncNow();
}

function generateCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createCode() {
  if (!client) {
    status('A configuração Supabase não está disponível.', true);
    return;
  }
  if (!navigator.onLine) {
    status('É necessária uma ligação à Internet para criar o código.', true);
    return;
  }
  const button = el('createCode');
  button.disabled = true;
  try {
    let code = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      code = generateCode();
      const { data, error } = await client.rpc('ganley_sync_create', { p_sync_code: code }, { auth: false });
      if (error) throw error;
      if (data === true) break;
      code = '';
    }
    if (!code) throw Error('Não foi possível criar um código único. Tenta novamente.');
    await activateCode(code, true);
    status('Código criado. Copia-o e guarda-o num local seguro.');
  } catch (error) {
    status('Não foi possível criar o código: ' + (error?.message || String(error)), true);
  } finally {
    button.disabled = false;
  }
}

async function useCode(event) {
  event.preventDefault();
  const code = el('codeInput').value.trim();
  if (!validCode(code)) {
    status('O código tem de ter 43 caracteres. Confirma e tenta novamente.', true);
    return;
  }
  if (!client) {
    status('A configuração Supabase não está disponível.', true);
    return;
  }
  const button = el('useCode');
  button.disabled = true;
  try {
    const { data, error } = await client.rpc('ganley_sync_code_exists', { p_sync_code: code }, { auth: false });
    if (error) throw error;
    if (data !== true) throw Error('Código não encontrado. Confirma-o ou cria um código novo.');
    await activateCode(code);
  } catch (error) {
    status('Não foi possível usar o código: ' + (error?.message || String(error)), true);
  } finally {
    button.disabled = false;
  }
}

async function copyCode() {
  try {
    await navigator.clipboard.writeText(syncCode);
    status('Código copiado. Guarda-o num local seguro.');
  } catch (error) {
    status('Não foi possível copiar o código: ' + (error?.message || String(error)), true);
  }
}

function forgetCode() {
  if (!confirm('Desligar o código neste dispositivo? Os dados online e a cópia local não serão apagados.')) return;
  clearTimeout(timer);
  localStorage.removeItem(SYNC_CODE_KEY);
  syncCode = null;
  setCodeUi();
  renderPage();
  status('Código desligado. A cópia local foi mantida; os dados online continuam guardados.');
}

async function revokeCode() {
  if (!validCode(syncCode) || !confirm('Apagar definitivamente do Supabase o código e todos os dados associados? A cópia deste dispositivo será mantida.')) return;
  const code = syncCode;
  const button = el('revokeCode');
  button.disabled = true;
  try {
    const { error } = await client.rpc('ganley_sync_revoke', { p_sync_code: code }, { auth: false });
    if (error) throw error;
    localStorage.removeItem(SYNC_CODE_KEY);
    syncCode = null;
    setCodeUi();
    renderPage();
    status('Código revogado e dados online apagados. A cópia local foi mantida.');
  } catch (error) {
    status('Não foi possível revogar o código: ' + (error?.message || String(error)), true);
  } finally {
    button.disabled = false;
  }
}

function validOriginal(html) {
  return html.length > 0 && html.length <= MAX_HTML_SIZE &&
    /<html\b/i.test(html) && /id=["']mainPage["']/i.test(html) &&
    /id=["']foodPage["']/i.test(html) && /ganley378ProgressV1/.test(html) &&
    /ganleyFoodShoppingV1/.test(html) && !/https?:\/\//i.test(html);
}

async function saveOriginal() {
  if (!validCode(syncCode)) {
    status('Cria ou liga um código antes de guardar o HTML.', true);
    return;
  }
  const file = el('originalFile').files?.[0];
  if (!file) {
    status('Escolhe o ficheiro HTML original.', true);
    return;
  }
  if (file.size > MAX_HTML_SIZE) {
    status('O HTML excede o limite de 250 KB.', true);
    return;
  }
  const button = el('saveOriginal');
  button.disabled = true;
  try {
    const html = await file.text();
    if (!validOriginal(html)) throw Error('Este ficheiro não parece ser o HTML original das abas separadas.');
    if (!confirm('Guardar o HTML original e o progresso online associados a este código? Qualquer pessoa com o código poderá aceder a estes dados.')) return;
    htmlContent = html;
    entries.html = { value: html, changed_at: Math.max(Date.now(), (entries.html?.changed_at || 0) + 1) };
    writeCache();
    renderPage();
    await syncNow();
  } catch (error) {
    status('Não foi possível guardar o HTML: ' + (error?.message || String(error)), true);
  } finally {
    button.disabled = false;
  }
}

el('createCode').addEventListener('click', createCode);
el('codeForm').addEventListener('submit', useCode);
el('copyCode').addEventListener('click', copyCode);
el('forgetCode').addEventListener('click', forgetCode);
el('revokeCode').addEventListener('click', revokeCode);
el('saveOriginal').addEventListener('click', saveOriginal);
el('originalFile').addEventListener('change', () => {
  el('saveOriginal').disabled = !el('originalFile').files?.length;
});
el('replaceOriginal').addEventListener('click', () => {
  if (!confirm('Escolher outro HTML substituirá a cópia privada atual. Continuar?')) return;
  el('uploadPanel').classList.remove('hidden');
});
el('syncNow').addEventListener('click', syncNow);
window.addEventListener('online', () => {
  if (validCode(syncCode)) syncNow();
});

async function initialize() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(error => status('A página funciona, mas não foi possível ativar o modo offline: ' + error.message, true));
  }
  setCodeUi();
  if (!configured) {
    el('createCode').disabled = true;
    el('useCode').disabled = true;
    status('A configuração Supabase não está disponível.', true);
    return;
  }
  try {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    const savedCode = localStorage.getItem(SYNC_CODE_KEY);
    if (!validCode(savedCode)) {
      status('Cria um código novo ou usa o código que guardaste noutro dispositivo.');
      return;
    }
    await activateCode(savedCode, false, false);
    if (!navigator.onLine) {
      status(htmlContent
        ? 'A usar a cópia local. A sincronização retoma quando houver Internet.'
        : 'Código carregado. Liga à Internet para descarregar o HTML e o progresso.');
      return;
    }
    const { data, error } = await client.rpc('ganley_sync_code_exists', { p_sync_code: savedCode }, { auth: false });
    if (error) throw error;
    if (data !== true) {
      localStorage.removeItem(SYNC_CODE_KEY);
      syncCode = null;
      setCodeUi();
      renderPage();
      status('Este código já não existe. A cópia local foi mantida; cria ou usa outro código.', true);
      return;
    }
    await syncNow();
  } catch (error) {
    status('Não foi possível iniciar a sincronização: ' + (error?.message || String(error)), true);
  }
}

initialize();
