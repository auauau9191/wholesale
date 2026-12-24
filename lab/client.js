export const AUTH_STORAGE_KEY="lotwise-test-user";
export const GOOGLE_ENABLED=false;
export async function getSupabase(){throw Error("Test passes only")}
export const getAccessToken=()=>{
 if(typeof window==="undefined")return null;
 const name=localStorage.getItem(AUTH_STORAGE_KEY);
 return name?name+"."+(sessionStorage.getItem("lab-mode")||"buyer"):null;
};
export async function getFreshAccessToken(){return getAccessToken()}
export async function leave(){
 const res=await fetch("/lab/logout",{method:"POST"});
 if(!res.ok && res.status!==401)throw Error("Reconnect before signing out");
 for(const key of Object.keys(localStorage))if(key.startsWith('lab-identity-'))localStorage.removeItem(key);
 localStorage.removeItem(AUTH_STORAGE_KEY);
 sessionStorage.removeItem("lab-mode");
 location.replace("/lab");
}
