import json,re,os,urllib.request,datetime
P=os.path.expanduser('~/sandbox')
obj={x['uid'][:8]:x for f in ('cars.json','env.json','race.json') for x in json.load(open(f))}
m=json.load(open('meta.json'));em=json.load(open('envmeta.json'))
today='2026'
today=datetime.date.today().isoformat()
BY=('CC BY 4.0','https://creativecommons.org/licenses/by/4.0/');CC0=('CC0 1.0','https://creativecommons.org/publicdomain/zero/1.0/')
out=[]
def add(i,path,kind,tris,src,note,**kw):
    f=f'{P}/src/assets/{path}'
    out.append(dict(id=i,kind=kind,file='src/assets/'+path,format=path.split('.')[-1].upper(),bytes=os.path.getsize(f),triangles=tris,sourceTriangles=src,dateAcquired=today,modified=True,notes=note,**kw))
def objinfo(uid):
    x=obj[uid];lic=BY if x['lic']=='by' else CC0
    return dict(name=x['name'],creator=x['disp'] or x['user'],creatorHandle=x['user'],sourceUrl=x['url'],downloadUrl=f"https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/{x['dir']}/{x['uid']}.glb",license=lic[0],licenseUrl=lic[1])
carnote='Re-oriented and rescaled; wheels split into pivot nodes; simplified (meshoptimizer); textures resized to WebP; spec-gloss converted to metal-rough; glass materials simplified; meshopt compressed.'
for c,uid,L in re.findall(r"C\('(\w+)','(\w+)',([\d.]+)",open('cars.mjs').read()):
    info=objinfo(uid) if uid!='carconcept' else dict(name='Car Concept (Khronos glTF Sample Assets)',creator='Eric Chadwick / Darmstadt Graphics Group GmbH (Khronos logos © Khronos Group, trademark)',creatorHandle='KhronosGroup',sourceUrl='https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept',downloadUrl='https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb',license=BY[0],licenseUrl=BY[1])
    add(c,f'vehicles/{c}.glb','vehicle',m[c]['tris'],m[c]['srcTris'],carnote,**info)
    for n in (1,2):
        p=f'vehicles/lod/{c}_lod{n}.glb'
        if os.path.exists(f'{P}/src/assets/{p}'): add(f'{c}_lod{n}',p,'lod',m[c][f'lod{n}']['tris'],m[c]['srcTris'],f'LOD{n} of {c}.',**info)
envsrc=open('env.mjs').read()
envnote='Rescaled, grounded, merged by material, simplified where needed, textures resized to WebP, meshopt compressed.'
for c,uid in re.findall(r"E\('(\w+)','([0-9a-f]{8})'",envsrc):
    add(c,f'environments/{c}.glb','environment',em[c]['tris'],em[c]['srcTris'],envnote,**objinfo(uid))
def api(u): return json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'forzax-asset-fetch/1.0'}),timeout=30))
def ph(slug):
    d=api('https://api.polyhaven.com/info/'+slug)
    return dict(name=d['name'],creator=', '.join(d['authors'])+' (Poly Haven)',creatorHandle='polyhaven',sourceUrl='https://polyhaven.com/a/'+slug,downloadUrl='https://api.polyhaven.com/files/'+slug,license=CC0[0],licenseUrl=CC0[1])
for c,slug in re.findall(r"PH\('(\w+)','(\w+)'",envsrc):
    add(c,f'environments/{c}.glb','environment',em[c]['tris'],em[c]['srcTris'],envnote,**ph(slug))
for f,slug in [('sky','kloofendal_48d_partly_cloudy_puresky'),('asphalt','asphalt_02'),('asphalt_n','asphalt_02'),('grass','aerial_grass_rock')]:
    add(f,f'textures/{f}.jpg','texture',0,0,'Resized and re-encoded as JPEG.',**ph(slug))
json.dump(dict(generated=today,assets=out),open(P+'/src/assets/asset-manifest.json','w'),indent=1,ensure_ascii=False)
md=['# Asset Credits','',f'Acquired {today}. CC BY 4.0 assets **must** keep this attribution (also shown in-game under **Credits**). All listed files were modified from the originals.','',
'Objaverse (https://objaverse.allenai.org, dataset licensed ODC-By) was used as the download mirror for Sketchfab models published under Creative Commons licences.','',
'**Trademarks:** vehicle names and badges belong to their manufacturers. A Creative Commons licence covers the 3D artwork only, not those trademarks or the car designs. Get brand permission before any commercial release.','',
'| ID | Asset | Creator | License | Source | File | Size (KB) | Tris (source → installed) |','|---|---|---|---|---|---|---|---|']
for a in out:
    md.append(f"| {a['id']} | {a['name'].replace('|','/')} | {a['creator'].replace('|','/')} | [{a['license']}]({a['licenseUrl']}) | {a['sourceUrl']} | `{a['file']}` | {a['bytes']//1000} | {a['sourceTriangles']} → {a['triangles']} |")
md+=['','## Attribution text','']+[f'- "{a["name"]}" by {a["creator"]}, licensed under {a["license"]} ({a["licenseUrl"]}), {a["sourceUrl"]}. Modified.' for a in out if a['kind'] in('vehicle','environment') and a['license']!=CC0[0]]
md+=['','## Modification notes','',f'- Vehicles: {carnote}',f'- Environment: {envnote}','- LOD1/LOD2: further simplification, detail maps removed.']
open(P+'/ASSET_CREDITS.md','w').write('\n'.join(md)+'\n')
from collections import Counter;print(Counter(a['kind'] for a in out),sum(a['bytes'] for a in out)/1e6)
