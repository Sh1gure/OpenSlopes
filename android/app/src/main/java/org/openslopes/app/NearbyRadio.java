package org.openslopes.app;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattServer;
import android.bluetooth.BluetoothGattServerCallback;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Foreground, opt-in BLE transport. The static service UUID advertises only the
 * application. The two sides exchange opaque snapshots on a single connection.
 * Each operation is acknowledged before the next one starts.
 */
// Permissions are acquired by MainActivity and checked again at start.
// Asynchronous callbacks also handle revocation races with the OS.
@android.annotation.SuppressLint("MissingPermission")
final class NearbyRadio {
    interface Listener { void accept(String packet,String error); }
    private static final UUID SERVICE=UUID.fromString(Mailbox.SERVICE), DATA=UUID.fromString(Mailbox.DATA);
    private final Context context;
    private final Listener listener;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final Map<BluetoothDevice,Mailbox> inbox=new HashMap<>();
    private final Map<BluetoothDevice,Long> attempts=new HashMap<>();
    private final ArrayDeque<BluetoothDevice> pending=new ArrayDeque<>();
    private BluetoothAdapter adapter;
    private BluetoothGattServer server;
    private BluetoothLeAdvertiser advertiser;
    private BluetoothLeScanner scanner;
    private Outgoing outgoing;
    private byte[] packet;
    private boolean running,scanning;

