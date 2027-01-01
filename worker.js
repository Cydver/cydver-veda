import {loadPyodide} from './pyodide.mjs';
import {openPackage} from './crypto.js';

async function start({engine,data}) {
  const [py,modules,db] = await Promise.all([
    loadPyodide({indexURL:new URL('./', self.location).href}),
    openPackage(engine),openPackage(data)
  ]);
  for (const bytes of [modules,db]) {
    py.FS.writeFile('/tmp/package.zip',new Uint8Array(bytes));
    py.runPython('import zipfile,os; zipfile.ZipFile("/tmp/package.zip").extractall("/app");os.chdir("/app")');
    py.FS.unlink('/tmp/package.zip');
  }
  py.runPython('import sys;sys.path.insert(0,"/app");from runtime import respond');
  return py.globals.get('respond');
}
let ready;
self.onmessage = async ({data:msg}) => {
  if (msg.engine) {
    ready=start(msg);
    ready.catch(e=>postMessage({failed:e.message}));
    return;
  }
  const {id,url,body}=msg;
  try {
    const respond = await ready;
    postMessage({id,status:200,body:respond(url,body)});
  } catch (e) {
    console.error(e.message);
    const reason = e.message.match(/ValueError: ([^\n]{1,180})$/m)?.[1];
    postMessage({id,status:422,body:JSON.stringify({error:reason||'Could not calculate this selection. Try again.'})});
  }
};
