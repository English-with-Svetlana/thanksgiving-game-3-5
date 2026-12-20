"""Prepare candidate/ only. Reuse approved artwork; never publish or rewrite docs.
Historical assets are recovered byte-for-byte from verified Git objects.
"""
from pathlib import Path
import hashlib,json,re,subprocess,datetime
ROOT=Path(__file__).resolve().parent.parent
BASE='8a3ef9eddd9e4184affde57f4741c9f2d58270b5'
PREVIOUS='bf61f24'
CAP=200*1024*1024
sha=lambda data:hashlib.sha256(data).hexdigest()
def git_bytes(rev,path):return subprocess.check_output(['git','show',rev+':'+path],cwd=ROOT)
def inventory(data):return {'bytes':len(data),'sha256':sha(data)}
def retain(releases,assets,now):
 """Delete only expired, unneeded assets if the obsolete cap requires it."""
 current=set().union(*(set(r['files']) for r in releases if r['retired_at'] is None))
 required=set().union(*(set(r['files']) for r in releases if r['retired_at'] is None or now-datetime.datetime.fromisoformat(r['retired_at'])<datetime.timedelta(days=30)))
 obsolete=set(assets)-current
 if sum(len(assets[n]) for n in required-current)>CAP:raise RuntimeError('Retention conflict: required obsolete dependencies exceed 200 MiB; nothing published or deleted.')
 # Conservatively keep expired releases too, unless the cap needs space.
 for r in sorted((r for r in releases if r['retired_at'] is not None),key=lambda r:r['retired_at']):
  if sum(len(assets[n]) for n in obsolete)<=CAP:break
  if now-datetime.datetime.fromisoformat(r['retired_at'])<datetime.timedelta(days=30):continue
  for n in set(r['files'])-required:
   assets.pop(n,None);obsolete.discard(n)
 if sum(len(assets[n]) for n in obsolete)>CAP:raise RuntimeError('Retention conflict: obsolete assets exceed cap; manual review required.')
 return assets

