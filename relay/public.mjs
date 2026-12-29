// Public website host, or a feed-only upstream for an existing static site.
// No dependency on the private relay process, its data directory or tokens.
import { createServer } from 'node:http';
import { existsSync,realpathSync } from 'node:fs';
import { open,realpath } from 'node:fs/promises';
import { join,resolve,extname,sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { publicFeeds } from './mountain.mjs';

const top=fileURLToPath(new URL('../',import.meta.url));
const types={
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.json':'application/json','.webmanifest':'application/manifest+json','.gz':'application/octet-stream',
  '.ttf':'font/ttf','.svg':'image/svg+xml','.png':'image/png','.txt':'text/plain; charset=utf-8'
};
const pages=new Set(['index.html','privacy.html','tracker.html','mountain.css','style.css','manifest.webmanifest','sw.js',
  'app/main.js','app/resort.js']);
const asset=/^(?:assets\/[A-Za-z0-9_-]+\.(?:png|svg|txt|ttf)|maps\/[A-Za-z0-9_-]+\.(?:gz|json))$/;
const policy="default-src 'self'; connect-src 'self' https: http://127.0.0.1:*; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

function website(path){
  if(!path)path=existsSync(join(top,'dist/site/index.html'))?join(top,'dist/site'):top;
  const dir=realpathSync(path);
  if(!existsSync(join(dir,'index.html')))throw new Error('Website missing. Run npm run build or use --feeds-only.');
  return dir;
}

export function publicServer({dir,feedsOnly=false,clock,fetcher,limit}={}){
  const base=feedsOnly?null:website(dir);
  const feed=publicFeeds({clock,fetcher,limit});
  return createServer({maxHeaderSize:8192,requestTimeout:12000,headersTimeout:10000},async (req,res)=>{
    if(req.url.startsWith('/mountain/'))return feed(req,res);
    const end=status=>{res.writeHead(status,{'Cache-Control':'no-store'});res.end();};
    if(!base||!req.url.startsWith('/'))return end(404);
    const name=req.url.slice(1).split('?',1)[0]||'index.html';
    // The deployable ZIP may include server code next to index.html. Never
    // expose arbitrary files, dotfiles or a symlink outside the web root.
    if(!pages.has(name)&&!asset.test(name))return end(404);
    if(req.method!=='GET'&&req.method!=='HEAD'){
      res.setHeader('Allow','GET, HEAD');
      return end(405);
    }
    let file;
    try{
      const path=join(base,name);
      if(!path.startsWith(base+sep)||await realpath(path)!==path)return end(404);
      file=await open(path,'r');
      const info=await file.stat();
      if(!info.isFile())return end(404);
      res.writeHead(200,{
        'Content-Type':types[extname(name)],'Content-Length':info.size,'Cache-Control':'no-cache',
        'X-Content-Type-Options':'nosniff','Content-Security-Policy':policy,
        'Referrer-Policy':'no-referrer','Permissions-Policy':'geolocation=(self)'
      });
      if(req.method==='HEAD')return res.end();
      await pipeline(file.createReadStream(),res);
    }catch{
      if(!res.headersSent&&!res.destroyed)end(404);
      else res.destroy();
    }finally{
      await file?.close().catch(()=>{});
    }
  });
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const feedsOnly=process.argv.includes('--feeds-only');
  const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||4173);
  const server=publicServer({dir:process.env.SITE_DIR,feedsOnly});
  server.listen(port,host,()=>console.log('OpenSlopes '+(feedsOnly?'public feeds':'website and public feeds')+
    ' listening on '+host+' port '+server.address().port+'.'));
}
