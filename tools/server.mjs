import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicFeeds } from '../relay/mountain.mjs';
import { build } from 'esbuild';
const root = fileURLToPath(new URL('../',import.meta.url));
const feeds=publicFeeds();
const types = {'.html':'text/html;charset=utf-8','.css':'text/css;charset=utf-8','.js':'text/javascript;charset=utf-8',
  '.json':'application/json','.webmanifest':'application/manifest+json','.ttf':'font/ttf','.svg':'image/svg+xml',
  '.png':'image/png','.txt':'text/plain;charset=utf-8','.gz':'application/octet-stream'};
export const serve = (dir='web') => createServer(async (req,res)=>{
  try {
    const base=resolve(root,dir);
    const path = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path.startsWith('/mountain/'))return feeds(req,res);
    const file=resolve(base,'.'+(path==='/'?'/index.html':path));
    if (!file.startsWith(base+sep) || !['HEAD','GET'].includes(req.method)) throw new Error();
    let data;
    if (['/app/main.js','/app/resort.js'].includes(path) && dir==='web') {
      const result = await build({entryPoints:[file], bundle:true, write:false, target:'es2022',format:'esm'});
      data=result.outputFiles[0].contents;
    } else data=await readFile(file);
    res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream',
      'content-length':data.length,'cache-control':'no-cache','x-content-type-options':'nosniff',
      'referrer-policy':'no-referrer', 'permissions-policy':'geolocation=(self)',
      'content-security-policy':"default-src 'self'; connect-src 'self' https: http://127.0.0.1:*; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
    res.end(req.method==='HEAD'?undefined:data);
  } catch { res.writeHead(404);res.end('Not found'); }
});
if (process.argv[1]===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT)||4173, host=process.env.HOST||'127.0.0.1';
  serve(process.argv.includes('--dist')?'dist/site':'web').listen(port,host,()=>console.log('OpenSlopes at http://'+host+':'+port));
}
