"""Build offline OSM point, path and forest layers near mapped ski lines.
python3 tools/local_features.py switzerland.osm.pbf ch CH
Requires pyosmium, OpenSlopes packed data and an ODbL planet extract.
"""
from pathlib import Path
import math
import gzip
import json
import sys
import osmium
from collections import defaultdict

src, label, iso = sys.argv[1:4]
folder = Path(__file__).resolve().parents[1]/'web/maps'
def get(k):
    return json.loads(gzip.decompress((folder/(k+'.gz')).read_bytes()))
def put(k,v):
    (folder/(k+'.gz')).write_bytes(gzip.compress(json.dumps(v,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
def decode(s):
    v=bits=k=0
    p=[0,0,0]
    for ch in s:
        n=ord(ch)-63
        v|=(n&31)<<bits
        if n>=32:
            bits+=5
        else:
            p[k]+=(v>>1)^-(v&1)
            k=(k+1)%3
            if not k: yield p[0]/100000,p[1]/100000
            bits=v=0
def encode(points):
    out=[]
    prev=[0,0]
    for xy in points:
        for i,x in enumerate(xy):
            n=round(x*100000)
            d=n-prev[i];prev[i]=n
            c=(d<<1) ^ (d>>31)
            while c>=32:
                out.append(chr((c&31)+95));c>>=5
            out.append(chr(c+63))
    return ''.join(out)

areas={a['id'] for a in get('catalog') if a['iso']==iso and (len(sys.argv)==4 or a['region'] in sys.argv[4:])}
cells=defaultdict(set)
def tile(lon,lat):
    return int(lon*80),int(lat*110)
for ch in '0123456789abcdef':
    for k,lines in get('pistes-'+ch).items():
        if k not in areas:continue
        for line in lines:
            for x,y in set(tile(*point) for point in decode(line[-1])):
                for a in (-1,0,1):
                    for b in (-1,0,1):cells[x+a,y+b].add(k)
keep={
    'amenity':set('cafe restaurant bar pub drinking_water fast_food toilets pharmacy hospital clinic parking shelter first_aid locker luggage_locker'.split()),
    'emergency':{'first_aid','ambulance_station','mountain_rescue','rescue_station'},
    'shop':{'sports','ski','outdoor','ski_rental','ticket','rental'},
    'barrier':{'lift_gate','gate'},
    'tourism':{'alpine_hut','wilderness_hut','information','trailhead'},
    'natural':{'peak','saddle','valley','cliff','wood','basin','cirque'},
    'trailhead':{'yes'},
    'landuse':{'forest'},
    'aerialway':{'station'},
    'office':{'ticket'},
    'highway':{'path','track','service','footway','bridleway','unclassified','tertiary'},
}
items=defaultdict(lambda:[[],[],[]])
print('Scanning',len(areas),'ski areas',flush=True)
proc=osmium.FileProcessor(src).with_locations('sparse_mem_array').with_filter(osmium.filter.KeyFilter(*keep))
for o in proc:
    if o.is_relation(): continue
    tags=dict(o.tags)
    way=o.is_way()
    kind=next((k for k,vals in keep.items() if tags.get(k) in vals),None)
    if not kind or (kind in ['landuse','highway'] and not way):continue
    value='trailhead' if kind=='trailhead' else tags[kind]
    line=way and (kind in ['landuse','highway'] or value in ('cliff','wood'))
    if kind=='highway' and (tags.get('access') in ('private','no') or tags.get('foot')=='no' or tags.get('service') in ('driveway','parking_aisle')):continue
    if value=='information' and tags.get('information') not in ('office','map','terminal','visitor_centre'): continue
    if way:
        if len(o.nodes)<2:continue
        if not any(n.location.valid() and tile(n.lon,n.lat) in cells for n in (o.nodes[0],o.nodes[len(o.nodes)//2],o.nodes[-1])): continue
        coords=[(n.lon,n.lat) for n in o.nodes if n.location.valid()]
        if len(coords)<2: continue
        lon,lat=[sum(d)/len(d) for d in zip(*coords)]
    else:
        if not o.location.valid():continue
        lon,lat=o.location.lon,o.location.lat
    name=tags.get('name') or tags.get('ref') or ''
    if line:
        kindid=2 if value in ('wood','forest') else 1
        nearby=set()
        for p in coords[::max(1,len(coords)//20)]:nearby.update(cells.get(tile(*p),set()))
        if not nearby:continue
        # Keep intersections, including unnamed path nodes used by snapping.
        item=[name[:80],value,encode(coords)]
        for k in nearby: items[k][kindid].append(item)
    else:
        for k in cells.get(tile(lon,lat),[]):
            items[k][0].append([name[:90],value,round(lon,5),round(lat,5)])
index={}
if (folder/'features.gz').exists():index=get('features')
for key in areas:index.pop(key,None)
for c in '0123456789abcdef':
    data={k:v for k,v in items.items() if k.startswith(c)}
    if not data:continue
    put('vector-'+label+'-'+c,data)
    for k in data:index[k]=label
put('features',index)
# Global search can enumerate places without loading every path or forest.
points={}
for key,group in set((c[0],name) for c,name in index.items()):
    for k,v in get('vector-'+group+'-'+key).items():
        if index.get(k)==group:points[k]=v[0]
put('landmarks',points)
print(len(items),'areas, counts including overlaps',*[sum(len(v[i]) for v in items.values()) for i in range(3)])
