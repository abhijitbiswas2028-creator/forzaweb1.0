import time,json,re,urllib.request,os,subprocess
def retry(f):
    def w(*a):
        for i in range(5):
            try: return f(*a)
            except Exception as e:
                if i==7: raise
                time.sleep(3+i*3)
    return w
@retry
def get(u,p):
    if os.path.exists(p) and os.path.getsize(p)>1000: return
    os.makedirs(os.path.dirname(p) or '.',exist_ok=True)
    r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'forzax-asset-fetch/1.0'}),timeout=90);open(p,'wb').write(r.read())
@retry
def api(u): return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'forzax-asset-fetch/1.0'}),timeout=20))
src=open('env.mjs').read()
for slug in re.findall(r"PH\('\w+','(\w+)'",src):
    f=api('https://api.polyhaven.com/files/'+slug)['gltf']['1k']['gltf']
    get(f['url'],f'ph/{slug}/{slug}.gltf')
    for k,v in f['include'].items(): get(v['url'],f'ph/{slug}/{k}')
for t,maps in [('asphalt_02',['Diffuse','nor_gl']),('aerial_grass_rock',['Diffuse'])]:
    d=api('https://api.polyhaven.com/files/'+t)
    for m in maps: get(d[m]['1k']['jpg']['url'],f'tex/{t}_{m}.jpg')
get(api('https://api.polyhaven.com/files/kloofendal_48d_partly_cloudy_puresky')['tonemapped']['url'],'tex/sky.jpg')
c={x['uid'][:8]:x for x in json.load(open('env.json'))+json.load(open('race.json'))}
ids=[i for i in re.findall(r"E\('\w+','([0-9a-f]{8})'",src)]+['861df4c3']
meta=json.load(open('lic.json')) if os.path.exists('lic.json') else {}
for i in ids:
    if i in meta: continue
    x=c[i]
    try: d=api('https://api.sketchfab.com/v3/models/'+x['uid'])
    except Exception as e: print('APIFAIL',i,x['name'],e,flush=True);continue
    if not d: print('APIFAIL',i);continue
    lic=(d.get('license') or {}).get('slug')
    if lic not in('by','cc0'): print('REJECT',i,x['name'],lic);continue
    meta[i]=lic
    get(f"https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/{x['dir']}/{x['uid']}.glb",f'raw/{i}.glb')
    json.dump(meta,open('lic.json','w'));print(i,end=' ',flush=True)
print(len(meta),'verified+downloaded')
