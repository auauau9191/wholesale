import {getAccessToken, leave} from '../../lib/backend/client';
const json = body=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const cacheKey="lab-identity-"+getAccessToken();
export const offlineUser=()=>JSON.parse(localStorage.getItem(cacheKey)||"null");
let identity;
export async function login(){
 const data=await list();
 identity=data.staff.id;
 localStorage.setItem(cacheKey,JSON.stringify(data.staff));
 return data;
}
export const logout=leave;
