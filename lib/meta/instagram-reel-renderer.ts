import { ArrayBufferTarget, Muxer } from 'mp4-muxer'

export type ReelMedia = { id: string; url: string; type: 'image' | 'video'; durationSeconds?: number | null }
type RenderOptions = {
  media: ReelMedia[]
  headline: string
  location: string
  cta: string
  titleStyle?: 'luxury' | 'modern' | 'editorial'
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
        const fade = ctx.createLinearGradient(0, 900, 0, HEIGHT)
        fade.addColorStop(0, 'rgba(0,0,0,0.05)')
        fade.addColorStop(1, 'rgba(0,0,0,0.88)')
        ctx.fillStyle = fade
        ctx.fillRect(0, 0, WIDTH, HEIGHT)
        ctx.save()
        ctx.fillStyle = '#f8e7c0'
        ctx.font = '800 30px Arial, sans-serif'
        ctx.letterSpacing = '5px'
        ctx.shadowColor = 'rgba(0,0,0,0.45)'
        ctx.shadowBlur = 14
        ctx.fillText('ROYALHOUSE', 76, 132)
        ctx.restore()

        ctx.save()
        ctx.fillStyle = '#ffffff'
        ctx.shadowColor = 'rgba(0,0,0,0.7)'
        ctx.shadowBlur = 22
        ctx.shadowOffsetY = 5
        const style = options.titleStyle || 'luxury'
        ctx.textBaseline = 'alphabetic'
        if (style === 'modern') {
          ctx.font = '900 76px Arial, sans-serif'
          ctx.letterSpacing = '-1px'
        } else if (style === 'editorial') {
          ctx.font = 'italic 700 78px Georgia, "Times New Roman", serif'
          ctx.letterSpacing = '0px'
        } else {
          ctx.font = '700 82px Georgia, "Times New Roman", serif'
          ctx.letterSpacing = '0.5px'
        }
        drawWrappedText(ctx, options.headline || 'RoyalHouse e’loni', 76, 1450, 920, 92, 3)
        ctx.restore()
        ctx.fillStyle = '#fff4df'
        ctx.font = '600 34px Arial, sans-serif'
        ctx.shadowColor = 'rgba(0,0,0,0.65)'
        ctx.shadowBlur = 12
        drawWrappedText(ctx, options.location, 76, 1710, 920, 44, 2)
        ctx.shadowBlur = 0
        ctx.font = '800 34px Arial'
        const label = options.cta || 'Batafsil'
        const labelWidth = Math.min(700, ctx.measureText(label).width + 72)
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.roundRect(76, 1790, labelWidth, 76, 38)
        ctx.fill()
        ctx.fillStyle = '#111827'
        ctx.fillText(label, 112, 1840)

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
