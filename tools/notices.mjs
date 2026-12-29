import { readFile,writeFile } from 'node:fs/promises';
const list=[
  ['OpenSlopes software · MIT','LICENSE'],
  ['fflate 0.8.2 · https://github.com/101arrowz/fflate','node_modules/fflate/LICENSE'],
  ['Maps and elevations','docs/map-credits.txt'],
  ['Manrope · SIL Open Font License 1.1','web/assets/OFL.txt'],
  ['TweetNaCl.js 1.0.3 · https://github.com/dchest/tweetnacl-js','node_modules/tweetnacl/LICENSE'],
  ['node-qrcode 1.5.4 · https://github.com/soldair/node-qrcode','node_modules/qrcode/license'],
  ['dijkstrajs 1.0.3 · https://github.com/tcort/dijkstrajs','node_modules/dijkstrajs/LICENSE.md'],
  ['base64-js 1.5.1 · https://github.com/beatgammit/base64-js','node_modules/base64-js/LICENSE'],
  ['Checker Framework qualifiers 3.33.0 · Android','docs/licenses/checker-qual.txt'],
  [`Apache License 2.0

jsQR 1.4.0 · https://github.com/cozmo/jsQR
Gradle wrapper 8.14.3 · copyright 2015–2021 the original authors
AndroidX libraries © The Android Open Source Project
JavaScriptEngine 1.1.1, annotation 1.8.1, concurrent-futures 1.0.0, Core 1.1.0,
Lifecycle 2.0.0, Arch Core 2.0.0, VersionedParcelable 1.1.0, Collection 1.0.0
Kotlin standard library 1.7.10 and JetBrains annotations 13.0 © JetBrains
Guava 32.0.1-android and failureaccess 1.0.1 © Google
FindBugs JSR 305 annotations 3.0.2
Error Prone annotations 2.18.0, J2ObjC annotations 2.8 and JSpecify 1.0.0`,'node_modules/jsqr/LICENSE']
];
const body=[];
for (const [heading,path] of list) {
  const text=(await readFile(new URL('../'+path,import.meta.url),'utf8')).trim().replaceAll('```','');
  body.push(heading+'\n\n'+text);
}
await writeFile(new URL('../web/assets/NOTICES.txt',import.meta.url),body.join('\n\n------------------------\n\n')+'\n');
