package org.openslopes.app;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Per-connection mailbox. Snapshot the reply on the first frame so it cannot change mid-read. */
final class Mailbox {
    static final int LIMIT = 24576, MAX_CHUNK=180;
    static final String SERVICE="a41b3d22-749f-42ca-9fb5-bb54d9643120", DATA="a41b3d22-749f-42ca-9fb5-bb54d9643121";
    private ByteArrayOutputStream input;
    private byte[] snapshot, response;

    static byte[] encode(String text) {
        byte[] bytes=text.getBytes(StandardCharsets.US_ASCII);
        if (bytes.length==0 || bytes.length>LIMIT) throw new IllegalArgumentException("Invalid nearby message.");
        return bytes;
    }
    static byte[] frame(byte[] bytes,int index,int size) {
        int count=Math.min(size,bytes.length-index);
        byte[] out=new byte[count+1];
        out[0]=(byte)(0x40 | (index==0?1:0) | (index+count==bytes.length?2:0));
        System.arraycopy(bytes,index,out,1,count);
        return out;
    }
    static byte[] request(int offset,int size) {
        return new byte[]{0x50,(byte)(offset>>8),(byte)offset,(byte)size};
    }
    String accept(byte[] bytes,byte[] local) {
        if (bytes==null || bytes.length<2 || bytes.length>MAX_CHUNK+1) throw new IllegalArgumentException();
        int flags=bytes[0]&255;
        if (flags==0x50) {
            if (bytes.length!=4 || input!=null || snapshot==null) throw new IllegalArgumentException();
            int offset=((bytes[1]&255)<<8) | (bytes[2]&255);
            int size=bytes[3]&255;
            if (size==0 || size>MAX_CHUNK || offset>=snapshot.length) throw new IllegalArgumentException();
            int count=Math.min(size,snapshot.length-offset);
            response=new byte[count+1];
            response[0]=(byte)(offset+count==snapshot.length?1:0);
            System.arraycopy(snapshot,offset,response,1,count);
            return null;
        }
        if (flags<0x40 || flags>0x43) throw new IllegalArgumentException();
        if ((flags&1)!=0) {
            input=new ByteArrayOutputStream();
            snapshot=local;
            response=null;
        }
        if (input==null || input.size()+bytes.length-1>LIMIT) throw new IllegalArgumentException();
        input.write(bytes,1,bytes.length-1);
        if ((flags&2)==0) return null;
        String packet=new String(input.toByteArray(),StandardCharsets.US_ASCII);
        input=null;
        return packet;
    }
    byte[] read(int offset) {
        if (response==null || offset<0 || offset>response.length) return null;
        return Arrays.copyOfRange(response,offset,response.length);
    }
}
