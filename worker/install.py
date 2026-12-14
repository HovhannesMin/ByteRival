"""Build only. No student data. Pinned Linux x86-64 production runtime."""
import sys,os,platform,subprocess,hashlib,urllib.request,json,zipfile,tarfile
from pathlib import Path

if os.getenv('RENDER_SERVICE_ID')!='srv-dc8jjqui0phs73ctcohg' or os.getenv('BR_DISABLE_WASI')=='1':
    sys.exit(0)
assert platform.system()=='Linux' and platform.machine()=='x86_64'
root=Path('dist/judge-runtime').resolve()
root.mkdir(mode=0o700,parents=True,exist_ok=True)
def fetch(url,name,digest):
    with urllib.request.urlopen(url,timeout=90) as res:
        data=res.read(64000000)
    if hashlib.sha256(data).hexdigest()!=digest:
        raise RuntimeError('Artifact verification failed: '+name)
    path=root/name
    path.write_bytes(data)
    return path

with urllib.request.urlopen('https://pypi.org/pypi/wasmtime/51.0.0/json',timeout=30) as res:
    wheel=next(r for r in json.load(res)['urls'] if r['filename']=='wasmtime-51.0.0-py3-none-manylinux1_x86_64.whl')
assert wheel['url'].startswith('https://files.pythonhosted.org/')
zipfile.ZipFile(fetch(wheel['url'],wheel['filename'],'cb4a48bae3de3c0ca99a67e05debbe4bfe48bea7f25ac71ee42fb3fd681ef93c')).extractall(root)
zipfile.ZipFile(fetch('https://github.com/brettcannon/cpython-wasi-build/releases/download/v3.15.2/python-3.15.2-wasi_sdk-33.zip','python.zip','b8a63559c56760bbdc310dedb74fd69d10bcbafae26b705bea0ad353ad256888')).extractall(root/'cpy')
for name,digest in [('clang','2a466f0e990329d3230b869d04fc20803eae96a7feb3a3f6c93e25a77b8aed1d'),('lld','36419ed202011765222098d7701218378b67f634d50f0a4625059ae2c9860f48'),('sysroot.tar','2435a7b549af30c2be7ec249c405bc2e911ab0c6003012f0909ec3c131bff867')]:
    fetch('https://raw.githubusercontent.com/binji/wasm-clang/648c4a89997a351eef75cdaec3ef5b89d4937dec/'+name,name,digest)
with tarfile.open(root/'sysroot.tar') as tar:
    for f in tar:
        if not (f.isfile() or f.isdir()) or f.name.startswith('/') or '..' in Path(f.name).parts:
            raise ValueError('Invalid toolchain file')
        tar.extract(f,root/'sys')
env={'PATH':os.environ['PATH'],'PYTHONPATH':str(root),'BR_WASI_HOME':str(root)}
for flag in ('BR_PRECOMPILE','BR_SELFTEST'):
    subprocess.run([sys.executable,'-B','worker/judge.py'],check=True,env={**env,flag:'1'},timeout=480)
(root/'ready').write_text('51')
