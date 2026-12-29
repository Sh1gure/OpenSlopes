// Publish one signed-in-time test update with a genuine age. The app clock,
// retention rule and transports are unmodified. Keep the two timestamps
// separate to catch implementations that reset the hour on delivery.
import { FriendMesh } from '../web/app/mesh.js';
import { exchange } from '../web/app/internet.js';
import { parezovka } from './piste.mjs';
import assert from 'node:assert/strict';

export async function publishOldFix(peer,config,remaining=40000){
  assert.ok(peer instanceof FriendMesh&&peer.friends.length===1);
  const point=(await parezovka())[10];
  const expires=Date.now()+remaining;
  const t=expires-3600000;
  const fix={lat:point.lat,lon:point.lon,acc:4,t};
  peer.grant(peer.friends[0],'simulated',true,fix,t);
  const batch=peer.internetBatch(fix,'simulated',t);
  assert.equal(batch.write.length,1);
  const result=await exchange(config,batch);
  assert.equal(result.stored.length,1);
  return {expires,t};
}
