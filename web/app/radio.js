import { tr } from './locale.js';
// Same byte framing as NearbyRadio.java and NearbyRadio.swift.
// One write-acknowledged transfer followed by bounded read requests.
import { WIRE_LIMIT } from './mesh.js';

export const SERVICE='a41b3d22-749f-42ca-9fb5-bb54d9643120';
export const DATA='a41b3d22-749f-42ca-9fb5-bb54d9643121';

export async function exchange(characteristic,text,limit=19) {
  if (!Number.isInteger(limit) || limit<1 || limit>180) throw new Error(tr('Invalid Bluetooth chunk size.'));
  const blob=new TextEncoder().encode(text);
  if (!blob.length || blob.length>WIRE_LIMIT) throw new Error(tr('Invalid sync message size.'));
  for(let offset=0;offset<blob.length;offset+=limit) {
    const part=blob.slice(offset,offset+limit);
    const frame=new Uint8Array(1+part.length);
    frame[0]=0x40|(offset?0:1)|(offset+part.length>=blob.length?2:0);
    frame.set(part,1);
    await characteristic.writeValueWithResponse(frame);
  }
  const bytes=new Uint8Array(WIRE_LIMIT);
  let offset=0;
  while (offset<WIRE_LIMIT) {
    await characteristic.writeValueWithResponse(Uint8Array.of(0x50,offset>>8,offset&255,limit));
    const reply=await characteristic.readValue();
    if (reply.byteLength<2 || reply.byteLength-1>limit || offset+reply.byteLength-1>WIRE_LIMIT) break;
    const final=reply.getUint8(0);
    if (final>1) break;
    bytes.set(new Uint8Array(reply.buffer,reply.byteOffset+1,reply.byteLength-1),offset);
    offset+=reply.byteLength-1;
    if (final) return new TextDecoder().decode(bytes.slice(0,offset));
  }
  throw new Error(tr('The nearby transfer was interrupted. Try again with both apps open.'));
}

export async function bluetoothExchange(makePacket) {
  if (!navigator.bluetooth) throw new Error(tr('Automatic Bluetooth requires the phone app. You can also exchange a sync file.'));
  const device=await navigator.bluetooth.requestDevice({filters:[{services:[SERVICE]}]});
  try {
    const server=await device.gatt.connect();
    const service=await server.getPrimaryService(SERVICE);
    // Permission prompts and the device picker can outlast a position grant.
    const characteristic=await service.getCharacteristic(DATA);
    return await exchange(characteristic,makePacket());
  } finally {device.gatt?.disconnect();}
}
