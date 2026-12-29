// Georeference the open INSPIRE OI tiles. No maps, photos, GPS data or
// network services are used at build time unless this optional tool is run.
// Requires rio (with GDAL's JP2OpenJPEG driver) and unzip on PATH.
import { readFile,writeFile,access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

if(!process.argv[2])throw new Error('Pass the directory of ČÚZK OI archives.');
const cwd=resolve(process.argv[2]),root=fileURLToPath(new URL('../',import.meta.url));
const pilot=process.argv.includes('--pilot');
const config={cwd,encoding:'utf8',env:{...process.env,GDAL_NUM_THREADS:'1',GDAL_CACHEMAX:'96',OPJ_NUM_THREADS:'2'}};
const rio=(...args)=>execFileSync('rio',args,config);
const bounds={west:12.9195,south:50.375,east:12.9995,north:50.422,w:3200,h:2928};
const {west,south,east,north,w,h}=bounds;
const sources=[],years=new Set();
for(const x of [352,354,356])for(const y of [5582,5584,5586]){
  const stem=x+'_'+y;
  if(pilot&&stem!=='354_5584')continue;
  await access(join(cwd,stem+'.zip'));
  // Extract named files only. Read the six terms of the supplied J2W to
  // verify origin, cell registration and grid orientation before merging.
  execFileSync('unzip',['-oq',stem+'.zip',stem+'.gml',stem+'.j2w',stem+'.jp2'],config);
  const gml=await readFile(join(cwd,stem+'.gml'),'utf8');
  assert.match(gml,/EPSG\/0\/3045/);
  const world=(await readFile(join(cwd,stem+'.j2w'),'utf8')).trim().split(/\s+/).map(Number);
  assert.deepEqual(world,[.125,0,0,-.125,1000*x+.0625,1000*y+1999.9375]);
  const dates=Array.from(gml.matchAll(/<gml:timePosition>(\d{4})-/g),m=>m[1]);
  assert.ok(dates.length);for(const year of dates)years.add(year);
  const data=JSON.parse(rio('info',stem+'.jp2'));
  assert.equal(data.driver,'JP2OpenJPEG');
  assert.deepEqual([data.width,data.height,data.count,data.dtype],[16000,16000,3,'uint8']);
  assert.deepEqual(data.bounds,[x*1000,y*1000,x*1000+2000,y*1000+2000]);
  sources.push({stem,x:(x-352)*1000,y:(5586-y)*1000});
}
// The world files store easting then northing. Use the x,y variant of
// ETRS89 / UTM 33N. Each 2 km source tile has a 1 m overview.
const merged=`<VRTDataset rasterXSize="6000" rasterYSize="6000">
<SRS dataAxisToSRSAxisMapping="1,2">EPSG:25833</SRS>
<GeoTransform>352000,1,0,5588000,0,-1</GeoTransform>
${['Red','Green','Blue'].map((name,i)=>`<VRTRasterBand dataType="Byte" band="${i+1}">
<ColorInterp>${name}</ColorInterp>
${sources.map(q=>`<SimpleSource>
<SourceFilename relativeToVRT="1">${q.stem}.jp2</SourceFilename>
<SourceBand>${i+1}</SourceBand>
<SrcRect xOff="0" yOff="0" xSize="16000" ySize="16000"/>
<DstRect xOff="${q.x}" yOff="${q.y}" xSize="2000" ySize="2000"/>
</SimpleSource>`).join('\n')}
</VRTRasterBand>`).join('\n')}
</VRTDataset>`;
const target=`<VRTDataset rasterXSize="${w}" rasterYSize="${h}">
<SRS dataAxisToSRSAxisMapping="2,1">EPSG:4326</SRS>
<GeoTransform>${west},${(east-west)/w},0,${north},0,${(south-north)/h}</GeoTransform>
<VRTRasterBand dataType="Byte" band="1"/>
</VRTDataset>`;
await writeFile(join(cwd,'survey.vrt'),merged);
await writeFile(join(cwd,'map.vrt'),target);
rio('warp','survey.vrt','map.tif','--like','map.vrt','--resampling','bilinear','-f','GTiff','--overwrite');
const info=JSON.parse(rio('info','map.tif'));
assert.equal(info.crs,'EPSG:4326');
assert.equal(info.count,3);
assert.deepEqual(info.shape,[h,w]);
for(const [i,n] of [west,south,east,north].entries())assert.ok(Math.abs(n-info.bounds[i])<1e-8);
rio('convert','map.tif','ortho.jpg','-f','JPEG','--co','quality=87','--overwrite');
const bytes=await readFile(join(cwd,'ortho.jpg'));
const year=[...years].sort().join('–');
console.log(sources.length,'tiles,',year,w+' × '+h,bytes.length,'bytes');
if(!pilot){
  assert.equal(sources.length,9);
  assert.ok(bytes.length>100000&&bytes.length<6000000);
  await writeFile(join(root,'web/maps/ortho-klinovec.gz'),gzipSync(bytes,{level:9}));
  await writeFile(join(root,'web/app/ortho-info.json'),JSON.stringify({...bounds,year})+'\n');
}
