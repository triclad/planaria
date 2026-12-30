const privateName = /password|passwd|passphrase|secret|token|api[-_ ]?key|otp|one-time-code|verification[-_ ]?code|^pin$|^cc-/

export function voiceField(node: Element | null): node is HTMLElement {
  if (!(node instanceof HTMLElement) || node.closest('[data-no-voice], .xterm, [inert], [aria-hidden=true], [aria-readonly=true]')) return false
  if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
    if (node.matches(':disabled') || node.readOnly || (node instanceof HTMLInputElement &&
        !['text', 'email', 'number', 'search', 'tel', 'url'].includes(node.type))) return false
    return ![node.autocomplete, node.name, node.id].some(key => privateName.test(key.toLowerCase()))
  }
  return node.isContentEditable
}

/** Never synthesize a key event. Chromium handles selection, native undo,
 * input constraints and React's ordinary onChange via the editing command. */
export function insertVoice(field: HTMLElement, text: string) {
  if (!text || !voiceField(field) || document.activeElement !== field || !field.isConnected) return false
  return document.execCommand('insertText', false, text.replace(/[\x00-\x1f\x7f-\x9f]/g, ' '))
}

export function terminalDraft(text: string) {
  return text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\p{Bidi_Control}]/gu, ' ').trim()
}

export async function decodeVoice(data: Blob) {
  const audio = new AudioContext({ sampleRate: 16000 })
  try {
    const buffer = await audio.decodeAudioData(await data.arrayBuffer())
    const samples = new Int16Array(Math.min(buffer.length, 60 * 16000))
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
    for (let i = 0; i < samples.length; i++) {
      let sum = 0
      for (const channel of channels) sum += channel[i]
      samples[i] = Math.round(Math.min(1, Math.max(-1, sum / channels.length)) * 32767)
    }
    return samples
  } finally { await audio.close() }
}

/** One user-initiated recording. Abort, timeout and late permission results
 * all stop the tracks, even when the input has already been unmounted. */
export async function recordVoice(signal: AbortSignal, ready: (finish: () => void) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
  const release = () => stream.getTracks().forEach(track => track.stop())
  let timer: number | undefined
  let finish: (() => void) | undefined
  try {
    signal.throwIfAborted()
    const recorder = new MediaRecorder(stream)
    const chunks: Blob[] = []
    await new Promise<void>((resolve, reject) => {
      finish = () => {
        if (recorder.state !== 'inactive') recorder.stop()
        release()
      }
      recorder.ondataavailable = event => chunks.push(event.data)
      recorder.onstop = () => resolve()
      recorder.onerror = () => reject()
      recorder.start()
      signal.addEventListener('abort', finish, { once: true })
      timer = window.setTimeout(finish, 60000)
      ready(finish)
    })
    signal.throwIfAborted()
    return new Blob(chunks, { type: recorder.mimeType })
  } finally {
    clearTimeout(timer)
    if (finish) signal.removeEventListener('abort', finish)
    release()
  }
}
