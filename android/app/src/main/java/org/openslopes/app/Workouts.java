package org.openslopes.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.health.connect.HealthConnectException;
import android.health.connect.HealthConnectManager;
import android.health.connect.HealthPermissions;
import android.health.connect.InsertRecordsResponse;
import android.health.connect.ReadRecordsRequestUsingFilters;
import android.health.connect.ReadRecordsResponse;
import android.health.connect.TimeInstantRangeFilter;
import android.health.connect.datatypes.Device;
import android.health.connect.datatypes.DistanceRecord;
import android.health.connect.datatypes.ExerciseLap;
import android.health.connect.datatypes.ExerciseSessionRecord;
import android.health.connect.datatypes.ExerciseSessionType;
import android.health.connect.datatypes.HeartRateRecord;
import android.health.connect.datatypes.Metadata;
import android.health.connect.datatypes.Record;
import android.health.connect.datatypes.units.Length;
import android.os.OutcomeReceiver;
import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Framework Health Connect, Android 14+. Loaded only on supported devices.
 * No location, titles, people, user notes, calories or routes cross this API. */
@androidx.annotation.RequiresApi(34)
final class Workouts {
    interface Result {void reply(JSONObject data,String error);}
    private static final long DAY=86400000L;
    private static final String FAILED="Check Health Connect permissions and the workout dates.";
    private final Activity host;
    private final HealthConnectManager health;
    private final ExecutorService queue=Executors.newSingleThreadExecutor();
    Workouts(Activity host){
        this.host=host;
        health=host.getSystemService(HealthConnectManager.class);
    }
    boolean available(){return health!=null;}
    void close(){queue.shutdown();}
    void open(){
        Intent intent=new Intent(HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS)
            .putExtra(Intent.EXTRA_PACKAGE_NAME,host.getPackageName());
        try {host.startActivity(intent);}
        catch(Exception e){host.startActivity(new Intent("android.health.connect.action.HEALTH_HOME_SETTINGS"));}
    }
    private String permission(String type) {
        return switch(type){
            case "readHeart" -> HealthPermissions.READ_HEART_RATE;
            case "writeHeart" -> HealthPermissions.WRITE_HEART_RATE;
            case "readWorkout" -> HealthPermissions.READ_EXERCISE;
            case "writeWorkout" -> HealthPermissions.WRITE_EXERCISE;
            case "writeDistance" -> HealthPermissions.WRITE_DISTANCE;
            default -> throw new IllegalArgumentException(FAILED);
        };
    }
    List<String> missing(JSONArray types) throws Exception {
        List<String> result=new ArrayList<>();
        for(int i=0;i<types.length();i++){
            String p=permission(types.getString(i));
            if(host.checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED&&!result.contains(p))result.add(p);
        }
        return result;
    }
    private void require(String... types){
        for(String t:types)if(host.checkSelfPermission(permission(t))!=PackageManager.PERMISSION_GRANTED)
            throw new IllegalStateException(FAILED);
    }
    private static Instant when(long millis){return Instant.ofEpochMilli(millis);}
    private interface Processor<T>{void accept(List<T> records,boolean done) throws Exception;}
    private <T extends Record> void page(Class<T> type,long from,long to,long token,int n,Processor<T> processor,Result reply){
        try{
            if(n>200||from<0||to<=from||to-from>32*DAY) throw new IllegalArgumentException();
            var range=new TimeInstantRangeFilter.Builder().setStartTime(when(from)).setEndTime(when(to+1)).build();
            var request=new ReadRecordsRequestUsingFilters.Builder<>(type).setTimeRangeFilter(range).setPageSize(500);
            if(token!=-1)request.setPageToken(token);
            health.readRecords(request.build(),queue,new OutcomeReceiver<ReadRecordsResponse<T>,HealthConnectException>(){
                public void onResult(ReadRecordsResponse<T> result){
                    try{
                        long next=result.getNextPageToken();
                        processor.accept(result.getRecords(),next==-1);
                        if(next!=-1)page(type,from,to,next,n+1,processor,reply);
                    }catch(Exception e){reply.reply(null,FAILED);}
                }
                public void onError(HealthConnectException e){reply.reply(null,FAILED);}
            });
        }catch(Exception e){reply.reply(null,FAILED);}
    }
    private static int type(String sport){
        return switch(sport){
            case "ski" -> ExerciseSessionType.EXERCISE_SESSION_TYPE_SKIING;
            case "snowboard" -> ExerciseSessionType.EXERCISE_SESSION_TYPE_SNOWBOARDING;
            case "uphill" -> ExerciseSessionType.EXERCISE_SESSION_TYPE_HIKING;
            default -> throw new IllegalArgumentException();
        };
    }
    private static String sport(ExerciseSessionRecord r){
        int kind=r.getExerciseType();
        if(kind==type("ski"))return "ski";
        if(kind==type("snowboard"))return "snowboard";
        if(kind==type("uphill")&&r.getMetadata().getClientRecordId()!=null&&
           r.getMetadata().getClientRecordId().startsWith("os-uphill-"))return "uphill";
        return null;
    }
    void run(JSONObject m,Result reply)throws Exception {
        long from=m.getLong("from"),to=m.getLong("to");
        if(from<0||to<=from||to-from>31*DAY||to>System.currentTimeMillis()+60000)
            throw new IllegalArgumentException(FAILED);
        JSONArray output=new JSONArray();
        switch(m.getString("method")){
            case "read":
                require("readHeart");
                page(HeartRateRecord.class,Math.max(0,from-DAY),to,-1,0,(list,done)->{
                    for(HeartRateRecord r:list){
                        for(var sample:r.getSamples()){
                            long t=sample.getTime().toEpochMilli();
                            if(t<from||t>to)continue;
                            if(output.length()>=180000)throw new IllegalArgumentException();
                            output.put(new JSONObject().put("bpm",sample.getBeatsPerMinute()).put("t",t));
                        }
                    }
                    if(done)reply.reply(new JSONObject().put("samples",output),null);
                },reply);
                break;
            case "sessions":
                require("readWorkout");
                page(ExerciseSessionRecord.class,from,to,-1,0,(list,done)->{
                    for(var r:list){
                        String s=sport(r);
                        if(s==null)continue;
                        boolean own=host.getPackageName().equals(r.getMetadata().getDataOrigin().getPackageName());
                        output.put(new JSONObject().put("sport",s).put("own",own)
                            .put("start",r.getStartTime().toEpochMilli()).put("end",r.getEndTime().toEpochMilli()));
                    }
                    if(done)reply.reply(new JSONObject().put("workouts",output),null);
                },reply);
                break;
            case "save":
                require("readWorkout","writeWorkout","writeDistance");
                if(m.getJSONArray("samples").length()>0)require("writeHeart");
                String sport=m.getString("sport"),key=m.getString("workoutId");
                if(!key.equals("os-"+sport+"-"+from)||to-from>DAY)throw new IllegalArgumentException(FAILED);
                int kind=type(sport);
                boolean[] duplicate={false};
                page(ExerciseSessionRecord.class,Math.max(0,from-DAY),to,-1,0,(list,done)->{
                    for(var r:list){
                        if(r.getExerciseType()!=kind)continue;
                        long a=r.getStartTime().toEpochMilli(),b=r.getEndTime().toEpochMilli();
                        long overlap=Math.min(to,b)-Math.max(from,a);
                        if(key.equals(r.getMetadata().getClientRecordId())||from==a||
                           overlap>=.8*Math.max(to-from,b-a))duplicate[0]=true;
                    }
                    if(!done)return;
                    if(duplicate[0])reply.reply(new JSONObject().put("duplicate",true),null);
                    else insert(m,kind,key,from,to,reply);
                },reply);
                break;
            default:throw new IllegalArgumentException(FAILED);
        }
    }

