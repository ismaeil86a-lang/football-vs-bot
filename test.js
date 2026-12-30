// Starts the real app, buys and sells, kills it without warning, and checks that nothing was lost.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const UPDATE = process.argv[2] === '--update'; // --update <old installer> <old unpacked exe> <new version>
let exe = UPDATE ? path.resolve(process.argv[4]) : process.argv[2] && !['--accounts', '--lan'].includes(process.argv[2]) ? path.resolve(process.argv[2]) : require('electron');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'fvb-')), port = 9333, wait = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { if (!ok) throw Error('FAILED: ' + what); console.log('ok   ' + what); };
let child, friend;
const stop = c => { if (!c) return; if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(c.pid), '/T', '/F']); } catch {} } else c.kill('SIGKILL'); };
function kill() { stop(child); stop(friend); child = friend = null; }
async function launch(env = {}, at = port) {
  const me = spawn(exe, [...(process.argv[2] && !['--accounts', '--lan'].includes(process.argv[2]) ? [] : ['.']), `--remote-debugging-port=${at}`, '--remote-allow-origins=*', ...(process.platform === 'linux' ? ['--no-sandbox', ...(process.env.FVB_LOCK ? ['--password-store=basic'] : [])] : [])], { env: { ...process.env, FVB_DATA: data, ...env }, stdio: ['ignore', env.FVB_EMU ? 'pipe' : 'ignore', 'ignore'] }); me.stdout?.resume();
  if (at === port) child = me; else friend = me;
  for (let i = 0; i < 80; i++) {
    await wait(500);
    try {
      const page = (await (await fetch(`http://127.0.0.1:${at}/json`)).json()).find(t => t.type === 'page' && t.url.includes('index.html'));
      const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
      const run = js => new Promise((r, j) => { ws.onmessage = m => { const x = JSON.parse(m.data).result; x?.exceptionDetails ? j(Error(x.exceptionDetails.exception?.description || 'page error')) : r(x?.result?.value); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true, awaitPromise: true } })); });
      if (await run('!!window.footballTest')) {
        await run("if(!document.getElementById('age')?.hidden&&footballTest.ageSet){footballTest.ageSet(30);document.getElementById('agego').click();document.getElementById('agego').click()}"); await wait(200); await run("if(document.getElementById('cons')?.hidden===false){for(const k of['cona','conb'])document.getElementById(k).click();document.getElementById('consgo').click()}"); // the age question comes once, before everything else
        await run("{const b=document.getElementById('cntb');if(b&&localStorage.getItem('fvb-count')!=='0')b.click()}"); await run('footballTest.film&&footballTest.filmEnd()'); return run; } // 4.1 opened with a film
    } catch {}
  }
  throw Error('the game did not start');
}
// --appimage <file> [new version]: starts the file exactly like a player on Linux does. With a new version it updates itself from the real release
async function appimage() {
  const f = path.resolve(process.argv[3]), want = process.argv[4], env = { ...process.env, FVB_DATA: data };
  const me = spawn(f, [`--remote-debugging-port=${port}`, '--remote-allow-origins=*'], { env, stdio: 'ignore', detached: true });
  const page = async secs => { for (let i = 0; i < secs * 2; i++) { await wait(500); try {
    const p = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.url.includes('index.html')), ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    const run = js => new Promise(r => { ws.onmessage = m => r(JSON.parse(m.data).result?.result?.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: js, returnByValue: true, awaitPromise: true } })); });
    if (await run('!!window.footballTest')) return run; // nobody plays here, so nothing is counted
  } catch {} } throw Error('the AppImage did not start'); };
  try {
    const run = await page(60); check(true, 'the AppImage opens by itself, version ' + await run('desktop.version()'));
    if (want) {
      check(await run("desktop.update('check').then(a=>a.state+a.version)") === 'new' + want, 'it finds the new version');
      check(await run("desktop.update('get').then(a=>a.state)") === 'ready', 'the update downloads');
      await run("desktop.update('install').then(a=>a.state)"); await wait(12000);
      check(fs.readdirSync(path.dirname(f)).some(n => n.endsWith('.AppImage') && fs.statSync(path.join(path.dirname(f), n)).size > 5e7 && (n.includes(want) || n === path.basename(f))), 'the new file is in place: ' + fs.readdirSync(path.dirname(f)));
      const n = fs.readdirSync(path.dirname(f)).find(n => n.includes(want)) || path.basename(f); try { execFileSync('pkill', ['-f', 'rusty-striker.bin']); } catch {} await wait(2000);
      spawn(path.join(path.dirname(f), n), [`--remote-debugging-port=${port}`, '--remote-allow-origins=*'], { env, stdio: 'ignore', detached: true });
      check(await (await page(60))('desktop.version()') === want, 'the updated game opens');
    }
  } finally { try { process.kill(-me.pid, 'SIGKILL'); } catch {} try { execFileSync('pkill', ['-KILL', '-f', 'rusty-striker.bin']); } catch {} }
}
const press = `document.getElementById('set1').click();{const b=document.getElementById('upd');if(/^Check/.test(b.textContent))b.click()}`, status = `document.getElementById('ups').textContent+'|'+document.getElementById('upd').textContent`;
async function until(run, re, secs) { let t = ''; for (let i = 0; i < secs; i++) { t = await run(status); if (re.test(t)) return t; await wait(1000); } throw Error('update screen says: ' + t); }
async function update() { // installs an old game, updates it from the real GitHub release and checks the result
  const want = process.argv[5], dir = path.join(process.env.LOCALAPPDATA, 'Programs');
  let run = await launch({ PORTABLE_EXECUTABLE_FILE: exe });
  await run(press); check(/Open the download page/.test(await until(run, /download page|Could not/, 60)), 'the no-install game points to the download page');
  kill(); await wait(1500);
  execFileSync(path.resolve(process.argv[3]), ['/S']);
  const find = () => { for (const d of fs.readdirSync(dir)) { for (const n of ['Rusty Striker', 'Human vs bot', 'Football vs bot']) { const f = path.join(dir, d, n + '.exe'); if (fs.existsSync(f)) return f; } } };
  for (let i = 0; i < 60 && !find(); i++) await wait(1000);
  await wait(3000); exe = find(); check(exe, 'the installer installs the game');
  const ver = () => { try { exe = find() || exe; return execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().trim(); } catch { return ''; } };
  console.log('     installed version ' + ver());
  run = await launch(); await run("document.getElementById('firstgo').click();footballTest.save={...footballTest.save,coins:432}");
  let seen = ''; for (let i = 0; i < 8; i++) { // right after a release GitHub may still name the one before
    await run(press); seen = await until(run, /Download version|Could not|newest/, 60); if (seen.includes(want)) break;
    console.log('     the update screen says: ' + seen); kill(); await wait(20000); run = await launch();
  }
  check(seen.includes(want), 'the installed game finds ' + want);
  await run("document.getElementById('upd').click()"); await until(run, /Restart and update|stopped/, 180); check(/Restart/.test(await run(status)), 'the update downloads');
  await run("document.getElementById('upd').click()").catch(() => {});
  for (let i = 0; i < 90 && !ver().startsWith(want); i++) await wait(1000);
  check(ver().startsWith(want), 'the game is now version ' + ver()); check(/Rusty Striker\.exe$/.test(exe), 'and it has its new name');
  await wait(3000); { const links = [path.join(process.env.USERPROFILE, 'Desktop'), path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs')].flatMap(d => fs.existsSync(d) ? fs.readdirSync(d) : []).filter(n => /vs bot|Rusty/.test(n)); console.log('     shortcuts: ' + links.join(', ')); check(links.includes('Rusty Striker.lnk') && !links.includes('Human vs bot.lnk'), 'the shortcuts have the new name'); }
  await wait(8000); try { execFileSync('taskkill', ['/IM', 'Rusty Striker.exe', '/T', '/F']); console.log('ok   the game opened again by itself'); } catch { console.log('note the game was not running after the update'); }
  await wait(1500); run = await launch(); check(await run('footballTest.save.coins===432&&desktop.version()') === want, 'coins are still there after the update');
}
async function accounts() { // needs the Firebase emulators: firebase emulators:start --only auth,firestore --project demo-fvb
  const env = { FVB_EMU: '1' }, say = "document.getElementById('hubs').textContent", there = id => `!!document.getElementById('${id}')`;
  const wait1 = async (run, js, what) => { for (let i = 0; i < 60; i++) { if (await run(js)) return; await wait(250); } throw Error(what + ' / ' + await run(say)); };
  const form = (n, p, b) => `document.getElementById('${b === 'signup' ? 'tabnew' : 'tablog'}')?.click();${b === 'signup' ? "document.getElementById('actick').checked=true;" : ''}document.getElementById('acname').value='${n}';document.getElementById('acpw').value='${p}';document.getElementById('${b}').click()`;
  const bye = "document.getElementById('logout').click();document.getElementById('logout').click();"; // without an email it asks twice
  let run = await launch(env);
  await run("document.getElementById('firstgo').click();footballTest.save={...footballTest.save,coins:900}");
  check(await run(`document.getElementById('hub').hidden&&!document.getElementById('tut').hidden`), 'a new player starts with the tutorial, not with an account');
  await run("document.getElementById('tutx').click();footballTest.askAcc()"); check(await run(`!document.getElementById('hub').hidden&&${there('signup')}`), 'the account page');
  await run("document.getElementById('acname').value='keeper_1';document.getElementById('acpw').value='Saves12!x';document.getElementById('signup').click()"); await wait1(run, `/save the password and tick/.test(${say})`, 'the tick'); check(true, 'without an email the password has to be saved');
  await run(form('keeper_1', 'Saves12!x', 'signup')); await wait1(run, there('logout'), 'sign up'); check(true, 'an account can be made');
  await run("footballTest.buy('cairo')"); await wait1(run, 'footballTest.synced', 'sync'); check(true, 'buying is saved on the server');
  await run("document.getElementById('logout').click()"); check(await run(`/Do you know the password/.test(${say})&&!!footballTest.acct`), 'log out asks whether the password is saved'); await run("document.getElementById('logout').click()"); await wait1(run, there('login'), 'log out'); check(await run('footballTest.save.coins') === 900, 'log out goes back to the save of this computer');
  await run(form('keeper_1', 'Other123!', 'signup')); await wait1(run, `/taken/.test(${say})`, 'taken'); check(true, 'a taken name is refused');
  await run(form('keeper_1', 'wrongpass', 'login')); await wait1(run, `/Wrong/.test(${say})`, 'wrong'); check(true, 'a wrong password is refused');
  kill(); await wait(1500); fs.rmSync(data, { recursive: true, force: true }); fs.mkdirSync(data); // another computer
  run = await launch(env); await run("document.getElementById('firstlog').click()"); await run(form('keeper_1', 'Saves12!x', 'login')); await wait1(run, there('logout'), 'log in');
  check(await run('footballTest.save.coins===750&&!!footballTest.save.own.cairo'), 'the progress is there on another computer');
  await run("footballTest.sell('cairo')"); await wait1(run, 'footballTest.synced', 'sync'); kill(); await wait(1500);
  run = await launch(env); check(await run("footballTest.acct.name==='keeper_1'&&footballTest.save.coins===825"), 'still logged in after a sudden kill');
  // somebody else must not get in
  const srv = require('./server.js')({ apiKey: 'test', projectId: 'demo-fvb' }, { auth: '127.0.0.1:9099', db: '127.0.0.1:8080' });
  const me = await srv('login', 'keeper_1', 'Saves12!x'), thief = await srv('signup', 'thief_01', 'stealing', '{}');
  check(!(await srv('read', { ...thief.acct, uid: me.acct.uid })).ok && !(await srv('write', { ...thief.acct, uid: me.acct.uid }, '{}')).ok, 'other players cannot read or change your save');
  // signing up twice, or with a save that cannot be written
  check((await srv('signup', 'keeper_1', 'Saves12!x', '{}')).error === 'mine' && (await srv('signup', 'keeper_1', 'saves124', '{}')).error === 'taken', 'signing up again with the right password says that the account is yours');
  const big = await srv('signup', 'half_01', 'halfmade1', 'x'.repeat(200000)), once = await srv('signup', 'half_01', 'halfmade1', '{"coins":5}');
  check(!big.ok && once.ok && (await srv('login', 'half_01', 'halfmade1')).save === '{"coins":5}', 'a sign up that failed does not keep the name (' + big.error + ')');
  await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'half_02@players.example.com', password: 'halfmade2', returnSecureToken: true }) });
  check((await srv('signup', 'half_02', 'halfmade9', '{}')).error === 'taken' && (await srv('signup', 'half_02', 'halfmade2', '{"coins":6}')).ok && (await srv('login', 'half_02', 'halfmade2')).save === '{"coins":6}', 'an account that an older game left half made can be finished');
  // the password can only be changed with a code from the mail
  const set = o => Object.entries(o).map(([k, v]) => `document.getElementById('${k}').value='${v}'`).join(';') + ';', press1 = id => `document.getElementById('${id}').click();`, says = (re, what) => wait1(run, `${re}.test(${say})`, what);
  await run("document.querySelector('#nav [data-t=account],#ac1').click()"); await wait1(run, there('mailfold'), 'the account page');
  check(await run(`!${there('pwcode')}&&!${there('pwnew')}`) && (await srv('password', me.acct, 'Saves12!x', 'evil12345')).error === 'offline', 'without an email there is no way to change the password');
  // a new player name: the same password and progress, and the old name is free again
  const rename = async (n, p) => { await run("document.getElementById('newname')||document.getElementById('namefold')?.click()"); await run(set({ newname: n, namepw: p }) + press1('namego')); };
  await run("footballTest.save={...footballTest.save,coins:1111}"); await rename('a_1', 'Saves12!x'); await says('/three letters/', 'too few letters');
  await rename('goalie_7', 'nonsense'); await says('/Wrong password/', 'rename with a wrong password'); check(await run("footballTest.acct.name==='keeper_1'"), 'a new name needs three letters and the password');
  await rename('thief_01', 'Saves12!x'); await says('/taken/', 'rename to a taken name');
  await rename('goalie_7', 'Saves12!x'); await says('/Your name is goalie_7 now/', 'rename'); await wait1(run, 'footballTest.synced', 'sync');
  { const n = await srv('login', 'goalie_7', 'Saves12!x'); check(n.ok && JSON.parse(n.save).coins === 1111 && (await srv('login', 'keeper_1', 'Saves12!x')).error === 'wrong', 'the new name logs in with everything, the old one is gone'); }
  await rename('keeper_1', 'Saves12!x'); await says('/Your name is keeper_1 now/', 'rename back'); await wait1(run, 'footballTest.synced', 'sync'); check(true, 'a name that was given up can be taken again');
  // an email can be linked: a mail, a link in it, and the account is safer
  const mails = async () => (await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-fvb/oobCodes')).json()).oobCodes, open1 = async m => fetch(m.oobLink);
  await run(press1('mailfold')); await run(set({ mailto: 'not a mail', mailpw: 'Saves12!x' }) + press1('mailgo')); await says('/not look like an email/', 'bad address');
  await run(set({ mailto: 'keeper@test.example', mailpw: 'Saves12!x' }) + press1('mailgo')); await wait1(run, there('mailok'), 'the mail'); check(true, 'the game asks for the link in the mail');
  await run(set({ mailpw: 'Saves12!x' }) + press1('mailok')); await says('/Not linked yet/', 'too early'); check(true, 'nothing is linked before the link was opened');
  await open1((await mails()).filter(m => m.requestType === 'VERIFY_AND_CHANGE_EMAIL').at(-1));
  await run("footballTest.save={...footballTest.save,coins:4321,n:footballTest.save.n+1}");
  await run(set({ mailpw: 'Saves12!x' }) + press1('mailok')); await says('/Your email is linked/', 'linked'); await wait1(run, 'footballTest.synced', 'sync');
  check(await run("footballTest.acct.mail==='keeper@test.example'&&footballTest.acct.name==='keeper_1'&&footballTest.save.coins===4321"), 'the email is linked and the newest progress stays');
  const back = await srv('login', 'keeper@test.example', 'Saves12!x'); check(back.ok && back.acct.name === 'keeper_1' && JSON.parse(back.save).coins === 4321, 'the email logs in and brings name and progress');
  await rename('goalie_9', 'Saves12!x'); await says('/Your name is goalie_9 now/', 'rename with an email'); { const n = await srv('login', 'keeper@test.example', 'Saves12!x'); check(n.ok && n.acct.name === 'goalie_9' && JSON.parse(n.save).coins === 4321, 'with an email the name changes too, and the email still logs in'); }
  // a new password: the code from the mail comes first
  await run(press1('pwcode')); await says('/Mail sent/', 'the code'); await run(set({ pwnew: 'gloves456' }) + press1('pwgo')); await says('/not the new password yet/', 'too early'); check((await srv('login', 'keeper@test.example', 'Saves12!x')).ok, 'nothing changes before the code was used');
  const code = (await mails()).filter(m => m.requestType === 'PASSWORD_RESET').at(-1); await fetch(code.oobLink + '&newPassword=gloves456');
  await run(set({ pwnew: 'gloves456' }) + press1('pwgo')); await says('/new password works/', 'the new password'); await wait1(run, 'footballTest.synced', 'sync');
  check((await srv('login', 'keeper@test.example', 'Saves12!x')).error === 'wrong' && await run('footballTest.save.coins===4321'), 'the code changes the password and the progress stays');
  await fetch(code.oobLink + '&newPassword=again12345'); check((await srv('login', 'keeper@test.example', 'again12345')).error === 'wrong', 'the code works one time only');
  // a forgotten password
  check((await srv('forgot', 'nobody@test.example')).ok && (await srv('forgot', 'keeper@test.example')).ok, 'forgot password never tells who has an account');
  const reset = (await mails()).filter(m => m.requestType === 'PASSWORD_RESET').at(-1); await fetch(reset.oobLink + '&newPassword=brandnew789');
  check((await srv('login', 'keeper@test.example', 'brandnew789')).ok, 'the mail resets a forgotten password');
  // the password was reset somewhere else, so the real server refuses the old login of this computer (the emulator does not, so the login is damaged by hand)
  kill(); await wait(1500); for (const f of fs.readdirSync(data).filter(f => /^save.*json/.test(f))) { const w = path.join(data, f), s = fs.readFileSync(w, 'utf8').replace(/("refresh\\?":\s*\\?")[^"\\]+/g, '$1dead'); fs.writeFileSync(w, s); }
  run = await launch(env);
  await run("footballTest.save={...footballTest.save,coins:5000,n:footballTest.save.n+1};footballTest.push?.()"); await run("document.querySelector('#nav [data-t=account],#ac1').click()");
  await wait1(run, "footballTest.acct.again===1", 'locked'); check(true, 'this device notices the new password and asks to log in again');
  await run(form('keeper@test.example', 'brandnew789', 'login')); await says('/Welcome back/', 'log in again'); await wait1(run, 'footballTest.synced', 'sync'); check(await run('!footballTest.acct.again&&footballTest.save.coins===5000'), 'after that everything is there and saved');
  // an old account whose name has fewer than three letters has to pick a new one before it goes on
  await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'x_9@players.example.com', password: 'oldname1', returnSecureToken: true }) });
  await run(press1('logout')); await wait1(run, there('login'), 'log out'); check(true, 'with an email log out asks nothing'); await run(form('x_9', 'oldname1', 'login')); await wait1(run, `${there('newname')}&&${there('logout')}`, 'log in with a short name');
  await run(press1('hubx')); check(await run(`${there('newname')}&&!!footballTest.S.demo&&document.getElementById('hub').hidden===false`), 'a name with too few letters keeps you on the account page');
  await rename('xavi_9', 'oldname1'); await says('/Your name is xavi_9 now/', 'forced rename'); await run(press1('hubx')); check(await run("document.getElementById('hub').hidden"), 'after the new name the game goes on');
  // Google: the browser of the player is played by this test. The emulator believes every id token without a signature
  { const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), who = n => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: 'https://accounts.google.com', aud: 'x', sub: 'g' + n, email: n + '@test.example', email_verified: true, name: 'Real Name', exp: 4e9, iat: 1 })}.`;
    let url = '', seen = 0; child.stdout.on('data', d => { const m = /google (http:\S+)/.exec(d); if (m) { url = m[1]; seen++; } });
    const google = async n => { const k = seen; for (let i = 0; i < 40 && !url; i++) await wait(100); const u = new URL(url); url = ''; const page = await (await fetch(u)).text(), no = [(await fetch(u.origin + '/')).status, (await fetch(u.origin + '/done?k=x', { method: 'POST', body: who(n) })).status, (await fetch(u.origin + '/done?k=' + u.searchParams.get('k'), { method: 'POST', body: '<b>' })).status];
      if (!/signInWithPopup/.test(page) || no.join() !== '404,404,400') throw Error('google page ' + no); await fetch(u.origin + '/done?k=' + u.searchParams.get('k'), { method: 'POST', body: who(n) }); };
    await run(press1('ac1') + bye); await wait1(run, there('login'), 'log out'); await run(press1('glog')); await google('nobody'); await says('/No player belongs/', 'an unknown Google account'); check(true, 'a Google account without a player gets a clear answer');
    await run(press1('glog')); await wait1(run, there('gstop'), 'cancel'); await run(press1('gstop')); await says('/was not finished/', 'cancel'); url = ''; check(true, 'the way to Google can be cancelled');
    await run(form('googler', 'Forgets11!', 'signup')); await wait1(run, there('goofold'), 'sign up'); await run(press1('goofold') + set({ goopw: 'nonsense1' }) + press1('googo')); await says('/Wrong password/', 'link needs the password');
    await run(set({ goopw: 'Forgets11!' }) + press1('googo')); await google('gina'); await says('/Google is linked/', 'link'); check(await run("footballTest.acct.g===1&&footballTest.acct.name==='googler'"), 'an account can be linked with Google');
    await run(press1('logout')); await wait1(run, there('login'), 'log out'); await run(press1('glog')); await google('gina'); await says('/Welcome back/', 'log in with Google'); check(await run("footballTest.acct.name==='googler'") && !/Real Name/.test(await run('JSON.stringify(footballTest.acct)')), 'log in with Google brings the player back, without the real name');
    await run(set({ pwnew: 'brandnew1' }) + press1('pwgo')); await google('other'); await says('/different Google account/', 'other account'); await run(set({ pwnew: 'brandnew1' }) + press1('pwgo')); await google('gina'); await says('/new password works/', 'new password');
    check((await srv('login', 'googler', 'brandnew1')).acct.g === 1 && (await srv('login', 'googler', 'Forgets11!')).error === 'wrong', 'a forgotten password can be changed with Google');
    check((await srv('glink', (await srv('login', 'thief_01', 'stealing')).acct, who('gina'), 'stealing')).error === 'gused', 'one Google account belongs to one player');
    const mm = (await srv('login', 'googler', 'brandnew1')).acct; check((await srv('remove', mm, 'brandnew1')).ok && (await srv('google', who('gina'))).error === 'gnone', 'a deleted account is gone for Google too'); await run(press1('hubx')); kill(); await wait(1000); run = await launch(env); }
  // name, password and email in one go
  await run(press1('ac1') + bye); await wait1(run, there('login'), 'log out'); await run("document.getElementById('tabnew').click();" + set({ acname: 'winger_1', acpw: 'Crosses11!', acmail: 'winger@test.example' }) + press1('signup'));
  await says('/open the link in the mail/', 'account with an email'); check(await run(`${there('mailok')}&&${there('savedlog')}`), 'an account can be made with an email at once');
  await run(press1('hubx')); check(await run("!document.getElementById('hub').hidden"), 'leaving reminds you once to save the password'); await run(press1('hubx')); check(await run("document.getElementById('hub').hidden"), 'and only once');
}
async function together() { // two games on one network play one match
  const data2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fvb2-')), on = async (run, js, what, secs = 20) => { for (let i = 0; i < secs * 5; i++) { if (await run(js)) return; await wait(200); } throw Error('FAILED: ' + what + ' / ' + await run("document.getElementById('lanb').textContent")); };
  const a = await launch(), b = await launch({ FVB_DATA: data2 }, port + 1), $ = id => `document.getElementById('${id}')`;
  await b(`${$('langb')}.click()`).catch(() => {}); await wait(2500); check(await b("document.documentElement.lang==='ar'&&!!footballTest.save"), 'the language button turns the game to Arabic');
  await a(`${$('firstgo')}?.click();${$('lan')}.click();${$('lanname')}.value='Left';${$('lanhost')}.click()`); await on(a, `!!${$('lancode')}`, 'the room');
  const code = await a(`${$('lancode')}.textContent`); check(/^[A-Z0-9]{3} [A-Z0-9]{3}$/.test(code), 'a room has a code of six letters');
  check(!/\d+\.\d+\.\d+/.test(await a("document.getElementById('lanb').textContent+JSON.stringify(footballTest.lan)")), 'the page never sees an address');
  await b(`${$('firstgo')}?.click();${$('lan')}.click();${$('lanname')}.value='Right';${$('lanin')}.value='${code.toLowerCase()}';${$('lanjoin')}.click()`);
  for (const r of [a, b]) await on(r, "!!footballTest.S.lan&&footballTest.S.mode==='play'", 'the match starts');
  check(await a('footballTest.S.lan.names.join()') === 'Left,Right' && await b('footballTest.S.lan.names.join()+footballTest.S.lan.me') === 'Left,Right1', 'both games show the same two players');
  const key = (c, d) => `dispatchEvent(new KeyboardEvent('${d ? 'keydown' : 'keyup'}',{code:'${c}',bubbles:true}))`, x = 'footballTest.S.men[1].x', x0 = await a(x);
  await b(key('KeyA', 1)); await wait(700); await b(key('KeyA')); const x1 = await a(x); check(x1 < x0 - 60, 'the second player moves on both screens');
  await a("footballTest.S.clock=.3;footballTest.S.score[1]=3;footballTest.S.score[0]=0"); for (const r of [a, b]) await on(r, `!${$('over')}.hidden`, 'the end of the match', 60);
  check(/^3 . 0$|^0 . 3$/.test(await b(`${$('fin')}.textContent`)) && /You win|فز/.test(await b(`${$('res')}.textContent`)) && /Right wins/.test(await a(`${$('res')}.textContent`)), 'both games show the same result');
  await wait(900); await a(`${$('again')}.click()`); await b(`${$('again')}.click()`); for (const r of [a, b]) await on(r, "['ready','play'].includes(footballTest.S.mode)&&footballTest.S.score.join()==='0,0'", 'play again'); check(true, 'they can play again');
  stop(friend); friend = null; await on(a, "/left the room|is lost/.test(document.getElementById('lanb').textContent)&&!!footballTest.S.demo", 'the friend is gone', 25); check(true, 'the game notices when the friend is gone');
  fs.rmSync(data2, { recursive: true, force: true });
}
(process.argv[2] === '--appimage' ? appimage : process.argv[2] === '--accounts' ? accounts : process.argv[3] === '--lan' || process.argv[2] === '--lan' ? together : UPDATE ? update : async () => {
  let run = await launch();
  const names = fs.readFileSync(path.join(__dirname, 'app/index.html'), 'utf8').match(/^function \w+/gm) || []; // a second function with the same name silently replaces the first one
  check(new Set(names).size === names.length, 'every function has its own name');
  check(await run("!document.getElementById('first').hidden"), 'first launch asks for the player');
  check(await run("document.fonts.ready.then(()=>document.fonts.check('20px \"Lilita One\"')&&[...document.fonts].some(f=>f.status==='loaded'))"), 'bundled fonts load');
  await run("document.getElementById('firstgo').click();footballTest.save={...footballTest.save,coins:1000};footballTest.buy('cairo');footballTest.buy('panda');footballTest.sell('cairo')");
  kill(); await wait(1500);
  const disk = JSON.parse(fs.readFileSync(path.join(data, 'save.json'), 'utf8'));
  check(disk.coins === 625 && disk.own.panda && !disk.own.cairo, 'buy and sell are on the disk after a sudden kill');
  run = await launch();
  check(await run("footballTest.save.coins===625&&!!footballTest.save.own.panda&&document.getElementById('first').hidden"), 'the save comes back');
  { kill(); await wait(1000); const f = path.join(data, 'save.json'), o = JSON.parse(fs.readFileSync(f)); // a career with papers of companies in it was once lost at the next start
    o.car = { nat: 'n-ma', v: 2, s: 2, at: 4, club: 3, ovr: 70, org: 1, bank: 5000, con: { yrs: 2, role: 2, wage: 9000 }, ad: { f: 1, fee: 900, c: ['vouch', 0, 1] }, spo: { br: 1, wk: 1000, n: 9, t: 'late' }, spof: { br: 2, wk: 1000, n: 9, c: ['stop', 0, 1] } }; fs.writeFileSync(f, JSON.stringify(o));
    run = await launch(); check(await run("(c=>!!c&&c.club===3&&c.spo.t==='late'&&c.ad.c[0]==='vouch'&&c.spof.c[0]==='stop')(footballTest.save.car)"), 'a career with a sponsor and an advert comes back too');
    const at = "[0,1,2].map(i=>footballTest.carAt(i)?.club??-9).join()"; await run("document.getElementById('m-career').click();document.getElementById('slot2').click();footballTest.save.car=footballTest.newCareer('n-de');footballTest.save.car.fn='Two';footballTest.pickCar(0);footballTest.keepLocal()");
    kill(); await wait(1000); run = await launch(); check(await run(at) === '3,-9,-1' && await run("footballTest.carAt(2).fn==='Two'&&footballTest.save.car.club===3"), 'three careers: the old one keeps its place, the new one comes back with its name'); }
  check(await run("(()=>{const T=footballTest;let bad=0,goals=0;for(let i=0;i<60;i++){const s=T.newMatch(2,true);s.mode='play';s.t=0;s.plane=null;s.lure=null;s.guest=null;const l=i%2;s.men[0].x=600;s.men[1].x=640;s.ball.x=l?1000:200;s.ball.y=40+i*4;s.ball.vx=(l?1:-1)*(500+i*20);s.ball.vy=-300+i*8;for(let k=0;k<240&&s.mode==='play';k++){T.step(s,1/120);const b=s.ball,x=l?1200-b.x:b.x;if(b.y<T.barOf(s,l)-1&&x<80+b.r-1)bad++;if(!Number.isFinite(b.x+b.y))bad++}if(s.mode==='goal')goals++}return bad===0})()"), 'no ball gets above or behind a goal');
  check(await run("(()=>{const T=footballTest,r=Math.random,C={law:4,shows:[]},O=(...a)=>({c:0,arts:a.map(([k,m])=>[k,m,0,0])}),one=O(['cut',3],['health',0],[2,3]),two=O(['cut',3],['wash',3],['health',3],[2,3],['delay',0]);let ok=!T.lawTalk(C,one)&&!C.shows.length;try{Math.random=()=>0;const s=T.lawTalk(C,two);ok&&=s.list.join()==='cut,1,health,1'&&two.arts.map(a=>a[1]).join()==='1,3,1,3,0'&&!T.lawTalk(C,two)&&C.shows.length===1;const no=O(['cut',3],['health',3]);Math.random=()=>.999;ok&&=T.lawTalk(C,no).list.every(a=>!a[1])&&no.arts.every(a=>a[1]===3)}finally{Math.random=r}return ok})()"), 'the lawyer goes for the critical traps he has found, once, and only if there are two or more');
  check(await run("(()=>{const T=footballTest;return[60,120].every(f=>[0,1].every(lob=>{const s=T.newMatch(2);Object.assign(s,{mode:'play',t:0,plane:null,lure:null,guest:null,env:{}});const m=s.men[0],b=s.ball,rel=[];s.men[1].x=1100;m.x=500;b.x=452;b.y=m.y-19;b.vx=b.vy=0;let hit=0;for(let k=0;k<f*.7;k++){const on=k>f*.12&&k<f*.25;s.men[1].stun=1;m.in={l:k<f*.25?1:0,r:0,j:0,sup:0,slide:0,shoot:on&&!lob?1:0,lob:on&&lob?1:0};T.step(s,1/f);if(b.vx>400)hit=1;else if(hit)return false;if(m.over>0&&!hit&&b.x>m.x-20)return false;if(hit&&Math.abs(b.x-m.x)<20&&m.y-b.y<130)return false}return!!hit&&b.x>m.x+100}))})()"), 'an overhead kick: the ball is in front of him, goes up with the foot and flies over him');
  check(await run("(()=>{const h=footballTest.helpFor,w={lv:2,f:2,a:0},l={lv:2,f:0,a:2},r=n=>Array(n).fill(w);return [h(r(2),2),h(r(3),2),h(r(5),2),h(r(30),2),h([...r(5),l],2),h([l,l],2),h(r(5),3)].join()==='0,-0.25,-0.75,-1.5,0,1,0'})()"), 'the bot gets better with a row of wins and calms down after a loss');
  check(await run("(()=>{const T=footballTest,C=T.newCareer('n-de');C.bank=9e6;C.ms=4;C.lx=[0,3,3,99,'x'];C.ad={...T.newPaper('a',{f:1,fee:900,fz:2,ph:1,sg:1,md:1,sh:[1,9]})};C.posts=[{p:5,f:1,z:2,x:5,l:3,c:1,k:C.k,w:-1,g:1,by:0,s:1},{p:5,f:999,z:2,x:5}];const c=T.cleanCar(JSON.parse(JSON.stringify(C)));return c.ms===4&&c.lx.join()==='0,3'&&c.ad.fz===2&&c.ad.sh.join()==='1'&&c.posts.length===1&&T.cleanCar({...JSON.parse(JSON.stringify(C)),ms:9}).ms===4})()"), 'massage, watches, photo adverts and their posts come back from the disk');
  check(await run("footballTest.ALBUM.every(q=>q[1].every(a=>footballTest.SEEN.has(a[0])))"), 'the album can hold every picture it shows');
  check(await run("(()=>{const d=()=>document.getElementById('dotm').hidden,s=footballTest.save,c=s.coins;footballTest.save={...s,coins:0};const none=d();footballTest.save={...s,coins:1e6};const some=!d();footballTest.save={...s,coins:c};return none&&some})()"), 'the red dot of the shop shows only while there is something to buy');
  check(await run("(()=>{document.getElementById('go').click();return new Promise(r=>setTimeout(()=>r(!footballTest.S.demo&&document.getElementById('menu').hidden),500))})()"), 'a match starts');
  kill(); await wait(1000);
  { const f = path.join(data, 'save.json'), o = JSON.parse(fs.readFileSync(f)); o._acct = { name: 'locked_1', uid: 'u1', refresh: 'secret-token', mail: 'somebody@example.com', again: 1 }; fs.writeFileSync(f, JSON.stringify(o)); // a login saved by an older version
    run = await launch(); await wait(500); kill(); await wait(1000); run = await launch(); check(await run('footballTest.acct.refresh') === 'secret-token', 'a sudden kill at the first start does not lose the login');
    if (process.platform === 'win32') for (let i = 0; i < 90 && !/"box"/.test(fs.readFileSync(f + '.bak', 'utf8')); i++) await wait(500); else await wait(1500); // Windows writes its key some seconds later
    const t = fs.readFileSync(f, 'utf8') + fs.readFileSync(f + '.bak', 'utf8'), l = await run('JSON.stringify(localStorage)'), a = await run('footballTest.acct.name+footballTest.acct.refresh+footballTest.acct.mail');
    check(!/somebody/.test(t + l) && a.startsWith('locked_1secret-token'), 'the email of an old save gets hidden'); check(!/secret-token/.test(l), 'the login is not in the page storage');
    if (process.platform === 'win32' || process.env.FVB_LOCK) check(!/secret-token|example/.test(t) && /"box"/.test(t), 'the login in the save file is locked'); else console.log('note no key store here, the login lies open in the save file');
    kill(); await wait(1000); run = await launch(); check(await run('footballTest.acct.refresh') === 'secret-token', 'and opens again'); const b = JSON.parse(fs.readFileSync(f)); delete b._acct; kill(); await wait(1000); fs.writeFileSync(f, JSON.stringify(b)); run = await launch(); await run('footballTest.keepLocal()'); kill(); await wait(1000); }
  fs.writeFileSync(path.join(data, 'save.json'), '{broken');
  run = await launch(); check(await run('footballTest.save.coins>0'), 'a damaged save falls back to the backup');
  check(await run(`!!desktop.version()&&document.getElementById('ver').textContent.includes(desktop.version())&&!document.getElementById('upd').hidden`), 'settings show the version and the update button');
  // a build machine has no service for notifications, so the plan is handed over here without asking the system
  await run("desktop.notify(JSON.stringify([{t:Date.now()+36e5,title:'a',text:'b'}]))"); await wait(1500);
  check(JSON.parse(fs.readFileSync(path.join(data, 'notify.json'), 'utf8'))[0]?.title === 'a', 'reminders: the computer keeps the plan of the next days');
  check(await run(`new Set(footballTest.ITEMS.map(i=>i.id)).size===footballTest.ITEMS.length`), 'every shop item has its own id');
  check(await run(`!window.fvbVoice&&localStorage.getItem('fvb-cast')===null`), 'the commentator starts switched off');
  await run(`document.getElementById('casb').click()`);
  check(await run(`(async()=>{for(let i=0;i<60&&!window.fvbVoice;i++)await new Promise(r=>setTimeout(r,250));const v=window.fvbVoice||{},k=Object.keys(v),a=new OfflineAudioContext(1,8,24000),s=atob(v.goal0[1]),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return k.length>300&&(await a.decodeAudioData(u.buffer)).duration>.5})()`), 'the recorded commentator is in the game');
  check(await run(`(()=>{const T=footballTest,c=T.save.coins;return[...T.POWERS,...T.OWN.flat()].every(k=>!T.buy(k))&&T.save.coins===c&&T.clean({coins:5,own:{thunder:{t:1,paid:300}}}).coins===305})()`), 'powers are not for sale and old ones are paid back');
  if (process.argv[3] === '--online') { await run(press); check(/newest version/.test(await until(run, /newest|Could not|Download/, 60)), 'the update check says this is the newest version'); }
  kill();
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => { kill(); setTimeout(() => process.exit(), 300); });
