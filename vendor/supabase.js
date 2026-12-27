// Cliente REST leve para Supabase Auth e PostgREST, sem dependências externas.
// Implementa apenas os métodos usados pelo Projeto Ganley.
export function createClient(url, key) {
 const base=url.replace(/\/$/,''), storageKey=`ganley_auth_${new URL(base).host}`;
 let session=null; const listeners=new Set();let refreshTask=null;
 try{session=JSON.parse(localStorage.getItem(storageKey)||'null');}catch{}
 const emit=(event)=>{for(const cb of listeners){try{cb(event,session)}catch(e){console.error(e)}}};
 const save=(s,event)=>{session=s; if(s)localStorage.setItem(storageKey,JSON.stringify(s));else localStorage.removeItem(storageKey);emit(event);};
 const parseHash=()=>{const fragment=new URLSearchParams(location.hash.slice(1));if(fragment.get('access_token')){const s={access_token:fragment.get('access_token'),refresh_token:fragment.get('refresh_token'),expires_at:Math.floor(Date.now()/1000)+Number(fragment.get('expires_in')||3600),user:null};save(s,'SIGNED_IN');history.replaceState({},'',location.pathname+location.search);} };
 parseHash();
 const request=async(path,{method='GET',body,auth=true,prefer}={})=>{
  const headers={'apikey':key,'Content-Type':'application/json'};
  if(auth){await ensureToken();headers.Authorization=`Bearer ${session?.access_token||key}`;} else headers.Authorization=`Bearer ${key}`;
  if(prefer)headers.Prefer=prefer;
  const r=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const text=await r.text();let result=null; if(text){try{result=JSON.parse(text);}catch{result=text;}}
  if(!r.ok)throw Error(result?.msg||result?.message||result?.error_description||result?.error||'HTTP '+r.status);
  return result;
 };
 async function ensureToken(){if(!session)return;if(session.expires_at && session.expires_at>Math.floor(Date.now()/1000)+60)return;
  if(refreshTask)return refreshTask;
  refreshTask=(async()=>{try{if(!session?.refresh_token)throw Error('Sessão expirada');const data=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:session.refresh_token},auth:false});save({...data,expires_at:Math.floor(Date.now()/1000)+Number(data.expires_in||3600)},'TOKEN_REFRESHED');}catch(e){save(null,'SIGNED_OUT');throw e;}finally{refreshTask=null;}})();return refreshTask;
 }
 const auth={
  async signInWithOAuth({provider,options={}}={}){
   if(typeof provider!=='string'||!/^[a-z0-9_-]+$/i.test(provider))return {data:{provider:null,url:null},error:Error('Fornecedor OAuth invalido')};
   try{
    const params=new URLSearchParams({provider,redirect_to:options.redirectTo||location.href});
    if(options.scopes)params.set('scopes',options.scopes);
    for(const [name,value] of Object.entries(options.queryParams||{}))params.set(name,String(value));
    const url=base+'/auth/v1/authorize?'+params.toString();
    if(options.skipBrowserRedirect!==true)location.assign(url);
    return {data:{provider,url},error:null};
   }catch(error){return {data:{provider:null,url:null},error};}
  },
  async signInWithOtp({email,options={}}){try{await request('/auth/v1/otp?redirect_to='+encodeURIComponent(options.emailRedirectTo||location.href),{method:'POST',body:{email,create_user:options.shouldCreateUser!==false},auth:false});return {error:null};}catch(error){return {error};}},
  async getUser(){try{if(!session)return {data:{user:null},error:null};const user=await request('/auth/v1/user');session.user=user;localStorage.setItem(storageKey,JSON.stringify(session));return {data:{user},error:null};}catch(error){return {data:{user:null},error};}},
  async getSession(){if(!session)return {data:{session:null},error:null};const {data,error}=await this.getUser();return {data:{session:data.user?session:null},error};},
  onAuthStateChange(cb){listeners.add(cb);queueMicrotask(()=>cb('INITIAL_SESSION',session));return {data:{subscription:{unsubscribe(){listeners.delete(cb);}}}};},
  async signOut(){try{if(session)await request('/auth/v1/logout',{method:'POST'});}catch{/* Terminar localmente mesmo se offline. */}save(null,'SIGNED_OUT');return {error:null};}
 };
 const from=(table)=>({
  select(columns){
   const url=new URLSearchParams({select:columns});
   const query={
    eq(col,val){url.set(col,'eq.'+val);return query;},
    async range(a,b){try{const qs=new URLSearchParams(url);qs.set('limit',String(b-a+1));qs.set('offset',String(a));const data=await request('/rest/v1/'+table+'?'+qs.toString());return {data,error:null};}catch(error){return {data:null,error};}},
    async maybeSingle(){try{const data=await request('/rest/v1/'+table+'?'+url.toString());if(!Array.isArray(data)||data.length>1)throw Error('Esperava no maximo um registo.');return {data:data[0]||null,error:null};}catch(error){return {data:null,error};}},
    then(resolve){request('/rest/v1/'+table+'?'+url.toString()).then(data=>resolve({data,error:null}),error=>resolve({data:null,error}));}
   };
   return query;
  },
  async upsert(values,{onConflict}={}){try{const params=new URLSearchParams();if(onConflict)params.set('on_conflict',onConflict);const suffix=params.toString()?'?'+params.toString():'';const data=await request('/rest/v1/'+table+suffix,{method:'POST',body:values,prefer:'resolution=merge-duplicates,return=minimal'});return {data,error:null};}catch(error){return {data:null,error};}}
 });
 return {auth,from,async rpc(name,args,{auth:useAuth=true}={}){try{const data=await request('/rest/v1/rpc/'+name,{method:'POST',body:args,auth:useAuth});return {data,error:null};}catch(error){return {data:null,error};}}};
}
