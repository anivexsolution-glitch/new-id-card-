/** Load the signed APK's exact bundled web assets in Chromium via intercepted
 * HTTPS appassets origin. All real network requests are blocked; no writes. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { chromium } from 'playwright';
const file=process.argv[2];
if(!file)throw new Error('Usage: node scripts/verify-teacher-android-bundle.mjs <signed APK>');
const zip=await JSZip.loadAsync(readFileSync(file));
assert.ok(zip.file('classes.dex')); assert.ok(zip.file('AndroidManifest.xml'));
assert.ok(zip.file('assets/www/index.html'));
assert.equal(Object.keys(zip.files).filter(n=>/assets\/www\/.*\.(jpg|jpeg|png)$/i.test(n)).length,0,'unnecessary sample picture material packaged');
const html=await zip.file('assets/www/index.html').async('string');
assert.match(html,/<title>ScholarCard Teacher<\/title>/);
const scripts=Object.keys(zip.files).filter(n=>n.startsWith('assets/www/assets/')&&n.endsWith('.js'));
for(const n of scripts){const src=await zip.file(n).async('string');assert(!src.includes('demo-scholarcardpro'),'production APK includes emulator config');}
const browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
await context.route('**/*',async route=>{
 const url=new URL(route.request().url());
 if(url.origin!=='https://appassets.androidplatform.net')return route.abort();
 const path=url.pathname==='/'||url.pathname==='/platform-admin'?'/index.html':url.pathname;
 const asset=zip.file('assets/www'+path);if(!asset)return route.fulfill({status:404,body:''});
 const type=path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':'text/html';
 const headers={'x-content-type-options':'nosniff','cache-control':'no-store','referrer-policy':'no-referrer'};
 if(type==='text/html')headers['content-security-policy']="default-src 'self' https: data: blob:;script-src 'self';style-src 'self' 'unsafe-inline' https:;img-src 'self' https: data: blob:;connect-src 'self' https: wss:;font-src 'self' https: data:;frame-src https:;object-src 'none';base-uri 'none';form-action 'self';media-src 'self' blob:;worker-src 'self' blob:;frame-ancestors 'none'";
 await route.fulfill({status:200,contentType:type,headers,body:await asset.async('nodebuffer')});
});
try{
 const page=await context.newPage();
 for(const path of ['/index.html','/platform-admin']){
  await page.goto('https://appassets.androidplatform.net'+path);
  await page.getByRole('heading',{name:'Teacher Sign In',exact:true}).waitFor({timeout:30000});
  assert.equal(await page.getByRole('radio',{name:'School Admin Login'}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Google',exact:true}).count(),1);
  assert.equal(await page.locator('#pa-email').count(),0);
  assert.equal(await page.evaluate(()=>window.isSecureContext),true);
 }
 await page.getByRole('button',{name:'Create Account',exact:true}).click();
 await page.getByRole('heading',{name:'Join Your School as Teacher'}).waitFor();
 assert.equal(await page.getByText('Register Your School',{exact:true}).count(),0);
 console.log('APK bundle PASS: exact signed assets load over secure HTTPS/CSP; teacher-only login/signup, no school admin or platform entry; external network blocked; no emulator config or sample image assets.');
}finally{await browser.close();}
