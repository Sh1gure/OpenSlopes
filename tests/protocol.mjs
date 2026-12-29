// Check the actual Swift, Android and Web Bluetooth senders and receivers on
// identical examples. A changed reply must not affect a transfer in flight.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { SERVICE, DATA, exchange } from '../web/app/radio.js';
import { WIRE_LIMIT, FriendMesh } from '../web/app/mesh.js';

const dir='test-results/protocol';
mkdirSync(dir,{recursive:true});
const inputs=[];
for (const length of [1,18,19,20,179,180,181,255,256,1025,5240,WIRE_LIMIT-1,WIRE_LIMIT])
  for (const size of [19,60,180]) inputs.push([length,size]);
const input=inputs.map(row=>row.join(' ')).join('\n')+'\n';
const trace=(cmd,args)=>execFileSync(cmd,args,{input,encoding:'utf8',maxBuffer:6e6}).trim().split('\n');

execFileSync('javac',['-d',dir,'android/app/src/main/java/org/openslopes/app/Mailbox.java','tests/protocol/MailboxTest.java']);
const java=trace('java',['-cp',dir,'org.openslopes.app.MailboxTest']);
const worker=process.platform==='darwin'?['ios/RecordingMesh.swift']:[];
execFileSync('swiftc',['-module-cache-path',dir+'/swiftcache','ios/Mailbox.swift',...worker,'tests/protocol/main.swift','-o',dir+'/mailbox']);
const swift=trace(dir+'/mailbox',[]);
assert.equal(java.length,swift.length);
for(let i=0;i<swift.length;i++) assert.equal(swift[i],java[i],'Swift and Java disagreed on frame '+i);
assert.equal(swift[0],[SERVICE,DATA,WIRE_LIMIT,180].join(' '));
let cursor=1;
for(const [length,size] of inputs) {
  const simulatedRadio={
    async writeValueWithResponse(bytes) {
      assert.equal(Buffer.from(bytes).toString('base64'),swift[cursor++]);
    },
    async readValue() {
      const bytes=Buffer.from(java[cursor++],'base64');
      return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    }
  };
  const expected=Array.from({length},(_,i)=>String.fromCharCode(65+i%26)).join('');
  assert.equal(await exchange(simulatedRadio,'a'.repeat(length),size),expected);
}
assert.equal(cursor,swift.length);
console.log(inputs.length+' Bluetooth round trips agree across Swift, Java and JavaScript. '+(cursor-1)+' frames checked.');
if(worker.length) {
  const a=new FriendMesh(),b=new FriendMesh();
  a.add(b.id,'B');b.add(a.id,'A');
  const at=Date.now();
  const fix={lat:45.4321,lon:7.0987,t:at,acc:6};
  a.grant(a.get(b.id),'ski',true,fix,at);
  const plan={...a.recordingPlan([],'ski'),internet:a.internetPlan('ski',at)};
  const info={plan,at,fix,packet:b.build([],null,null,at)};
  const out=execFileSync(dir+'/mailbox',[],{input:JSON.stringify(info)+'\n',encoding:'utf8'});
  const answer=JSON.parse(out.trim().split('\n').at(-1));
  assert.equal(answer.source,0);
  assert.ok(b.acceptInternet(answer.batch.write,at));
  assert.deepEqual(b.get(a.id).position,[at,fix.lat,fix.lon,6]);
  assert.deepEqual(b.accept(answer.packet,at).friend.position,[at,fix.lat,fix.lon,6]);
  console.log('The Swift background worker exchanged authenticated Bluetooth and internet updates using Apple JavaScriptCore.');
}
