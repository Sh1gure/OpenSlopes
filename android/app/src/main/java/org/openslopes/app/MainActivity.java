package org.openslopes.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.speech.tts.TextToSpeech;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** A single local document. Only the constrained native clients can use the network. */
public final class MainActivity extends Activity {
    private static final String APP="https://app.openslopes.invalid/";
    private static final int REQUEST=100, OPEN=101, CREATE=102, CAMERA=103;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private WebView web;
    private FrameLayout root;
    private boolean ready,speechReady;
    private JSONObject opening;
    private HeartMonitor monitor;
    private Workouts workouts;
    private TextToSpeech speaker;
    private String pendingSpeech,voiceLanguage;
    private Journal journal;
    private NearbyRadio nearby;
    private RecordingMesh recordingMesh;
    private RelayClient relay;
    private JSONObject waiting, export;
    private PermissionRequest camera;
    private ValueCallback<Uri[]> openFile;
    private LocationListener locate;
    private boolean visible;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        journal=Journal.get(this);
        nearby=new NearbyRadio(this,this::radioEvent);
        relay=new RelayClient(this);
        recordingMesh=new RecordingMesh(this,nearby,journal,relay,data->{
            if(web!=null) web.evaluateJavascript("window.onNearby?.("+data+")",null);
        });
        journal.onPause=recordingMesh::pauseRecording;
        monitor=new HeartMonitor(this,journal,data->{
            if(web!=null)web.evaluateJavascript("window.onSlopesHeart?.("+data+")",null);
        });
        if(Build.VERSION.SDK_INT>=34)try{workouts=new Workouts(this);}catch(RuntimeException ignored){}
        deliver(getIntent());
        root=new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        web=new WebView(this);
        root.addView(web);
        if (Build.VERSION.SDK_INT>=30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view,insets)->{
                android.graphics.Insets edges=insets.getInsets(WindowInsets.Type.systemBars()|
                        WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                view.setPadding(edges.left,edges.top,edges.right,edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Host(),"OpenSlopes");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest request) {
                return !APP.equals(request.getUrl().toString());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest request) {
                if (APP.equals(request.getUrl().toString()) && request.isForMainFrame()) {
                    try {return new WebResourceResponse("text/html","UTF-8",getAssets().open("OpenSlopes.html"));}
                    catch (Exception ignored) {}
                }
                String url=request.getUrl().toString();
                if (!request.isForMainFrame() && url.startsWith(APP+"maps/")) {
                    String name=url.substring((APP+"maps/").length());
                    if(name.matches("[a-z0-9-]{1,60}\\.gz")) {
                        String path="maps/"+name.substring(0,name.length()-3)+".bin";
                        try {return new WebResourceResponse("application/octet-stream",null,getAssets().open(path));}
                        catch (Exception ignored) {}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params) {
                if (openFile!=null) openFile.onReceiveValue(null);
                openFile=callback;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(i,OPEN);
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                Uri origin=request.getOrigin();
                if (!"https".equals(origin.getScheme()) || !"app.openslopes.invalid".equals(origin.getHost()) ||
                    (origin.getPort()!=-1 && origin.getPort()!=443) || request.getResources().length!=1 ||
                    !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(request.getResources()[0])) {request.deny();return;}
                if (allowed(Manifest.permission.CAMERA)) request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else { getPreferences(MODE_PRIVATE).edit().putBoolean(Manifest.permission.CAMERA,true).apply();
                    camera=request;requestPermissions(new String[]{Manifest.permission.CAMERA},CAMERA); }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) { if (camera==request) camera=null; }
        });
        if (Build.VERSION.SDK_INT>=33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::navigateBack);
        }
        web.loadUrl(APP);
    }

    private final class Host {
        @JavascriptInterface public void postMessage(String raw) {
            handler.post(()->{
                try { dispatch(new JSONObject(raw),true); }
                catch (Exception ignored) { /* Ignore incomplete messages. */ }
            });
        }
    }

    private boolean allowed(String permission) {
        return checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;
    }
    private void answer(int id,Object result,String error) {
        if (web==null) return;
        String reply="window.onSlopesResponse?.("+id+","+(result instanceof String?JSONObject.quote((String)result):result==null?"null":result.toString())+","+
                (error==null?"null":JSONObject.quote(error))+")";
        web.evaluateJavascript(reply,null);
    }
    private void radioEvent(String packet,String error) {
        if (web==null) return;
        if (!visible) {recordingMesh.receive(packet,error);return;}
        if (error!=null) recordingMesh.stop();
        String data=error==null?"{packet:"+JSONObject.quote(packet)+"}":"{error:"+JSONObject.quote(error)+"}";
        web.evaluateJavascript("window.onNearby?.("+data+")",null);
    }
    private boolean permissions(JSONObject m,boolean ask,boolean bluetooth) {
        List<String> needed=new ArrayList<>();
        if (bluetooth && Build.VERSION.SDK_INT>=31) {
            for(String p:new String[]{Manifest.permission.BLUETOOTH_SCAN,Manifest.permission.BLUETOOTH_CONNECT,
                    Manifest.permission.BLUETOOTH_ADVERTISE}) if (!allowed(p)&&
                (!m.optString("op").equals("sensor")||!p.equals(Manifest.permission.BLUETOOTH_ADVERTISE)))needed.add(p);
        } else if (!allowed(Manifest.permission.ACCESS_FINE_LOCATION)) {
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION);
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (!bluetooth && ask && !m.optString("op").equals("locate") &&
                Build.VERSION.SDK_INT>=33 && !allowed(Manifest.permission.POST_NOTIFICATIONS)
                && !getPreferences(MODE_PRIVATE).getBoolean("askedNotifications",false)) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
            getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotifications",true).apply();
        }
        return request(m,ask,needed,bluetooth&&Build.VERSION.SDK_INT>=31?
            "Allow Nearby devices in Android settings to sync.":"Allow precise location for this feature in Android settings.");
    }

    private void deliver(Intent intent) {
        if(intent==null)return;
        String action=intent.getAction(),url=intent.getDataString();
        JSONObject command=new JSONObject();
        try{
            if(Intent.ACTION_VIEW.equals(action)&&url!=null&&url.length()<12030&&
                    url.matches("openslopes://join#OS2\\.[A-Za-z0-9_-]+")){
                command.put("join",url);
            }else if(action!=null&&action.matches("org\\.openslopes\\.app\\.(resume|record|finish)")){
                String ride=intent.getStringExtra("ride");
                if(ride==null||journal.metadata()==null||!ride.equals(journal.metadata().optString("id")))return;
                command.put("ride",ride).put("action",action.substring(action.lastIndexOf('.')+1));
            }else return;
            intent.setData(null);intent.setAction(null);intent.removeExtra("ride");
            if(ready&&web!=null)web.evaluateJavascript("window.onSlopesCommand?.("+command+")",null);
            else opening=command;
        }catch(Exception ignored){}
    }
    @Override protected void onNewIntent(Intent i){super.onNewIntent(i);deliver(i);}
    private JSONObject diagnostics() throws Exception {
        android.os.BatteryManager battery=getSystemService(android.os.BatteryManager.class);
        int level=battery.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY);
        JSONObject data=new JSONObject().put("charging",battery.isCharging())
            .put("freeBytes",Journal.freeBytes(this))
            .put("powerSave",getSystemService(android.os.PowerManager.class).isPowerSaveMode());
        if(level>=0&&level<=100)data.put("battery",level);
        String location=allowed(Manifest.permission.ACCESS_FINE_LOCATION)?"granted":
                allowed(Manifest.permission.ACCESS_COARSE_LOCATION)?"limited":permissionState(Manifest.permission.ACCESS_FINE_LOCATION);
        LocationManager manager=getSystemService(LocationManager.class);
        if(!manager.isProviderEnabled(LocationManager.GPS_PROVIDER))location="off";
        String notifications=getSystemService(android.app.NotificationManager.class).areNotificationsEnabled()?"granted":
            Build.VERSION.SDK_INT>=33&&!allowed(Manifest.permission.POST_NOTIFICATIONS)?permissionState(Manifest.permission.POST_NOTIFICATIONS):"off";
        String bluetooth=Build.VERSION.SDK_INT>=31?permissionState(Manifest.permission.BLUETOOTH_SCAN):location;
        if(!getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE))bluetooth="unavailable";
        else if(allowed(Manifest.permission.BLUETOOTH_CONNECT)||Build.VERSION.SDK_INT<31){
            android.bluetooth.BluetoothManager bm=getSystemService(android.bluetooth.BluetoothManager.class);
            if(bm==null||bm.getAdapter()==null)bluetooth="unavailable";
            else if(!bm.getAdapter().isEnabled())bluetooth="off";
        }
        return data.put("location",location).put("notifications",notifications)
            .put("bluetooth",bluetooth).put("camera",permissionState(Manifest.permission.CAMERA));
    }
    private String permissionState(String permission){
        if(allowed(permission))return "granted";
        return getPreferences(MODE_PRIVATE).getBoolean(permission,false)?"denied":"prompt";
    }
    private boolean request(JSONObject m,boolean ask,List<String> needed,String message){
        if(needed.isEmpty())return true;
        if(!ask)throw new IllegalStateException(message);
        if(waiting!=null)throw new IllegalStateException("Another permission request is in progress.");
        android.content.SharedPreferences.Editor prefs=getPreferences(MODE_PRIVATE).edit();
        for(String p:needed)prefs.putBoolean(p,true);
        prefs.apply();
        waiting=m;
        try{requestPermissions(needed.toArray(new String[0]),REQUEST);}
        catch(Exception e){waiting=null;throw e;}
        return false;
    }
    private void appearance(JSONObject m){
        boolean dark=m.optBoolean("dark");
        int bg=dark?Color.rgb(18,33,54):Color.WHITE;
        root.setBackgroundColor(bg);web.setBackgroundColor(bg);
        int flags=dark?0:View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        if(Build.VERSION.SDK_INT>=30){
            android.view.WindowInsetsController controller=getWindow().getInsetsController();
            int mask=android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|
                android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(controller!=null)controller.setSystemBarsAppearance(dark?0:mask,mask);
        }else getWindow().getDecorView().setSystemUiVisibility(flags);
        if(Build.VERSION.SDK_INT<35){getWindow().setStatusBarColor(bg);getWindow().setNavigationBarColor(bg);}
        RecordingAlerts.prefs(this).edit().putBoolean("cs","cs".equals(m.optString("locale"))).apply();
    }
    private void feedback(JSONObject m){
        if(m.optBoolean("vibrate"))web.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY);
        String text=m.optString("text");
        if(text.isEmpty()||text.length()>200)return;
        pendingSpeech=text;
        voiceLanguage="cs".equals(m.optString("language"))?"cs":"en";
        if(speaker==null){
            speaker=new TextToSpeech(getApplicationContext(),state->handler.post(()->{
                if(speaker==null||web==null)return;
                speechReady=state==TextToSpeech.SUCCESS;
                speak();
            }));
        }else speak();
    }
    private void speak(){
        if(!speechReady||pendingSpeech==null)return;
        try{
            for(android.speech.tts.Voice v:speaker.getVoices()){
                if(!v.isNetworkConnectionRequired()&&voiceLanguage.equals(v.getLocale().getLanguage())&&
                    speaker.setVoice(v)==TextToSpeech.SUCCESS){
                    speaker.speak(pendingSpeech,TextToSpeech.QUEUE_FLUSH,null,"status");break;
                }
            }
        }catch(RuntimeException ignored){}
        pendingSpeech=null;
    }
    private void external(String url)throws Exception {
        if(url.matches("tel:\\+(4201210|420353542486|420353815140|41279660144|14069955880|16049355555|4365416271|4365416321|4367688219224|4353545633315)")){
            startActivity(new Intent(Intent.ACTION_DIAL,Uri.parse(url)));return;
        }
        java.net.URI uri=new java.net.URI(url);
        if(!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null||url.length()>2048)
            throw new IllegalArgumentException("Invalid web address.");
        startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
    }
    @androidx.annotation.RequiresApi(34)
    private boolean healthRequest(JSONObject m,boolean ask,int id)throws Exception{
        String method=m.getString("method");
        if("status".equals(method)){
            answer(id,new JSONObject().put("available",workouts!=null&&workouts.available()),null);
            return true;
        }
        if(workouts==null||!workouts.available())throw new IllegalStateException("Health Connect requires Android 14 or later.");
        if("authorize".equals(method)){
            return !request(m,ask,workouts.missing(m.getJSONArray("types")),"Allow the requested data types in Health Connect.");
        }
        if("open".equals(method)){workouts.open();return false;}
        workouts.run(m,(value,error)->handler.post(()->answer(id,value,error)));return true;
    }


    @Override public void onRequestPermissionsResult(int code,String[] names,int[] results) {
        super.onRequestPermissionsResult(code,names,results);
        if(code==CAMERA && camera!=null) {
            if(allowed(Manifest.permission.CAMERA)) camera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else camera.deny();
            camera=null;
        } else if (code==REQUEST && waiting!=null) {
            JSONObject request=waiting;waiting=null;
            dispatch(request,false);
        }
    }
    private void dispatch(JSONObject m,boolean ask) {
        int id=m.optInt("id");
        try {
            String op=m.getString("op");
            Object result=null;
            Intent service=new Intent(this,TrackService.class);
            switch (op) {
                case "ready":
                    ready=true;result=opening;opening=null;break;
                case "diagnostics":result=diagnostics();break;
                case "appearance":appearance(m);break;
                case "feedback":feedback(m);break;
                case "notify":
                    RecordingAlerts.send(this,m.optString("key"),m.optString("title","OpenSlopes"),m.optString("body",m.optString("text")));
                    break;
                case "reminders":
                    if(m.optBoolean("enabled")&&Build.VERSION.SDK_INT>=33&&!allowed(Manifest.permission.POST_NOTIFICATIONS)){
                        if(!request(m,ask,java.util.Collections.singletonList(Manifest.permission.POST_NOTIFICATIONS),
                            "Allow notifications in Android settings for reminders."))return;
                    }
                    break;
                case "appSettings":
                    startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:"+getPackageName())));break;
                case "external":external(m.getString("url"));break;
                case "shareText":
                    startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND)
                        .setType("text/plain").putExtra(Intent.EXTRA_TEXT,m.getString("text")),null));
                    break;
                case "api":
                    relay.api(m,data->answer(id,data,data==null?"Relay unavailable.":null));return;
                case "resource":
                    relay.resource(m.getString("url"),m.getInt("maximum"),data->
                        answer(id,data,data==null?"Public data unavailable. Try again later.":null));return;
                case "health":
                    if(Build.VERSION.SDK_INT<34){
                        if(!"status".equals(m.optString("method")))throw new IllegalStateException("Health Connect requires Android 14 or later.");
                        result=new JSONObject().put("available",false);
                    }else if(healthRequest(m,ask,id))return;
                    break;
                case "sensor":
                    if(m.optString("method").matches("discover|connect")&&!permissions(m,ask,true))return;
                    monitor.run(m,(value,error)->answer(id,value,error));return;
                case "status":
                    result=journal.status(m.optInt("since"));
                    break;
                case "start":
                case "resume":
                case "locate":
                    if (!permissions(m,ask,false)) return;
                    LocationManager gps=getSystemService(LocationManager.class);
                    if (!gps.isProviderEnabled(LocationManager.GPS_PROVIDER))
                        throw new IllegalStateException("Turn on location services to use GPS.");
                    if (op.equals("locate")) { requestPoint(id,gps);return; }
                    result=op.equals("start") ? journal.start(m.getJSONObject("meta")):journal.resume();
                    try { startForegroundService(service); }
                    catch(RuntimeException e) {
                        journal.pause();
                        if(op.equals("start")) journal.discard(m.getJSONObject("meta").getString("id"));
                        throw new IllegalStateException("Open the app and allow precise location to record.");
                    }
                    break;
                case "pause":
                    result=journal.pause();stopService(service);RecordingAlerts.paused(this,journal);break;
                case "discard":
                    journal.discard(m.getString("sessionId"));stopService(service);RecordingAlerts.clear(this);break;
                case "copy":
                    getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("OpenSlopes ID",m.getString("text")));
                    break;
                case "export":
                    if (export!=null) throw new IllegalStateException("A save is already open.");
                    export=m;
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(m.getString("mime")).putExtra(Intent.EXTRA_TITLE,m.getString("filename")),CREATE);
                    return;
                case "relayExchange":
                    relay.exchange(m.getJSONObject("config"),m.getJSONObject("batch"),
                        data->answer(id,data,data==null?"Relay unavailable.":null));
                    return;
                case "relayPlan":
                    result=recordingMesh.configureInternet(m.optJSONObject("plan"),m.optJSONObject("config"));
                    break;
                case "meshBackgroundAvailable":
                    result=RecordingMesh.available();
                    break;
                case "meshStart":
                    if (!permissions(m,ask,true)) return;
                    if (visible) {
                        nearby.start(m.getString("packet"));
                        recordingMesh.configure(m.optJSONObject("plan"));
                    }
                    break;
                case "meshUpdate":
                    if (visible) {
                        nearby.publish(m.getString("packet"));
                        recordingMesh.configure(m.optJSONObject("plan"));
                    }
                    break;
                case "meshStop":nearby.stop();recordingMesh.stop();break;
                default:throw new IllegalArgumentException("Unknown phone action.");
            }
            answer(id,result,null);
        } catch (Exception e) { answer(id,null,e.getMessage()==null?"Phone action failed.":e.getMessage()); }
    }
    private void requestPoint(int id,LocationManager gps) {
        if(locate!=null) throw new IllegalStateException("Already finding your location.");
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED)
            throw new IllegalStateException("Allow precise location for OpenSlopes.");
        LocationListener listener=new LocationListener() {
            @Override public void onLocationChanged(Location location) {
                gps.removeUpdates(this);locate=null;
                try { answer(id,Journal.point(location),null); }
                catch (Exception e) { answer(id,null,"Could not read the GPS position."); }
            }
            @Override public void onStatusChanged(String provider,int status,Bundle extras) {}
            @Override public void onProviderEnabled(String provider) {}
            @Override public void onProviderDisabled(String provider) {}
        };
        gps.requestLocationUpdates(LocationManager.GPS_PROVIDER,0,0,listener);
        locate=listener;
        handler.postDelayed(()->{
            if (locate!=listener) return;
            gps.removeUpdates(listener);locate=null;
            answer(id,null,"No GPS fix yet. Try again outside.");
        },25000);
    }

    @Override protected void onActivityResult(int code,int status,Intent data) {
        super.onActivityResult(code,status,data);
        if (code==OPEN && openFile!=null) {
            List<Uri> urls=new ArrayList<>();
            if (status==RESULT_OK && data!=null) {
                ClipData clips=data.getClipData();
                if (clips!=null) for(int j=0;j<clips.getItemCount();j++) urls.add(clips.getItemAt(j).getUri());
                else if (data.getData()!=null) urls.add(data.getData());
            }
            urls.removeIf(uri->uri==null || !"content".equals(uri.getScheme()));
            openFile.onReceiveValue(urls.isEmpty()?null:urls.toArray(new Uri[0]));openFile=null;
        } else if (code==CREATE && export!=null) {
            JSONObject request=export;export=null;
            int id=request.optInt("id");
            if (status!=RESULT_OK || data==null || data.getData()==null) { answer(id,null,null);return; }
            new Thread(()->{
                try(OutputStream stream=getContentResolver().openOutputStream(data.getData(),"wt")) {
                    if(stream==null) throw new IllegalStateException();
                    if(request.has("base64"))stream.write(android.util.Base64.decode(request.getString("base64"),android.util.Base64.NO_WRAP));
                    else stream.write(request.getString("text").getBytes(StandardCharsets.UTF_8));
                } catch (Exception e) { handler.post(()->answer(id,null,"Could not save this file."));return; }
                handler.post(()->answer(id,null,null));
            },"OpenSlopes export").start();
        }
    }
    @Override protected void onResume() {
        super.onResume();visible=true;
        if(web!=null) {
            web.onResume();
            recordingMesh.resume();
            web.evaluateJavascript("window.dispatchEvent(new Event('openslopesresume'))",null);
        }
    }
    @Override protected void onPause() {
        if(web!=null) web.onPause();
        super.onPause();
    }
    @Override protected void onStop() {
        visible=false;
        if(recordingMesh!=null) recordingMesh.suspend();
        super.onStop();
    }
    // API 26–32 reach this override. Newer devices use the dispatcher in onCreate.
    @android.annotation.SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { navigateBack(); }
    private void navigateBack() {
        web.evaluateJavascript("window.openSlopesBack?.()||false",v->{if(!"true".equals(v)) moveTaskToBack(true);});
    }
    @Override protected void onDestroy() {
        if(monitor!=null)monitor.destroy();
        if(Build.VERSION.SDK_INT>=34&&workouts!=null)workouts.close();
        if(speaker!=null){speaker.shutdown();speaker=null;}
        if (nearby!=null) nearby.stop();
        if(recordingMesh!=null) recordingMesh.destroy();
        if(relay!=null) relay.close();
        if(journal!=null) journal.onPause=null;
        if (locate!=null) getSystemService(LocationManager.class).removeUpdates(locate);
        handler.removeCallbacksAndMessages(null);
        if(web!=null) {web.removeJavascriptInterface("OpenSlopes");web.destroy();web=null;}
        super.onDestroy();
    }
}
