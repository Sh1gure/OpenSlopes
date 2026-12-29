// Use the packaged HTML files directly. The default engine is also used
// in the rest of the browser tests. Additional engines are optional.
import {chromium,firefox,webkit} from 'playwright';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const choices={chromium,firefox,webkit};
const name=process.env.REVIEW_ENGINE||'chromium';
if(!Object.hasOwn(choices,name))throw new Error('REVIEW_ENGINE must be chromium, firefox or webkit');
export const engine=choices[name];
export const suffix=name==='chromium'?'':name+'-';
export const reviewFile=file=>pathToFileURL(resolve(process.env.REVIEW_ROOT||'dist',file)).href;
