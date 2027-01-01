const text = new TextEncoder();
export function decode(str) {
  return Uint8Array.from(atob(str.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
}
export async function openPackage({name,id,key,bytes}) {
  const data=new Uint8Array(bytes);
  return crypto.subtle.decrypt({
    name:'AES-GCM',iv:data.subarray(0,12),additionalData:text.encode('uce-clan:v1:'+name+':'+id)
  },key,data.subarray(12));
}
export async function readJSON(bytes,compressed=true) {
  const stream = new Blob([bytes]).stream();
  return new Response(compressed?stream.pipeThrough(new DecompressionStream('gzip')):stream).json();
}
export async function openSeason({id,key,bytes}) {
  const v=await readJSON(bytes,false);
  if (v.shareId!==id || v.version!==1 || v.format!=='gundam-uce-roadmap-private' ||
      v.cipher!=='AES-GCM-256'||!['gzip','none'].includes(v.compression||'none'))
    throw new Error('Unrecognized roadmap format.');
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(v.iv),
    additionalData:text.encode('gundam-uce-roadmap-private:v1:'+id)},key,decode(v.data));
  return readJSON(plain,v.compression==='gzip');
}
