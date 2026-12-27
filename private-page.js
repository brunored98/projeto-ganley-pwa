import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const PROGRESS_KEY = 'ganley378ProgressV1';
const SHOPPING_KEY = 'ganleyFoodShoppingV1';
const CACHE_PREFIX = 'ganley_private_page_v1_';
const MAX_HTML_SIZE = 250000;
const el = id => document.getElementById(id);
const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(SUPABASE_URL) && /^(sb_publishable_|eyJ)/.test(SUPABASE_PUBLISHABLE_KEY);
let client = null;
let user = null;
let htmlContent = '';
let entries = {};
let timer = null;
let syncing = false;
let syncAgain = false;
let loadedUserId = null;
let htmlChanged = false;
let frameToken = '';
let loadSequence = 0;

function status(message, warning = false) {
  el('status').textContent = message;
  el('status').classList.toggle('warning', warning);
}

function validKey(key) {
  let match = /^c:(\d+):(\d+)$/.exec(key);
  if (match) return Number(match[1]) < 378 && Number(match[2]) < 16;
  match = /^s:(\d+)$/.exec(key);
  return !!match && Number(match[1]) < 10;
}

function normalizedEntries(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (validKey(key) && entry && typeof entry.value === 'boolean' && Number.isSafeInteger(entry.changed_at) && entry.changed_at >= 0) {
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

function cacheKey() {
  return CACHE_PREFIX + user.id;
}

function readCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(cacheKey()) || '{}');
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

function snapshots() {
  const checks = {};
  const shopping = Array(10).fill(false);
  for (const [key, entry] of Object.entries(entries)) {
    if (key.startsWith('c:')) {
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
    el('uploadPanel').classList.remove('hidden');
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
        const itemKey = `c:${day}:${task}`;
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
  if (!user || event.source !== el('pageFrame').contentWindow || event.origin !== 'null' || event.data?.token !== frameToken) return;
  const message = event.data;
  if (message?.type === 'ganley-storage' && (message.key === PROGRESS_KEY || message.key === SHOPPING_KEY)) {
    ingestSnapshot(message.key, message.value);
  } else if (message?.type === 'ganley-clear') {
    entries = {};
    writeCache();
    queueSync();
  } else if (message?.type === 'ganley-storage-error') {
    status('O navegador não permitiu ligar o armazenamento privado: ' + message.message, true);
  }
});

async function readRemote(userId) {
  const { data, error } = await client.from('ganley_private_pages')
    .select('html_content, progress_state')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function syncNow() {
  if (!user || !htmlContent) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  if (!navigator.onLine) {
    status('Guardado neste dispositivo. A sincronização retoma quando houver Internet.');
    return;
  }
  clearTimeout(timer);
  const userId = user.id;
  syncing = true;
  status('A sincronizar com a tua conta…');
  try {
    const remote = await readRemote(userId);
    if (user?.id !== userId) return;
    const originalChanged = htmlChanged;
    const previousHtml = htmlContent;
    const previousEntries = JSON.stringify(entries);
    if (remote?.progress_state) entries = mergeEntries(entries, remote.progress_state);
    if (remote?.html_content && !htmlChanged) htmlContent = remote.html_content;
    const refreshPage = originalChanged || htmlContent !== previousHtml || JSON.stringify(entries) !== previousEntries;
    writeCache();
    const { error } = await client.from('ganley_private_pages').upsert({
      user_id: userId,
      html_content: htmlContent,
      progress_state: entries,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error) throw error;
    if (user?.id !== userId) return;
    htmlChanged = false;
    if (refreshPage) renderPage();
    status('Original e progresso sincronizados com a tua conta Google.');
  } catch (error) {
    if (user?.id === userId) status('A sincronização falhou: ' + (error?.message || String(error)), true);
  } finally {
    syncing = false;
    if (syncAgain) {
      syncAgain = false;
      if (user && htmlContent) queueSync();
    }
  }
}

function queueSync() {
  clearTimeout(timer);
  if (!writeCache()) return;
  if (!navigator.onLine) {
    status('Guardado neste dispositivo. A sincronização retoma quando houver Internet.');
    return;
  }
  timer = setTimeout(syncNow, 900);
}

async function loadAccount(session) {
  const nextUser = session?.user || null;
  if (user?.id !== nextUser?.id) {
    loadSequence++;
    clearTimeout(timer);
    frameToken = '';
    el('pageFrame').srcdoc = '';
    htmlChanged = false;
  }
  user = nextUser;
  const signedIn = !!user;
  el('googleSignIn').classList.toggle('hidden', signedIn);
  el('googleSignOut').classList.toggle('hidden', !signedIn);
  el('accountLabel').textContent = signedIn ? (user.email || 'Conta Google ligada') : '';
  el('uploadPanel').classList.add('hidden');
  el('pagePanel').classList.add('hidden');
  if (!signedIn) {
    htmlContent = '';
    entries = {};
    loadedUserId = null;
    status('Entra com Google para abrir o teu espaço privado.');
    return;
  }
  if (loadedUserId === user.id) return;
  loadedUserId = user.id;
  const userId = user.id;
  const sequence = loadSequence;
  status('A carregar a tua cópia privada…');
  try {
    const cached = readCache();
    const remote = navigator.onLine ? await readRemote(userId) : null;
    if (sequence !== loadSequence || user?.id !== userId) return;
    htmlContent = remote?.html_content || cached.html_content || '';
    htmlChanged = false;
    entries = mergeEntries(cached.progress_state, remote?.progress_state);
    writeCache();
    if (htmlContent) {
      renderPage();
      if (navigator.onLine) await syncNow();
      else status('A usar a cópia local. A sincronização retoma quando houver Internet.');
    } else {
      el('uploadPanel').classList.remove('hidden');
      status(remote ? 'A conta está pronta. Escolhe o HTML original para o guardar em privado.' : 'Escolhe o HTML original para iniciar a tua cópia privada.');
    }
  } catch (error) {
    if (sequence !== loadSequence || user?.id !== userId) return;
    const cached = readCache();
    if (cached.html_content) {
      htmlContent = cached.html_content;
      htmlChanged = false;
      entries = normalizedEntries(cached.progress_state);
      renderPage();
      status('Não foi possível ligar ao Supabase. A mostrar a cópia local: ' + (error?.message || String(error)), true);
    } else {
      status('Não foi possível abrir a conta: ' + (error?.message || String(error)), true);
    }
  }
}

function validOriginal(html) {
  return html.length > 0 && html.length <= MAX_HTML_SIZE &&
    /<html\b/i.test(html) && /id=["']mainPage["']/i.test(html) &&
    /id=["']foodPage["']/i.test(html) && /ganley378ProgressV1/.test(html) &&
    /ganleyFoodShoppingV1/.test(html) && !/https?:\/\//i.test(html);
}

async function saveOriginal() {
  if (!user) {
    status('Entra com Google antes de guardar o HTML.', true);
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
  const userId = user.id;
  button.disabled = true;
  try {
    const html = await file.text();
    if (user?.id !== userId) throw Error('A conta mudou. Entra novamente antes de guardar o HTML.');
    if (!validOriginal(html)) throw Error('Este ficheiro não parece ser o HTML original das abas separadas.');
    if (!confirm('Guardar o HTML original e o progresso na área privada desta conta Supabase ligada ao Google? Só esta conta poderá ler estes dados.')) return;
    htmlContent = html;
    htmlChanged = true;
    writeCache();
    await syncNow();
  } catch (error) {
    status('Não foi possível guardar o HTML: ' + (error?.message || String(error)), true);
  } finally {
    button.disabled = false;
  }
}

async function signIn() {
  if (!client) {
    status('A configuração Supabase não está disponível.', true);
    return;
  }
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.href }
    });
    if (error) status('Não foi possível iniciar sessão Google: ' + error.message, true);
  } catch (error) {
    status('Não foi possível iniciar sessão Google: ' + (error?.message || String(error)), true);
  }
}

async function signOut() {
  if (!confirm('Terminar a sessão Google neste dispositivo? A cópia privada online será mantida.')) return;
  try {
    const { error } = await client.auth.signOut();
    if (error) status('Não foi possível terminar sessão: ' + error.message, true);
  } catch (error) {
    status('Não foi possível terminar sessão: ' + (error?.message || String(error)), true);
  }
}

el('googleSignIn').addEventListener('click', signIn);
el('googleSignOut').addEventListener('click', signOut);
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
  if (user && htmlContent) syncNow();
});

async function initialize() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(error => status('A página funciona, mas não foi possível ativar o modo offline: ' + error.message, true));
  }
  if (!configured) {
    el('googleSignIn').disabled = true;
    status('A configuração Supabase não está disponível.', true);
    return;
  }
  try {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
    client.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => loadAccount(session), 0);
    });
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    await loadAccount(data.session);
  } catch (error) {
    status('Não foi possível iniciar a aplicação: ' + (error?.message || String(error)), true);
  }
}

initialize();
