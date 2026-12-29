// Pass a disposable simulator UDID and the .xctestrun produced by build-for-testing.
// The extra HTTP server is a local-only simulated second phone for XCUITest.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { FriendMesh } from '../web/app/mesh.js';
import { publishOldFix } from './expiry.mjs';
import { exchange } from '../web/app/internet.js';
import { relayServer } from '../relay/server.mjs';

const [id,path,option]=process.argv.slice(2);
const expiry=option==='expiry';let cutoff=0;
if(!/^[a-f0-9-]{36}$/i.test(id) || !path?.endsWith('.xctestrun')) throw Error('Provide simulator UDID and .xctestrun file.');
const start=async server=>new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',
  ()=>ok('http://127.0.0.1:'+server.address().port)));
const peer=new FriendMesh(), token=randomBytes(32).toString('base64url');
const relay=relayServer({token}), origin=await start(relay);
const control=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  try {
    if(req.url==='/pair' && req.method==='POST') {
      let id='';
      for await(const data of req) id+=data;
      const friend=peer.add(id,'Simulator');
      if(expiry){res.writeHead(204);res.end();return;}
      const t=Date.now()-840000;
      const fix={lat:46.0152,lon:7.758,t,acc:6};
      peer.grant(friend,'ride',true,fix,t);
      await exchange({origin,token},peer.internetBatch(fix,'ride'));
      console.log('Simulated peer sent a sealed 14-minute-old fix.');
      res.writeHead(204);res.end();return;
    }
    if(expiry&&req.url==='/clock'){
      const {expires}=await publishOldFix(peer,{origin,token});
      cutoff=expires;
      console.log('Klínovec test fix with 40 seconds remaining on the original hour.');
      res.end('sent');return;
    }
    if(expiry&&req.url==='/offline'){
      relay.close();relay.closeAllConnections();
      console.log('Relay stopped before restarting the app.');
      res.end('offline');return;
    }
    if(expiry&&req.url==='/expired'&&cutoff){
      const late=Date.now()-cutoff;
      console.log('Offline iPhone expiry check',late,'ms after original expiry.');
      if(late>=0&&late<12000){res.end('expired');return;}
    }
    if(['/pin','/stop','/background'].includes(req.url)) {
      for(let i=0;i<(req.url==='/background'?150:20);i++) {
        const batch=peer.internetBatch(null,null);
        const result=await exchange({origin,token},batch);
        peer.acceptInternet(result.items);
        const f=peer.friends[0];
        if(req.url==='/pin' && f.position && Math.abs(f.position[1]-46.015)<0.0001) {
          console.log('Peer decrypted the expected iPhone fix.');
          res.end('received');return;
        }
        if(req.url==='/background' && f.position && Math.abs(f.position[1]-46.01466)<0.00002) {
          console.log('Peer decrypted a newer iPhone fix with OpenSlopes in the background.');
          res.end('updated');return;
        }
        if(req.url==='/stop' && f.pinVersion && !f.position) {
          console.log('Peer received the authenticated iPhone withdrawal.');
          res.end('cleared');return;
        }
        await wait(300);
      }
    }
    res.writeHead(404);res.end('not received');
  } catch {res.writeHead(400);res.end();}
});
const fixture=await start(control);
const file=join(dirname(resolve(path)),'relay-'+process.pid+'.xctestrun');
try {
  copyFileSync(path,file);
  for(const [name,value] of Object.entries({OS_TEST_INVITE:origin+'#'+token,OS_TEST_FRIEND:peer.id,OS_TEST_CONTROL:fixture,OS_TEST_EXPIRY:expiry?'1':'0'}))
    execFileSync('plutil',['-insert','OpenSlopesUITests.EnvironmentVariables.'+name,'-string',value,file]);
  const args=['-xctestrun',file,'-resultBundlePath',join(dirname(file),'relay-'+process.pid+'.xcresult'),'-destination','platform=iOS Simulator,id='+id,'-parallel-testing-enabled','NO'];
  if(option==='only'||expiry) args.push('-only-testing:OpenSlopesUITests/OpenSlopesUITests/testInternetRelay');
  const child=spawn('xcodebuild',[...args,'test-without-building'],{stdio:'inherit'});
  process.exitCode=await new Promise(ok=>child.on('close',code=>ok(code??1)));
} finally {
  unlinkSync(file);
  control.close();relay.close();
}
