import json,os,urllib.request,time,concurrent.futures as cf
P=os.path.expanduser('~/sandbox/src/assets/asset-manifest.json')
m=json.load(open(P))
urls={a['sourceUrl'] for a in m['assets'] if 'sketchfab.com/3d-models/' in a['sourceUrl']}
def check(u):
    uid=u.rstrip('/').split('/')[-1][-32:]
    for i in range(4):
        try:
            d=json.load(urllib.request.urlopen('https://api.sketchfab.com/v3/models/'+uid,timeout=15))
            return u,(d.get('license') or {}).get('slug')
        except Exception as e:
            time.sleep(2+2*i)
    return u,None
with cf.ThreadPoolExecutor(3) as ex: res=dict(ex.map(check,urls))
for a in m['assets']:
    if a['sourceUrl'] in res: a['licenceRecheck']=res[a['sourceUrl']] or 'API unavailable at build time'
    else: a['licenceRecheck']='publisher page (Poly Haven CC0 / Khronos README)'
json.dump(m,open(P,'w'),indent=1,ensure_ascii=False)
from collections import Counter
print(len(urls),Counter(res.values()))
print([ (u,v) for u,v in res.items() if v not in('by','cc0')])
