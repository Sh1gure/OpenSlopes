package org.openslopes.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.javascriptengine.JavaScriptIsolate;
import androidx.javascriptengine.JavaScriptSandbox;
import com.google.common.util.concurrent.ListenableFuture;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.Iterator;

/**
 * During a user-enabled recording, the activity's WebView can go to sleep.
 * A separate, non-DOM runtime keeps the same protocol running. The app supplies
 * fresh OS randomness and the most recent fix, never the full route. Only
 * authenticated encrypted events are buffered for review by the main screen.
 * All state is memory-only and owned by the main looper.
 */
final class RecordingMesh {
    interface Event { void accept(JSONObject data); }
    private final Context context;
    private final NearbyRadio radio;
    private final Journal journal;
    private final RelayClient relay;
    private final Event event;
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final SecureRandom rng=new SecureRandom();
    private final ArrayDeque<Arrival> pending=new ArrayDeque<>();
    private final ArrayDeque<Arrival> inbox=new ArrayDeque<>();
    private JavaScriptSandbox sandbox;
    private JavaScriptIsolate isolate;
    private JSONObject plan,internet,config;
    private long nextInternet;
    private String source,warning;
    private boolean background,ready,busy;
    private int generation;

    private static final class Arrival {
        final String text;
        final long at=System.currentTimeMillis();
        int source;
        boolean mail;
        Arrival(String text) {this.text=text;}
    }

    RecordingMesh(Context context,NearbyRadio radio,Journal journal,RelayClient relay,Event event) {
        this.context=context.getApplicationContext();
        this.radio=radio;
        this.journal=journal;
        this.relay=relay;
        this.event=event;
    }
    static boolean available() {
        try {return JavaScriptSandbox.isSupported();}
        catch (RuntimeException e) {return false;}
    }
    private static String encoded(String text) {
        return Base64.encodeToString(text.getBytes(StandardCharsets.US_ASCII),Base64.NO_WRAP);
    }
    void configure(JSONObject value) {
        plan=value!=null && journal.matches(value.optString("ride")) ? value:null;
        journal.enableSync(plan!=null);
        if (plan==null && internet==null) closeRuntime();
    }
    boolean configureInternet(JSONObject value,JSONObject endpoint) {
        if(value!=null && (!available() || background || !journal.matches(value.optString("ride"))))
            return false;
        internet=value;
        config=value==null?null:endpoint;
        journal.enableInternet(internet!=null);
        if (internet==null && plan==null) closeRuntime();
        return true;
    }
    private String nonceBytes() {
        byte[] random=new byte[864];
        rng.nextBytes(random);
        return Base64.encodeToString(random,Base64.NO_WRAP);
    }
    void pauseRecording() {
        final JSONObject endpoint=config;
        plan=null;
        config=internet=null;
        if (background) radio.stop();
        // A notification action can pause the service without waking WebView.
        // Ask the worker to seal a final stop for precisely its current grants.
        if(background && ready && endpoint!=null) {
            final int instance=++generation;
            try {
                String command="RecordingMesh.withdraw("+System.currentTimeMillis()+",'"+nonceBytes()+"')";
                ListenableFuture<String> result=isolate.evaluateJavaScriptAsync(command);
                result.addListener(()->{
                    if(instance!=generation) return;
                    try {
                        JSONObject batch=new JSONObject(result.get()).optJSONObject("batch");
                        if(batch!=null) relay.exchange(endpoint,batch,null);
                    } catch(Exception ignored) { /* Foreground retries on wake. */ }
                    closeRuntime();
                },ui::post);
                return;
            } catch(RuntimeException ignored) {}
        }
        closeRuntime();
    }
    void destroy() {
        config=internet=null;
        journal.enableInternet(false);
        stop();
    }
    void stop() {
        plan=null;
        journal.enableSync(false);
        if (!background || internet==null) closeRuntime();
        inbox.clear();
        warning=null;
    }
    private boolean enabled() {
        return background && ((plan!=null && journal.matches(plan.optString("ride"))) ||
            (internet!=null && journal.matches(internet.optString("ride"))));
    }
    private void closeRuntime() {
        ++generation;
        ready=busy=false;
        pending.clear();
        ui.removeCallbacks(tick);
        try {if(isolate!=null) isolate.close();}catch(RuntimeException ignored){}
        try {if(sandbox!=null) sandbox.close();}catch(RuntimeException ignored){}
        isolate=null;
        sandbox=null;
    }
    private void failure() {
        warning="Locked sync paused. Reopen Friends to try again. Your GPS recording continues.";
        plan=internet=config=null;
        closeRuntime();
        radio.stop();
        journal.enableSync(false);
        journal.enableInternet(false);
    }
    private String script() throws Exception {
        if(source==null) {
            try(InputStream stream=context.getAssets().open("recording-mesh.js");
                ByteArrayOutputStream buffer=new ByteArrayOutputStream()) {
                byte[] chunk=new byte[8192];
                int n;
                while((n=stream.read(chunk))!=-1) buffer.write(chunk,0,n);
                source=buffer.toString("UTF-8");
            }
        }
        return source;
    }

