"""Refresh the optional search and resort guide data from the atlas snapshot.
Pass a directory with ski_areas.geojson, lifts.geojson and ne_110m land.geojson.
"""
import json
import gzip
import sys
from pathlib import Path
src = Path(sys.argv[1])
root = Path(__file__).resolve().parents[1]
folder = root / 'web' / 'maps'

def packed(name):
    return json.loads(gzip.decompress((folder / (name+'.gz')).read_bytes()))

def save(name, value):
    data = json.dumps(value, separators=(',', ':'), ensure_ascii=False).encode()
    (folder / (name+'.gz')).write_bytes(gzip.compress(data, compresslevel=8, mtime=0))

def records(filename):
    for line in (src / (filename+'.geojson')).open():
        if '"properties":' in line:
            yield json.loads(line.strip().rstrip(','))['properties']

def pack_land():
    land = json.loads((src / 'land.geojson').read_text())
    polygons = []
    for f in land['features']:
        g = f['geometry']
        for p in ([g['coordinates']] if g['type']=='Polygon' else g['coordinates']):
            polygons.append([[round(x[0],2),round(x[1],2)] for x in p[0]])
    (root/'web/app/continents.json').write_text(json.dumps(polygons,separators=(',',':')))

def extra():
    catalog = {x['id']:x for x in packed('catalog')}
    info, lifts, search = {}, {}, {}
    for a in records('ski_areas'):
        k = a['id'][:10]
        if k not in catalog: continue
        official = next((v for v in a.get('websites') or [] if v.startswith('https://')),None)
        skimap = next((v['id'] for v in a['sources'] if v['type']=='skimap.org'), None)
        loc = a.get('places') or []
        alts = {ln:q.get('locality') for ln,q in (loc[0].get('localized') if loc else {}).items() if q.get('locality') and q.get('locality')!=catalog[k]['locality']}
        info[k] = dict(site=official, maps=skimap, towns=alts)
    for l in records('lifts'):
        for a in l.get('skiAreas') or []:
            k = a['properties']['id'][:10]
            if k not in catalog or not (l['name'] or l['ref']): continue
            data = [l.get(f) for f in ('occupancy','capacity','duration','bubble','heating','detachable','operator')]
            if any(data):
                lifts[(k,l['name'] or '', l['ref'] or '')] = data
    for hexid in '0123456789abcdef':
        for k, lines in packed('pistes-'+hexid).items():
            if k not in catalog: continue
            features=[]
            for i,(lift,name,ref,grade,_) in enumerate(lines):
                if not (name or ref):continue
                features.append([i,lift,name,ref,grade])
                if lift and (k,name,ref) in lifts:
                    info.setdefault(k,{}).setdefault('details',{})[i] = lifts[k,name,ref]
            search[k] = features
    save('guide',info)
    save('search',search)
    print(len(info),'areas,',sum(len(r) for r in search.values()),'indexed lines')

pack_land()
extra()
