const {app,safeStorage,BrowserWindow}=require('electron'),fs=require('fs'),path=require('path');app.setPath('userData',process.env.D);
const st=()=>{try{const o=JSON.parse(fs.readFileSync(path.join(process.env.D,'Local State'),'utf8'));return JSON.stringify(Object.keys(o))+' key:'+!!o.os_crypt?.encrypted_key}catch(e){return e.code||e.message}};
const log=t=>fs.appendFileSync(process.env.D+'.txt','PROBE '+t+'\n'),M=process.env.M;
app.whenReady().then(async()=>{new BrowserWindow({show:false}).loadURL('about:blank');log(M+' ready '+st());if(M==='read'){try{log('decrypt '+safeStorage.decryptString(fs.readFileSync(process.env.D+'.box')))}catch(e){log('decrypt FAILED')}}
 else{fs.writeFileSync(process.env.D+'.box',safeStorage.encryptString('hello'))}
 for(let i=0;i<(M==='read'?1:7);i++){await new Promise(r=>setTimeout(r,5000));log(i*5+5+'s '+st()+' '+fs.readdirSync(process.env.D))}
 if(M==='kill')process.kill(process.pid,'SIGKILL');else app.quit()});
