// the phone's network code (Lan.java) against the computer's (lan.js): node android/lantest.js <folder with the classes>
const {spawn}=require('child_process'),lan=require('../lan.js');const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ok=(c,w)=>{console.log(c?'ok  ':'BAD ',w);if(!c)process.exitCode=1};
function jv(){const p=spawn('java',['-cp',process.argv[2],'LanTest']);const o={log:[],say:t=>p.stdin.write(t+'\n'),kill:()=>p.kill('SIGKILL')};p.stderr.on('data',d=>/Picked/.test(d)||console.log('ERR '+d));let b='';p.stdout.on('data',d=>{b+=d;let i;while((i=b.indexOf('\n'))>=0){o.log.push(b.slice(0,i));b=b.slice(i+1)}});o.see=async(r,s=9)=>{for(let i=0;i<s*20;i++){const x=o.log.find(l=>r.test(l));if(x)return x;await wait(50)}return''};return o}
(async()=>{const ev=[],n=lan((w,d)=>ev.push([w,d]));const see=async f=>{for(let i=0;i<200;i++){const x=ev.find(f);if(x)return x;await wait(50)}};
let j=jv();j.say('host');const c=(await j.see(/^CODE/)).split(' ');ok(/^[A-Z2-9]{6}$/.test(c[1]),'java room '+c.slice(1));
ok((await n.join('ABCDEF')).error==='nobody','wrong code finds nobody');
const r=await n.join(c[1]);ok(r.ok,'node joins java '+JSON.stringify(r));ok(await j.see(/EV up/),'java up');
n.send('ping émoji 😀');ok(await see(e=>e[1]==='pong émoji 😀'),'text both ways');n.send('big');ok(await see(e=>e[1]?.length===60000),'60000 letters');
const t0=Date.now();ev.length=0;for(let i=0;i<500;i++)n.send('ping'+i);ok(await see(e=>e[1]==='pong499'),'500 there and back in '+(Date.now()-t0)+' ms');
ok(ev.filter(e=>e[0]==='text').every((e,i)=>e[1]==='pong'+i),'in order');
const j2=jv();j2.say('join '+c[1]);ok(/full|nobody/.test(await j2.see(/^JOIN/,12)),'a third one stays out');
await wait(10500);ok(!ev.find(e=>e[0]==='end')&&!j.log.find(l=>/EV end/.test(l)),'silent line stays open');
j.say('leave');ok(await see(e=>/bye/.test(e[1])),'node hears bye');n.leave();
ev.length=0;const h=await n.host();ok(h.ok,'node room');j2.say('join '+h.code.toLowerCase());ok(await j2.see(/^JOIN $/),'java joins node');ok(await see(e=>e[0]==='up'),'node up');n.send('ping7');ok(await see(e=>e[1]==='pong7'),'text');
n.leave();ok(await j2.see(/EV text \{"t":"bye"\}/),'java hears bye');ok(await j2.see(/EV end/),'java end');
ev.length=0;const h2=await n.host();j2.log.length=0;j2.say('join '+h2.code);await j2.see(/^JOIN $/);j2.kill();ok(await see(e=>e[0]==='end'),'node sees a killed phone');
// java with java
const a=jv(),b=jv();n.leave();j.kill();a.say('host');const cc=(await a.see(/^CODE/)).split(' ')[1];b.say('join '+cc);ok(await b.see(/^JOIN $/),'java joins java');b.say('send ping1');ok(await b.see(/pong1/),'text');a.say('leave');await wait(600);a.log.length=0;a.say('host');ok(/^CODE [A-Z2-9]{6} /.test(await a.see(/^CODE/)),'room again');a.kill();b.kill();process.exit()})()
