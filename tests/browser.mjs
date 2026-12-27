import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const sha = data => createHash('sha256').update(data).digest('hex')
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
const url = server.resolvedUrls.local[0]
let browser
const results = []
const uiCopy = new Set()
const outcomes = [['Invoice', '$4,200', '$4,800'], ['Launch', 'March 19', 'March 12'], ['Report', '18%', '28%']]
const { invalidReasons, ...cases } = JSON.parse(await readFile('tests/cases.json', 'utf8'))
assert.equal(cases.blocked.length, 126)
assert.equal(cases.approved.length, 59)
assert.equal(cases.uncertain.length, 22)

try {
  await mkdir('.test', { recursive: true })
  browser = await chromium.launch({ headless: true, args: ['--mute-audio'] })
  for (const [width, height] of [[320,680], [360,640], [390,844], [1280,720], [768,1024]]) {
    const context = await browser.newContext({viewport:{ width, height }, hasTouch: width < 500, isMobile: width < 500 })
    const page = await context.newPage()
    await context.route('**/*', route => route.request().url().startsWith(url)
      ? route.continue() : route.abort('blockedbyclient'))
    page.setDefaultTimeout(5500)
    const errors = [], requests = []
    const exercised = { blocked: 0, approved: 0, uncertain: 0, human: 0, receipts: 0, reasoned: 0 }
    const sizes = {}
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    page.on('request', r => requests.push([r.method(), r.url()]))
    page.on('requestfailed', r => errors.push(r.url() + ': ' + r.failure()?.errorText))
    const button = name => page.getByRole('button', { name, exact: true })
    const click = async name => {
      if (width === 1280) {
        for (const line of (await page.locator('body').innerText()).split('\n')) uiCopy.add(line.trim())
      }
      return width < 500 ? button(name).tap() : button(name).click()
    }
    const layout = async tag => {
      const { dims, font, target, hit } = await page.evaluate(() => {
        const visible = [...document.querySelectorAll('body *')].filter(el => el.getClientRects().length)
        return {
          dims: [document.documentElement.scrollWidth, window.innerWidth],
          font: Math.min(...visible.filter(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
            .map(el => parseFloat(getComputedStyle(el).fontSize))),
          target: Math.min(...visible.filter(el => el.matches('button')).map(el => el.getBoundingClientRect().height)),
          hit: Math.min(...visible.filter(el => el.matches('summary, .icon, .privacy, .new')).map(el => {
            const {width,height} = el.getBoundingClientRect()
            return Math.min(width,height)
          })),
        }
      })
      assert.deepEqual(dims, [width,width], tag + ' horizontal overflow: ' + dims)
      sizes.minIconOrSummary = Math.min(sizes.minIconOrSummary ?? Infinity, hit)
      assert.ok(hit >= 44, tag + ' icon/summary width or height: ' + hit)
      if (width < 500) {
        sizes.minFont = Math.min(sizes.minFont ?? Infinity, font)
        sizes.minTarget = Math.min(sizes.minTarget ?? Infinity, target)
        assert.ok(font >= 12 && target >= 44, tag + ' text/button pixels: ' + [font,target])
      }
    }
    const audit = async tag => {
      const issues = await page.evaluate(async () => (await window.axe.run({
        runOnly: {type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}
      })).violations.map(v=>[v.id, v.nodes.map(n=>[n.target,n.failureSummary])]))
      assert.deepEqual(issues, [], tag)
    }
    const start = performance.now()
    await page.goto(url)
    await button('Use $4,200').waitFor()
    await page.evaluate(() => document.fonts.ready)
    const firstMs = Math.round(performance.now() - start)
    await layout('opening')
    assert.ok(await page.locator('header button').evaluateAll(nodes => nodes.every(el =>
      el.getBoundingClientRect().height <= 44)), 'Header label wrapped')
    assert.ok(await page.locator('.claim .number').evaluateAll(nodes => nodes.every(el =>
      el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))), 'Claim number wrapped')
    await page.screenshot({path: '.test/' + width + '.png'})
    const fullFlow = width !== 768
    if (fullFlow) {
      if (width === 1280 || width === 390) {
        const bounds = await button('Use $4,200').boundingBox()
        assert.ok(bounds.y + bounds.height <= height, 'Primary action below fold ' + JSON.stringify(bounds))
      }
      const download = async name => {
        const [file] = await Promise.all([page.waitForEvent('download'),click(name)])
        return readFile(await file.path())
      }
      await page.addScriptTag({path: 'node_modules/axe-core/axe.min.js'})
      await audit('opening')
      const initial = requests.length
      await button('Local only, review details').focus()
      await page.keyboard.press('Enter')
      await page.getByRole('dialog').waitFor()
      await click('Close')
      let invoice
      for (const [label, fix, wrong] of outcomes) {
        if (label !== 'Invoice') {
          await click(label)
          await button('Use ' + fix).waitFor()
        }
        await layout(label)
        assert.ok(await button('Export').isDisabled())
        await click('Use ' + fix)
        await button('Approve claim').waitFor()
        assert.ok((await page.locator('.claims').innerText()).includes(fix))
        await click('Hold')
        assert.ok(await button('Export').isDisabled())
        await click('Resume review')
        await click('Approve claim')
        await click('Approve claim')
        assert.ok(await button('Export').isDisabled())
        await click('Approve claim')
        assert.ok(await button('Export').isEnabled())
        await click('Export')
        await layout('export')
        if (label === 'Invoice') await audit('export')
        const txt = await download('Download text')
        const ledger = JSON.parse((await download('JSON receipt')).toString())
        if (label === 'Invoice') invoice = { text: txt.toString(), ledger }
        assert.equal(ledger.documentHash, sha(txt))
        assert.ok(txt.toString().includes(fix) && !txt.toString().includes(wrong))
        assert.equal(ledger.decisions.length,3)
        assert.ok(ledger.decisions.every(c => c.decision === 'approved'))
        assert.ok(!JSON.stringify(ledger).includes(fix))
        const summary = page.locator('summary')
        if (width < 500) await summary.tap()
        else await summary.click()
        await page.locator('details[open]').waitFor()
        await layout('compare text file')
        if (label === 'Invoice') await page.locator('dialog').screenshot({path: '.test/export-' + width + '.png'})
        await page.locator('input[type=file]').setInputFiles({name:'compare.txt',mimeType:'text/plain',buffer:txt})
        await page.getByText('Exact text match.').waitFor()
        await page.locator('input[type=file]').setInputFiles({name:'changed.txt',mimeType:'text/plain',buffer:Buffer.from('changed')})
        await page.getByText('Text differs from this approval.').waitFor()
        if (process.env.TEST_AUTH_SCREEN === '1' && label === 'Invoice') {
          await click('Save fingerprints to AWS')
          await page.getByRole('dialog').getByLabel('Email', {exact:true}).first().waitFor()
          await layout('sign in')
        }
        await click('Close')
        await click('Verify Receipt')
        const receipt = page.getByLabel('Receipt JSON or document hash')
        const documentText = page.getByLabel('Final document text')
        await receipt.fill(JSON.stringify(ledger))
        await documentText.fill(txt.toString())
        await page.getByRole('heading',{name:'Exact text match'}).waitFor()
        await page.getByText('Only the text’s SHA-256 hash is checked. Receipt metadata needs a separate signature.').waitFor()
        await layout('recipient match')
        if (label === 'Invoice') {
          await audit('recipient match')
          await page.screenshot({path: '.test/verify-' + width + '.png'})
        }
        await documentText.fill(txt.toString().replace(fix, wrong))
        await page.getByRole('heading',{name:'Text differs'}).waitFor()
        await receipt.fill('{"documentHash":"' + ledger.documentHash + '"}')
        await page.getByRole('heading',{name:'Invalid receipt'}).waitFor()
        await receipt.fill(ledger.documentHash)
        await documentText.fill(txt.toString() + ' ')
        await page.getByRole('heading',{name:'Text differs'}).waitFor()
        await documentText.fill(txt.toString())
        await page.getByRole('heading',{name:'Exact text match'}).waitFor()
        await click('Clear both')
        await page.getByRole('heading',{name:'Ready to compare'}).waitFor()
        await click('Review desk')
        await button('Export').waitFor()
        assert.ok(await button('Export').isEnabled())
        exercised.receipts++
        await click('Edit evidence')
        const note = page.getByLabel('Source excerpt or note')
        await note.fill((await note.inputValue()) + ' Checked.')
        await click('Save changes')
        await page.getByText('2 of 3 approved').waitFor()
        assert.ok(await button('Export').isDisabled())
        await click('Approve claim')
        await click('Edit claim')
        await page.getByLabel('Claim text').fill('The records are up to date.')
        await click('Save changes')
        await page.getByText('0 of 3 approved').waitFor()
        assert.ok(await button('Export').isDisabled())
      }
      await click('Invoice')
      await page.getByText('The records are up to date.').waitFor()
      await click('Reset sample')
      await click('Keep reviewing')
      await page.getByText('The records are up to date.').waitFor()
      await click('Reset sample')
      await click('Open sample')
      await button('Use $4,200').waitFor()
      await click('New draft')
      await page.getByLabel('Draft text').fill('   ')
      await click('Start review')
      await page.getByText('Enter 1 to 12,000 characters.').waitFor()
      await page.getByLabel('Title',{exact:true}).fill('x'.repeat(90))
      await page.getByLabel('Draft text').fill('Private test item costs $12.50.\n' + 'W'.repeat(250))
      await click('Start review')
      await layout('long custom draft')
      await click('Add evidence')
      await page.getByLabel('Source name or link').fill('https://example.invalid/note')
      await page.getByLabel('Source excerpt or note').fill('Record says $12.50.')
      await click('Save changes')
      await click('Approve claim')
      await click('Add evidence')
      await page.getByLabel('Source excerpt or note').fill('Observed directly in the test record.')
      await click('Save changes')
      await click('Approve claim')
      assert.ok(await button('Export').isEnabled())
      await click('Export')
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({ state: 'hidden' })
      await click('Report')
      await click('Keep reviewing')
      assert.ok(await button('Export').isEnabled())
      for (const [group, inputs] of Object.entries(cases)) {
        for (const [text, note, expected] of inputs) {
          await click('New draft')
          await page.getByLabel('Draft text').fill(text)
          await click('Start review')
          assert.equal(await page.locator('.claim').count(), 1, text)
          await click('Add evidence')
          await page.getByLabel('Source excerpt or note').fill(note)
          await click('Save changes')
          await layout(text)
          assert.ok(await button('Export').isDisabled(), text)
          const reason = await page.locator('.feedback .explain').innerText()
          assert.ok(reason.length, text)
          if (width === 320 && (text === 'We received 12 orders weekly and paid $4,200.' ||
            text === 'Pay $20 bi-weekly.' || text === 'The plan is $20 per month, billed annually.' && group === 'uncertain'))
            await page.locator('.inspector').screenshot({ path: '.test/v15-' + (expected ?? 'reason') + '.png' })
          if (text === 'Pay $4,200 in CAD by January 15.' || text === 'Pay $20 in frobnits by January 15.') {
            const tag = group === 'blocked' ? 'detached' : 'residue'
            await page.locator('.feedback').screenshot({ path: '.test/' + tag + '-' + width + '.png' })
          }
          if (text === '$4,200\nCAD' || text === '$4.2 zillion' || text === '$4.2\u200bbn' && group === 'uncertain') {
            const tag = group === 'blocked' ? 'currency' : text.includes('zillion') ? 'unknown' : 'hidden'
            if (tag === 'hidden') assert.match(reason, /hidden/i)
            await page.locator('.feedback').screenshot({ path: '.test/' + tag + '-' + width + '.png' })
          }
          if (group === 'blocked') {
            assert.equal(await page.locator('.feedback h2').innerText(), expected, text)
            assert.equal(await button('Approve claim').count(), 0, text)
            assert.equal(await button('Review with reason').count(), 0, text)
            assert.ok(reason.includes(await page.locator('.claim mark').innerText()), reason)
          } else if (group === 'approved') {
            if (text.includes('customers')) assert.match(reason, /12 matches/)
            await click('Approve claim')
            assert.ok(await button('Export').isEnabled(), text)
          } else if (group === 'uncertain') {
            assert.equal(await button('Approve claim').count(), 0, text)
            await click('Review with reason')
            await page.getByLabel('Reason for approval').fill('Verified the notation.')
            await click('Approve with reason')
            await page.getByRole('heading',{name:'Approved with reason'}).waitFor()
            assert.ok(await button('Export').isEnabled(), text)
          } else {
            assert.match(reason, /who did what/)
            assert.ok(await button('Approve claim').isEnabled())
          }
          exercised[group]++
        }
      }
      const reason = 'The packing slip counts orders.'
      await click('New draft')
      await page.getByLabel('Draft text').fill('Shipped 12 orders.')
      await click('Start review')
      await click('Add evidence')
      await page.getByLabel('Source excerpt or note').fill('Dispatch count: 12.')
      await click('Save changes')
      assert.ok(await button('Export').isDisabled())
      assert.equal(await button('Approve claim').count(), 0)
      await click('Review with reason')
      const modal = page.getByRole('dialog')
      await modal.getByText('Shipped 12 orders.').waitFor()
      await modal.getByText('Dispatch count: 12.').waitFor()
      await modal.getByText(/Anyone with the JSON receipt/).waitFor()
      await layout('manual review')
      await audit('manual review')
      for (const invalid of invalidReasons) {
        await page.getByLabel('Reason for approval').fill(invalid)
        await click('Approve with reason')
        await modal.getByRole('alert').waitFor()
        assert.ok(await button('Export').isDisabled())
      }
      await modal.screenshot({ path: '.test/rejected-' + width + '.png' })
      await page.getByLabel('Reason for approval').fill(reason)
      assert.equal(await modal.getByRole('alert').count(), 0)
      await modal.screenshot({path: '.test/reason-' + width + '.png'})
      await click('Approve with reason')
      await page.getByRole('heading',{name:'Approved with reason'}).waitFor()
      await click('Export')
      await modal.getByText('Claim 01 reason in JSON receipt: ' + reason).waitFor()
      const json = (await download('JSON receipt')).toString()
      assert.equal(JSON.parse(json).decisions[0].reviewReason, reason)
      assert.ok(!json.includes('Dispatch count'))
      await click('Close')
      await click('Verify Receipt')
      await page.getByLabel('Receipt JSON or document hash').fill(json)
      await page.getByLabel('Final document text').fill('Shipped 12 orders.')
      await page.getByRole('heading',{name:'Exact text match'}).waitFor()
      await click('Review desk')
      await click('Edit evidence')
      await page.getByLabel('Source excerpt or note').fill('Dispatch count: 13.')
      await click('Save changes')
      assert.ok(await button('Export').isDisabled())
      assert.equal(await button('Review with reason').count(), 0)
      exercised.reasoned++
      const later = requests.slice(initial)
      if (process.env.TEST_AUTH_SCREEN === '1') {
        assert.ok(later.some(([,path]) => path.includes('/assets/Cloud-')))
        assert.ok(later.every(([method, path]) => method === 'GET' && path.startsWith(url + 'assets/')))
      } else {
        assert.deepEqual(later, [], 'Review or export attempted a request')
        assert.deepEqual(await page.evaluate(() => [localStorage.length,sessionStorage.length]), [0,0])
      }
      await page.reload()
      await button('Use $4,200').waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.goto(url + '#verify/v1/' + invoice.ledger.documentHash)
      await page.getByRole('heading',{name:'Receipt loaded'}).waitFor()
      await page.evaluate(() => document.fonts.ready)
      await page.reload()
      await page.getByRole('heading',{name:'Receipt loaded'}).waitFor()
      await page.evaluate(() => document.fonts.ready)
      const afterLoad = requests.length
      await page.getByLabel('Final document text').fill(invoice.text)
      await page.getByRole('heading',{name:'Exact text match'}).waitFor()
      await page.getByLabel('Receipt JSON or document hash').fill(JSON.stringify(invoice.ledger))
      await page.getByRole('heading',{name:'Exact text match'}).waitFor()
      await page.getByLabel('Final document text').fill(invoice.text.replace('4,200','4200'))
      await page.getByRole('heading',{name:'Text differs'}).waitFor()
      await page.getByLabel('Final document text').fill(invoice.text)
      await page.getByRole('heading',{name:'Exact text match'}).waitFor()
      await page.getByLabel('Final document text').fill(invoice.text.replace('4,200','4,201'))
      await page.getByRole('heading',{name:'Text differs'}).waitFor()
      await layout('recipient link in fresh page')
      await page.screenshot({path: '.test/changed-' + width + '.png'})
      assert.equal(requests.length, afterLoad)
      assert.ok(requests.every(([,path]) => !path.includes(invoice.ledger.documentHash)))
    }
    assert.deepEqual(errors,[])
    assert.ok(requests.every(([method, path]) => method === 'GET' && path.startsWith(url)))
    const result = {width,height,firstMs,flows:fullFlow ? 5:0, ...exercised, ...sizes, errors,overflow:0}
    console.log(result)
    results.push(result)
    await context.close()
  }
  await writeFile('.test/browser.json',JSON.stringify({chromium:browser.version(),results},null,2))
  await writeFile('.test/ui.txt', [...uiCopy].join('\n'))
} finally {
  await browser?.close()
  await server.close()
  assert.ok(!browser?.isConnected())
}
