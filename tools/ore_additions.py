"""Additional mapped areas, lifts and landmarks in the Ore Mountains.
Usage: python3 tools/ore_additions.py czech-republic-latest.osm.pbf
Run after tools/klinovec.py. OSM way references are checked, not guessed
from proximity. Polygon boundaries are never used as track centerlines.
"""
import json
import gzip
import struct
import sys
from pathlib import Path
src = Path(sys.argv[1])
web = Path(__file__).resolve().parents[1] / 'web'
ids = {331505450:'R',648799569:'V',371520408:'22',93110426:'27',439480483:'',483026706:''}

def read():
    if src.suffix == '.json':
        yield from json.loads(src.read_text())
        return
    import osmium
    for way in osmium.FileProcessor(str(src)).with_locations('sparse_mem_array').with_filter(osmium.filter.IdFilter(list(ids))):
        if way.is_way():
            yield way.id,dict(way.tags),[(n.lon,n.lat) for n in way.nodes]

data = gzip.decompress((web / 'maps/dem-klinovec.gz').read_bytes())
w,h = struct.unpack_from('<HH', data)
west,south,east,north,_ = json.loads((web / 'maps/terrain.json').read_text())['klinovec']
def height(x,y):
    i,j = round((x-west)/(east-west)*(w-1)),round((north-y)/(north-south)*(h-1))
    row = 4+w*j
    return round(sum(data[k]+256*struct.unpack_from('b',data,k+w*h)[0] for k in range(row,row+i+1))/4)

found = {ident:(tags,pts) for ident,tags,pts in read() if ident in ids}
out = {'lifts':[], 'areas':[], 'poi':[]}
for ident,ref in ids.items():
    props,pts = found[ident]
    assert ref == props.get('ref','')
    pts = [[round(x,6),round(y,6)] for x,y in pts]
    if ref in ['R','V']:
        assert props['aerialway'] in ['t-bar','magic_carpet']
        out['lifts'].append([1,props['name'],ref,props['aerialway'],[{'lon':x,'lat':y,'z':height(x,y)} for x,y in pts]])
    else:
        assert pts[0] == pts[-1]
        lon,lat = (round(sum(p)/len(p),6) for p in zip(*pts[:-1]))
        if ref:
            name = 'Boží Dar · Hranice I + II' if ref=='22' else 'SnowPark Neklid'
            out['areas'].append(dict(ref=ref,name=name,lon=lon,lat=lat,kind='ski_area',border=pts))
        else:
            name = 'Rozhledna Klínovec' if props['tower:type']=='observation' else 'Vysílač Klínovec'
            out['poi'].append(dict(name=name,kind='viewpoint' if ident==483026706 else 'tower',lon=lon,lat=lat))
(web / 'app/ore-geometry.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n')
