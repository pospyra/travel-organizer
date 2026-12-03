export const STORE_NAMES=['trips','materials','expenses','tasks'];
let db;
function database(){if(!db)db=new Promise((resolve,reject)=>{if(typeof indexedDB==='undefined'){reject(new Error('IndexedDB недоступна'));return;}const r=indexedDB.open('travel-organizer',1);r.onupgradeneeded=()=>{for(const name of STORE_NAMES)r.result.createObjectStore(name,{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return db;}
async function run(store,mode,fn){const d=await database();return new Promise((resolve,reject)=>{const tx=d.transaction(store,mode);const req=fn(tx.objectStore(store));tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
export const all=s=>run(s,'readonly',x=>x.getAll());
export const put=(s,v)=>run(s,'readwrite',x=>x.put({...v,_backupRevision:id()}));
export const remove=(s,id)=>run(s,'readwrite',x=>x.delete(id));
export async function readSnapshot(){const d=await database();return new Promise((resolve,reject)=>{const tx=d.transaction(STORE_NAMES,'readonly');const result={};for(const name of STORE_NAMES){const req=tx.objectStore(name).getAll();req.onsuccess=()=>{result[name]=req.result;};}tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
export async function mergeSnapshot(records, decision) {
  const d = await database();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE_NAMES, 'readwrite');
    const result = { added: 0, skipped: 0 };
    let failed = false;

    for (const name of STORE_NAMES) {
      const store = tx.objectStore(name);
      const request = store.getAll();
      request.onsuccess = () => {
        if (failed) return;
        const current = new Map(request.result.map(row => [row.id, row]));
        for (const incoming of records[name]) {
          const existing = current.get(incoming.id) ?? null;
          const action = decision(name, incoming, existing);
          if (action === 'skip') {
            result.skipped++;
          } else if (action === 'add' && existing === null) {
            store.add({ ...incoming, _backupRevision: id() });
            result.added++;
          } else {
            failed = true;
            tx.abort();
            return;
          }
        }
      };
      request.onerror = () => {
        failed = true;
        tx.abort();
      };
    }

    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(new Error('Не удалось восстановить резервную копию из локальной базы.'));
    tx.onabort = () => reject(new Error('Восстановление отменено из-за конфликта или изменения базы.'));
  });
}
export const id=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
