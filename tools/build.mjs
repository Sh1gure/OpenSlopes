import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import {loadCatalog,DISCOVER} from '../web/app/atlas.js';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import './notices.mjs';
import {allowedPublic} from './public-patterns.mjs';
import {updateTerrainOptions} from './terrain-options.mjs';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
updateTerrainOptions();
const output='dist/site';
await mkdir(output+'/app',{recursive:true});
for (const path of ['index.html','privacy.html','tracker.html','mountain.css','manifest.webmanifest','style.css','assets','maps'])
  await cp('web/'+path,output+'/'+path,{recursive:true,filter:file=>!file.split('/').at(-1).startsWith('.')});
// The website uses public reports. No private relay key or friend identity
// belongs in either HTML file. The path alone is enough for same-origin hosts.
let feedOrigin='';
if(process.env.PUBLIC_FEED_ORIGIN){
  const u=new URL(process.env.PUBLIC_FEED_ORIGIN);
  if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search||u.pathname!=='/')throw Error('Use a bare HTTPS public feed origin.');
  feedOrigin=u.origin;
}
for(const page of ['index.html','tracker.html']){
  const path=output+'/'+page;
  const html=await readFile(path,'utf8');
  await writeFile(path,html.replace('</head>','  <meta name="openslopes-feed-origin" content="'+feedOrigin+'">\n</head>'));
}
await build({entryPoints:['web/app/resort.js'],bundle:true,format:'iife',target:['safari16.4','chrome110'],
  minify:true,outfile:output+'/app/resort.js',define:{__PACKAGED__:'true'}});
const result=await build({entryPoints:['web/app/main.js'],bundle:true,format:'iife',target:['safari16.4','chrome110'],
  write:false,minify:true,define:{__PACKAGED__:'true'}});
const js=result.outputFiles[0].text;
await writeFile(output+'/app/main.js',js);
await build({entryPoints:['web/app/recording-mesh.js'],bundle:true,format:'iife',
  globalName:'RecordingMesh',target:'es2020',minify:true,outfile:'dist/recording-mesh.js'});

const cacheFiles=['./','./index.html','./privacy.html','./tracker.html','./mountain.css','./app/resort.js','./style.css','./manifest.webmanifest','./app/main.js'];
const packed={};
const hash=createHash('sha256');
for(const folder of ['assets','maps']) {
  for(const name of (await readdir('web/'+folder)).sort()) {
    if(name.startsWith('.')) continue;
    cacheFiles.push('./'+folder+'/'+name);
    if(folder==='maps'&&name.endsWith('.gz')) packed[name.slice(0,-3)]=(await readFile('web/maps/'+name)).toString('base64');
  }
}
const sw=await readFile('web/sw.js','utf8');
hash.update(sw);
for (const path of cacheFiles.slice(1)) hash.update(await readFile(output+'/'+path));
const key=hash.digest('hex').slice(0,16);
await writeFile(output+'/sw.js','const version="'+key+'",files='+JSON.stringify(cacheFiles)+';\n'+sw);

// The desktop copy works from a single file. Phones load individual map
// blocks from their application bundles so startup cost stays independent
// of the size of the offline atlas.
let css=await readFile('web/style.css','utf8');
for (const [file,mime] of [['manrope.ttf','font/ttf'],['klinovec.svg','image/svg+xml']]) {
  const value=(await readFile('web/assets/'+file)).toString('base64');
  css=css.replaceAll('url(./assets/'+file+')','url(data:'+mime+';base64,'+value+')');
}
// Some WebViews cap CSS custom-property values at 1 MiB. Keep the artwork
// in a blob URL so the single-file build also works in those engines.
css=css.replace('url(./assets/alpine.png)','none');
const art=(await readFile('web/assets/alpine.png')).toString('base64');
const initArt=`{const raw=atob("${art}");const bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);const uri=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));document.documentElement.style.setProperty('--winter','url('+uri+')');}\n`;
const template=(await readFile('web/tracker.html','utf8'))
  .replace(/  <link rel="(icon|apple-touch-icon|manifest)"[^\n]+\n/g,'')
  .replace('<link rel="stylesheet" href="./style.css">',()=>'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src data:; img-src data: blob:; media-src blob:; base-uri \'none\'; form-action \'none\'"><style>'+css+'</style>');
const bundle=(page,assets)=>page.replace('<script type="module" src="./app/main.js"></script>',
  ()=>'<script>'+(initArt+assets+js).replaceAll('</script','<\\/script')+'</script>');
const desktop=template.replace("default-src 'none';","default-src 'none'; connect-src https: http://127.0.0.1:*;");
const html=bundle(desktop,'window.localFiles='+JSON.stringify(packed)+';\n');
await writeFile('dist/OpenSlopes.html',html);
await writeFile('dist/OpenSlopes-Klinovec.html',html.replace('<html lang="en">','<html lang="en" data-resort="klinovec">'));
await mkdir('dist/phone',{recursive:true});
// Siri and Spotlight use the same offline resort titles and local aliases
// as the map. This index contains only public place names and area IDs.
const areas=await loadCatalog(async name=>new Response(gunzipSync(await readFile('web/maps/'+name+'.gz'))));
const resorts=[...areas.values()].map(({id,title,country,locality,region,search})=>({
  id,title,region:[locality||region,country].filter(Boolean).join(' · '),search,
  featured:DISCOVER.findIndex(prefix=>id.startsWith(prefix))
}));
await writeFile('dist/phone/resorts.json',JSON.stringify(resorts));
await writeFile('dist/phone/public-patterns.txt',allowedPublic.join('\n'));
await writeFile('dist/phone/OpenSlopes.html',bundle(template.replace("default-src 'none';","default-src 'none'; connect-src 'self';"),''));
console.log('Built site '+key+', '+cacheFiles.length+' offline entries and '+(Buffer.byteLength(html)/1048576).toFixed(1)+' MiB standalone HTML.');
