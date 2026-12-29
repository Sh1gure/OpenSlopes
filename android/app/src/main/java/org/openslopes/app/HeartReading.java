package org.openslopes.app;

final class HeartReading {
    private HeartReading(){}
    static int decode(byte[] v){
        if(v==null||v.length<2||(v[0]&6)==4)return -1;
        int n=v[1]&255;
        if((v[0]&1)!=0){
            if(v.length<3)return -1;
            n|=(v[2]&255)<<8;
        }
        return n>=20&&n<=250?n:-1;
    }
}
