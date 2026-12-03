const db = new Promise((resolve,reject)=>{const r=indexedDB.open('travel-organizer',1);r.onupgradeneeded=()=>{for(const name of ['trips','materials','expenses','tasks'])r.result.createObjectStore(name,{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
async function run(store,mode,fn){const d=await db;return new Promise((resolve,reject)=>{const tx=d.transaction(store,mode);const req=fn(tx.objectStore(store));tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
export const all=s=>run(s,'readonly',x=>x.getAll());
export const put=(s,v)=>run(s,'readwrite',x=>x.put(v));
export const remove=(s,id)=>run(s,'readwrite',x=>x.delete(id));
export const id=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
