import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { backgroundType, backgroundTypes, maxIntensity, videoLimit, type Background, type BackgroundType } from '../../../main/domain/background'
import { appMessages } from '../../../main/domain/locales/app'
import { useText } from '../i18n'
import { Icon } from '../Icon'
import { Button } from './controls'
import './wallpaper.css'

const reduced = '(prefers-reduced-transparency: reduce), (forced-colors: active)'
function usePreference(query: string) {
  const [matches, set] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    const pref = matchMedia(query)
    const read = () => set(pref.matches)
    read()
    pref.addEventListener('change', read)
    return () => pref.removeEventListener('change', read)
  }, [query])
  return matches
}

function video(type: BackgroundType) { return type.startsWith('video/') }

// Decode before replacing the previous background. The native process checks
// the signature and size independently before writing its private copy.
async function checkMedia(bytes: Uint8Array<ArrayBuffer>) {
  const type = backgroundType(bytes)
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const player = document.createElement('video')
  let timer: number | undefined
  try {
    if (video(type)) {
      await new Promise<void>((resolve, reject) => {
        player.muted = true
        player.onloadeddata = () => resolve()
        player.onerror = () => reject()
        timer = window.setTimeout(reject, 15000)
        player.src = url
      })
      if (!player.videoWidth || !player.videoHeight || player.videoWidth * player.videoHeight > 34e6) throw Error()
    } else {
      const image = new Image()
      image.src = url
      await image.decode()
      if (image.naturalWidth * image.naturalHeight > 34e6) throw Error()
    }
  } finally {
    clearTimeout(timer)
    player.onerror = player.onloadeddata = null
    player.removeAttribute('src')
    player.load()
    URL.revokeObjectURL(url)
  }
}

export function BackgroundFields({ background, onError }: { background?: Background; onError(message: string): void }) {
  const t = useText(appMessages)
  const picker = useRef<HTMLInputElement>(null)
  const range = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<number>()
  const still = usePreference('(prefers-reduced-motion: reduce)')
  const hidden = usePreference(reduced)
  const amount = preview ?? background?.intensity
  const motion = background?.animated
  const failure = t('Cannot display this background. Check the format, size and codec.')
  async function replace(file: File | null) {
    setBusy(true)
    onError('')
    try {
      if (file && file.size > videoLimit) throw Error()
      const bytes = file && new Uint8Array(await file.arrayBuffer())
      if (bytes) await checkMedia(bytes)
      await window.planaria.theme.replace(bytes)
    } catch { onError(failure) }
    finally { setBusy(false) }
  }
  useLayoutEffect(() => {
    if (!preview) return
    const style = document.documentElement.style
    style.setProperty('--preview-background', preview + '%')
    return () => { style.removeProperty('--preview-background') }
  }, [preview])
  useEffect(() => {
    const input = range.current
    if (!input || !background) return
    const commit = () => {
      void window.planaria.theme.adjust(background.id, input.valueAsNumber, background.paused)
        .catch(() => onError(failure)).finally(() => setPreview(undefined))
    }
    input.addEventListener('change', commit)
    return () => input.removeEventListener('change', commit)
  }, [background, failure, onError])
  return <div className="background-fields">
    <div className="preference-row">
      <Icon name="photo" size={18}/><span>{t('Background')}</span>
      <div className="media-actions">
        <input hidden type="file" accept={backgroundTypes.join(',')} ref={picker}
          aria-label={t('Choose background')} onChange={e => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void replace(file)
          }}/>
        <Button size="compact" disabled={busy} onClick={() => picker.current?.click()}>
          {busy ? t('Loading…') : background ? t('Replace…') : t('Choose file…')}
        </Button>
        {background && <>
          {motion && <Button variant="icon" disabled={busy || hidden || still} data-action="toggle-motion"
            title={t(background.paused ? 'Play background' : 'Pause background')}
            onClick={() => void window.planaria.theme.adjust(background.id, background.intensity, !background.paused)
              .catch(() => onError(failure))}><Icon name={background.paused || still || hidden ? 'play' : 'pause'} size={15}/></Button>}
          <Button variant="icon" title={t('Remove background')} disabled={busy} data-action="remove-background"
            onClick={() => void replace(null)}><Icon name="trash" size={15}/></Button>
        </>}
      </div>
    </div>
    {background && !hidden && <label className="preference-row">
      <Thumbnail id={background.id}/><span>{t('Visibility')}</span>
      <span className="range-value">
        <input type="range" min={1} max={maxIntensity} name="background" disabled={busy}
          aria-label={t('Background visibility')} aria-valuetext={amount + '%'} ref={range}
          value={amount} onChange={e => setPreview(e.currentTarget.valueAsNumber)}/>
        <span aria-hidden="true">{amount}%</span>
      </span>
    </label>}
    <p>{hidden ? t('Transparency is reduced by your system settings.') : still && motion
      ? t('Motion is reduced by your system settings.')
      : t('JPG, PNG, WebP up to 16 MB · MP4, WebM up to 64 MB. Videos loop silently.')}</p>
  </div>
}

