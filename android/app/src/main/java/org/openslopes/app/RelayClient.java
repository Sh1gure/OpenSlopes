package org.openslopes.app;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/** Only the local WebView can reach this host. Private requests use the
 * configured origin, public requests a bundled allowlist. No redirects. */
final class RelayClient {
    interface Reply { void finish(JSONObject reply); }
    interface PublicReply { void finish(String data); }
    private final ExecutorService queue=Executors.newSingleThreadExecutor();
    private final ExecutorService transfers=Executors.newFixedThreadPool(3);
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final List<Pattern> allowed=new ArrayList<>();
    private final boolean debug;
    private static final int LIMIT=20480, MAX=12*1024*1024;
    RelayClient(Context context) {
        debug=(context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE)!=0;
        try(BufferedReader in=new BufferedReader(new InputStreamReader(context.getAssets().open("public-patterns.txt"),StandardCharsets.UTF_8))) {
            for(String line;(line=in.readLine())!=null;) if(!line.isEmpty()) allowed.add(Pattern.compile(line));
        } catch(Exception ignored) {allowed.clear();}
    }
    void close() {queue.shutdownNow();transfers.shutdownNow();}
    void exchange(JSONObject config,JSONObject batch,Reply reply) {
        send(queue,config,"/v1/sync",batch.toString(),LIMIT,reply);
    }
    void api(JSONObject request,Reply reply) throws Exception {
        String route=request.getString("route");
        if(!route.matches("mail|reports|source|account|vault")) throw new IllegalArgumentException("Invalid route.");
        send(transfers,request.getJSONObject("config"),"/v2/"+route,request.getString("body"),
            Math.min(MAX,request.getInt("max")),reply);
    }
    private void send(ExecutorService executor,JSONObject config,String route,String body,int max,Reply reply) {
        if(executor.isShutdown()) return;
        executor.execute(()->{
            JSONObject response;
            try {response=post(config,route,body,max);}
            catch (Exception ignored) {response=null;}
            final JSONObject value=response;
            if(reply!=null) ui.post(()->reply.finish(value));
        });
    }
    private static byte[] read(InputStream stream,int max) throws Exception {
        if(stream==null || max<=0) throw new IllegalArgumentException();
        try(InputStream input=stream; ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
            int n;
            byte[] buffer=new byte[16384];
            while((n=input.read(buffer))!=-1) {
                if(bytes.size()+n>max) throw new IllegalArgumentException();
                bytes.write(buffer,0,n);
            }
            return bytes.toByteArray();
        }
    }
    private static HttpURLConnection connect(URI url,boolean shortTimeout) throws Exception {
        HttpURLConnection conn=(HttpURLConnection)url.toURL().openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(shortTimeout?5000:10000);
        conn.setReadTimeout(shortTimeout?6000:25000);
        conn.setRequestProperty("Cache-Control","no-store");
        conn.setRequestProperty("User-Agent","OpenSlopes/0.3 (local ski logbook, official report viewer)");
        return conn;
    }
    void resource(String url,int max,PublicReply reply) {
        if(url.length()>1024 || max<1 || max>8500000 || allowed.stream().noneMatch(p->p.matcher(url).matches()))
            throw new IllegalArgumentException("Unsupported public data source.");
        transfers.execute(()->{
            String encoded=null;
            try {
                HttpURLConnection conn=connect(new URI(url),false);
                try {
                    if("liftradar.eu".equals(conn.getURL().getHost()))
                        conn.setRequestProperty("User-Agent","OpenSlopes/0.3 (+https://slopes.shigure.fyi)");
                    // This family of operator pages can return an HTTP 200
                    // error document unless both content and language are specified.
                    if(conn.getURL().getPath().startsWith("/the-mountain/mountain-conditions/")) {
                        conn.setRequestProperty("Accept","text/html");
                        conn.setRequestProperty("Accept-Language","en-US,en;q=0.8");
                    }
                    if(conn.getResponseCode()==200 && conn.getContentLengthLong()<=max)
                        encoded=Base64.encodeToString(read(conn.getInputStream(),max),Base64.NO_WRAP);
                } finally {conn.disconnect();}
            } catch(Exception ignored) {}
            final String result=encoded;
            ui.post(()->reply.finish(result));
        });
    }
    private JSONObject post(JSONObject config,String route,String payload,int max) throws Exception {
        String token=config.getString("token");
        URI origin=new URI(config.getString("origin"));
        boolean local=debug && "127.0.0.1".equals(origin.getHost()) && "http".equals(origin.getScheme());
        if (!token.matches("[A-Za-z0-9_-]{43}") || origin.getHost()==null ||
            origin.getUserInfo()!=null || origin.getFragment()!=null || origin.getQuery()!=null ||
            !origin.getPath().isEmpty() || (!local && !"https".equals(origin.getScheme()))) return null;
        final boolean location=route.equals("/v1/sync");
        byte[] body=payload.getBytes(StandardCharsets.UTF_8);
        if(body.length>(location?LIMIT:MAX) || max<1) return null;
        HttpURLConnection conn=connect(origin.resolve(route),location);
        try {
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(body.length);
            conn.setRequestProperty("Content-Type","application/json");
            conn.setRequestProperty("Authorization","Bearer "+token);
            try(OutputStream stream=conn.getOutputStream()) {stream.write(body);}
            int status=conn.getResponseCode();
            JSONObject result=new JSONObject().put("status",status);
            if(status!=200 && (location || status<400)) return result;
            if(conn.getContentLengthLong()>max || conn.getContentType()==null ||
                !conn.getContentType().startsWith("application/json")) return status==200?null:result;
            InputStream response=status==200?conn.getInputStream():conn.getErrorStream();
            if(response==null) return result;
            return result.put("raw",new String(read(response,max),StandardCharsets.UTF_8));
        } finally {conn.disconnect();}
    }
}
