package org.openslopes.app;

import android.Manifest;
import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import org.json.JSONObject;

public final class TrackService extends Service implements LocationListener {
    static final String PAUSE="org.openslopes.app.PAUSE";
    private LocationManager gps;
    private Journal journal;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private long nextVitals,nextRefresh,generation;
    private final Runnable refreshHook=this::refreshNotification;
    private boolean ownsRecording(){return journal.active() && generation==journal.generation;}
    private final Runnable tick=new Runnable(){
        public void run(){
            if(!ownsRecording())return;
            refreshNotification();
            if(ownsRecording())ui.postDelayed(this,20000);
        }
    };
    @Override public void onCreate() {
        super.onCreate();
        journal=Journal.get(this);
        journal.onSyncChange=refreshHook;
        gps=getSystemService(LocationManager.class);
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId) {
        if (intent!=null && PAUSE.equals(intent.getAction())) {
            if(journal.matches(intent.getStringExtra("ride")))stopWithMessage("");
            else if(!journal.active()) stopSelf();
            return START_NOT_STICKY;
        }
        try {
            if (!journal.active()) {stopSelf();return START_NOT_STICKY;}
            generation=journal.generation;
            RecordingAlerts.clear(this);
            refreshNotification();
            if (!journal.active())return START_NOT_STICKY;
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED)
                stopWithMessage("Allow precise location to record.");
            else {
                gps.requestLocationUpdates(LocationManager.GPS_PROVIDER,1500,0,this);
                ui.removeCallbacks(tick);ui.postDelayed(tick,20000);
            }
        } catch (RuntimeException e) { stopWithMessage("GPS is unavailable. Check location permissions."); }
        return START_NOT_STICKY;
    }
    private void refreshNotification() {
        if(!ownsRecording())return;
        try{
            Notification notification=RecordingAlerts.status(this,journal,false);
            if(Build.VERSION.SDK_INT>=29) {
                int types=ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
                if(journal.sync||journal.monitor) types|=ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE;
                startForeground(RecordingAlerts.RUNNING,notification,types);
            } else startForeground(RecordingAlerts.RUNNING,notification);
            nextRefresh=SystemClock.elapsedRealtime()+8000;
        }catch(RuntimeException e){stopWithMessage("GPS is unavailable. Check location permissions.");return;}
        if(SystemClock.elapsedRealtime()<nextVitals)return;
        nextVitals=SystemClock.elapsedRealtime()+60000;
        JSONObject m=journal.metadata();
        if(!m.optBoolean("remind"))return;
        long now=System.currentTimeMillis();
        boolean cs=RecordingAlerts.cs(this);
        String key=m.optString("id");
        BatteryManager bm=getSystemService(BatteryManager.class);
        int level=bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        if(level>=0&&level<=20&&!bm.isCharging())
            RecordingAlerts.send(this,"power"+key,"OpenSlopes",cs?"Slabá baterie. Připojte napájení nebo uložte trasu.":"Low battery. Connect power or save your recording soon.");
        if(Journal.freeBytes(this)<50000000)
            RecordingAlerts.send(this,"disk"+key,"OpenSlopes",cs?"Málo místa. Uložte si kopii trasy.":"Low storage. Free some space and save a copy.");
        long last=Math.max(m.optLong("resumedAt",m.optLong("start")),journal.latest());
        if(now-last>300000||now-m.optLong("start")-m.optLong("pausedMs")>=32400000)
            RecordingAlerts.send(this,"finish"+key,"OpenSlopes",cs?"Zkontrolujte záznam. Pokud jste skončili, uložte trasu.":"Check your recording. Finish when your day is over.");
    }
    private void stopWithMessage(String text) {
        journal.warning=text;
        try {journal.pause();} catch (Exception ignored) {journal.warning="Recording storage unavailable.";}
        RecordingAlerts.paused(this,journal);
        stopSelf();
    }
    @Override public void onLocationChanged(Location location) {
        if(!ownsRecording())return;
        boolean first=journal.lastFix==null;
        try {journal.append(location);} catch (Exception e) {stopWithMessage("Could not save this GPS fix. Check available storage.");return;}
        if(first||SystemClock.elapsedRealtime()>=nextRefresh)refreshNotification();
    }
    @Override public void onProviderDisabled(String provider) {journal.warning="GPS is turned off.";}
    @Override public void onProviderEnabled(String provider) {journal.warning="";}
    @Override public void onStatusChanged(String provider,int status,Bundle extras) {}
    @Override public IBinder onBind(Intent intent) {return null;}
    @Override public void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        if(journal.onSyncChange==refreshHook)journal.onSyncChange=null;
        // A rapid resume may have started a new service before this one dies.
        if(ownsRecording())try{
            journal.pause();journal.warning="Recording was interrupted. Review the saved route before resuming.";
            RecordingAlerts.paused(this,journal);
        }catch(Exception ignored){}
        if(gps!=null)try{gps.removeUpdates(this);}catch(RuntimeException ignored){}
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
