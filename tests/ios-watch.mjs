// Isolated paired simulators only. Pass both UDIDs and the .xctestrun file.
import { execFileSync,spawn } from 'node:child_process';
import { copyFileSync,readFileSync,unlinkSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { AREAS,loadCatalog,KLINOVEC,getLines } from '../web/app/atlas.js';

const [id,watch,path,kind]=process.argv.slice(2);
if(![id,watch].every(v=>/^[a-f0-9-]{36}$/i.test(v))||id===watch||!path?.endsWith('.xctestrun'))
  throw Error('Provide disposable simulator UDIDs for iPhone and Watch, followed by .xctestrun.');
const sim=(...args)=>execFileSync('xcrun',['simctl',...args],{encoding:'utf8'}).trim();
const pairs=JSON.parse(sim('list','pairs','--json')).pairs;
if(!Object.values(pairs).some(p=>p.phone?.udid===id&&p.watch?.udid===watch))throw Error('Pair these simulators before the test.');
globalThis.readBundledMap=async name=>readFileSync('web/maps/'+name+'.gz','base64');
await loadCatalog();
const line=(await getLines(AREAS.get(KLINOVEC))).find(l=>l.ref==='3'&&!l.lift);
const waypoints=line.points.map(p=>p.lat+','+p.lon);
const products=dirname(resolve(path)),file=join(products,'watch-'+process.pid+'.xctestrun');
const phoneID='org.openslopes.app',watchID=phoneID+'.watchkitapp';
sim('install',id,join(products,'Debug-iphonesimulator/OpenSlopes.app'));
sim('install',watch,join(products,'Debug-watchsimulator/WatchSlopes.app'));
sim('privacy',id,'grant','location',phoneID);
sim('privacy',watch,'grant','location',watchID);
copyFileSync(path,file);
try{
  execFileSync('plutil',['-insert','OpenSlopesUITests.EnvironmentVariables.OS_TEST_WATCH','-string','1',file]);
  if(kind==='handoff')execFileSync('plutil',['-insert','OpenSlopesUITests.EnvironmentVariables.OS_TEST_HANDOFF','-string','1',file]);
  sim('location',watch,'start','--speed=12','--interval=1',...waypoints);
  sim('launch','--terminate-running-process',watch,watchID);
  const child=spawn('xcodebuild',['-xctestrun',file,'-resultBundlePath',join(products,'watch-'+process.pid+'.xcresult'),
    '-destination','platform=iOS Simulator,id='+id,'-parallel-testing-enabled','NO',
    '-only-testing:OpenSlopesUITests/OpenSlopesUITests/testPairedWatch','test-without-building'],{stdio:'inherit'});
  process.exitCode=await new Promise(ok=>child.on('close',code=>ok(code??1)));
}finally{
  sim('location',watch,'clear');
  unlinkSync(file);
}