    private Metadata meta(String key,boolean heart){
        return new Metadata.Builder().setClientRecordId(key).setClientRecordVersion(1)
            .setDevice(new Device.Builder().setType(heart?Device.DEVICE_TYPE_UNKNOWN:Device.DEVICE_TYPE_PHONE).build())
            .setRecordingMethod(Metadata.RECORDING_METHOD_ACTIVELY_RECORDED).build();
    }
    private void insert(JSONObject m,int kind,String key,long from,long to,Result reply)throws Exception {
        var records=new ArrayList<Record>();
        List<ExerciseLap> laps=new ArrayList<>();
        JSONArray parts=m.getJSONArray("sections");
        if(parts.length()<1||parts.length()>500)throw new IllegalArgumentException();
        long prior=from;
        for(int i=0;i<parts.length();i++){
            JSONObject leg=parts.getJSONObject(i);
            long start=leg.getLong("from"),end=leg.getLong("to"),distance=leg.getLong("distance");
            if(start<prior||end>to||end<=start||distance<0||distance>1000000)throw new IllegalArgumentException();
            prior=end;
            Length length=Length.fromMeters(distance);
            laps.add(new ExerciseLap.Builder(when(start),when(end)).setLength(length).build());
            records.add(new DistanceRecord.Builder(meta(key+"-distance-"+i,false),when(start),when(end),length).build());
        }
        records.add(new ExerciseSessionRecord.Builder(meta(key,false),when(from),when(to),kind).setLaps(laps).build());
        JSONArray samples=m.getJSONArray("samples");
        if(samples.length()>180000)throw new IllegalArgumentException();
        long last=from-1;
        for(int i=0;i<samples.length();){
            List<HeartRateRecord.HeartRateSample> batch=new ArrayList<>();
            long first=samples.getJSONObject(i).getLong("t");
            while(i<samples.length()&&batch.size()<500){
                JSONObject s=samples.getJSONObject(i++);long t=s.getLong("t"),bpm=s.getLong("bpm");
                if(t<=last||t>to||bpm<20||bpm>250)throw new IllegalArgumentException();
                last=t;batch.add(new HeartRateRecord.HeartRateSample(bpm,when(t)));
            }
            records.add(new HeartRateRecord.Builder(meta(key+"-heart-"+first,true),when(first),when(last+1),batch).build());
        }
        health.insertRecords(records,queue,new OutcomeReceiver<InsertRecordsResponse,HealthConnectException>(){
            public void onResult(InsertRecordsResponse result){reply.reply(new JSONObject(),null);}
            public void onError(HealthConnectException error){reply.reply(null,FAILED);}
        });
    }
}
