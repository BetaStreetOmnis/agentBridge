const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const appSrc = path.resolve(__dirname, '../app/src');
const javaPkg = 'java/com/otterview/agentsessionbridge';
const javaHome = process.env.JAVA_HOME;
const bin = name => javaHome ? path.join(javaHome, 'bin', name) : name;

test('core manifest excludes accessibility, boot-completed, launcher enumeration and Rednote components', () => {
  const mainManifest = fs.readFileSync(path.join(appSrc, 'main/AndroidManifest.xml'), 'utf8');
  const labManifest = fs.readFileSync(path.join(appSrc, 'lab/AndroidManifest.xml'), 'utf8');

  const queriesMatch = mainManifest.match(/<queries>[\s\S]*?<\/queries>/);
  assert.ok(queriesMatch, 'main manifest should retain queries block for speech/remote desktop');
  const queries = queriesMatch[0];

  for (const forbidden of [
    'BIND_ACCESSIBILITY_SERVICE',
    'AccessibilityService',
    'PhoneActionService',
    'phone_actions_accessibility',
    'RECEIVE_BOOT_COMPLETED',
    'NoteReminderService',
    'NoteTasksActivity',
    'NoteImageActivity',
    'com.xingin.xhs',
  ]) {
    assert.ok(!mainManifest.includes(forbidden), `main manifest must not contain ${forbidden}`);
  }
  assert.ok(!queries.includes('android.intent.action.MAIN'), 'core queries must not enumerate all launcher apps');

  for (const required of [
    'BIND_ACCESSIBILITY_SERVICE',
    'PhoneActionService',
    'RECEIVE_BOOT_COMPLETED',
    'NoteReminderService',
    'NoteTasksActivity',
    'NoteImageActivity',
    'com.xingin.xhs',
    'android.intent.action.MAIN',
  ]) {
    assert.ok(labManifest.includes(required), `lab manifest must retain ${required}`);
  }
});

test('core Java sources contain no lab classes and LabPhoneBridge extends PhoneBridge cleanly', t => {
  const mainJava = fs.readdirSync(path.join(appSrc, 'main', javaPkg));
  const coreJava = fs.readdirSync(path.join(appSrc, 'core', javaPkg));
  const labJava = fs.readdirSync(path.join(appSrc, 'lab', javaPkg));

  const labOnlyClasses = [
    'PhoneActionPlan.java',
    'PhoneActionService.java',
    'PhoneActions.java',
    'PhoneCommand.java',
    'NoteCommand.java',
    'NoteImageActivity.java',
    'NotePreferences.java',
    'NoteReminderService.java',
    'NoteTasks.java',
    'NoteTasksActivity.java',
    'LabPhoneBridge.java',
    'PhoneLabCommands.java',
  ];
  for (const cls of labOnlyClasses) {
    assert.ok(!mainJava.includes(cls), `main sources must not contain ${cls}`);
    assert.ok(!coreJava.includes(cls), `core sources must not contain ${cls}`);
    assert.ok(labJava.includes(cls), `lab sources must contain ${cls}`);
  }

  const coreExt = fs.readFileSync(path.join(appSrc, 'core', javaPkg, 'PhoneLabExtension.java'), 'utf8');
  assert.ok(!coreExt.includes('PhoneActions') && !coreExt.includes('LabPhoneBridge'));

  const mainBridge = fs.readFileSync(path.join(appSrc, 'main', javaPkg, 'PhoneBridge.java'), 'utf8');
  assert.ok(!mainBridge.includes('beginPhoneCommand') && !mainBridge.includes('beginNoteCommand'));

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asb-lab-bridge-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pkg = 'com.otterview.agentsessionbridge';
  const write = (name, text) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  const files = [
    write('JavascriptInterface.java', 'package android.webkit; import java.lang.annotation.*; @Retention(RetentionPolicy.RUNTIME) @Target(ElementType.METHOD) public @interface JavascriptInterface {}'),
    write('JSONObject.java', 'package org.json; public class JSONObject {}'),
    write('MainActivity.java', `package ${pkg}; final class MainActivity {}`),
    write('PhoneController.java', `package ${pkg}; final class PhoneController { PhoneController(MainActivity a){} }`),
    write('PhoneLabCommands.java', `package ${pkg}; final class PhoneLabCommands { PhoneLabCommands(PhoneController c){} public String beginNoteCommand(String p){return "note:"+p;} public String beginPhoneCommand(String p){return "phone:"+p;} }`),
    write('PhoneBridge.java', `package ${pkg}; import android.webkit.JavascriptInterface; class PhoneBridge { final PhoneController controller; PhoneBridge(MainActivity a){this.controller=new PhoneController(a);} PhoneBridge(PhoneController c){this.controller=c;} @JavascriptInterface public String state(){return "ok";} }`),
    write('LabPhoneBridge.java', fs.readFileSync(path.join(appSrc, 'lab', javaPkg, 'LabPhoneBridge.java'), 'utf8')),
    write('VerifyLabBridge.java', `package ${pkg}; public class VerifyLabBridge { public static void main(String[] args) throws Exception {
      LabPhoneBridge b = new LabPhoneBridge(new MainActivity());
      if (!b.state().equals("ok")) throw new AssertionError();
      if (!b.beginNoteCommand("x").equals("note:x")) throw new AssertionError();
      if (!b.beginPhoneCommand("y").equals("phone:y")) throw new AssertionError();
      if (!LabPhoneBridge.class.getMethod("beginNoteCommand", String.class).isAnnotationPresent(android.webkit.JavascriptInterface.class)) throw new AssertionError();
      if (!LabPhoneBridge.class.getMethod("beginPhoneCommand", String.class).isAnnotationPresent(android.webkit.JavascriptInterface.class)) throw new AssertionError();
      if (!LabPhoneBridge.class.getMethod("state").isAnnotationPresent(android.webkit.JavascriptInterface.class)) throw new AssertionError();
      System.out.println("ok");
    }}`),
  ];
  execFileSync(bin('javac'), ['-d', root, ...files]);
  assert.equal(execFileSync(bin('java'), ['-cp', root, pkg + '.VerifyLabBridge'], { encoding: 'utf8', timeout: 10000 }).trim(), 'ok');
});

