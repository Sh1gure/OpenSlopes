package org.openslopes.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;
import org.json.JSONObject;

import java.util.Locale;

public final class RecordingAlerts extends BroadcastReceiver {
    private static final String CHANNEL="recordings", ALERTS="checks";
    static final int RUNNING=23, PAUSED=24;
    private static final int FLAGS=PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT;
    static SharedPreferences prefs(Context c){return c.getSharedPreferences("controls",Context.MODE_PRIVATE);}
    static boolean cs(Context c){return prefs(c).getBoolean("cs","cs".equals(Locale.getDefault().getLanguage()));}
    private static NotificationManager manager(Context c){
        NotificationManager m=c.getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(CHANNEL,cs(c)?"Záznam GPS":"GPS recording",NotificationManager.IMPORTANCE_LOW));
        m.createNotificationChannel(new NotificationChannel(ALERTS,cs(c)?"Upozornění":"Reminders & alerts",NotificationManager.IMPORTANCE_DEFAULT));
        return m;
    }
    private static PendingIntent open(Context c,String action,JSONObject meta){
        Intent i=new Intent(c,MainActivity.class).setAction("org.openslopes.app."+action)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if(meta!=null)i.putExtra("ride",meta.optString("id"));
        return PendingIntent.getActivity(c,action.hashCode(),i,FLAGS);
    }
    static void send(Context c,String key,String title,String body){
        if(body.isEmpty())return;
        NotificationManager m=manager(c);
        if(!m.areNotificationsEnabled())return;
        // Store only an opaque token for the last alert of each kind.
        if(!key.isEmpty()){
            String field="last-"+(key.startsWith("pause")?"pause":key.startsWith("finish")?"finish":
                key.startsWith("start")?"start":key.startsWith("power")?"power":key.startsWith("disk")?"disk":"other");
            if(prefs(c).getString(field,"").equals(key))return;
            prefs(c).edit().putString(field,key).apply();
        }
        try {
            m.notify(31+Math.floorMod(key.hashCode(),1000),new Notification.Builder(c,ALERTS)
                .setSmallIcon(R.drawable.record).setContentTitle(title).setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true)
                .setContentIntent(open(c,"open",null)).build());
        }catch(SecurityException ignored){}
    }
    private static String dist(double metres,boolean mi,boolean cs){
        return String.format(cs?Locale.forLanguageTag("cs-CZ"):Locale.US,"%.2f %s",metres/(mi?1609.344:1000),mi?"mi":"km");
    }
    private static String drop(double metres,boolean mi){
        return "↓ "+Math.round(metres*(mi?3.28084:1))+(mi?" ft":" m");
    }
    private static String speed(double v,boolean mi){
        return Math.round(v*(mi?2.23694:3.6))+(mi?" mph":" km/h");
    }
    static Notification status(Context c,Journal j,boolean paused){
        manager(c);
        boolean cs=cs(c);JSONObject meta=j.metadata();
        boolean mi=meta!=null&&"imperial".equals(meta.optString("units"));
        RideCounter live=j.counter;
        String stats=(cs?"Jízdy ":"Runs ")+live.runs()+"  ·  "+drop(live.vertical(),mi)+"  ·  "+dist(live.length(),mi,cs);
        String title=paused?(cs?"Záznam pozastaven":"Recording paused"):(cs?"OpenSlopes nahrává":"OpenSlopes is recording");
        String sharing=j.internet?(cs?"GPS a sdílení polohy":"GPS and private position sharing"):
            j.sync?(cs?"Synchronizace přes Bluetooth":"GPS and nearby Bluetooth sync"):"GPS";
        if(j.monitor&&!paused)sharing+=cs?" · snímač tepu":" · heart monitor";
        String sub=paused?(cs?"Otevřete den a uložte trasu.":"Open the day to save your track."):sharing;
        if(!paused&&(j.latest()==0||System.currentTimeMillis()-j.latest()>35000))
            sub+=" · "+(cs?"Čekám na GPS":"Waiting for GPS");
        String current=live.currentDrop()<=0?"":"\n"+(cs?"Nyní   ":"Now   ")+drop(live.currentDrop(),mi)+" · "+dist(live.currentLength(),mi,cs);
        if(!paused&&j.latest()>0&&System.currentTimeMillis()-j.latest()<15000)
            current+=current.isEmpty()?"\n"+speed(live.speed,mi):" · "+speed(live.speed,mi);
        String last=live.lastDrop==0?"":"\n"+(cs?"Poslední   ":"Last run   ")+drop(live.lastDrop,mi)+" · "+dist(live.lastLength,mi,cs);
        Notification.Builder b=new Notification.Builder(c,CHANNEL)
            .setContentTitle(title).setContentText(j.latest()==0&&!paused?sub:stats)
            .setStyle(new Notification.BigTextStyle().bigText(stats+current+last+"\n"+sub))
            .setSmallIcon(R.drawable.record).setOngoing(!paused).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setCategory(Notification.CATEGORY_SERVICE).setOnlyAlertOnce(true)
            .setContentIntent(open(c,"record",meta));
        if(meta!=null&&!paused)b.setUsesChronometer(true).setWhen(meta.optLong("start")+meta.optLong("pausedMs"));
        PendingIntent toggle=paused?open(c,"resume",meta):PendingIntent.getService(c,0,
            new Intent(c,TrackService.class).setAction(TrackService.PAUSE)
                .putExtra("ride",meta==null?"":meta.optString("id")),FLAGS);
        String label=paused?(cs?"Pokračovat":"Resume"):(cs?"Pozastavit":"Pause");
        b.addAction(new Notification.Action.Builder(null,label,toggle).build());
        b.addAction(new Notification.Action.Builder(null,cs?"Dokončit":"Finish",open(c,"finish",meta)).build());
        return b.build();
    }
    private static PendingIntent alarm(Context c){
        return PendingIntent.getBroadcast(c,40,new Intent(c,RecordingAlerts.class),FLAGS);
    }
    static void clear(Context c){
        c.getSystemService(NotificationManager.class).cancel(PAUSED);
        c.getSystemService(AlarmManager.class).cancel(alarm(c));
    }
    static void paused(Context c,Journal journal){
        clear(c);
        JSONObject meta=journal.metadata();
        if(meta==null||journal.active())return;
        NotificationManager m=manager(c);
        if(!m.areNotificationsEnabled())return;
        try{
            m.notify(PAUSED,status(c,journal,true));
            if(meta.optBoolean("remind"))c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(
                AlarmManager.ELAPSED_REALTIME_WAKEUP,SystemClock.elapsedRealtime()+1800000,alarm(c));
        }catch(SecurityException ignored){}
    }
    @Override public void onReceive(Context c,Intent intent){
        JSONObject meta=Journal.get(c).metadata();
        if(meta==null||!meta.optBoolean("remind")||meta.optLong("pausedAt")==0||
            System.currentTimeMillis()-meta.optLong("pausedAt")<1800000)return;
        send(c,"pause"+meta.optLong("pausedAt"),"OpenSlopes",cs(c)?"Jste ještě na horách? Záznam je pozastaven.":"Still on the mountain? Recording is paused.");
    }
}
