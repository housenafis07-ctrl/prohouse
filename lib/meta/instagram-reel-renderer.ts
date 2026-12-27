import { ArrayBufferTarget, Muxer } from 'mp4-muxer'

export type ReelMedia = { id: string; url: string; type: 'image' | 'video'; durationSeconds?: number | null }
type RenderOptions = {
  media: ReelMedia[]
  headline: string
  location: string
  cta: string
  titleStyle?: 'luxury' | 'modern' | 'editorial'
  template?: 'premium' | 'yard' | 'newbuild'
  price?: string
  facts?: Array<{ label: string; value: string }>
  watermark?: string
  language?: 'uz-latn' | 'uz-cyrl' | 'ru' | 'uz-ru'
  onProgress?: (value: number) => void
}

const WIDTH = 1080
const HEIGHT = 1920
const FPS = 24
const IMAGE_SECONDS = 3.5
const MAX_VIDEO_SECONDS = 12

function drawCover(ctx: CanvasRenderingContext2D, source: CanvasImageSource, width: number, height: number) {
  const scale = Math.max(WIDTH / width, HEIGHT / height)
  const drawWidth = width * scale
  const drawHeight = height * scale
  ctx.drawImage(source, (WIDTH - drawWidth) / 2, (HEIGHT - drawHeight) / 2, drawWidth, drawHeight)
}

function drawWrappedText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number) {
  const words = value.trim().split(/\s+/).filter(Boolean)
  let line = ''
  let lines = 0
  for (const word of words) {
    const next = line ? line + ' ' + word : word
    if (ctx.measureText(next).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight)
      lines += 1
      line = word
      if (lines >= maxLines) break
    } else line = next
  }
  if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lineHeight)
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.crossOrigin = 'anonymous'
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.onloadedmetadata = () => resolve(video)
    video.onerror = () => reject(new Error('LISTING_VIDEO_LOAD_FAILED'))
    video.src = url
    video.load()
  })
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  if (Math.abs(video.currentTime - time) < 0.04 && video.readyState >= 2) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const done = () => { cleanup(); resolve() }
    const fail = () => { cleanup(); reject(new Error('LISTING_VIDEO_SEEK_FAILED')) }
    const cleanup = () => { video.removeEventListener('seeked', done); video.removeEventListener('error', fail) }
    video.addEventListener('seeked', done, { once: true })
    video.addEventListener('error', fail, { once: true })
    video.currentTime = time
  })
}

