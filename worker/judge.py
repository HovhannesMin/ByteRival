"""Private, single-tenant loopback worker. Only WebAssembly is instantiated."""
import os,sys,time,signal,tempfile,json,threading,hmac,resource,errno
from pathlib import Path
from http.server import HTTPServer, BaseHTTPRequestHandler

import wasmtime as w
if os.getenv('BR_SUPERVISED'):
    def safe_error(cls,value,tb):
        print('sandbox_error',cls.__name__,tb.tb_lineno,flush=True)
    sys.excepthook=safe_error

root=Path(os.environ['BR_WASI_HOME']).resolve()
pin='wasi-51+clang-8.0.1+python-3.15.2-v1'
cfg=w.Config()
if sys.platform=='linux':
    # Build and serving instances can have different CPU feature sets.
    from wasmtime import _ffi
    if _ffi.wasmtime_config_target_set(cfg.ptr(),b'x86_64-unknown-linux-gnu'):
        raise RuntimeError('Unsupported runtime target')
cfg.consume_fuel=True
cfg.epoch_interruption=True
cfg.wasm_threads=False
cfg.parallel_compilation=False
engine=w.Engine(cfg)
link=w.Linker(engine)
link.define_wasi()
def ticker():
    while True:
        time.sleep(.01)
        engine.increment_epoch()
threading.Thread(target=ticker,daemon=True).start()

trusted={}
for name,file in [('clang','clang'),('lld','lld'),('Python','cpy/python.wasm')]:
    # Only operator-installed, build-generated modules may use native cache.
    compiled=root/(name+'.cwasm')
    if os.getenv('BR_PRECOMPILE'):
        module=w.Module.from_file(engine,str(root/file))
        compiled.write_bytes(module.serialize())
        del module
    else:
        if os.getenv('BR_SUPERVISED') and not compiled.is_file():
            raise FileNotFoundError('Missing precompiled artifact')
        trusted[name]=w.Module.deserialize_file(engine,str(compiled)) if compiled.is_file() else w.Module.from_file(engine,str(root/file))
        if os.getenv('BR_SUPERVISED'):print('sandbox_loaded',name,flush=True)
