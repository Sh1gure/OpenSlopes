package org.openslopes.app;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.UUID;

/** A user-selected Heart Rate Service connection. Neither device addresses
 * nor sensor names enter the day, the diagnostic report or the radio mesh. */
@android.annotation.SuppressLint("MissingPermission")
final class HeartMonitor {
    interface Event {void send(JSONObject event);}
    interface Reply {void done(JSONObject result,String error);}
    private static UUID uuid(String field){return UUID.fromString("0000"+field+"-0000-1000-8000-00805f9b34fb");}
    private static final UUID HRS=uuid("180d"), VALUE=uuid("2a37"), NOTIFY=uuid("2902");
    private static final String FAILED="Could not connect to the heart monitor.";
    private final Context context;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final Journal journal;
    private final Event event;
    private final LinkedHashMap<String,BluetoothDevice> devices=new LinkedHashMap<>();
    private BluetoothLeScanner scanner;
    private ScanCallback current;
    private Reply pending,link;
    private BluetoothGatt gatt;
    private String ride;
    private boolean connected;

    HeartMonitor(Context context,Journal journal,Event event) {
        this.context=context.getApplicationContext();this.journal=journal;this.event=event;
    }
    void run(JSONObject m,Reply reply)throws Exception {
        JSONObject data=new JSONObject();
        switch(m.getString("method")){
            case "status":data.put("connected",connected).put("ride",ride);break;
            case "disconnect":stopScan(null);close(null);break;
            case "read":data=journal.readings(m.getString("ride"),m.optLong("after"));break;
            case "clear":journal.removeHeart(m.getString("ride"));break;
            case "discover":discover(reply);return;
            case "connect":connect(m.getString("device"),m.getString("ride"),reply);return;
            default:throw new IllegalArgumentException(FAILED);
        }
        reply.done(data,null);
    }
    void destroy(){
        stopScan(null);close(null);ui.removeCallbacksAndMessages(null);devices.clear();
    }
    private void discover(Reply reply) {
        if(!journal.active())throw new IllegalStateException("Start a recording first.");
        if(current!=null)throw new IllegalStateException("A search is already running.");
        BluetoothManager manager=context.getSystemService(BluetoothManager.class);
        BluetoothAdapter adapter=manager==null?null:manager.getAdapter();
        scanner=adapter==null?null:adapter.getBluetoothLeScanner();
        if(scanner==null)throw new IllegalStateException("Turn on Bluetooth first.");
        devices.clear();pending=reply;
        ScanCallback callback=new ScanCallback(){
            @Override public void onScanResult(int type,ScanResult result){
                BluetoothDevice device=result.getDevice();
                if(current==this&&devices.size()<24&&!devices.containsValue(device))
                    devices.put(UUID.randomUUID().toString(),device);
            }
            @Override public void onScanFailed(int code){if(current==this)stopScan(FAILED);}
        };
        current=callback;
        try{
            scanner.startScan(Collections.singletonList(new ScanFilter.Builder().setServiceUuid(new ParcelUuid(HRS)).build()),
                new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),callback);
            ui.postDelayed(()->{if(current==callback)stopScan(null);},5000);
        }catch(Exception e){stopScan(FAILED);}
    }
    private void stopScan(String error){
        if(current==null)return;
        try{scanner.stopScan(current);}catch(RuntimeException ignored){}
        current=null;scanner=null;Reply callback=pending;pending=null;
        try{
            JSONArray list=new JSONArray();
            for(String key:devices.keySet()){
                String name=devices.get(key).getName();
                if(name!=null&&name.length()>64)name=name.substring(0,64);
                list.put(new JSONObject().put("id",key).put("name",name).put("detail","Bluetooth LE · "+list.length()));
            }
            callback.done(new JSONObject().put("devices",list),error);
        }catch(Exception e){callback.done(null,FAILED);}
    }
    private void connect(String id,String session,Reply reply){
        BluetoothDevice device=devices.get(id);
        if(device==null||!journal.matches(session))throw new IllegalStateException(FAILED);
        close(null);link=reply;ride=session;
        try{
            gatt=device.connectGatt(context,false,callback,BluetoothDevice.TRANSPORT_LE);
            if(gatt==null)throw new IllegalStateException();
            ui.postDelayed(()->{if(link==reply)close(FAILED);},15000);
        }catch(RuntimeException e){close(FAILED);}
    }
    private void close(String error){
        BluetoothGatt old=gatt;gatt=null;
        if(old!=null)try{old.disconnect();}catch(RuntimeException ignored){}
        if(old!=null)try{old.close();}catch(RuntimeException ignored){}
        if(connected&&error!=null)try{event.send(new JSONObject().put("ride",ride).put("disconnected",true));}catch(Exception ignored){}
        connected=false;ride=null;journal.enableMonitor(false);
        if(link!=null){Reply r=link;link=null;r.done(null,FAILED);}
    }
    private void onMain(BluetoothGatt source,Runnable block){
        ui.post(()->{if(source==gatt)try{block.run();}catch(RuntimeException e){close(FAILED);}});
    }
    private final BluetoothGattCallback callback=new BluetoothGattCallback(){
        @Override public void onConnectionStateChange(BluetoothGatt g,int status,int state){
            onMain(g,()->{
                if(status!=BluetoothGatt.GATT_SUCCESS||state==BluetoothProfile.STATE_DISCONNECTED)close(FAILED);
                else if(state==BluetoothProfile.STATE_CONNECTED&&!g.discoverServices())close(FAILED);
            });
        }
        @Override @SuppressWarnings("deprecation") public void onServicesDiscovered(BluetoothGatt g,int status){
            onMain(g,()->{
                if(status!=BluetoothGatt.GATT_SUCCESS||g.getService(HRS)==null){close(FAILED);return;}
                BluetoothGattCharacteristic value=g.getService(HRS).getCharacteristic(VALUE);
                if(value==null||!g.setCharacteristicNotification(value,true)){close(FAILED);return;}
                BluetoothGattDescriptor descriptor=value.getDescriptor(NOTIFY);
                byte[] enable=BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE;
                if(descriptor==null){close(FAILED);return;}
                if(Build.VERSION.SDK_INT>=33){
                    if(g.writeDescriptor(descriptor,enable)!=BluetoothStatusCodes.SUCCESS)close(FAILED);
                }else if(!descriptor.setValue(enable)||!g.writeDescriptor(descriptor))close(FAILED);
            });
        }
        @Override public void onDescriptorWrite(BluetoothGatt g,BluetoothGattDescriptor desc,int status){
            onMain(g,()->{
                if(status!=BluetoothGatt.GATT_SUCCESS||!journal.matches(ride)||!NOTIFY.equals(desc.getUuid())){close(FAILED);return;}
                if(link==null)return;
                connected=true;journal.enableMonitor(true);
                Reply r=link;link=null;r.done(new JSONObject(),null);
            });
        }
        @Override @SuppressWarnings("deprecation") public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c){
            byte[] data=c.getValue();
            if(data!=null)onCharacteristicChanged(g,c,data.clone());
        }
        @Override public void onCharacteristicChanged(BluetoothGatt g,BluetoothGattCharacteristic c,byte[] value){
            if(!VALUE.equals(c.getUuid()))return;
            int bpm=HeartReading.decode(value);long t=System.currentTimeMillis();
            if(bpm<0)return;
            onMain(g,()->{
                if(!connected||!journal.matches(ride))return;
                try{
                    journal.addHeart(ride,t,bpm);
                    event.send(new JSONObject().put("ride",ride).put("t",t).put("source","ble").put("bpm",bpm));
                }catch(Exception e){close(FAILED);}
            });
        }
    };
}