export async function renderInstagramReel(options: RenderOptions): Promise<Blob> {
  if (!options.media.length) throw new Error('REEL_NEEDS_MEDIA')
  if (typeof window === 'undefined' || !('VideoEncoder' in window) || !('VideoFrame' in window)) {
    throw new Error('MP4_EXPORT_NOT_SUPPORTED_USE_LATEST_CHROME')
  }

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('CANVAS_CONTEXT_UNAVAILABLE')

  const loaded: Array<{ type: 'image'; bitmap: ImageBitmap; duration: number } | { type: 'video'; video: HTMLVideoElement; duration: number }> = []
  try {
    for (const item of options.media) {
      if (item.type === 'video') {
        const video = await loadVideo(item.url)
        const naturalDuration = Number.isFinite(video.duration) ? video.duration : (item.durationSeconds || MAX_VIDEO_SECONDS)
        const duration = Math.max(1, Math.min(naturalDuration, MAX_VIDEO_SECONDS))
        loaded.push({ type: 'video', video, duration })
      } else {
        const response = await fetch(item.url, { mode: 'cors', credentials: 'omit', cache: 'no-store' })
        if (!response.ok) throw new Error('LISTING_IMAGE_DOWNLOAD_FAILED')
        loaded.push({ type: 'image', bitmap: await createImageBitmap(await response.blob()), duration: IMAGE_SECONDS })
      }
    }

    const target = new ArrayBufferTarget()
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width: WIDTH, height: HEIGHT },
      fastStart: 'in-memory',
    })
    let encoderError: Error | null = null
    const Encoder = (window as unknown as { VideoEncoder: new (config: Record<string, unknown>) => any }).VideoEncoder
    const Frame = (window as unknown as { VideoFrame: new (source: HTMLCanvasElement, init: Record<string, number>) => any }).VideoFrame
    const encoder = new Encoder({
      output: (chunk: unknown, metadata: unknown) => muxer.addVideoChunk(chunk as never, metadata as never),
      error: (error: Error) => { encoderError = error },
    })
    const candidates = ['avc1.42002A', 'avc1.4D402A', 'avc1.64002A', 'avc1.42001F', 'avc1.4D401F']
    const isConfigSupported = (Encoder as unknown as { isConfigSupported?: (value: Record<string, unknown>) => Promise<{ supported: boolean; config?: Record<string, unknown> }> }).isConfigSupported
    let config: Record<string, unknown> | null = null
    if (isConfigSupported) {
      for (const codec of candidates) {
        const candidate = { codec, width: WIDTH, height: HEIGHT, bitrate: 4_500_000, framerate: FPS, avc: { format: 'avc' } }
        try {
          const support = await isConfigSupported.call(Encoder, candidate)
          if (support.supported) { config = support.config || candidate; break }
        } catch { /* Try the next H.264 profile/level. */ }
      }
    } else config = { codec: 'avc1.42002A', width: WIDTH, height: HEIGHT, bitrate: 4_500_000, framerate: FPS, avc: { format: 'avc' } }
    if (!config) throw new Error('H264_ENCODING_NOT_SUPPORTED_TRY_ANOTHER_BROWSER')
    encoder.configure(config)

    const frameCount = loaded.reduce((sum, item) => sum + Math.ceil(item.duration * FPS), 0)
    let frameIndex = 0
    for (const item of loaded) {
      const frames = Math.ceil(item.duration * FPS)
      for (let localFrame = 0; localFrame < frames; localFrame += 1) {
        if (encoderError) throw encoderError
        if (item.type === 'image') {
          drawCover(ctx, item.bitmap, item.bitmap.width, item.bitmap.height)
        } else {
          const time = Math.min(localFrame / FPS, Math.max(0, item.duration - 0.05))
          await seekVideo(item.video, time)
          if (item.video.videoWidth && item.video.videoHeight) drawCover(ctx, item.video, item.video.videoWidth, item.video.videoHeight)
          else throw new Error('LISTING_VIDEO_FRAME_UNAVAILABLE')
        }
        const template = options.template || 'premium'
        const language = options.language || 'uz-latn'
        const copy = language === 'ru'
          ? { location: 'Местоположение', area: 'Площадь', rooms: 'Комнаты', floor: 'Этаж', payment: 'Оплата', cta: 'Подробнее' }
          : language === 'uz-cyrl'
            ? { location: 'Манзил', area: 'Майдон', rooms: 'Хоналар', floor: 'Қават', payment: 'Тўлов', cta: 'Батафсил' }
            : { location: 'Manzil', area: 'Maydon', rooms: 'Xonalar', floor: 'Qavat', payment: 'To‘lov', cta: 'Batafsil' }
        const palette = template === 'yard'
          ? { base: '#064e3b', accent: '#facc15', text: '#ffffff', dark: '#082f24' }
          : template === 'newbuild'
            ? { base: '#123b78', accent: '#f5c84b', text: '#ffffff', dark: '#10264b' }
            : { base: '#172033', accent: '#d8b878', text: '#fff8e8', dark: '#101827' }
        const fade = ctx.createLinearGradient(0, 820, 0, HEIGHT)
        fade.addColorStop(0, 'rgba(0,0,0,0.02)')
        fade.addColorStop(0.48, 'rgba(0,0,0,0.28)')
        fade.addColorStop(1, palette.dark)
        ctx.fillStyle = fade
        ctx.fillRect(0, 0, WIDTH, HEIGHT)

        // Single subtle diagonal watermark, not a repeating pattern.
        ctx.save()
        ctx.translate(WIDTH * 0.52, HEIGHT * 0.52)
        ctx.rotate(-Math.PI / 7)
        ctx.fillStyle = 'rgba(255,255,255,0.20)'
        ctx.font = '800 76px Arial, sans-serif'
        ctx.textAlign = 'center'
        ctx.shadowColor = 'rgba(0,0,0,0.12)'
        ctx.shadowBlur = 5
        ctx.fillText(options.watermark || 'ROYALHOUSE', 0, 0)
        ctx.restore()

        // Listing headline banner
        ctx.save()
        const style = options.titleStyle || 'luxury'
        ctx.textBaseline = 'alphabetic'
        ctx.fillStyle = palette.accent
        ctx.globalAlpha = 0.96
        ctx.beginPath()
        ctx.roundRect(58, 1180, 964, 244, 42)
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.fillStyle = template === 'yard' ? '#082f24' : '#101827'
        ctx.shadowColor = 'rgba(0,0,0,0.35)'
        ctx.shadowBlur = 16
        if (style === 'modern') ctx.font = '900 72px Arial, sans-serif'
        else if (style === 'editorial') ctx.font = 'italic 700 76px Georgia, serif'
        else ctx.font = '900 76px Georgia, serif'
        drawWrappedText(ctx, options.headline || 'RoyalHouse e’loni', 94, 1280, 880, 86, 2)
        ctx.restore()

        // Location pill
        if (options.location) {
          ctx.save()
          ctx.fillStyle = template === 'yard' ? '#047857' : palette.base
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 5
          ctx.beginPath()
          ctx.roundRect(88, 1460, 904, 88, 44)
          ctx.fill()
          ctx.stroke()
          ctx.fillStyle = '#ffffff'
          ctx.font = '700 34px Arial, sans-serif'
          drawWrappedText(ctx, '⌖  ' + options.location, 124, 1517, 830, 42, 1)
          ctx.restore()
        }

        // Property facts strip, localized labels.
        const localizedFact = (fact: { label: string; value: string }) => {
          const key = fact.label.toLowerCase()
          let label = fact.label
          let value = fact.value
          if (key.includes('maydon')) label = copy.area
          else if (key.includes('xona')) { label = copy.rooms; value = language === 'ru' ? value.replace(/\\s*ta$/i, '') : value }
          else if (key.includes('qavat')) label = copy.floor
          else if (key.includes('to‘lov') || key.includes('tolov')) {
            label = copy.payment
            if (/ipoteka/i.test(value)) value = language === 'ru' ? 'Доступна ипотека' : language === 'uz-cyrl' ? 'Ипотека мумкин' : 'Ipotekaga mumkin'
          }
          return { label, value }
        }
        const facts = (options.facts || []).filter(x => x.label && x.value).map(localizedFact).slice(0, 3)
        if (facts.length) {
          ctx.save()
          ctx.fillStyle = palette.base
          ctx.globalAlpha = 0.93
          ctx.beginPath()
          ctx.roundRect(48, 1570, 984, 138, 28)
          ctx.fill()
          ctx.globalAlpha = 1
          const cell = 984 / facts.length
          facts.forEach((fact, index) => {
            const x = 48 + index * cell
            if (index) {
              ctx.fillStyle = palette.accent
              ctx.fillRect(x, 1592, 3, 94)
            }
            ctx.fillStyle = palette.text
            ctx.font = '800 36px Arial, sans-serif'
            drawWrappedText(ctx, fact.value, x + 22, 1632, cell - 44, 42, 1)
            ctx.fillStyle = palette.accent
            ctx.font = '600 23px Arial, sans-serif'
            drawWrappedText(ctx, fact.label, x + 22, 1676, cell - 44, 28, 1)
          })
          ctx.restore()
        }

        // Price ribbon
        if (options.price) {
          ctx.save()
          ctx.fillStyle = palette.accent
          ctx.beginPath()
          ctx.roundRect(220, 1730, 640, 112, 56)
          ctx.fill()
          ctx.fillStyle = template === 'yard' ? '#082f24' : '#111827'
          ctx.font = '900 62px Arial, sans-serif'
          const price = options.price.length > 20 ? options.price.slice(0, 20) : options.price
          const width = ctx.measureText(price).width
          ctx.fillText(price, Math.max(250, (WIDTH - width) / 2), 1804)
          ctx.restore()
        }

        // Closing brand CTA
        ctx.save()
        ctx.fillStyle = palette.text
        ctx.font = '700 28px Arial, sans-serif'
        ctx.fillText(options.cta || copy.cta, 76, 1890)
        ctx.restore()

        const timestamp = Math.round(frameIndex * 1_000_000 / FPS)
        const frame = new Frame(canvas, { timestamp, duration: Math.round(1_000_000 / FPS) })
        encoder.encode(frame, { keyFrame: frameIndex === 0 || localFrame === 0 })
        frame.close()
        frameIndex += 1
        if (frameIndex % 3 === 0) {
          options.onProgress?.(Math.round(frameIndex / frameCount * 100))
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
        }
      }
    }

    await encoder.flush()
    encoder.close()
    if (encoderError) throw encoderError
    muxer.finalize()
    options.onProgress?.(100)
    return new Blob([target.buffer], { type: 'video/mp4' })
  } catch (error) {
    throw error instanceof Error ? error : new Error('MP4_RENDER_FAILED')
  } finally {
    loaded.forEach(item => { if (item.type === 'image') item.bitmap.close(); else { item.video.pause(); item.video.removeAttribute('src'); item.video.load() } })
  }
}
