package org.openslopes.app;

import java.util.Arrays;
import java.util.Base64;
import java.io.ByteArrayOutputStream;
import java.util.Scanner;

public final class MailboxTest {
    static void check(boolean value) {
        if (!value) throw new AssertionError("Invalid transfer");
    }
    static void frame(byte[] bytes) {
        System.out.println(Base64.getEncoder().encodeToString(bytes));
    }
    static void invalid(Mailbox box, byte[] raw) {
        try {
            box.accept(raw,new byte[]{1});
            throw new AssertionError("Accepted invalid request");
        } catch (IllegalArgumentException expected) {}
    }
    public static void main(String[] args) {
        Mailbox probe=new Mailbox();
        check(probe.read(0)==null);
        invalid(probe,Mailbox.request(0,19));
        invalid(probe,new byte[]{0x42,2});
        invalid(probe,new byte[]{0x44,2});
        invalid(probe,new byte[]{0x43});
        invalid(probe,new byte[182]);
        probe.accept(new byte[]{0x41,1},new byte[]{1});
        invalid(probe,Mailbox.request(0,19));
        probe.accept(new byte[]{0x42,2},new byte[]{2});
        invalid(probe,Mailbox.request(1,19));
        invalid(probe,Mailbox.request(0,0));
        invalid(probe,Mailbox.request(0,181));
        byte[] tooBig=new byte[Mailbox.LIMIT+1];
        for(int i=0;i<Mailbox.LIMIT;i+=128) probe.accept(Mailbox.frame(tooBig,i,128),new byte[]{1});
        invalid(probe,Mailbox.frame(tooBig,Mailbox.LIMIT,128));
        System.out.println(Mailbox.SERVICE+" "+Mailbox.DATA+" "+Mailbox.LIMIT+" "+Mailbox.MAX_CHUNK);
        Scanner in=new Scanner(System.in);
        while(in.hasNextInt()) {
            int length=in.nextInt(),size=in.nextInt();
            Mailbox mailbox=new Mailbox();
            String text="a".repeat(length);
            byte[] bytes=Mailbox.encode(text);
            byte[] reply=new byte[length];
            for(int i=0;i<length;i++)reply[i]=(byte)(65+i%26);
            for(int i=0;i<length;i+=size) {
                byte[] part=Mailbox.frame(bytes,i,size);
                frame(part);
                String packet=mailbox.accept(part,i==0?reply:new byte[]{2});
                check(i+size>=length?text.equals(packet):packet==null);
            }
            ByteArrayOutputStream received=new ByteArrayOutputStream();
            for(int i=0;i<length;i+=size) {
                byte[] request=Mailbox.request(i,size);
                frame(request);
                check(mailbox.accept(request,new byte[]{3})==null);
                byte[] response=mailbox.read(0);
                frame(response);
                check(response[0]==(i+size>=length?1:0));
                check(mailbox.read(response.length+1)==null);
                check(Arrays.equals(mailbox.read(1),Arrays.copyOfRange(response,1,response.length)));
                received.writeBytes(mailbox.read(1));
            }
            check(Arrays.equals(received.toByteArray(),reply));
        }
    }
}
