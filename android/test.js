// Starts the test build on a running emulator or phone and plays with it: node android/test.js dist-android/debug.apk [folder for screenshots]
const { execFileSync } = require('child_process'), fs = require('fs'), A = 'game.football.vsbot', [apk, shots] = process.argv.slice(2);
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8 }), wait = ms => new Promise(r => setTimeout(r, ms)), out = (...a) => adb(...a).toString();
const check = (ok, what) => { if (!ok) throw Error('FAILED: ' + what); console.log('ok   ' + what); };
const shot = n => shots && fs.writeFileSync(`${shots}/${n}.png`, adb('exec-out', 'screencap', '-p'));
let run, left = 0; // left: the bar beside the camera hole, which the page does not cover
async function open() {
  adb('shell', 'am', 'start', '-W', '-n', A + '/.MainActivity');
  for (let i = 0; i < 90; i++) {
    await wait(1000);
    try {
      const pid = out('shell', 'pidof', A).trim(); adb('forward', 'tcp:9555', 'localabstract:webview_devtools_remote_' + pid);
      const page = (await (await fetch('http://127.0.0.1:9555/json')).json()).find(t => t.type === 'page' && t.url.includes('index.html'));
      const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
      run = js => new Promise((r, j) => { const t = setTimeout(() => j(Error('no answer to ' + js.slice(0, 90))), 30000); ws.onclose = () => { clearTimeout(t); j(Error('the page went away at ' + js.slice(0, 90))); }; ws.onmessage = m => { clearTimeout(t); const x = JSON.parse(m.data).result; x?.exceptionDetails ? j(Error(x.exceptionDetails.exception?.description || 'page error')) : r(x?.result?.value); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true, awaitPromise: true } })); });
      if (await run('!!window.footballTest')) { await wait(700); left = Math.max(0, Math.max(...out('shell', 'wm', 'size').match(/\d+/g).map(Number)) - await run('Math.round(innerWidth*devicePixelRatio)')); return; }
    } catch {}
  }
  throw Error('the game did not start\n' + out('logcat', '-d', '-t', '200'));
}
async function until(js, what, secs = 30) { for (let i = 0; i < secs * 2; i++) { if (await run(js)) return check(true, what); await wait(500); } throw Error('FAILED: ' + what); }
async function tap(sel) { // a real finger on the screen, at the place where the page shows the button
  await run(`document.querySelector('${sel}').scrollIntoView({block:'center'})`); await wait(400);
  const [x, y] = await run(`(()=>{const r=document.querySelector('${sel}').getBoundingClientRect(),k=devicePixelRatio;return[(r.x+r.width/2)*k+${left},(r.y+r.height/2)*k].map(Math.round)})()`); adb('shell', 'input', 'tap', String(x), String(y)); await wait(700);
}
const back = async () => { adb('shell', 'input', 'keyevent', '4'); await wait(1200); }, front = () => /game\.football\.vsbot/.test(out('shell', 'dumpsys activity activities | grep -E "ResumedActivity"'));
(async () => {
  adb('install', '-r', apk); { const have = [...new Set(out('shell', 'dumpsys', 'package', A).match(/android\.permission\.\w+/g))].sort().join(); check(!/LOCATION|CONTACTS|CAMERA|RECORD|STORAGE|PHONE|SMS/.test(have), 'the app asks for nothing private: ' + have.replace(/android\.permission\./g, '')); }
  await open(); check(await run('innerWidth>innerHeight&&getComputedStyle(document.getElementById("lan")).display!=="none"&&document.documentElement.classList.contains("touch")'), 'wide screen with the finger layout');
  console.log('     ' + await run('navigator.userAgent+" "+innerWidth+"x"+innerHeight+" @"+devicePixelRatio'));
  left = Math.max(0, Math.max(...out('shell', 'wm', 'size').match(/\d+/g).map(Number)) - await run('Math.round(innerWidth*devicePixelRatio)'));
  check(await run('document.fonts.load("20px \\"Lilita One\\"").then(l=>l.length>0)'), 'bundled fonts load');
  await run(`document.getElementById('casb').click()`); // he starts switched off
  await until('Object.keys(window.fvbVoice||{}).length>400', 'the recorded commentator is in the game');
  await run("{const b=document.getElementById('cntb');if(b&&localStorage.getItem('fvb-count')!=='0')b.click()}"); await wait(1500); shot('0-age'); check(await run('!document.getElementById("age").hidden'), 'the age question comes before everything');
  await run('footballTest.ageSet(30)'); await tap('#agego'); if (await run('!document.getElementById("age").hidden')) await tap('#agego'); await until('!document.getElementById("cons").hidden', 'then the terms and the privacy page'); check(await run('document.getElementById("consgo").disabled'), 'nobody can go on before both boxes are ticked'); await wait(400); shot('0-terms'); await tap('#cona'); await tap('#conb'); await tap('#consgo'); await until('!document.getElementById("first").hidden', 'then you choose your player'); await wait(500); shot('1-first'); await tap('#firstgo'); await until('!document.getElementById("tut").hidden&&document.getElementById("hub").hidden', 'a new player gets the tutorial first, not the account page'); shot('2-tutorial'); await tap('#tutx'); await until('footballTest.S.demo&&!document.getElementById("menu").hidden', 'Skip leads to the menu'); shot('2-menu');
  await until('!document.getElementById("noc").hidden', 'the menu asks once about reminders'); shot('2-remind'); adb('shell', 'pm', 'grant', A, 'android.permission.POST_NOTIFICATIONS'); await tap('#noyes'); await until('document.getElementById("noc").hidden&&localStorage.getItem("fvb-notify")==="1"', 'reminders are on');
  await wait(800); check(out('shell', 'dumpsys', 'alarm').includes(A), 'the phone keeps the alarm of the next reminder'); await run('fvbNative.notifyNow()'); await wait(1500); check(out('shell', 'dumpsys', 'notification', '--noredact').includes('test note'), 'a reminder appears on the phone');
  await tap('#ac1'); await until('!document.getElementById("hub").hidden', 'the account page opens'); await run('document.getElementById("tabnew").click()'); await wait(500); shot('1-account');
  adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1'); const tall = await run('innerHeight'); // the keyboard on the screen, like on a real phone
  for (const f of ['acname', 'acpw']) { await tap('#' + f); await until(`innerHeight<${tall}*.8`, 'the keyboard is open', 20); await wait(900); check(await run(`(()=>{const r=document.getElementById('${f}').getBoundingClientRect();return document.activeElement.id==='${f}'&&r.top>=0&&r.bottom<=innerHeight+1})()`), 'you see what you type in ' + f); shot('1-keys-' + f); if (f === 'acname') { adb('shell', 'input', 'keyevent', '4'); await until(`innerHeight===${tall}`, 'the keyboard closes with Back'); await wait(800); } }
  adb('shell', 'input', 'text', 'abc123'); await until('document.getElementById("acpw").value==="abc123"', 'typing arrives'); adb('shell', 'input', 'keyevent', '4'); await until(`innerHeight===${tall}`, 'the page is tall again without the keyboard'); adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0'); await run("document.getElementById('acpw').value='';document.activeElement.blur()"); await tap('#hubx'); await until('!document.getElementById("menu").hidden', 'closing the account page leads to the menu');
  await run('footballTest.save={...footballTest.save,coins:777}'); await tap('#gear,#set1'); check(await run('/Check for updates/.test(document.getElementById("upd").textContent)&&!document.getElementById("hapb").hidden'), 'settings have the update check and the vibration'); shot('3-settings'); await back();
  { await run(`fvbNative.share("${'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='}","Play it")`); let up = false; for (let i = 0; i < 20 && !up; i++) { await wait(500); up = /Chooser|Resolver/.test(out('shell', 'dumpsys activity activities | grep -E "ResumedActivity" || true')); }
    shot('3-share'); check(up, 'a picture can be shared with the other apps'); await back(); if (!front()) await back(); check(front(), 'and Back returns to the game'); }
  await until('!document.getElementById("menu").hidden', 'Back closes the settings');
  for (const l of ['ar', 'en']) { await run('setTimeout(()=>document.getElementById("langb").click(),50)'); await wait(4000); await until(`document.documentElement.lang==="${l}"&&!document.getElementById("menu").hidden`, 'the language button works: ' + l, 30); shot('3-menu-' + l); }
  await tap('#go'); await until('!footballTest.S.demo&&["play","ready","goal","arrive","cut"].includes(footballTest.S.mode)', 'a match starts'); await run('footballTest.S.cut=footballTest.S.arr=null;footballTest.S.mode="play"');
  const x0 = await run('footballTest.S.men[0].x'), p = await run(`(()=>{const r=document.querySelector('#pads [data-k=r]').getBoundingClientRect(),k=devicePixelRatio;return[(r.x+r.width/2)*k+${left},(r.y+r.height/2)*k].map(v=>String(Math.round(v)))})()`);
  adb('shell', 'input', 'motionevent', 'DOWN', ...p); // held until he moved: an emulator without a graphics card draws slowly
  await until(`Math.abs(footballTest.S.men[0].x-(${x0}))>40`, 'the right button moves the player', 40); adb('shell', 'input', 'motionevent', 'UP', ...p); shot('4-match');
  const fps = await run('new Promise(r=>{let n=0,t=performance.now();const f=()=>{n++;performance.now()-t<2000?requestAnimationFrame(f):r(n/2)};f()})'); console.log('     frames a second on this machine: ' + fps);
  await run('footballTest.S.mode="play"'); await back(); check(await run('!document.getElementById("paused").hidden'), 'Back pauses the match'); await tap('#resume');
  adb('shell', 'input', 'keyevent', '3'); await wait(1500); await open(); check(await run('!document.getElementById("paused").hidden'), 'leaving the app pauses the match'); await tap('#quit1'); if (await run('document.getElementById("menu").hidden')) await tap('#quit1');
  await until('!document.getElementById("menu").hidden', 'back on the menu'); await back(); check(!front(), 'Back on the menu leaves the game');
  await run('1').catch(() => 0); adb('shell', 'am', 'force-stop', A); adb('install', '-r', apk); await open(); check(await run('footballTest.save.coins>=777'), 'the save stays after closing and installing again');
  // the save is a file of the app too, not only something in the browser part
  check(JSON.parse(await run('fvbNative.load()')).coins >= 777, 'the save is on the disk');
  if (process.env.EMU) { // a real login over the network, on Google's test servers on this machine
    for (const q of ['9099', '8080']) adb('reverse', 'tcp:' + q, 'tcp:' + q);
    await run(`window.fvbNet={auth:'127.0.0.1:9099',db:'127.0.0.1:8080'};footballTest.connect()`); await wait(500); await run('document.getElementById("ac1").click()'); await wait(800);
    await run(`document.getElementById('tabnew').click();for(const[k,v]of Object.entries({acname:'phone_1',acpw:'Pocket12!',acmail:'phone@test.example'}))document.getElementById(k).value=v`); await tap('#signup');
    await until('!!footballTest.acct&&footballTest.synced', 'an account can be made on the phone'); shot('5-account');
    const srv = require('../server.js')({ apiKey: 'test', projectId: 'demo-fvb' }, { auth: '127.0.0.1:9099', db: '127.0.0.1:8080' }), me = await srv('login', 'phone_1', 'Pocket12!');
    check(me.ok && JSON.parse(me.save).coins >= 777, 'a computer logs in to it and has the money of the phone'); for (let i = 0; i < 20 && !await run('document.getElementById("hub").hidden'); i++) { await run('document.getElementById("hubx").click()'); await wait(500); } // it stays open while the account is being saved
  }
  { // this computer joins a room that the phone opens: the same code as the Windows game
    // the emulator hands packets only to 10.0.2.15, the mobile side of the phone, and Android turns that side off now and then while the Wi-Fi is on
    adb('shell', 'svc wifi disable; svc data enable'); let ip = ''; for (let i = 0; i < 240 && !ip.includes('10.0.2.15/'); i++) { if (i % 30 === 29) { adb('shell', 'svc data disable'); await wait(1000); adb('shell', 'svc data enable'); } await wait(500); ip = out('shell', 'ip -4 addr'); } check(ip.includes('10.0.2.15/'), 'the phone can be reached from this computer');
    const heard = [], lan = require('../lan.js')((w, d) => heard.push([w, d])); await tap('#m-online'); shot('6-online'); console.log('     the game server answers: ' + await run("new Promise(r=>{const w=new WebSocket('wss://human-vs-bot.ismaeil86a.workers.dev/v1/play');w.onopen=()=>{w.close();r(true)};w.onerror=()=>r(false);setTimeout(()=>r('no answer'),9000)})")); await tap('#lan'); shot('6-friend'); await tap('#lanhost'); await until('!!document.getElementById("lancode")', 'the phone opens a room'); const code = await run('document.getElementById("lancode").textContent');
    console.log('     ' + out('emu', 'redir', 'add', 'udp:47811:47811').trim()); const ports = () => [...new Set((out('shell', 'cat /proc/net/tcp /proc/net/tcp6').match(/:([0-9A-F]{4}) 0+:0000 0A/g) || []).map(s => parseInt(s.slice(1, 5), 16)))]; for (const q of ports()) try { adb('emu', 'redir', 'add', `tcp:${q}:${q}`); } catch {}
    const v = await run('desktop.version()'), look = async n => { const r = await lan.join(code); if (r.ok || n > 2) return r; console.log('     the room was not found (' + r.error + '), once more'); for (const w of [['del', 'udp:47811'], ['add', 'udp:47811:47811']]) try { adb('emu', 'redir', ...w); } catch {} return look(n + 1); }, r = await look(1); if (!r.ok) console.log(out('emu', 'redir', 'list') + out('shell', 'cat /proc/net/udp /proc/net/udp6; ip addr; ip route') + await run('document.getElementById("lancode")?.textContent') + ' ' + code + ' ' + require('child_process').execSync('ss -lunp; ip addr')); check(r.ok, 'a computer finds the room of the phone ' + (r.error || '')); lan.send(JSON.stringify({ t: 'hi', name: 'Computer', v, look: {} }));
    for (let i = 0; i < 40 && heard.filter(h => /^\{"t":"s"/.test(h[1])).length < 20; i++) await wait(500);
    check(heard.some(h => /^\{"t":"start"/.test(h[1])) && heard.filter(h => /^\{"t":"s"/.test(h[1])).length >= 20, 'the match runs on both'); shot('7-friend-match');
    lan.send(JSON.stringify({ t: 'k', k: { l: 1, run: 1 } })); const far = await run('footballTest.S.men[1].x'); await until(`Math.abs(footballTest.S.men[1].x-(${far}))>30`, 'the computer moves its player on the phone', 40);
    lan.leave(); await until('!document.getElementById("lanp").hidden', 'the phone notices that the friend left'); await run('document.getElementById("lanx").click()');
  }
  if (process.argv[4]) { // an update: found, downloaded and installed over this one
    const news = require('http').createServer((q, s) => { if (q.url === '/news') { s.setHeader('access-control-allow-origin', '*'); s.end(JSON.stringify({ tag_name: 'v99.0.0', assets: [{ name: 'Rusty-Striker-99.0.0.apk' }] })); } else { const d = fs.readFileSync(process.argv[4]); s.setHeader('content-length', d.length); s.end(d); } }).listen(8155);
    adb('reverse', 'tcp:8155', 'tcp:8155'); adb('shell', 'appops', 'set', A, 'REQUEST_INSTALL_PACKAGES', 'allow'); await run("window.fvbNews='http://127.0.0.1:8155/news';window.fvbFile='http://127.0.0.1:8155/apk'"); const st = 'document.getElementById("ups").textContent';
    await tap('#set1'); await tap('#upd'); await until(`/99.0.0 is out/.test(${st})`, 'the game finds a new version'); await tap('#setx'); shot('8-update-card'); check(await run('!document.getElementById("upc").hidden&&/99.0.0/.test(document.getElementById("uph").textContent)'), 'the menu shows the new version big'); await tap('#upgo'); await until(`/Downloaded|Closing to update/.test(${st})`, 'one press downloads it', 60).catch(async e => { console.log(await run(st + '+" | "+document.getElementById("upc").innerText')); throw e; }); // Android's own question comes by itself now
    let box = ''; for (let i = 0; i < 30 && !box; i++) { await wait(1500); try { box = out('shell', 'uiautomator dump /sdcard/w.xml >/dev/null; cat /sdcard/w.xml').match(/text="(?:Update|UPDATE|Install|INSTALL)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/) || ''; } catch {} }
    shot('8-update'); check(box, 'Android asks before it installs'); adb('shell', 'input', 'tap', String((+box[1] + +box[3]) >> 1), String((+box[2] + +box[4]) >> 1));
    for (let i = 0; i < 40 && !/versionName=99/.test(out('shell', 'dumpsys', 'package', A)); i++) await wait(1000); check(/versionName=99/.test(out('shell', 'dumpsys', 'package', A)), 'the new version is installed'); await wait(1500);
    await open(); check(await run('desktop.version()==="99.0.0"&&JSON.parse(fvbNative.load()).coins!==undefined'), 'it starts, and the save is still there'); news.close();
  }
  { // Android may start the old game again in the very second it is being replaced. That start dies inside Android, before any code of the game; every other crash counts
    const bad = out('logcat', '-d').split('FATAL EXCEPTION').slice(1).map(s => s.split('\n').filter(l => /AndroidRuntime/.test(l)).slice(0, 25).join('\n')).filter(s => /game\.football\.vsbot/.test(s) && !(/updateLocaleListFromAppContext[^]*handleBindApplication/.test(s) && !/at game\.football/.test(s)));
    if (bad.length) console.log(bad[0]); check(!bad.length, 'no crash'); } console.log('all good'); process.exit(0);
})().catch(e => { try { shot('error'); fs.writeFileSync(shots + '/logcat.txt', out('logcat', '-d', '-t', '6000').split('\n').filter(l => /vsbot|chromium|lowmemory|lmkd|am_|ActivityManager|FATAL|AndroidRuntime|DEBUG/.test(l)).slice(-250).join('\n')); } catch {} console.error(e); process.exit(1); });
