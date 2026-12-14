from worker.judge import run
import json,sys,hashlib
from pathlib import Path
raw=Path(sys.argv[1]).read_text().strip()
assert hashlib.sha256(raw.encode()).hexdigest()==json.load(open('docs/code/validation.json'))['sha256']
issues=[]
count=0
for p in json.loads(raw):
 cases=p['examples']+p['hidden']
 for lang,src in p['reference'].items():
  rows=run(lang,src,[c['input'] for c in cases],p['ms'],p['mb'])
  if len(rows)!=len(cases) or any(r['status']!='Accepted' or r['stdout'].strip()!=c['output'] for r,c in zip(rows,cases)):
   issues.append((p['slug'],lang,rows[-1]['status'],rows[-1].get('stderr','')[:120]))
   print('problem',issues[-1],flush=True)
  else:count+=len(rows)
 if len(issues)>5:break
 if count%30==0:print(count,flush=True)
print('verified',count,'issues',len(issues))
if issues or count!=7740:raise SystemExit(1)
