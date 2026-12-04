/* global window, document, Element */
// Synthetic WhatsApp DOM. Count selector walks independently of CPU speed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bira-viewport-')));
app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false, webPreferences:{offscreen:true, backgroundThrottling:false}});
  const page = win.webContents;
  await page.loadURL('about:blank');
  await page.executeJavaScript("document.body.innerHTML = '<div id=pane-side></div><main id=main><div id=history></div><footer><div contenteditable=true></div></footer></main>'");
  const preload = path.resolve(__dirname, '../apps/desktop/src/preload/visible-messages.cjs');
  await page.executeJavaScript(fs.readFileSync(preload, 'utf8') + '\n;true');
  const result = await page.executeJavaScript('(' + async function() {
    const tracker = window.biraVisibleMessages('[role=row]', () => {}, ['role']);
    let scans = 0;
    for (const zone of document.querySelectorAll('#pane-side, footer')) {
      for (let i = 0; i < 100; i++) {
        const item = document.createElement('span');
        item.querySelectorAll = function(selector) {
          scans++;
          return Element.prototype.querySelectorAll.call(this, selector);
        };
        zone.append(item);
      }
    }
    const row = document.createElement('div');
    row.setAttribute('role', 'row');
    row.textContent = 'Mensagem nova';
    document.querySelector('#history').append(row);
    for (let retry = 0; retry < 60 && !tracker.rows().includes(row); retry++) {
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    const mounted = tracker.rows().includes(row);
    row.remove();
    await new Promise(resolve => setTimeout(resolve, 0));
    const removed = !tracker.rows().includes(row);
    tracker.close();
    return {scans, mounted, removed};
  } + ')()');
  console.log(JSON.stringify(result));
  assert.deepEqual(result, {scans:0, mounted:true, removed:true});
}).catch(error => {console.error(error); process.exitCode = 1}).finally(() => app.exit(process.exitCode || 0));