// Sample the decoded frame once, avoiding a second video or an extra IPC transfer.
function Thumbnail({ id }: { id: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const dest = canvas.current!
    let timer: number
    let attempts = 0
    const draw = () => {
      const el = document.querySelector<HTMLImageElement | HTMLVideoElement | HTMLCanvasElement>('.wallpaper > *')
      const width = el instanceof HTMLVideoElement ? el.videoWidth : el instanceof HTMLImageElement ? el.naturalWidth : el?.width
      const height = el instanceof HTMLVideoElement ? el.videoHeight : el instanceof HTMLImageElement ? el.naturalHeight : el?.height
      if (el && width && height && (!(el instanceof HTMLVideoElement) || el.readyState >= 2)) {
        const scale = Math.max(dest.width / width, dest.height / height)
        const w = width * scale, h = height * scale
        dest.getContext('2d')?.drawImage(el, (dest.width - w) / 2, (dest.height - h) / 2, w, h)
      } else if (++attempts < 40) timer = window.setTimeout(draw, 125)
    }
    draw()
    return () => clearTimeout(timer)
  }, [id])
  return <canvas ref={canvas} className="surface-preview" width={104} height={72} aria-hidden="true"/>
}

export function Wallpaper({ background }: { background: Background }) {
  const hidden = usePreference(reduced)
  return hidden ? null : <Media background={background}/>
}

function Media({ background }: { background: Background }) {
  const { id, type, paused, intensity } = background
  const [source, setSource] = useState<{ url: string; blob: Blob }>()
  const [visible, setVisible] = useState(!document.hidden)
  const still = usePreference('(prefers-reduced-motion: reduce)')
  const freeze = background.animated && (!visible || paused || still)
  const player = useRef<HTMLVideoElement>(null)
  const frame = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const sync = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  useEffect(() => {
    let disposed = false
    let url: string | undefined
    void window.planaria.theme.media(id).then(bytes => {
      if (!bytes || disposed) return
      const blob = new Blob([new Uint8Array(bytes).buffer], { type })
      url = URL.createObjectURL(blob)
      setSource({ url, blob })
    }).catch(() => {}) // A missing cache falls back to the solid theme.
    return () => { disposed = true; if (url) URL.revokeObjectURL(url) }
  }, [id, type])
  useEffect(() => {
    const el = player.current
    if (!el) return
    el.muted = true
    if (freeze) el.pause()
    else void el.play().catch(() => {})
    return () => el.pause()
  }, [source, freeze])
  // CSS animation-play-state cannot stop animated WebP or APNG.
  useEffect(() => {
    const canvas = frame.current
    if (!canvas || !source) return
    let cancelled = false
    void createImageBitmap(source.blob).then(image => {
      if (!cancelled) {
        canvas.width = image.width
        canvas.height = image.height
        canvas.getContext('2d')?.drawImage(image, 0, 0)
      }
      image.close()
    }).catch(() => {})
    return () => { cancelled = true }
  }, [source, freeze])
  if (!source) return null
  return <div className="wallpaper" aria-hidden="true" style={{ '--visibility': intensity + '%' } as CSSProperties}>
    {video(type) ? <video ref={player} muted loop playsInline preload="auto" disablePictureInPicture src={source.url}/>
      : freeze ? <canvas ref={frame} width={0} height={0}/> : <img alt="" src={source.url}/>}
  </div>
}
