"""Build the detailed Klínovec terrain and local ČHMÚ seasonal reference.

Run after the standard atlas and regional grids. See docs/sources.md for
survey tiles, archive filenames and their public attribution requirements.
"""
from pathlib import Path
import csv
import datetime as dt
from collections import defaultdict
import gzip
import json
import statistics
import struct
import sys
import zipfile

import laspy
import numpy as np
from pyproj import Transformer
from scipy.ndimage import gaussian_filter, map_coordinates, distance_transform_edt

root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1])
maps = root/'web/maps'
def raw(key):
    return gzip.decompress((maps/(key+'.gz')).read_bytes())
def save(key, b):
    (maps/(key+'.gz')).write_bytes(gzip.compress(b,mtime=0))

def normals():
    results={}
    for filename, code, key in [('czdepth','11420','depth'),('czwater','11420','swe'),('cz2depth','11430','depth')]:
        values=defaultdict(list)
        dated=defaultdict(dict)
        with (src/(filename+'.csv')).open() as f:
            for d in csv.DictReader(f):
                value=d['VALUE']
                if not value or d['FLAG'] in ('A','U','Z') or not ('1991'<=d['DT'][:4]<='2020'):continue
                if float(value)<0:continue
                if key=='swe':
                    source=dt.date.fromisoformat(d['DT'][:10])
                    for delta in range(-3,4):
                        dest=source+dt.timedelta(days=delta)
                        if 1991<=dest.year<=2020:
                            index=dated[dest.isoformat()[5:]]
                            old=index.get(dest.year)
                            if not old or old[0]>abs(delta):index[dest.year]=(abs(delta),float(value))
                else:values[d['DT'][5:10]].append(float(value))
        if key=='swe':values={k:[v for _,v in years.values()] for k,years in dated.items()}
        out={k:[statistics.median(v),len(v)] for k,v in values.items() if len(v)>=10}
        results.setdefault(code,{})[key]=out
        print(filename,len(out),'dates with at least 10 observations',flush=True)
    (root/'web/app/klinovec-normals.json').write_text(json.dumps(results,separators=(',',':'),sort_keys=True)+'\n')

def build_grid():
    # Keep a base layer beyond the national border. Smooth the transition
    # across a short margin to avoid a wall in slope and hillshade layers.
    print('Rasterizing the DMR 5G survey',flush=True)
    west,south,east,north=12.889,50.371,13.009,50.423
    cols,rows=1703,1157
    a,b,c,d,offset,size=json.loads(raw('local-index'))['bcdeff232b']
    base=raw('local-b')[offset:offset+size]
    w,h=struct.unpack_from('<HH',base)
    lo=np.frombuffer(base[4:4+w*h],dtype=np.uint8).astype(int)
    hi=np.frombuffer(base[4+w*h:],dtype=np.int8).astype(int)
    height=np.cumsum((lo+(hi<<8)).reshape(h,w),axis=1)*2
    lon,lat=np.meshgrid(np.linspace(west,east,cols),np.linspace(north,south,rows))
    fallback=map_coordinates(height.astype(float),[(d-lat)/(d-b)*(h-1),(lon-a)/(c-a)*(w-1)],order=1,mode='nearest')
    tx=Transformer.from_crs(25833,4326,always_xy=True)
    count=np.zeros(cols*rows)
    total=np.zeros(cols*rows)
    files=list((src/'dmr').glob('*.zip'))
    if len(files)<22:raise ValueError('Some DMR tiles are missing')
    for f in files:
        with zipfile.ZipFile(f) as z:
            with z.open(next(n for n in z.namelist() if n.lower().endswith('.laz'))) as stream:
                pts=laspy.read(stream)
            x,y=tx.transform(pts.x,pts.y)
            u=np.rint((x-west)/(east-west)*(cols-1)).astype(int)
            v=np.rint((north-y)/(north-south)*(rows-1)).astype(int)
            ok=(u>=0)&(u<cols)&(v>=0)&(v<rows)
            ids=(u[ok]+v[ok]*cols)
            count+=np.bincount(ids,minlength=count.size)
            total+=np.bincount(ids,weights=np.asarray(pts.z)[ok],minlength=count.size)
    count=count.reshape(rows,cols);total=total.reshape(rows,cols)
    delta=distance_transform_edt(count==0)
    # Interpolate sparse survey returns onto a regular grid, retaining 0.25 m
    # increments. Never extrapolate distant returns beyond the survey edge.
    grid=np.zeros_like(total)
    for sigma in [4.5,2,.8]:
        weights=gaussian_filter(count,sigma)
        np.divide(gaussian_filter(total,sigma),weights,out=grid,where=weights>.09)
    cover=gaussian_filter(((delta<6)&(grid>500)).astype(float),5)
    weight=np.clip(cover*(grid>500),0,1)
    final=fallback*(1-weight)+grid*weight
    peak=final[(lon>12.965)&(lon<12.973)&(lat>50.393)&(lat<50.399)].max()
    print('Survey coverage',round(np.mean(weight)*100,1),'%, summit',round(peak,1),'m')
    assert 1230<peak<1250 and np.all((final>350)&(final<1300))
    z=np.rint(final*4).astype(np.int16)
    diff=np.diff(z,axis=1,prepend=np.zeros((rows,1),dtype=np.int16))
    buf=struct.pack('<HH',cols,rows)+(diff&255).astype('u1').tobytes()+(diff>>8).astype('i1').tobytes()
    save('dem-klinovec',buf)
    path=maps/'terrain.json'
    areas=json.loads(path.read_text())
    areas['klinovec']=[west,south,east,north,.25]
    path.write_text(json.dumps(areas,indent=2)+'\n')

normals()
if '--reference-only' not in sys.argv:build_grid()