def build():
 candidate=ROOT/'candidate';candidate.mkdir(exist_ok=True)
 base=json.loads(git_bytes(BASE,'production-build.json'))
 mapping={i['source']:i['output'] for i in base['images']}
 # The approved images are immutable inputs, verified before reuse.
 assets={}
 for name,info in base['files'].items():
  if name.startswith('assets/'):
   data=git_bytes(BASE,'docs/'+name)
   if inventory(data)!=info:raise RuntimeError('Baseline hash mismatch: '+name)
   assets[name]=data
 sources=[ROOT/'index.html',*sorted((ROOT/'src').glob('*')),*sorted(ROOT.glob('*.png'))]
 originals={str(p.relative_to(ROOT)):sha(p.read_bytes()) for p in sources}
 parts=[]
 for name in ['data','engine','audio','loading','game']:
  s=(ROOT/'src'/ (name+'.js')).read_text()
  s=re.sub(r'^import .*?;\n','',s,flags=re.M).replace('export ','')
  if name in ('data','game'):
   for original,replacement in mapping.items():s=s.replace(original,replacement)
  if name=='game':s=s.replace('?v=${assetVersion}','')
  parts.append(s)
 js=('\n'.join(parts)).encode();jsname='assets/game.'+sha(js)[:12]+'.js';assets[jsname]=js
 css=(ROOT/'src/style.css').read_text()
 css=re.sub(r'\.\./1920х1080\.png(?:\?v=[a-zA-Z0-9]+)?',mapping['1920х1080.png'],css)
 baseline_html=git_bytes(BASE,'docs/index.html').decode()
 fallback=re.search(r'body\{background-image:url\(data:image/webp;base64,[^}]+}',baseline_html).group()
 css+=fallback
 bootstrap=(ROOT/'src/bootstrap.js').read_text()
 release='reliability-'+sha(js+css.encode()+bootstrap.encode())[:12]
 html=(ROOT/'index.html').read_text().replace('content="development"','content="'+release+'"')
 critical='<link rel="preload" as="image" fetchpriority="high" href="'+mapping['1920х1080.png']+'"><style>'+css+'</style>'
 html=re.sub(r'<link rel="stylesheet" href="src/style\.css\?v=[a-zA-Z0-9]+">',lambda _:critical,html)
 html=html.replace('<script src="src/bootstrap.js"></script>','<script>'+bootstrap+'</script>')
 html=re.sub(r'src/game\.js\?v=[a-zA-Z0-9]+',jsname,html)
 now=datetime.datetime.now(datetime.timezone.utc)
 # Only published inventories are supported releases; discarded preview builds are not.
 prior_file=ROOT/'production-retention.json'
 prior=json.loads(prior_file.read_text()) if prior_file.exists() else {'releases':[]}
 releases=prior['releases'];restored=[]
 for rev in [PREVIOUS,BASE]:
  commit=subprocess.check_output(['git','rev-parse',rev],cwd=ROOT,text=True).strip()
  names=subprocess.check_output(['git','ls-tree','-r','--name-only',rev,'docs/assets'],cwd=ROOT,text=True).splitlines()
  files={}
  for path in names:
   name=path.removeprefix('docs/');data=git_bytes(rev,path);files[name]=inventory(data)
   if name not in assets:restored.append({'path':name,'commit':commit,**inventory(data)})
   if name in assets and assets[name]!=data:raise RuntimeError('Historical URL collision: '+name)
   assets[name]=data
  if not any(r['id']==commit for r in releases):releases.append({'id':commit,'retired_at':now.isoformat(),'files':files})
 # Preserve dependencies from earlier candidates/builds as well.
 for r in releases:
  if r['id']!=release and r['retired_at'] is None:r['retired_at']=now.isoformat()
  for name,info in r['files'].items():
   p=candidate/'site'/name
   if not p.exists():p=ROOT/'docs'/name
   if name not in assets and p.exists():
    data=p.read_bytes()
    if inventory(data)!=info:raise RuntimeError('Retained asset modified: '+name)
    assets[name]=data
 current_names=[jsname,*mapping.values()]
 if not any(r['id']==release for r in releases):releases.append({'id':release,'retired_at':None,'files':{n:inventory(assets[n]) for n in current_names}})
 else:
  for r in releases:
   if r['id']==release:r['retired_at']=None
 assets=retain(releases,assets,now)
 for r in releases:
  if r['retired_at'] is None or now-datetime.datetime.fromisoformat(r['retired_at'])<datetime.timedelta(days=30):
   for n,info in r['files'].items():
    if n not in assets or inventory(assets[n])!=info:raise RuntimeError('Required retained dependency missing: '+n)
 site=candidate/'site';site.mkdir(exist_ok=True)
 output={**assets,'index.html':html.encode(),'release.json':(json.dumps({'release':release})+'\n').encode()}
 # Refuse unknown files before changing the isolated output.
 old_report=candidate/'build.json';old=json.loads(old_report.read_text()) if old_report.exists() else {}
 unknown={str(p.relative_to(site)) for p in site.rglob('*') if p.is_file()}-set(old.get('files',{}))
 if unknown:raise RuntimeError('Unmanaged candidate files: '+str(unknown))
 for n,data in output.items():
  p=site/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data)
 for n in set(old.get('files',{}))-set(output):(site/n).unlink()
 # Drop inventories only when their complete asset set was eligible for expiration.
 releases=[r for r in releases if all(n in assets for n in r['files'])]
 (candidate/'retention.json').write_text(json.dumps({'retention_days':30,'obsolete_cap_bytes':CAP,'releases':releases},indent=2)+'\n')
 report={'release':release,'baseline':BASE,'files':{n:inventory(d) for n,d in output.items()},'source_hashes':originals,'images':base['images'],'restored':restored,'current_files':['index.html','release.json',*current_names],'runtime_bytes':sum(len(output[n]) for n in ['index.html','release.json',*current_names])}
 (candidate/'build.json').write_text(json.dumps(report,indent=2)+'\n')
 (candidate/'iframe.html').write_text('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#21120d}iframe{position:absolute;width:100%;height:100%;border:0}</style><iframe src="site/" title="Thanksgiving candidate"></iframe>')
 print(json.dumps({'release':release,'location':str(site),'restored':restored,'runtime_bytes':report['runtime_bytes']},indent=2))
if __name__=='__main__':build()
