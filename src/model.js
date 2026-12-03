export const rubles=e=>Math.round(Number(e.amount)*Number(e.rate)*100)/100;
export const total=entries=>Math.round(entries.reduce((s,e)=>s+Math.round(rubles(e)*100),0))/100;
export function safeUrl(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.href:null;}catch{return null;}}