    NearbyRadio(Context context,Listener listener) {
        this.context=context;
        this.listener=listener;
    }
    void publish(String value) {packet=Mailbox.encode(value);}
    void start(String value) {
        if (android.os.Build.VERSION.SDK_INT>=31) {
            for(String p:new String[]{android.Manifest.permission.BLUETOOTH_SCAN,
                    android.Manifest.permission.BLUETOOTH_CONNECT,android.Manifest.permission.BLUETOOTH_ADVERTISE}) {
                if(context.checkSelfPermission(p)!=android.content.pm.PackageManager.PERMISSION_GRANTED)
                    throw new IllegalStateException("Allow Nearby devices and start sync again.");
            }
        } else if (context.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)
                !=android.content.pm.PackageManager.PERMISSION_GRANTED) {
            throw new IllegalStateException("Location access is required by this Android version to scan for friends.");
        }
        publish(value);
        if (running) return;
        BluetoothManager manager=context.getSystemService(BluetoothManager.class);
        adapter=manager==null?null:manager.getAdapter();
        if (adapter==null || !adapter.isEnabled()) throw new IllegalStateException("Turn on Bluetooth to sync with nearby friends.");
        scanner=adapter.getBluetoothLeScanner();
        advertiser=adapter.getBluetoothLeAdvertiser();
        if (scanner==null || advertiser==null) throw new IllegalStateException("This phone cannot scan and advertise over Bluetooth LE.");
        running=true;
        try {server=manager.openGattServer(context,peripheral);}
        catch (RuntimeException error) {stop();throw error;}
        BluetoothGattService service=new BluetoothGattService(SERVICE,BluetoothGattService.SERVICE_TYPE_PRIMARY);
        service.addCharacteristic(new BluetoothGattCharacteristic(DATA,
            BluetoothGattCharacteristic.PROPERTY_WRITE|BluetoothGattCharacteristic.PROPERTY_READ,
            BluetoothGattCharacteristic.PERMISSION_WRITE|BluetoothGattCharacteristic.PERMISSION_READ));
        boolean registered;
        try {registered=server!=null && server.addService(service);}
        catch (RuntimeException error) {stop();throw error;}
        if (!registered) {
            stop();
            throw new IllegalStateException("Could not start the Bluetooth service.");
        }
    }
    void stop() {
        running=false;
        ui.removeCallbacksAndMessages(null);
        try {if(advertiser!=null) advertiser.stopAdvertising(advertised);} catch(Exception ignored) {}
        try {if(scanning && scanner!=null) scanner.stopScan(discovered);} catch(Exception ignored) {}
        try {if(server!=null) server.close();} catch(Exception ignored) {}
        if(outgoing!=null) outgoing.close();
        server=null;outgoing=null;scanner=null;advertiser=null;scanning=false;
        inbox.clear();pending.clear();attempts.clear();packet=null;
    }
    private void fail(String error) {
        if (!running) return;
        stop();listener.accept(null,error);
    }
    private void advertise() {
        if (!running) return;
        try {
            AdvertiseSettings options=new AdvertiseSettings.Builder()
                    .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_BALANCED)
                    .setConnectable(true).setTimeout(0).build();
            AdvertiseData data=new AdvertiseData.Builder().addServiceUuid(new ParcelUuid(SERVICE))
                    .setIncludeDeviceName(false).setIncludeTxPowerLevel(false).build();
            advertiser.startAdvertising(options,data,advertised);
        } catch(Exception e) {fail("Bluetooth advertising is unavailable.");}
    }
    private final AdvertiseCallback advertised=new AdvertiseCallback() {
        @Override public void onStartSuccess(AdvertiseSettings actual) {ui.post(NearbyRadio.this::scan);}
        @Override public void onStartFailure(int code) {ui.post(()->fail("This device could not advertise the nearby service."));}
    };
    private void scan() {
        if(!running || scanning) return;
        try {
            if(!adapter.isEnabled()) {fail("Bluetooth is off. Start sync again when it is on.");return;}
            attempts.entrySet().removeIf(e->SystemClock.elapsedRealtime()-e.getValue()>90000);
            ScanFilter filter=new ScanFilter.Builder().setServiceUuid(new ParcelUuid(SERVICE)).build();
            ScanSettings options=new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build();
            scanner.startScan(Collections.singletonList(filter),options,discovered);
            scanning=true;
            ui.postDelayed(()->{
                if(!running) return;
                try {scanner.stopScan(discovered);} catch(Exception ignored) {}
                scanning=false;
                ui.postDelayed(this::scan,13000+(long)(Math.random()*4000));
            },11500);
        } catch(Exception e) { fail("Allow Nearby devices and turn on Bluetooth."); }
    }
    private final ScanCallback discovered=new ScanCallback(){
        @Override public void onScanFailed(int code) { ui.post(()->fail("Bluetooth scanning is unavailable. Try starting sync again.")); }
        @Override public void onScanResult(int type,ScanResult result) {
            ui.post(()->{
                if(!running || result==null || !result.isConnectable()) return;
                BluetoothDevice peer=result.getDevice();
                long now=SystemClock.elapsedRealtime();
                if (now-attempts.getOrDefault(peer,-30000L)<20000 || pending.contains(peer)
                        || pending.size()>=12 || inbox.containsKey(peer)) return;
                attempts.put(peer,now);
                pending.addLast(peer);
                ui.postDelayed(NearbyRadio.this::next,100+(long)(Math.random()*1100));
            });
        }
    };
    private final BluetoothGattServerCallback peripheral=new BluetoothGattServerCallback() {
        @Override public void onServiceAdded(int status,BluetoothGattService s) {
            ui.post(()->{ if(status==0) advertise();else fail("Could not register the nearby service."); });
        }
        @Override public void onConnectionStateChange(BluetoothDevice d,int status,int state) {
            ui.post(()->{ if (state==BluetoothProfile.STATE_DISCONNECTED) inbox.remove(d); });
        }
        @Override public void onCharacteristicWriteRequest(BluetoothDevice d,int request,BluetoothGattCharacteristic c,
                boolean prepared,boolean response,int offset,byte[] value) {
            ui.post(()->{
                if (!running) return;
                try {
                    if(!c.getUuid().equals(DATA) || prepared || !response || offset!=0 ||
                        (!inbox.containsKey(d) && inbox.size()>=12)) throw new IllegalArgumentException();
                    Mailbox box=inbox.computeIfAbsent(d,key->new Mailbox());
                    String packetText=box.accept(value,packet);
                    // A completed upload is already reciprocal. Avoid immediately starting another connection.
                    if(packetText!=null) {
                        pending.remove(d);
                        attempts.put(d,SystemClock.elapsedRealtime());
                    }
                    server.sendResponse(d,request,BluetoothGatt.GATT_SUCCESS,0,null);
                    if (packetText!=null) listener.accept(packetText,null);
                } catch (Exception e) {
                    inbox.remove(d);
                    if(response && server!=null) try {server.sendResponse(d,request,BluetoothGatt.GATT_FAILURE,0,null);} catch(Exception ignored) {}
                }
            });
        }
        @Override public void onCharacteristicReadRequest(BluetoothDevice d,int request,int offset,BluetoothGattCharacteristic c) {
            ui.post(()->{
                if(!running) return;
                Mailbox box=inbox.get(d);
                byte[] raw=box==null||!c.getUuid().equals(DATA)?null:box.read(offset);
                try {server.sendResponse(d,request,raw==null?BluetoothGatt.GATT_FAILURE:0,offset,raw);}catch(Exception ignored){}
            });
        }
    };
    private void next() {
        if(!running || outgoing!=null || pending.isEmpty()) return;
        BluetoothDevice device=pending.removeFirst();
        if(inbox.containsKey(device)) {next();return;}
        Outgoing attempt=new Outgoing();
        outgoing=attempt;
        try {
            attempt.gatt=device.connectGatt(context,false,attempt,BluetoothDevice.TRANSPORT_LE);
            attempt.watch();
        } catch(Exception e) { attempt.finish(); }
    }

    private final class Outgoing extends BluetoothGattCallback {
        BluetoothGatt gatt;
        BluetoothGattCharacteristic data;
        final byte[] offer=packet;
        int offset=0,chunk=19;
        boolean reading=false,discovering=false;
        final ByteArrayOutputStream received=new ByteArrayOutputStream();
        final Runnable timeout=this::finish;
        boolean current() {return running && outgoing==this;}
        void watch() {ui.removeCallbacks(timeout);ui.postDelayed(timeout,12000);}
        void close() {
            ui.removeCallbacks(timeout);
            try {if(gatt!=null){gatt.disconnect();gatt.close();}} catch(Exception ignored) {}
        }
        void finish() {
            if (!current()) return;
            close();outgoing=null;ui.postDelayed(NearbyRadio.this::next,300);
        }
        @Override public void onConnectionStateChange(BluetoothGatt connection,int status,int state) {
            ui.post(()->{
                if(!current()) return;
                if(status!=0 || state!=BluetoothProfile.STATE_CONNECTED) {finish();return;}
                try {
                    if(!gatt.requestMtu(247)) discover();
                    else ui.postDelayed(this::discover,2400);
                } catch(Exception e) {finish();}
            });
        }
        @Override public void onMtuChanged(BluetoothGatt connection,int mtu,int status) {
            ui.post(()->{
                if (!current() || discovering) return;
                if (status==0) chunk=Math.min(Mailbox.MAX_CHUNK,Math.max(19,mtu-4));
                discover();
            });
        }
        void discover() {
            if (!current() || discovering) return;
            discovering=true;
            try { if(!gatt.discoverServices()) finish(); } catch(Exception e) {finish();}
        }
        @Override public void onServicesDiscovered(BluetoothGatt connection,int status) {
            ui.post(()->{
                if (!current()) return;
                BluetoothGattService service=gatt.getService(SERVICE);
                data=service==null?null:service.getCharacteristic(DATA);
                if (status!=0 || data==null) {finish();return;}
                sendNext();
            });
        }
        @SuppressWarnings("deprecation") void sendNext() {
            if(!current()) return;
            watch();
            reading=offset==offer.length;
            byte[] raw=reading?Mailbox.request(received.size(),chunk):Mailbox.frame(offer,offset,chunk);
            if (!reading) offset+=raw.length-1;
            try {
                data.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
                data.setValue(raw);
                if (!gatt.writeCharacteristic(data)) finish();
            } catch(Exception e) {finish();}
        }
        @Override public void onCharacteristicWrite(BluetoothGatt connection,BluetoothGattCharacteristic c,int status) {
            ui.post(()->{
                if (!current()) return;
                if (status!=0) {finish();return;}
                if (!reading) {sendNext();return;}
                try { if (!gatt.readCharacteristic(data)) finish(); }catch(Exception e){finish();}
            });
        }
        @Override public void onCharacteristicRead(BluetoothGatt connection,BluetoothGattCharacteristic c,byte[] bytes,int status) {
            ui.post(()->read(bytes,status));
        }
        @SuppressWarnings("deprecation")
        @Override public void onCharacteristicRead(BluetoothGatt connection,BluetoothGattCharacteristic c,int status) {
            byte[] bytes=c.getValue();
            ui.post(()->read(bytes,status));
        }
        private void read(byte[] bytes,int status) {
            if (!current()) return;
            if (status!=0||bytes==null||bytes.length<2||bytes.length>chunk+1||
                bytes[0]<0 || bytes[0]>1 || received.size()+bytes.length-1>Mailbox.LIMIT) {finish();return;}
            received.write(bytes,1,bytes.length-1);
            if (bytes[0]==1) {
                listener.accept(new String(received.toByteArray(),StandardCharsets.US_ASCII),null);
                finish();
            } else sendNext();
        }
    }
}
