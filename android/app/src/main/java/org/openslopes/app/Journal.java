package org.openslopes.app;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.location.Location;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Keeps unsaved fixes out of the web renderer. All access is on the application thread. */
final class Journal extends SQLiteOpenHelper {
    private static Journal instance;
    private JSONObject meta;
    private boolean boundary;
    private long latest,minTime;
    long generation;
    RideCounter counter=new RideCounter();
    boolean monitor;
    JSONObject lastFix;
    boolean sync,internet;
    Runnable onPause,onSyncChange;
    String warning = "";

    // Report physically available bytes without relying on the OS to purge
    // other apps’ caches. Use the same threshold for the UI and service.
    static long freeBytes(Context context){
        return new android.os.StatFs(context.getFilesDir().getAbsolutePath()).getAvailableBytes();
    }

    static Journal get(Context context) {
        if (instance == null) instance = new Journal(context.getApplicationContext());
        return instance;
    }
    private Journal(Context context) {
        super(context, "pending.sqlite", null, 2);
        try (Cursor cursor = getReadableDatabase().rawQuery("SELECT value FROM recording", null)) {
            if (cursor.moveToNext()) {
                meta = new JSONObject(cursor.getString(0));
                try(Cursor tail=getReadableDatabase().rawQuery("SELECT value FROM points ORDER BY id DESC LIMIT 1",null)){
                    if(tail.moveToNext())latest=new JSONObject(tail.getString(0)).getLong("t");
                }
                if (active()) {
                    long end=Math.max(meta.optLong("resumedAt",meta.getLong("start")),latest);
                    meta.put("pausedAt",Math.min(end,System.currentTimeMillis()));
                    try{save();}catch(RuntimeException ignored){}
                    warning = "Recording was interrupted. Review the saved route before resuming.";
                }
            }
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE recording (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE points (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
        createSamples(db);
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        if(oldVersion==1&&newVersion==2)createSamples(db);
        else throw new IllegalStateException("Unknown recording format.");
    }
    private void createSamples(SQLiteDatabase db){
        db.execSQL("CREATE TABLE pulse (ride TEXT NOT NULL,t INTEGER NOT NULL,bpm INTEGER NOT NULL,PRIMARY KEY(ride,t))");
    }
    void addHeart(String id,long t,int bpm){
        if(matches(id)&&t>=minTime)getWritableDatabase().execSQL(
            "INSERT OR REPLACE INTO pulse VALUES (?,?,?)",new Object[]{id,t,bpm});
    }
    JSONObject readings(String id,long after)throws JSONException {
        JSONArray values=new JSONArray();
        boolean more=false;
        try(Cursor c=getReadableDatabase().rawQuery(
            "SELECT t,bpm FROM pulse WHERE ride=? AND t>? ORDER BY t LIMIT 1001",new String[]{id,String.valueOf(after)})){
            while(c.moveToNext()){
                if(values.length()==1000){more=true;break;}
                values.put(new JSONObject().put("t",c.getLong(0)).put("bpm",c.getInt(1)).put("source","ble"));
            }
        }
        return new JSONObject().put("samples",values).put("more",more);
    }
    void removeHeart(String id){
        getWritableDatabase().delete("pulse","ride=?",new String[]{id});
    }
    JSONObject metadata(){return meta;}
    long latest(){return latest;}
    void enableMonitor(boolean value){
        if(value==monitor)return;
        monitor=value;
        if(onSyncChange!=null)onSyncChange.run();
    }
    boolean active() { return meta != null && meta.optLong("pausedAt",0)==0; }
    boolean matches(String id) {return active() && id!=null && id.equals(meta.optString("id"));}
    void enableSync(boolean value) {
        boolean enabled=value && active();
        if(sync==enabled) return;
        sync=enabled;
        if(onSyncChange!=null) onSyncChange.run();
    }
    void enableInternet(boolean value) {
        boolean enabled=value && active();
        if(internet==enabled) return;
        internet=enabled;
        if(onSyncChange!=null) onSyncChange.run();
    }
    private void save() {
        getWritableDatabase().execSQL("INSERT OR REPLACE INTO recording VALUES (1,?)",new Object[]{meta.toString()});
    }
    JSONObject start(JSONObject descriptor) throws JSONException {
        if (meta != null) throw new IllegalStateException("An unsaved recording already exists.");
        meta=descriptor;
        lastFix=null;
        latest=0;minTime=System.currentTimeMillis();generation++;
        counter=new RideCounter();
        meta.put("start",minTime);
        warning="";
        boundary=false;
        try{save();}catch(RuntimeException e){meta=null;throw new IllegalStateException("Recording storage unavailable.");}
        return meta;
    }
    JSONObject pause() throws JSONException {
        if (active()) {
            meta.put("pausedAt",System.currentTimeMillis());
            lastFix=null;
            sync=internet=false;
            if(onPause!=null) onPause.run();
            try{save();}catch(RuntimeException e){warning="Recording storage unavailable.";}
        }
        return meta;
    }
    JSONObject resume() throws JSONException {
        if (meta==null) throw new IllegalStateException("No paused recording.");
        if (!active()) {
            JSONObject before=new JSONObject(meta.toString());
            minTime=System.currentTimeMillis();
            long delta=Math.max(0,minTime-meta.getLong("pausedAt"));
            meta.put("pausedMs",meta.optLong("pausedMs")+delta);
            meta.put("pausedAt",0).put("resumedAt",minTime);
            boundary=true;
            warning="";
            try{save();generation++;}catch(RuntimeException e){meta=before;throw new IllegalStateException("Recording storage unavailable.");}
        }
        return meta;
    }
    void discard(String id) throws JSONException {
        if (active() || meta==null || !meta.getString("id").equals(id))
            throw new IllegalStateException("Pause this recording before clearing it.");
        SQLiteDatabase db=getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete("points",null,null);
            removeHeart(id);
            db.delete("recording",null,null);
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
        meta=null; warning=""; boundary=false;lastFix=null;sync=internet=false;latest=0;
        counter=new RideCounter();
    }
    static JSONObject point(Location location) throws JSONException {
        JSONObject p=new JSONObject();
        p.put("lat",location.getLatitude()).put("lon",location.getLongitude())
            .put("t",location.getTime()).put("acc",location.getAccuracy());
        if (location.hasAltitude() && location.getAltitude()>=-600 && location.getAltitude()<=10000 && (!location.hasVerticalAccuracy() || location.getVerticalAccuracyMeters()<=75))
            p.put("z",location.getAltitude());
        if (location.hasSpeed() && (!location.hasSpeedAccuracy() || location.getSpeedAccuracyMetersPerSecond()<5))
            p.put("v",location.getSpeed());
        return p;
    }
    void append(Location fix) throws JSONException {
        if (!active() || fix.getTime()<minTime-1000 || fix.getTime()<=latest ||
            fix.getTime()>System.currentTimeMillis()+5000) return;
        if (!fix.hasAccuracy() || fix.getAccuracy()>60) {warning="Weak signal. Waiting for GPS.";return;}
        JSONObject p=point(fix);
        if (boundary) p.put("break",true);
        getWritableDatabase().execSQL("INSERT INTO points (value) VALUES (?)",new Object[]{p.toString()});
        latest=fix.getTime();
        counter.add(latest,fix.getLatitude(),fix.getLongitude(),p.optDouble("z",Double.NaN),fix.getAccuracy(),boundary,p.optDouble("v",Double.NaN));
        lastFix=p;
        boundary=false;
        warning="";
    }
    JSONObject status(int since) throws JSONException {
        JSONObject info=new JSONObject();
        if (meta==null) return info;
        info.put("meta",meta).put("error",warning);
        JSONArray batch=new JSONArray();
        try (Cursor cursor = getReadableDatabase().rawQuery(
                "SELECT value FROM points WHERE id > ? ORDER BY id LIMIT 513",new String[]{Integer.toString(Math.max(0,since))})) {
            while (cursor.moveToNext()) {
                if (batch.length()==512) {info.put("more",true);break;}
                JSONObject pt=new JSONObject(cursor.getString(0));
                if(!active()&&latest>0)
                    counter.add(pt.getLong("t"),pt.getDouble("lat"),pt.getDouble("lon"),pt.optDouble("z",Double.NaN),pt.optDouble("acc"),pt.optBoolean("break"),pt.optDouble("v",Double.NaN));
                batch.put(pt);
            }
        }
        info.put("points",batch);
        return info;
    }
}
