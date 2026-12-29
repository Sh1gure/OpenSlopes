// Load a synthetic interrupted day on a fresh isolated test installation.
// The app must be installed, stopped and never launched. No device clock
// changes, deletion of existing files or access to personal tracks.
import {fullDay} from './piste.mjs';
import {analyze} from '../web/app/analysis.js';
import {execFileSync,spawn} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,readFile,rm,unlink,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const [id,path]=process.argv.slice(2);
const {meta,points}=await fullDay();
const {summary}=analyze(points,{},meta);
assert.equal(summary.runs,48);
assert.equal(summary.lifts,48);
assert.ok(points.length>27000);
console.log(points.length,'1s fixes, 40 minute pause, 48 runs, 48 lifts.');
const json=points.map(p=>JSON.stringify(p)).join('\n')+'\n';
if(/^emulator-\d+$/.test(id))await android();
else await apple();

async function apple(){
  assert.match(id,/^[a-f0-9-]{36}$/i);
  assert.match(path,/\.xctestrun$/);
  const root=execFileSync('xcrun',['simctl','get_app_container',id,'org.openslopes.app','data'],{encoding:'utf8'}).trim();
  assert.ok(root.includes(id)&&root.includes('/data/Containers/Data/Application/'));
  const dir=join(root,'Library','Application Support');
  await mkdir(dir,{recursive:true});
  // File creation is exclusive. A final damaged line must not cost us a
  // complete fix, or turn the saved day into an ongoing recording.
  await writeFile(join(dir,'recording.jsonl'),json+'{"lat":50.',{flag:'wx'});
  await writeFile(join(dir,'recording.json'),JSON.stringify(meta),{flag:'wx'});
  const file=join(dirname(resolve(path)),'full-day-'+process.pid+'.xctestrun');
  try{
    await copyFile(path,file);
    execFileSync('plutil',['-insert','OpenSlopesUITests.EnvironmentVariables.OS_TEST_JOURNAL','-string','1',file]);
    const args=['-xctestrun',file,'-resultBundlePath',join(dirname(file),'full-day-'+process.pid+'.xcresult'),
      '-destination','platform=iOS Simulator,id='+id,'-parallel-testing-enabled','NO',
      '-only-testing:OpenSlopesUITests/OpenSlopesUITests/testFullDayRecovery','test-without-building'];
    const child=spawn('xcodebuild',args,{stdio:'inherit'});
    process.exitCode=await new Promise(ok=>child.on('close',code=>ok(code??1)));
  }finally{await unlink(file);}
}

async function android(){
  const {connect,app}=await import('./android-device.mjs');
  const adb=(args,options={})=>execFileSync(process.env.ADB||'adb',['-s',id,...args],options);
  const pkg=String(adb(['shell','getprop','ro.kernel.qemu'])).trim();
  assert.equal(pkg,'1','Use only an isolated emulator');
  const temp=await mkdtemp(join(tmpdir(),'os-full-day-'));
  try{
    // Match the shipped v1 schema. This exercises the real, in-place
    // Android upgrade to v2 as well as all of the 512-fix bridge pages.
    const file=join(temp,'test.sqlite');
    execFileSync('python3',['-c',`
import sqlite3,sys
with sqlite3.connect(sys.argv[1]) as db:
    db.execute('PRAGMA user_version=1')
    db.execute('CREATE TABLE recording (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')
    db.execute('CREATE TABLE points (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')
    db.execute('INSERT INTO recording VALUES (1,?)',(sys.stdin.readline().strip(),))
    db.executemany('INSERT INTO points (value) VALUES (?)',((x.strip(),) for x in sys.stdin))
`,file],{input:JSON.stringify(meta)+'\n'+json});
    // Only the app's own debuggable build can receive this file. Refuse to
    // seed any profile that already has a database, even an empty one.
    adb(['shell','-T',"run-as "+app+" sh -c 'set -Ce; mkdir -p databases; test ! -e databases/pending.sqlite; cat > databases/pending.sqlite'"],{input:await readFile(file)});
  }finally{await rm(temp,{recursive:true,force:true});}
  const launch=async()=>{
    adb(['shell','am','start','-W','-n',app+'/.MainActivity']);
    await wait(3300);
    const c=await connect(id);
    c.page.setDefaultTimeout(45000);
    return c;
  };
  const stopwatch=Date.now();
  let c=await launch();
  try{
    await c.seen('Paused','.status');await c.seen('interrupted','#signal');
    console.log('Recovered paused in',Date.now()-stopwatch,'ms including cold launch');
    console.log(await c.page.innerText('#liveStats'));
    await c.shot('full-paused');
    await c.click('finish');
    const title=await c.page.locator('#editDay [name=title]').inputValue();
    assert.match(title,/Klínovec/);
    await c.page.locator('#editDay [type=submit]').click();
    await c.seen('Pařezovka','#timeline');
    await c.seen('Přemostěná','#timeline');
    await c.seen('Dámská','#timeline');
    console.log('Saved', (await c.page.innerText('.detail-body')).slice(0,200));
    await c.page.locator('#toast.show').waitFor({state:'hidden'});
    await c.page.locator('#gapList').scrollIntoViewIfNeeded();
    await c.shot('full-saved');
    await c.click('recordingGaps');await c.seen('00:40:01');
    await c.seen('12:03:39');await c.seen('12:43:40');
    await c.shot('full-gap');
    await c.page.locator('[data-act=gapPoint]').last().click();
    assert.equal(await c.page.innerText('#stamp'),'12:43:40');
    assert.deepEqual(c.errors,[]);
    await c.close();
    adb(['shell','am','force-stop',app]);await wait(1500);
    c=await launch();
    await c.click('logbook');
    await c.click('day',meta.id);
    await c.click('runTable');await c.seen('Run 48');
    const rows=c.page.locator('#runTable tbody tr');
    assert.equal(await rows.count(),48);
    assert.match(await rows.last().innerText(),/Pařezovka/);
    await rows.last().locator('button').first().click();
    await c.seen('Replay run','#play');
    await c.shot('full-final');
    assert.ok(await c.page.locator('#play').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'Selected run replay should be on screen');
    assert.deepEqual(c.errors,[]);
    console.log('Recovered, saved, restarted and opened lap 48 on Android.');
  }finally{await c.close();}
}
