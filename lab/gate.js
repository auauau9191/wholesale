import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
import field from "../field/worker";
import screen from "./start.html?raw";

const context = new AsyncLocalStorage();
export const active = () => context.getStore();
const hex = bytes => Array.from(bytes, n=>n.toString(16).padStart(2,'0')).join('');
const hash = async str=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str))));
const sign = "__Host-lotwise-lab";
const headers = {
  "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow", "Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'self'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; base-uri 'self'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:",
  "X-Content-Type-Options":"nosniff"
};
const menu=()=>new Response(screen,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
const reply=(data,status=200,session)=>Response.json(data,{status,headers:{...headers,...(session===undefined?{}:{
 'Set-Cookie':sign+'='+session+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+(session?43200:0)
})}});
const denied=()=>reply({error:"session"},401);
function finish(response){
 const r=new Response(response.body,response);
 for(const [k,v] of Object.entries(headers))r.headers.set(k,v);
 return r;
}
export async function gate(request,env,run){
 const {hostname,origin,pathname:p}=new URL(request.url);
 const local=hostname==="127.0.0.1" && /^postgresql:\/\/lotwise_field_worker@127\.0\.0\.1:\d+\/postgres$/.test(env.TEST_DB);
 if(!(local || (hostname==="lotwise-test.nurali-rustamov-projects.workers.dev" && env.LAB_DB?.connectionString)) ||
    env.LOTWISE_LAB!=="isolated" || env.DATABASE_URL || env.RESEND_API_KEY) return denied();
 const dbUrl=local?env.TEST_DB:env.LAB_DB.connectionString;
 const read=["GET","HEAD"].includes(request.method);
 const document=read && (request.headers.get("Accept")||"").includes("text/html") && !/^\/(api|_server)/.test(p);
 if(!read && request.headers.get("Origin")!==origin)return reply({error:"origin"},403);
 if(read && ["/lab","/login","/register","/forgot-password","/reset-password","/mfa"].includes(p)) return menu();
 if(read && p==="/api/public-config")return reply({requests:true,draftTerms:false});
 const cookie=(request.headers.get("Cookie")||"").split(/;\s*/).find(s=>s.startsWith(sign+"="))?.slice(sign.length+1);
 const login=p==='/lab/login' && request.method==='POST';
 if(!login && !/^[a-f0-9]{64}$/.test(cookie||""))return document?Response.redirect(origin+"/lab",303):denied();
 const db=new pg.Client({connectionString:dbUrl,connectionTimeoutMillis:8000});
 let actor;
 try{
  await db.connect();
  if(login){
   if(request.headers.get("Content-Type")!=='application/json' || Number(request.headers.get("Content-Length"))>256) return denied();
   const input=await request.json().catch(()=>null);
   if(typeof input?.pass!=='string'|| !/^[A-Za-z0-9_-]{32}$/.test(input.pass))return denied();
   const ticket=hex(crypto.getRandomValues(new Uint8Array(32)));
   const res=await db.query(`insert into lab.sessions(digest,person,expires)
   select $1,name,now()+interval '12 hours' from lab.people where pass_hash=$2 and expires>now() returning person`,[await hash(ticket),await hash(input.pass)]);
   if(!res.rowCount)return denied();
   return reply({person:res.rows[0].person},200,ticket);
  }
  const digest=await hash(cookie);
  if(p==='/lab/logout' && request.method==='POST'){
   await db.query('delete from lab.sessions where digest=$1',[digest]);
   return reply({},200,'');
  }
  const auth=request.headers.get("authorization")||"";
  const match=/^Bearer (ALI|YUSUF|CHECK)\.(buyer|review|ops|finance)$/.exec(auth);
  const status=p==='/lab/who';
  if(!status&&!document&&!match)return denied();
  const {rows}=await db.query(`select s.person,a.actor,a.mode from lab.sessions s join lab.people p on p.name=s.person
     join lab.seats a on a.person=s.person where s.digest=$1 and p.expires>now() and s.expires>now() and a.mode=$2`,[digest,match?.[2]||'buyer']);
  actor=rows[0];
  if(!actor|| (match && match[1]!==actor.person))return document?Response.redirect(origin+'/lab',303):denied();
  if(status)return reply({person:actor.person});
 }catch{return reply({error:"setup"},503)}finally{await db.end().catch(()=>{})}
 if(/^\/api\/(visits|files|warehouse|pilot|expansion)(\/|$)/.test(p)){
  const r=await field.fetch(request,{LAB_ACTOR:actor.actor,LAB_URL:dbUrl,FIELD_WAREHOUSE:"1",FIELD_PILOT:"1",FIELD_EXPANSION:"1",FIELD_STORAGE:"capped-postgres"});
  return finish(r);
 }
 if(!document && !['buyer','review'].includes(actor.mode))return reply({error:"denied"},403);
 return finish(await context.run({...actor,dbUrl},run));
}
