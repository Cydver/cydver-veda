import {decode,openPackage,openSeason,readJSON} from './crypto.js';

const progress = document.querySelector('#progress'), button = document.querySelector('#action');
const authBase = 'https://cydver-roadmap-auth.cydver.workers.dev';
const local = location.hostname==='127.0.0.1';
const storage = local?'uce-local-preview-session':'cydver-roadmap-auth';
const blob = (src,type) => URL.createObjectURL(new Blob([src],{type}));
const script = src => blob(src,'text/javascript');
const retry = () => location.reload();

// The bar covers the first part here. The app's own startup carries it to the end.
function step(done,label) {
  document.querySelector('.track')?.style.setProperty('--progress',done);
  if (label) progress.textContent=label;
}
function notice(message,label='Try again',action=retry) {
  progress.textContent=message;
  button.hidden=false;
  button.textContent=label;
  button.onclick=action;
}
function tokenFromCallback() {
  const params = new URLSearchParams(location.hash.slice(1));
  const auth = params.get('auth');
  if (auth) {
    params.delete('auth');
    history.replaceState(null,'',location.pathname+location.search+(params.size?'#'+params:''));
    if (!local) localStorage.setItem(storage,auth);
  }
  return local ? null : localStorage.getItem(storage);
}

async function unlock(files,token) {
  const base = local?'./':authBase+'/';
  if (local) {
    const r=await fetch('./preview-session',{cache:'no-store'});
    if (!r.ok) throw Error('Preview session unavailable');
    token=(await r.json()).token;
    // The disposable loopback service starts with new keys on each launch.
  }
  const signIn = () => {
    if (local) return retry();
    const url=new URL('auth/start',base);
    url.searchParams.set('share',files.season);
    location.replace(url);
  };
  if (!token) {
    notice('Sign in once to open Veda.','Continue with Discord',signIn);
    return;
  }
  const entries=Object.entries(files);
  const results=await Promise.all(entries.map(async ([name,id])=>{
    const response=await fetch(base+'key/'+id,{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error'});
    if (!response.ok) return {status:response.status};
    const raw=decode((await response.json()).key);
    if (raw.length!==32) throw Error('Invalid key response');
    const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
    raw.fill(0);
    return {name,id,key};
  }));
  if (results.some(r=>r.status===403)) {
    notice('This session cannot open Veda. Ask the owner to check your access.'); return;
  }
  if (results.some(r=>r.status===401)) {
    localStorage.removeItem(storage);
    notice('Your saved session is no longer valid.',local?'Reopen preview':'Continue with Discord',signIn); return;
  }
  if (results.some(r=>r.status)) {
    notice('This release is missing a key or the access service is unavailable. Your sign-in is saved.'); return;
  }
  let loaded=0;
  step(.15,'Loading Veda…');
  await Promise.all(results.map(async r=>{
    const response=await fetch('./'+r.id+'.enc',{cache:r.name==='season'?'no-store':'default'});
    if (!response.ok) throw Error('Package unavailable');
    r.bytes=await response.arrayBuffer();
    loaded++;
    step(.15+.35*loaded/results.length,`Loading Veda · ${loaded} of ${results.length}`);
  }));
  return Object.fromEntries(results.map(r=>[r.name,r]));
}

function assemble(ui,art,season,engine,data,seasonId) {
  const urls=new Map();
  function artURL(src) {
    let name=src.startsWith('icons/altema/') ? src.normalize('NFC') : src.split('/').at(-1);
    if (!Object.hasOwn(art,name)) return './missing-art.svg';
    if (!urls.has(name)) {
      const type=name.endsWith('.webp')?'image/webp':name.endsWith('.jpg')?'image/jpeg':'image/png';
      urls.set(name,blob(decode(art[name]),type));
    }
    return urls.get(name);
  }
  if (Array.isArray(season)) season={units:season};
  if (!Array.isArray(season.units)) throw Error('Invalid season');
  for (const u of season.units) {
    if (typeof u.icon==='string') u.icon=artURL(u.icon);
  }
  window.uceStart={artURL,portraits:ui.portraits,season,seasonId,sample:ui.sample,engine,data};
  for (const css of ui.css) {
    const style=document.createElement('style');
    style.textContent=css; document.head.append(style);
  }
  const body=new DOMParser().parseFromString(ui.html,'text/html').body;
  return async () => {
    // The app's cover continues this screen: the same mark in the same place, with its
    // entrance, bar and status carried on from the moment they had reached.
    const cover=body.querySelector('#startup'),bar=document.querySelector('.track b');
    if (cover) {
      const drawn=1+new DOMMatrixReadOnly(getComputedStyle(bar).transform).m41/(bar.offsetWidth||1);
      cover.dataset.from=drawn;
      cover.style.setProperty('--startup-progress',drawn);
      cover.querySelector('.startup-status').textContent=progress.textContent;
    }
    // Both entrances run on the same clock, so give the second one the first one's start.
    const began=progress.getAnimations()[0]?.startTime ?? document.timeline.currentTime-1e4;
    document.querySelector('#loading-style').remove();
    document.body.replaceWith(body);
    for (const cue of cover?.getAnimations({subtree:true}) ?? [])
      if (cue.effect.target!==cover) cue.startTime=began;
    await import(script(ui.visuals));
    await import(script(ui.app));
  };
}

async function boot() {
  // Remove callback credentials even if the manifest is temporarily unavailable.
  const token=tokenFromCallback();
  if (location.hash || location.search) {
    const {hash,search,pathname}=location;
    const link=/[=&]/.test(hash)?hash:'';
    history.replaceState({link,search,route:link?'':hash},'',pathname);
  }
  const requested=new URLSearchParams(history.state?.link?.slice(1)).getAll('private');
  const response=await fetch('./release.json',{cache:'no-store'});
  if (!response.ok) throw Error('Release unavailable');
  const manifest=await response.json();
  const draft=local && manifest.draft===true && manifest.sample===false;
  if (manifest.version!==1 || (!draft && (manifest.sample!==local || manifest.draft!==undefined)) ||
      Object.keys(manifest.files).sort().join()!=='art,data,engine,season,ui')
    throw Error('This site cannot open this release');
  const {files,history:older=[]}=manifest;
  if (!Array.isArray(older) || (local && older.length)) throw Error('Invalid season list');
  const ids=[...Object.values(files),...older];
  if (ids.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_-]{8,32}$/.test(id)) ||
      new Set(ids.map(id=>id.toLowerCase())).size!==ids.length)
    throw Error('Invalid package identifiers');
  const seasonId=requested[0] ?? files.season;
  if (requested.length>1 || (seasonId!==files.season && !older.includes(seasonId))) {
    notice('This link is unavailable in this release.',
      'Open roadmap',()=>{ history.replaceState(null,'',location.pathname+location.search); retry(); });
    return;
  }
  const parts=await unlock({...files,season:seasonId},token);
  if (!parts) return;
  step(.55,'Opening the roadmap…');
  const unpack=async part=>readJSON(await openPackage(part));
  const [ui,art,season]=await Promise.all([unpack(parts.ui),unpack(parts.art),
    manifest.sample?unpack(parts.season):openSeason(parts.season)]);
  step(.6,'Starting Veda…');
  const mount=assemble(ui,art,season,parts.engine,parts.data,local ? null : parts.season.id);
  await mount();
}
// Following another private link in the same tab must recheck access.
// Tab and record addresses such as #ms/543 belong to the open Veda page.
window.addEventListener('hashchange',event=>{ if(/[=&]/.test(new URL(event.newURL).hash)) retry(); });
window.addEventListener('pageshow',event=>{if(event.persisted) location.reload()});
boot().catch(error=>{
  console.error('Veda startup failed',error.name,error.message);
  if (!progress.isConnected) {
    document.body.replaceChildren(progress,button);
  }
  notice('Could not open this release. Check your connection and retry. Your session has been kept.');
});