test('noOfflineVoice stub has no Sherpa dependency and reports unsupported', t => {
  const stub = fs.readFileSync(path.join(appSrc, 'noOfflineVoice', javaPkg, 'OfflineSpeechRecognizer.java'), 'utf8');
  assert.ok(!stub.includes('com.k2fsa.sherpa'), 'stub must not import sherpa-onnx');
  assert.ok(!fs.existsSync(path.join(appSrc, 'main', javaPkg, 'OfflineSpeechRecognizer.java')));
  assert.ok(fs.existsSync(path.join(appSrc, 'offlineVoice', javaPkg, 'OfflineSpeechRecognizer.java')));

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asb-no-offline-voice-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pkg = 'com.otterview.agentsessionbridge';
  const write = (name, text) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
  };
  const files = [
    write('Looper.java', 'package android.os; public class Looper { public static Looper getMainLooper(){return new Looper();} }'),
    write('Handler.java', 'package android.os; public class Handler { public Handler(Looper l){} public boolean post(Runnable r){r.run();return true;} }'),
    write('UiText.java', `package ${pkg}; final class UiText { static String text(String v){return v;} }`),
    write('StreamingASR.java', `package ${pkg}; final class StreamingASR { interface Listener { void onError(String message); } }`),
    write('OfflineSpeechRecognizer.java', stub),
    write('VerifyStub.java', `package ${pkg}; public class VerifyStub { public static void main(String[] args) {
      if (OfflineSpeechRecognizer.supported()) throw new AssertionError();
      String[] seen = new String[1];
      OfflineSpeechRecognizer rec = new OfflineSpeechRecognizer(null, false, msg -> seen[0] = msg);
      if (rec.isRunning()) throw new AssertionError();
      OfflineSpeechRecognizer.Worker worker = new OfflineSpeechRecognizer.Worker();
      worker.start(rec);
      worker.close();
      if (seen[0] == null || seen[0].isEmpty()) throw new AssertionError();
      System.out.println("ok");
    }}`),
  ];
  execFileSync(bin('javac'), ['-d', root, ...files]);
  assert.equal(execFileSync(bin('java'), ['-cp', root, pkg + '.VerifyStub'], { encoding: 'utf8', timeout: 10000 }).trim(), 'ok');
});