if os.getenv('BR_PRECOMPILE'):
    print('Build peak RSS',resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    sys.exit(0)

resource.setrlimit(resource.RLIMIT_FSIZE,(8388608,8388608))
# Translate preview0 file offsets and stat layout inside the same guest memory.
# WASI still enforces the capability checks through its regular preview1 imports.
bridge=w.Module(engine,r'''(module
  (import "guest" "memory" (memory 0))
  (export "memory" (memory 0))
  (import "wasi_snapshot_preview1" "fd_seek" (func $seek (param i32 i64 i32 i32)(result i32)))
  (import "wasi_snapshot_preview1" "fd_filestat_get" (func $fd (param i32 i32)(result i32)))
  (import "wasi_snapshot_preview1" "path_filestat_get" (func $path (param i32 i32 i32 i32 i32)(result i32)))
  (func (export "fd_seek")(param i32 i64 i32 i32)(result i32)
     local.get 0 local.get 1 local.get 2 i32.const 1 i32.add i32.const 3 i32.rem_u local.get 3 call $seek)
  (func $fix (param $p i32)(param $old i64)(param $err i32)(result i32)
    local.get $err i32.eqz if
      local.get $p local.get $p i32.load offset=24 i32.store offset=20
      local.get $p i32.const 24 i32.add local.get $p i32.const 32 i32.add i32.const 32 memory.copy
      local.get $p local.get $old i64.store offset=56
    end local.get $err)
  (func (export "fd_filestat_get")(param i32 i32)(result i32)
    local.get 1 local.get 1 i64.load offset=56 local.get 0 local.get 1 call $fd call $fix)
  (func (export "path_filestat_get")(param i32 i32 i32 i32 i32)(result i32)
    local.get 4 local.get 4 i64.load offset=56 local.get 0 local.get 1 local.get 2 local.get 3 local.get 4 call $path call $fix)
)''')
def legacy(store,i,cache):
    fn=link.get(store,'wasi_snapshot_preview1',i.name)
    if i.name in ('fd_seek','fd_filestat_get','path_filestat_get'):
        def wrap(caller,*args):
            if not cache:
                ffi=[caller.get('memory')]+[link.get(store,j.module,j.name) for j in bridge.imports[1:]]
                cache.update(w.Instance(store,bridge,ffi).exports(store))
            return cache[i.name](store,*args)
        return w.Func(store,i.type,wrap,access_caller=True)
    return fn
def call(module,args,cwd,data,ms,mb,compile_step=False):
    config=w.WasiConfig()
    config.argv=args
    if compile_step:
        config.preopen_dir(str(root/'sys'),'/',False)
        config.preopen_dir(str(cwd),'/work',True)
    elif module is trusted['Python']:
        config.preopen_dir(str(root/'cpy/lib'),'/lib',False)
        config.env=[('PYTHONHOME','/'),('PYTHONHASHSEED','0')]
    stdin=cwd/'stdin'
    stdin.write_text(data,encoding='utf8')
    config.stdin_file=str(stdin)
    out,err=bytearray(),bytearray()
    def sink(buf):
        def write(v):
            if len(buf)>8192:return -errno.EFBIG
            buf.extend(v[:8193-len(buf)])
            return len(v)
        return write
    config.stdout_custom=sink(out)
    config.stderr_custom=sink(err)
    status='Accepted'
    code=0
    with w.Store(engine) as store:
        store.set_limits(memory_size=mb*1048576,table_elements=100000,instances=2,tables=1,memories=1)
        store.set_wasi(config)
        store.set_fuel(ms*2_000_000)
        store.set_epoch_deadline(2200 if compile_step else ms//10+1)
        start=time.monotonic()
        try:
            cache={}
            inst=w.Instance(store,module,[legacy(store,i,cache) for i in module.imports]) if any(i.module=='wasi_unstable' for i in module.imports) else link.instantiate(store,module)
            inst.exports(store)['_start'](store)
        except w.ExitTrap as ex:
            code=ex.code
            if code:status='Runtime Error'
        except w.Trap as ex:
            code=None
            status='Time Limit Exceeded' if ex.trap_code in [w.TrapCode.INTERRUPT,w.TrapCode.OUT_OF_FUEL] else 'Runtime Error'
        except w.WasmtimeError as ex:
            if os.getenv('BR_SELFTEST'): print(str(ex)[:160])
            code=None
            status='Memory Limit Exceeded' if 'memory minimum size' in str(ex) else 'Internal Judge Error'
        elapsed=round((time.monotonic()-start)*1000,2)
    if max(len(out),len(err))>8192:status='Output Limit Exceeded'
    if compile_step and status=='Runtime Error':status='Compilation Error'
    if module is trusted['Python']:
        warning=b"WARN: Could not find the platform standard library directory! The Python 'home' directory was set to '/', is this correct?\n"
        if err.startswith(warning):err=err[len(warning):]
    return dict(status=status,stdout=out[:8192].decode('utf8','replace'),stderr=err[:8192].decode('utf8','replace'),exit=code,wall=elapsed)

def run(lang,source,inputs,ms=1500,mb=96):
    with tempfile.TemporaryDirectory() as temp:
        cwd=Path(temp)
        if lang=='Python':
            module=trusted['Python']
            args=['/python','-S','-B','-s','-c',source]
        else:
            cpp=lang=='C++'
            src='p.cpp' if cpp else 'p.c'
            (cwd/src).write_text(source,encoding='utf8')
            flags=['-internal-isystem','/include/c++/v1'] if cpp else []
            cc=['clang','-cc1','-emit-obj','-disable-free','-isysroot','/',*flags,'-internal-isystem','/include',
                '-internal-isystem','/lib/clang/8.0.1/include','-ferror-limit','5','-std='+('c++17' if cpp else 'c11'),
                '-o','/work/p.o','/work/'+src]
            lib='/lib/wasm32-wasi'
            ld=['wasm-ld','--no-threads','-z','stack-size=1048576','-L'+lib,lib+'/crt1.o','/work/p.o','-lc','-lc++','-lc++abi','/lib/clang/8.0.1/lib/wasi/libclang_rt.builtins-wasm32.a','-o','/work/p.wasm']
            for name,args in [('clang',cc),('lld',ld)]:
                result=call(trusted[name],args,cwd,'',12000,384,True)
                if result['status']!='Accepted':return [result]
            path=cwd/'p.wasm'
            if path.stat().st_size>2097152:return [dict(status='Output Limit Exceeded')]
            module=w.Module.from_file(engine,str(path))
            if any(i.module not in ('wasi_unstable','wasi_snapshot_preview1') for i in module.imports):
                return [dict(status='Compilation Error',stderr='Unsupported imports.')]
            args=['p']
        rows=[]
        deadline=time.monotonic()+10
        for data in inputs:
            if time.monotonic()>deadline:return [dict(status='Internal Judge Error')]
            rows.append(call(module,args,cwd,data,ms,mb))
            if rows[-1]['status']!='Accepted':break
        return rows
def preflight():
    samples=[
      ('Python','print(sum(map(int,input().split())))','11 10 21','42'),
      ('C','#include <stdio.h>\nint main(){int a,b;scanf("%d%d",&a,&b);printf("%d\\n",a+b);}','22 20','42'),
      ('C++','#include <algorithm>\n#include <iostream>\nint main(){int a[4];for(auto&x:a)std::cin>>x;std::sort(a,a+4);for(int x:a)std::cout<<x<<" ";}','9 3 7 1','1 3 7 9')]
    for lang,src,data,expected in samples:
        r=run(lang,src,[data])[0]
        if r['status']!='Accepted' or r['stdout'].strip()!=expected:raise RuntimeError('Preflight failed '+lang)
        if os.getenv('BR_SUPERVISED'):print('sandbox_passed',lang,flush=True)
        else:print(lang,r,flush=True)
    # Require the specific denied operation, never count a timeout or generic trap as isolation.
    # Catch the exception in WASI so a cold CPython traceback import cannot obscure the result.
    probes=[
      ('import os;assert sorted(os.environ)==["PYTHONHASHSEED","PYTHONHOME"];os.listdir("/private")','FileNotFoundError'),
      ('import socket;socket.socket()','OSError'),
      ('import os;os.fork()','AttributeError'),
      ('open("/lib/br-probe","w")','PermissionError'),
      ('x=bytearray(150000000)','MemoryError')]
    checks=[('try:\n '+src+'\nexcept Exception as error:\n print(type(error).__name__)', 'Accepted', name) for src,name in probes]
    checks.extend([('while True:pass','Time Limit Exceeded',None),('print("x"*8999)','Output Limit Exceeded',None)])
    for idx,(src,expected,proof) in enumerate(checks):
        r=run('Python',src,[''],2000)[0]
        if r['status']!=expected or (proof and r['stdout'].strip()!=proof):
            print('sandbox_rejected',idx,r['status'].replace(' ',''),flush=True)
            raise RuntimeError('isolation check failed')
        print('sandbox_check',idx,flush=True)
    if run('C','int main(){syntax}', [''])[0]['status']!='Compilation Error':raise RuntimeError('Compiler check')
    print('Isolation checks passed. Peak RSS',resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,flush=True)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_POST(self):
        if not hmac.compare_digest(self.headers.get('Authorization',''),'Bearer '+key):
            return self.send_error(403)
        try:
            size=int(self.headers['Content-Length'])
            if not 0<size<=250000:raise ValueError()
            body=json.loads(self.rfile.read(size))
            if self.path=='/status':
                result=dict(pin=pin)
            elif self.path=='/judge':
                lang,src,inputs,ms,mb=[body[x] for x in ['lang','source','inputs','ms','mb']]
                if (lang not in trusted and lang not in ('C','C++')) or lang in ('clang','lld'):raise ValueError()
                if not 1<=len(src)<=16000 or not 1<=len(inputs)<=22 or not all(isinstance(x,str) and len(x)<=4096 for x in inputs):raise ValueError()
                if not 500<=ms<=2500 or not 64<=mb<=128 or '\0' in src:raise ValueError()
                signal.alarm(40)
                try:result=dict(pin=pin,rows=run(lang,src,inputs,ms,mb))
                finally:signal.alarm(0)
            else:raise ValueError()
            payload=json.dumps(result).encode()
        except Exception:
            return self.send_error(503)
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)
    def setup(self):
        super().setup()
        self.connection.settimeout(5)

if __name__=='__main__':
    if os.getenv('BR_SUPERVISED'):
        try:os.nice(10)
        except PermissionError:pass
        resource.setrlimit(resource.RLIMIT_CORE,(0,0))
        signal.alarm(70)
    preflight()
    signal.alarm(0)
    if not os.getenv('BR_SELFTEST'):
        key=os.environ.pop('BR_WASI_KEY')
        if len(key)<48:raise RuntimeError('Missing worker authorization')
        HTTPServer(('127.0.0.1',54830 if os.getenv('BR_LOAD')=='1' else 54829),Handler).serve_forever()
