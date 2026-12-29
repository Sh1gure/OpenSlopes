package org.openslopes.app;

public class NativeChecks {
    public static void main(String[] args) {
        assert HeartReading.decode(new byte[]{0,(byte)136})==136;
        assert HeartReading.decode(new byte[]{7,(byte)162,0})==162;
        assert HeartReading.decode(new byte[]{4,(byte)125})==-1;
        assert HeartReading.decode(new byte[]{1,126})==-1;
        assert HeartReading.decode(new byte[]{1,126,1})==-1;
        assert HeartReading.decode(new byte[]{0,0})==-1;
        RideCounter c=new RideCounter();
        long t=100000;
        for(int i=0;i<101;i++) c.add(t+=1500,50.4-i*.0001,12.95,1210-i*3,4,false);
        assert c.runs()==1&&c.vertical()==300&&c.currentDrop()==300&&c.lastDrop==0;
        for(int i=1;i<=100;i++)c.add(t+=2500,50.39+i*.0001,12.95,910+i*3,4,false);
        assert c.runs()==1&&c.lastDrop==300&&c.currentDrop()==0;
        assert c.length()>1100&&c.length()<1200&&c.lastLength==c.length();
        c.add(t+=10,50.2,12.95,730,4,false);
        assert c.runs()==1&&c.vertical()==300;
        for(int i=1;i<=100;i++)c.add(t+=1500,50.4-i*.0001,12.95,1210-i*3,4,false);
        c.add(t+=1000,49,10,1200,5,true);
        assert c.runs()==2&&c.vertical()==600&&c.length()>2200&&c.length()<2400;
        for(int i=0;i<30000;i++)c.add(t+=1500,49,10,1200+100*Math.sin(i),5,false);
        assert c.runs()==2&&c.vertical()==600;
        RideCounter resumed=new RideCounter();
        for(int i=1;i<=3;i++)
            resumed.add(2000L*i,50.4,12.96,1193,5,i==2,7.72);
        resumed.add(8000L,50.40061,12.96,1171,5,false,7.72);
        assert resumed.speed==0&&resumed.length()==0;
        resumed.add(10000L,50.40075,12.96,1166,5,false,7.72);
        assert resumed.speed<9&&resumed.length()>15&&resumed.length()<17;
        System.out.println("Android HRS samples, resumed position filtering, two descents, lift, gap, teleport, 30,000 stationary updates passed.");
    }
}
