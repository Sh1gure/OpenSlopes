package org.openslopes.app;

/** O(1) live estimates for the lock screen. Reversals are backdated to the
 * last high/low. The saved day uses the full map-aware analysis on the phone. */
final class RideCounter {
    private double lat,lon,alt,acc,path,high,low,atHigh,atLow,start,dist,drop;
    private long anchor,previous,reacquireUntil;
    private double lastMeasured;
    private int direction,count;
    private boolean height;
    double lastDrop,lastLength,speed;
    private static double distance(double lat,double lon,double lat2,double lon2) {
        double dx=((lon2-lon+540)%360-180)*Math.cos((lat+lat2)*Math.PI/360);
        return Math.hypot(dx,lat-lat2)*111195.08;
    }
    void add(long t,double y,double x,double z,double error,boolean split){
        add(t,y,x,z,error,split,Double.NaN);
    }
    void add(long t,double y,double x,double z,double error,boolean split,double measured){
        if(t<=previous)return;
        // A provider can repeat the last paused coordinate after a restart.
        // Re-anchor if its first new position conflicts with measured speed.
        if(split){
            reacquireUntil=previous>0&&distance(lat,lon,y,x)<=.25?t+12000:0;
        }else if(t<=reacquireUntil){
            double dt=(t-previous)/1000d,d=distance(lat,lon,y,x);
            if(d>.25){
                double limit=Math.max(32,Math.max(acc+error+12,2*Math.max(measured,lastMeasured)*dt+8));
                split=dt<=6&&measured>=0&&d>limit;
                reacquireUntil=0;
            }
        }
        lastMeasured=Double.isFinite(measured)?measured:0;
        if(!previouslyConnected(t)||split){
            endLeg();path=start=atHigh=atLow=0;
            direction=0;height=false;speed=0;
            setAnchor(t,y,x,z,error);updateHeight(z);
        }else{
            double span=(t-anchor)/1000d,d=distance(lat,lon,y,x);
            double noise=Math.max(1.6,Math.min(14,(error+acc)*.32));
            if(d>span*65+4)return;
            if(d<=.25||d>=noise||span>=6){
                speed=0;
                if(d>=noise&&d/span>=.75){
                    double rise=Double.isFinite(z)&&Double.isFinite(alt)?Math.min(d,Math.abs(z-alt)):0;
                    double step=Math.hypot(d,rise);
                    path+=step;speed=Math.min(65,step/span);
                    updateHeight(z);
                }
                setAnchor(t,y,x,z,error);
            }
        }
        previous=t;
    }
    private void setAnchor(long t,double y,double x,double z,double error){
        anchor=t;lat=y;lon=x;alt=z;acc=error;
    }
    private boolean previouslyConnected(long t){return previous>0&&t-previous<=90000;}
    private void updateHeight(double z){
        if(!Double.isFinite(z))return;
        if(!height){height=true;high=low=z;atHigh=atLow=path;}
        if(z>high){high=z;atHigh=path;}
        if(z<low){low=z;atLow=path;}
        if(direction==0&&high-low>=17)direction=atHigh>atLow?1:-1;
        if(direction>0&&high-z>=42){
            direction=-1;start=atHigh;low=z;atLow=path;
        }else if(direction<0&&z-low>=42){
            remember(atLow-start,high-low);
            direction=1;start=atLow;high=z;atHigh=path;
        }
    }
    private boolean running(){return direction<0&&path-start>=20;}
    private void remember(double length,double vertical){
        if(length<20)return;
        dist+=length;drop+=vertical;count++;lastLength=length;lastDrop=vertical;
    }
    private void endLeg(){
        if(running())remember(path-start,high-low);
        else if(direction==0)dist+=path-start;
    }
    int runs(){return count+(running()?1:0);}
    double vertical(){return drop+(running()?high-low:0);}
    double length(){return dist+(direction<=0?path-start:0);}
    double currentDrop(){return running()?high-low:0;}
    double currentLength(){return running()?path-start:0;}
}
