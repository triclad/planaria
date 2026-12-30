// Isolated desktop tests. Use only generated pixels, silent audio and a local
// stand-in for whisper.cpp. Never request a microphone or an OS dictation UI.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

export function prepareMedia(home, bin) {
  writeFileSync(join(home, 'app-data', 'voice.json'), JSON.stringify({ model: join(home, 'example.bin') }))
  writeFileSync(join(home, 'example.bin'), 'lmgg')
  writeFileSync(join(bin, 'whisper-cli'), `#!/usr/bin/env node
const data = []
process.stdin.on('data', chunk => data.push(chunk))
process.stdin.on('end', () => {
  const wav = Buffer.concat(data)
  if (wav.length <= 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.readUInt32LE(24) !== 16000 ||
      process.argv.slice(-6).join(' ') !== '-l auto -nt -np -f -') process.exit(1)
  console.log('Workshop')
})
`, { mode: 0o700 })
}

export async function checkVoice(w, key) {
  const field = 'document.querySelector(".profiles input")'
  const microphone = '.voice-anchor button'
  assert.deepEqual(await w.js('window.planaria.voice.status()'), { available: true, model: 'example.bin' })
  await w.js(`(() => {
    window.testAudio = new AudioContext()
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async options => {
      if (options.video || !options.audio) throw Error('audio only')
      const output = window.testAudio.createMediaStreamDestination()
      const silent = window.testAudio.createConstantSource()
      silent.offset.value = 0
      silent.connect(output)
      silent.start()
      await window.testAudio.resume()
      window.testTrack = output.stream.getTracks()[0]
      return output.stream
    } })
    ${field}.setSelectionRange(0, 9)
  })()`)
  await w.until('document.querySelector(".voice-anchor:popover-open")')
  assert.equal(await w.js(`(() => {
    const a = ${field}.getBoundingClientRect()
    const b = document.querySelector(".voice-anchor").getBoundingClientRect()
    return b.right <= a.right && b.left > a.left && b.top >= a.top && b.bottom <= a.bottom
  })()`), true, 'microphone is inside its field')
  await w.click(undefined, microphone)
  await w.until('document.querySelector(".voice-anchor")?.dataset.phase==="recording"', 'local voice capture', 4)
  await w.shot('voice-input')
  await key('Escape', 'Escape', 27)
  await w.until('window.testTrack.readyState==="ended"')
  assert.equal(await w.js(field + '.value'), 'Untouched draft')
  await key('M', 'KeyM', 77, process.platform === 'darwin' ? 12 : 10)
  await w.until('window.testTrack.readyState==="live"', 'voice shortcut', 4)
  await new Promise(resolve => setTimeout(resolve, 600))
  await w.click(undefined, microphone)
  await w.until(field + '.value==="Workshop draft"', 'replace the selection with the transcript', 6)
  assert.equal(await w.js('window.testTrack.readyState'), 'ended')
  await w.type('.profiles input', 'Untouched draft')
  await w.js('delete navigator.mediaDevices.getUserMedia; window.testAudio.close()')
  await w.js('window.planaria.voice.reset()')
  await w.js(`const privateField = document.createElement('input')
    privateField.type = 'password'
    document.body.append(privateField)
    privateField.focus()`)
  await w.until('!document.querySelector(".voice-anchor")')
  await w.js('privateField.remove(); ' + field + '.focus()')
}

export async function checkBackground(w, key) {
  const choose = async mode => w.js(`(async () => {
    const mode = ${JSON.stringify(mode)}
    const canvas = document.createElement('canvas')
    canvas.width = 720
    canvas.height = 480
    const ctx = canvas.getContext('2d')
    const paint = i => {
      const fill = ctx.createRadialGradient(195 + i, 270, 12, 300, 250, 455)
      fill.addColorStop(0, '#ffbfa1')
      fill.addColorStop(.46, '#b078ff')
      fill.addColorStop(.75, '#20458a')
      fill.addColorStop(1, '#3ac9c1')
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, 720, 480)
    }
    paint(0)
    let blob
    if (mode === 'video') {
      const stream = canvas.captureStream(15)
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
      const result = new Promise(resolve => { recorder.ondataavailable = e => resolve(e.data) })
      recorder.start()
      for (let i = 0; i < 6; i++) {
        paint(i * 8)
        await new Promise(done => setTimeout(done, 80))
      }
      recorder.stop()
      blob = await result
      stream.getTracks().forEach(track => track.stop())
    } else if (mode === 'invalid') blob = new Blob(['RIFF----WEBP---'])
    else blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp'))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'generated.' + (mode === 'video' ? 'webm' : 'webp')))
    const field = document.querySelector('.preferences input[type=file]')
    field.files = transfer.files
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  const motion = value => w.session.send('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-reduced-motion', value }, { name: 'prefers-reduced-transparency', value: 'no-preference' }] })
  const video = 'document.querySelector(".wallpaper video")'
  const appearance = () => w.js('window.planaria.theme.appearance()')
  await motion('no-preference')
  // The QA window is deliberately hidden. Simulate its regular visible state.
  await w.js('Object.defineProperty(document, "hidden", { configurable: true, value: false }); void 0')
  await choose('webp')
  await w.until('document.querySelector(".wallpaper img")?.naturalWidth===720', 'WebP background', 6)
  await w.js('document.querySelector(".preferences input[name=background]").focus()')
  await key('End', 'End', 35)
  await w.until('window.planaria.theme.appearance().then(a=>a.background.intensity===45)')
  assert.equal(await w.js('document.querySelector("[data-action=toggle-motion]")'), null)
  await w.shot('background')
  const before = await appearance()
  await choose('invalid')
  await w.until('document.querySelector(".preferences [role=alert]")')
  assert.deepEqual(await appearance(), before)
  await choose('video')
  await w.until(video + '?.readyState>=2', 'decoded WebM', 10)
  await w.shot('video-settings')
  await w.until(video + '.muted && ' + video + '.loop && !' + video + '.paused', 'silent loop', 5)
  assert.equal((await appearance()).background.intensity, 45)
  await w.click(undefined, '[data-action=toggle-motion]')
  await w.until(video + '.paused')
  assert.equal((await appearance()).background.paused, true)
  await w.click(undefined, '[data-action=toggle-motion]')
  await w.until('!' + video + '.paused')
  await motion('reduce')
  await w.until(video + '.paused')
  await w.click(undefined, '[data-action=remove-background]')
  await w.until('!document.querySelector(".wallpaper")')
  assert.equal((await appearance()).background, undefined)
  await w.js('delete document.hidden')
  await motion('no-preference')
}