    void suspend() {
        if(background) return;
        background=true;
        if(!enabled()) { radio.stop();return; }
        if(plan==null) radio.stop();
        nextInternet=0;
        if(!available()) { failure();return; }
        final int instance=++generation;
        try {
            ListenableFuture<JavaScriptSandbox> engine=JavaScriptSandbox.createConnectedInstanceAsync(context);
            engine.addListener(()->{
                try {
                    JavaScriptSandbox running=engine.get();
                    if(instance!=generation || !enabled()) {running.close();return;}
                    sandbox=running;
                    isolate=sandbox.createIsolate();
                    // No raw strings from the radio or page are evaluated.
                    JSONObject combined=plan==null?new JSONObject().put("ride",internet.getString("ride")):
                        new JSONObject(plan.toString());
                    if(internet!=null) combined.put("internet",internet);
                    String command=script()+"\nRecordingMesh.installEncoded('"+encoded(combined.toString())+"')";
                    ListenableFuture<String> init=isolate.evaluateJavaScriptAsync(command);
                    init.addListener(()->{
                        if(instance!=generation || !enabled()) return;
                        try {
                            if(!"ready".equals(init.get())) {failure();return;}
                            ready=true;
                            pump();
                        } catch(Exception e) {failure();}
                    },ui::post);
                } catch(Exception e) {if(instance==generation) failure();}
            },ui::post);
        } catch(RuntimeException e) {failure();}
    }
    void receive(String packet,String error) {
        if(!background) return;
        if(error!=null) {
            if(internet==null) failure();
            else {
                warning="Nearby sync paused. GPS and internet sharing continue.";
                plan=null;
                radio.stop();
                journal.enableSync(false);
            }
            return;
        }
        if(!enabled() || packet==null || pending.size()>=12) return;
        pending.addLast(new Arrival(packet));
        pump();
    }
    private final Runnable tick=this::pump;
    private void pump() {
        if(!ready || busy || !enabled()) return;
        busy=true;
        ui.removeCallbacks(tick);
        final int instance=generation;
        final Arrival input=pending.pollFirst();
        try {
            String nonceBytes=nonceBytes();
            String fix=journal.lastFix==null?"":encoded(journal.lastFix.toString());
            String packet=input==null?"":encoded(input.text);
            long now=input==null?System.currentTimeMillis():input.at;
            String invocation="RecordingMesh.stepEncoded("+now+",'"+fix+"','"+packet+"','"+nonceBytes+"')";
            ListenableFuture<String> result=isolate.evaluateJavaScriptAsync(invocation);
            result.addListener(()->{
                if(instance!=generation || !enabled()) return;
                try {
                    JSONObject update=new JSONObject(result.get());
                    if (plan!=null && update.has("packet")) radio.publish(update.getString("packet"));
                    if (config!=null && update.has("batch") && now>=nextInternet) {
                        nextInternet=now+15000;
                        JSONObject batch=update.getJSONObject("batch");
                        boolean ending=update.optBoolean("finished");
                        relay.exchange(config,batch,reply->{
                            if(!ending || instance!=generation || reply==null || reply.optInt("status")!=200) return;
                            try {
                                JSONArray stored=new JSONObject(reply.getString("raw")).getJSONArray("stored");
                                if(stored.length()==batch.getJSONArray("write").length()) configureInternet(null,null);
                            } catch(Exception ignored) { /* A later update can retry. */ }
                        });
                    }
                    if(input!=null && update.optInt("source",-1)>=0) {
                        input.source=update.getInt("source");
                        input.mail=update.optBoolean("mail");
                        for (Iterator<Arrival> i=inbox.iterator();i.hasNext();) {
                            Arrival old=i.next();
                            if (!old.mail && old.source==input.source) i.remove();
                        }
                        inbox.addLast(input);
                        while(inbox.size()>48) inbox.removeFirst();
                    }
                    busy=false;
                    ui.postDelayed(tick,pending.isEmpty()?20000:0);
                } catch(Exception e) {failure();}
            },ui::post);
        } catch(RuntimeException e) {failure();}
    }

    void resume() {
        if(!background) return;
        background=false;
        closeRuntime();
        // The WebView independently validates every packet against its current
        // contacts. The native worker never writes a received packet to disk.
        try {
            JSONArray bundle=new JSONArray();
            for(Arrival item:inbox) {
                bundle.put(new JSONObject().put("at",item.at).put("packet",item.text));
                if(bundle.length()==6) {
                    event.accept(new JSONObject().put("inbox",bundle));
                    bundle=new JSONArray();
                }
            }
            if(bundle.length()>0) event.accept(new JSONObject().put("inbox",bundle));
            if(warning!=null) event.accept(new JSONObject().put("warning",warning));
        } catch(Exception ignored) {}
        inbox.clear();
        warning=null;
    }
}
