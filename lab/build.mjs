// Build the rehearsal in a disposable checkout. Never rewrite the deployable storefront.
import {readFileSync,writeFileSync,cpSync,symlinkSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
const dir=resolve(process.argv[2]||'lab-output');
if(existsSync(dir)) throw Error('Specify a new empty build directory');
mkdirSync(dir);
for(const name of ['src','lab','scripts','public','base44','field','expansion','warehouse','pilot','handoff','docs/rebuild/concepts-r3',
  'package.json','tailwind.config.js','postcss.config.js','components.json','jsconfig.json','vite.config.js']){
 cpSync(name,dir+'/'+name,{recursive:true,filter:p=>!p.includes('wrangler.staging')&&(!p.includes('/shots/')||p.includes('/plate-'))&&!p.includes('/.env')});
}
symlinkSync(resolve('node_modules'),dir+'/node_modules','dir');
process.chdir(dir);
const get=p=>readFileSync(p,'utf8'),save=(p,s)=>writeFileSync(p,s);
function edit(path,...changes){
 let s=get(path);
 for (const [a,b] of changes) {
  const next=s.replace(a,b);
  if(next===s) throw Error('Check overlay in '+path+' '+a);
  s=next;
 }
 save(path,s);
}
save('wrangler.jsonc',JSON.stringify({name:"lotwise-test",main:"src/server.js",compatibility_date:"2026-12-15",
 compatibility_flags:["nodejs_compat"],preview_urls:false,vars:{LOTWISE_LAB:"isolated",LOTWISE_REQUESTS:"1",
 LOTWISE_MEMBER_PREVIEW:"1",LOTWISE_HANDOFF_PREVIEW:"1",LOTWISE_REVIEW_DESK:"1"}}));
edit('src/server.js',[/async function dailyChecks[\s\S]+$/, `import {gate} from "../lab/gate";
export default {fetch(request,env,ctx){return gate(request,env,()=>handler(request,env,ctx))}};`]);
edit('src/lib/backend/client.server.js',[/import \{ userRecord .*;/,'import { active } from "../../../lab/gate";'],
  ['  return workerEnv', '  if(name==="DATABASE_URL")return active()?.dbUrl;\n  return workerEnv'],
  [/const supabaseUrl[\s\S]*?const PROTECTED_USER_FIELDS/, 'const PROTECTED_USER_FIELDS'],
  [/async function verifyToken[\s\S]*?function scopeFor/,'function scopeFor'],
  [/const authUser = await verifyToken[\s\S]*?return userRecord[^;]+;/,`const {actor,mode,person}=active();
      const account=await service.entities.User.get(actor);
      if(!account||account.email!==person.toLowerCase()+"-"+mode+"@example.test"||
        account.role!==(mode==="review"?"admin":"user"))throw httpError("Inactive test seat",403);
      return account;`]);
save('src/lib/backend/email.server.js','export async function sendEmail(){return {success:false,message:"Test mode. Email disabled."}}');
edit('src/lib/handoffPreview.server.js',[/export function readerAddress[\s\S]*?export async function readHandoff/,'export const readerAddress=value=>value;\nexport async function readHandoff']);
edit('src/lib/publication.server.js',[/readerAddress\(address\).replace\(.*?\);/,'readerAddress(address);']);
edit('src/lib/backend/db.server.js',[/public\./g,'lab_shop.']);
for(const file of ['requests','memberFreight'])edit('src/lib/backend/'+file+'.server.js',[/public\.|lotwise_service\./g,'lab_shop.']);
for(const file of ['src/lib/handoffPreview.server.js','handoff/review.js'])edit(file,[/\bhandoff\./g,'lab_handoff.']);
edit('field/worker.js',[/function config[\s\S]*?await db.connect\(\);\n    const staff/, `async function handler(request,env){
 const path=new URL(request.url).pathname;
 const id=env.LAB_ACTOR;
 const db=new pg.Client({connectionString:env.LAB_URL,connectionTimeoutMillis:8000});
 const query=db.query.bind(db);
 db.query=(s,...args)=>query(s.replace(/\\b(field|pilot|expansion|warehouse)\\./g,'lab_$1.'),...args);
 try{
    await db.connect();
    const staff`]);
edit('field/visits.js',['"and ($2::uuid',`"and not exists (select from lab.seats r join lab.seats x using(person) join field.staff f on x.actor=f.id "+
 "where s.id=r.actor and (x.actor in ($3,$4) or exists(select from field.events h where h.visit=$1 "+
 "and h.action in ('save','submit') and (h.actor=x.actor or h.snapshot->>'partner'=f.code)))) "+
 "and ($2::uuid`]);
const client=get('src/lib/backend/client.js');
save('src/lib/backend/client.js',get('lab/client.js')+client.slice(client.indexOf('const fail'),client.indexOf('      async loginViaEmailPassword'))+
 '      logout:leave, redirectToLogin:()=>location.replace("/lab")\n    }\n  }\n}\n');
edit('src/routes/__root.jsx',['{children}\n        <Scripts',`<a href="/lab" style={{display:"block",position:"relative",zIndex:60,padding:"11px 16px",minHeight:46,color:"#15130f",background:"#ffd400",textAlign:"center"}}>Test menu · Simulated data only</a>
        {children}
        <Scripts`]);
const api=get('src/services/field/api.js');
save('src/services/field/api.js',api.slice(api.indexOf('import { sha256'),api.indexOf('let auth;'))+
 get('lab/field-client.js')+api.slice(api.indexOf('async function request'))
 .replace(/if \(!auth\)[\s\S]*?if \(!token\)/,'const token=getAccessToken(); if(!token)')
 .replace(/if \(!auth\) await login\(\);[\s\S]*?!== uid\)/,'if(!identity)await login(); if(identity!==uid)'));
edit('src/field/App.jsx',['if (!email && !ticket && !cached) return;', 'if(!cached && !navigator.onLine) return;'],
 ['.register("/sw.js")','.register("/field/sw.js")'],
 ['<div className="frame">','<div className="frame"><a style={{display:"block",padding:12,background:"#ffd400",color:"#15130f"}} href="/lab">Test menu · {sessionStorage.getItem("lab-mode")}</a>'],
 [/\{!staff \? \([\s\S]+?\) : showExpansion && staff.expansion \?/, '{!staff ? (busy ? <p>Checking access…</p> : <a href="/lab">Sign in at the test menu</a>) : showExpansion && staff.expansion ?']);
edit('scripts/build-field.mjs',['root: "field",','root: "field", base:"/field/",'],['? "/" : "/" + f','? "/field/" : "/field/" + f']);
edit('field/static/manifest.webmanifest',[/"\/"(,?)/g,'"/field/"$1'],[/"\/(icon-|tag)/g,'"/field/$1'],['Lotwise Field · Staging','Lotwise Test Field'],['"Lotwise Field"','"Test Field"']);
edit('public/manifest.webmanifest',[/"Lotwise"/g,'"Lotwise Test"'],['"/browse"','"/lab"']);
edit('src/routes/__root.jsx',['content: "Lotwise"','content: "Lotwise Test"']);
const cmd=(...args)=>execFileSync(...args,{stdio:'inherit',env:{PATH:process.env.PATH,HOME:process.env.HOME,CI:'true',WRANGLER_SEND_METRICS:'false'}});
cmd('node_modules/.bin/vite',['build']);
cmd('node',['scripts/build-field.mjs']);
cpSync('dist/field','dist/client/field',{recursive:true,filter:p=>!p.endsWith('_headers')});
cpSync("node_modules/@fontsource/stix-two-text/files/stix-two-text-latin-400-normal.woff","dist/client/lab-heading.woff");
