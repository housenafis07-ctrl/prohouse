import { ArrayBufferTarget, Muxer } from 'mp4-muxer'

type RenderOptions = {
  images: Array<{ id: string; url: string }>
  headline: string
  location: string
  cta: string
  onProgress?: (value: number) => void
}

const WIDTH = 1080
const HEIGHT = 1920
const FPS = 24
const SECONDS_PER_SLIDE = 2.5

function drawCover(ctx: CanvasRenderingContext2D, image: ImageBitmap) {
  const scale = Math.max(WIDTH / image.width, HEIGHT / image.height)
  const width = image.width * scale
  const height = image.height * scale
  ctx.drawImage(image, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height)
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

export async function renderInstagramReel(options: RenderOptions): Promise<Blob> {
  if (!options.images.length) throw new Error('REEL_NEEDS_AT_LEAST_ONE_IMAGE')
  if (typeof window === 'undefined' || !('VideoEncoder' in window) || !('VideoFrame' in window)) {
    throw new Error('MP4_EXPORT_NOT_SUPPORTED_USE_LATEST_CHROME')
  }

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('CANVAS_CONTEXT_UNAVAILABLE')

  const bitmaps: ImageBitmap[] = []
  try {
    for (const item of options.images) {
      const response = await fetch(item.url, { mode: 'cors', credentials: 'omit', cache: 'no-store' })
      if (!response.ok) throw new Error('LISTING_IMAGE_DOWNLOAD_FAILED')
      bitmaps.push(await createImageBitmap(await response.blob()))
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
          if (support.supported) {
            config = support.config || candidate
            break
          }
        } catch {
          // Try the next broadly compatible H.264 profile/level.
        }
      }
    } else {
      config = { codec: 'avc1.42002A', width: WIDTH, height: HEIGHT, bitrate: 4_500_000, framerate: FPS, avc: { format: 'avc' } }
    }
    if (!config) throw new Error('H264_ENCODING_NOT_SUPPORTED_TRY_ANOTHER_BROWSER')
    encoder.configure(config)

    const frameCount = bitmaps.length * SECONDS_PER_SLIDE * FPS
    let frameIndex = 0
    for (const bitmap of bitmaps) {
      for (let localFrame = 0; localFrame < SECONDS_PER_SLIDE * FPS; localFrame += 1) {
        if (encoderError) throw encoderError
        drawCover(ctx, bitmap)
        const fade = ctx.createLinearGradient(0, 900, 0, HEIGHT)
        fade.addColorStop(0, 'rgba(0,0,0,0.05)')
        fade.addColorStop(1, 'rgba(0,0,0,0.88)')
        ctx.fillStyle = fade
        ctx.fillRect(0, 0, WIDTH, HEIGHT)
        ctx.fillStyle = '#ffffff'
        ctx.font = '900 34px Arial'
        ctx.fillText('ROYALHOUSE', 76, 132)
        ctx.font = '900 66px Arial'
        drawWrappedText(ctx, options.headline || 'RoyalHouse e’loni', 76, 1450, 920, 78, 3)
        ctx.font = '600 34px Arial'
        drawWrappedText(ctx, options.location, 76, 1710, 920, 44, 2)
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
    bitmaps.forEach(bitmap => bitmap.close())
  }
}
