// メモリ上の偽 Firestore（確認用）。localStorage に保存。
const K='fakefs';const load=()=>JSON.parse(localStorage.getItem(K)||'{}');let S=load();const save=()=>localStorage.setItem(K,JSON.stringify(S));
const subs=[];
export function getFirestore(){return {}}
export function doc(db,c,id){return {c,id}}
export function collection(db,c){return {c}}
export function documentId(){return '__id__'}
export function where(f,op,v){return {op,v}}
export function query(col,...w){return {c:col.c,w}}
export function serverTimestamp(){return {__ts:1}}
export function increment(n){return {__inc:n}}
const snapDoc=(id,v)=>({id,exists:()=>v!==undefined,data:()=>v});
const snapCol=(c,filter=()=>true)=>{const m=S[c]||{};const docs=Object.keys(m).filter(filter).map(id=>snapDoc(id,m[id]));return {forEach:f=>docs.forEach(f),docs,size:docs.length}};
export async function getDoc(r){return snapDoc(r.id,(S[r.c]||{})[r.id])}
export async function getDocs(q){return snapCol(q.c,id=>q.w.every(w=>w.op==='>='?id>=w.v:w.op==='<='?id<=w.v:true))}
function apply(r,data){const m=S[r.c]=S[r.c]||{};const cur=m[r.id]||{};for(const k in data){const v=data[k];if(v&&v.__inc)cur[k]=(cur[k]||0)+v.__inc;else if(v&&v.__ts)cur[k]=Date.now();else if(v&&typeof v==='object'&&!Array.isArray(v))cur[k]={...(cur[k]||{}),...v};else cur[k]=v}m[r.id]=cur}
export function writeBatch(){const ops=[];return {set(r,d){ops.push([r,d])},async commit(){ops.forEach(([r,d])=>apply(r,d));save();subs.forEach(s=>s())}}}
export function onSnapshot(col,ok){const f=()=>ok(snapCol(col.c));subs.push(f);setTimeout(f,300);return ()=>{}}