test('Gradle build scripts configure core/lab editions, R8 release shrinking, ABI options and opt-in offline voice', () => {
  const appGradle = fs.readFileSync(path.resolve(__dirname, '../app/build.gradle'), 'utf8');
  const sherpaGradle = fs.readFileSync(path.resolve(__dirname, '../sherpa-offline.gradle'), 'utf8');

  assert.match(appGradle, /flavorDimensions 'language', 'edition'/);
  assert.match(appGradle, /core \{[\s\S]*?LAB_EDITION', 'false'/);
  assert.match(appGradle, /lab \{[\s\S]*?applicationIdSuffix '\.lab'[\s\S]*?LAB_EDITION', 'true'/);
  assert.match(appGradle, /release \{[\s\S]*?minifyEnabled true[\s\S]*?shrinkResources true/);
  assert.match(appGradle, /abiFilters 'arm64-v8a', 'armeabi-v7a'/);
  assert.match(sherpaGradle, /gradleProperty\('offlineVoice'\)\.getOrElse\('false'\)/);
});

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('core edition WebView hides phone actions dialog and trigger and routes all chat normally', async t => {
  const assets = path.join(appSrc, 'main/assets');
  const coreEditionJs = fs.readFileSync(path.join(appSrc, 'core/assets/edition.js'));
  const context = await browser.newContext({ viewport: { width: 363, height: 800 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));

  await page.route('http://phone.test/**', route => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'phone.html';
    if (name === 'edition.js') {
      return route.fulfill({ body: coreEditionJs, contentType: 'application/javascript' });
    }
    const contentType = name.endsWith('.css') ? 'text/css'
      : name.endsWith('.js') ? 'application/javascript'
      : name.endsWith('.svg') ? 'image/svg+xml'
      : name.endsWith('.png') ? 'image/png' : 'text/html';
    return route.fulfill({ body: fs.readFileSync(path.join(assets, name)), contentType });
  });

  await page.addInitScript(() => {
    const ok = data => JSON.stringify({ ok: true, data });
    window.sentPrompts = [];
    window.AgentBridge = {
      state: () => ok({ machines: [], tasks: [], deletedTasks: [], frpServer: null, frpRelays: [], networkHint: '192.168.1' }),
      studioOverview: () => ok({ model: { ready: false }, modelSettings: { enabled: false, runtime: 'direct' }, messages: [], memories: [], reports: [], tasks: [] }),
      managedState: () => ok({ enabled: false, jobs: [], openhands: { enabled: false } }),
      getTtsStatus: () => ok({ provider: 'system', ready: true, localReady: true, recognitionAvailable: true, offlineAvailable: false, microphoneGranted: false, cloudAvailable: false, profiles: {} }),
      beginStudioMessage: content => { window.sentPrompts.push(content); return ok({ operation: { id: 1, state: 'succeeded' } }); },
      beginScopedStudioMessage: raw => { window.sentPrompts.push(JSON.parse(raw).content); return ok({ operation: { id: 1, state: 'succeeded' } }); },
      operationState: () => ok({ operation: { id: 1, state: 'succeeded', studio: { model: { ready: false }, messages: [] } } }),
      clearOperation: () => ok({}),
    };
  });

  await page.goto('http://phone.test/phone.html');
  await page.locator('[data-view="butler"]').click();
  await page.locator('#butlerActions > summary').click();

  assert.equal(await page.evaluate(() => window.OFFICE_TOWN_EDITION), 'core');
  assert.equal(await page.locator('#openPhoneActions').count(), 0, 'core edition must remove phone actions trigger');
  assert.equal(await page.locator('#phoneActionsDialog').count(), 0, 'core edition must remove phone actions dialog');
  const welcomeText = await page.locator('#piMessages').innerText();
  assert.ok(!welcomeText.includes('手机操作'), 'core welcome text must not advertise phone actions');
  assert.ok(welcomeText.includes('扫码后使用电脑助手'), 'core welcome text should guide computer connection or phone model');
});
