import { tr } from './locale.js';
// Bundled separately for the two native JS runtimes. Only the host app loads
// this trusted source. The radio supplies data, never executable code.
import './recording-env.js';
import nacl from 'tweetnacl';
import { toByteArray } from 'base64-js';
import { FriendMesh, CONTACT_LIMIT } from './mesh.js';

let mesh,internet,rows,ride,entropy,offset;
nacl.setPRNG((target,length)=>{
  if (!entropy || offset+length>entropy.length) throw new Error(tr('Missing secure randomness.'));
  target.set(entropy.subarray(offset,offset+length));
  offset+=length;
});

export function install(planJSON) {
  const plan=JSON.parse(planJSON);
  mesh=plan.friends?FriendMesh.forRecording(plan):null;
  internet=plan.internet?FriendMesh.forRecording(plan.internet):null;
  if ((!mesh && !internet) || (internet && plan.internet.ride!==plan.ride)) throw new Error(tr('Invalid recording.'));
  rows=plan.rows;
  ride=plan.ride;
  return 'ready';
}
// Android's isolated JS service accepts expressions. Only Base64 tokens and
// decimal timestamps are interpolated by its caller.
export function installEncoded(plan) {return install(atob(plan));}
export function stepEncoded(now,fix,packet,random) {
  return step(now,atob(fix),atob(packet),random);
}
export function withdraw(now,random) {
  return step(now,'','',random,true);
}

// Each call receives fresh bytes from SecureRandom / SecRandomCopyBytes.
// Reserve independent nonces for direct, multi-hop and internet messages.
export function step(now,fixJSON,packet,random,stopping=false) {
  if ((!mesh && !internet) || !Number.isSafeInteger(now)) throw new Error(tr('Inactive recording.'));
  const incoming=packet && mesh?.accept(packet,now);
  if (packet && !incoming) return '{}';
  entropy=toByteArray(random);
  offset=0;
  try {
    if (entropy.length!==3*CONTACT_LIMIT*nacl.box.nonceLength) throw new Error(tr('Wrong randomness length.'));
    const fix=fixJSON?JSON.parse(fixJSON):null;
    if(stopping) internet?.stopPositions(now);
    const outgoing=stopping?undefined:mesh?.buildRows(rows,fix,ride,now);
    const batch=internet?.internetBatch(fix,ride,now,false);
    const finished=internet && !internet.friends.some(f=>f.online);
    return JSON.stringify({packet:outgoing,batch:batch?.write.length?batch:undefined,finished,
      source:incoming?mesh.friends.indexOf(incoming.friend):-1,
      mail:!!(incoming?.delivered?.length || incoming?.queued)});
  } finally {entropy.fill(0);entropy=null;}
}
