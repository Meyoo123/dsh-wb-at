/**
 * DeepSeek 等纯文本模型规划时不能附参考图，否则 Messages transport failed。
 * 用法：node test/llm-vision.mjs
 */
import {
  AiError,
  complete,
  isFlashRoute,
  isImageTransportError,
  modelAcceptsImages,
  preferFlashRoute,
  wrapAiError,
} from '../index.js'

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

function ctxOf(llm, extra = {}) {
  return { get: key => (key === 'llm' ? llm : extra[key]) }
}

async function* streamText(text) {
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

const route = { provider: 'deepseek', model: 'deepseek-chat' }
const photo = { mimeType: 'image/jpeg', data: 'AAAA' }

console.log('\n[1] 错误识别与中文包装')
{
  check('识别 transport failed', isImageTransportError(new Error('DeepSeek Messages transport failed')))
  check('识别不支持图片', isImageTransportError(new Error('model does not support image')))
  const wrapped = wrapAiError(new Error('DeepSeek Messages transport failed'))
  check('英文报错改成中文', wrapped instanceof AiError && /看不了参考图/.test(wrapped.message))
  check('不再露出 transport failed', !/transport failed/i.test(wrapped.message))
}

console.log('\n[2] 纯文本模型不把图塞进 stream')
{
  const calls = []
  const llm = {
    resolveModelInfo: async () => ({ inputModalities: ['text'] }),
    stream: async function* (opts) {
      calls.push(opts.messages[0].content)
      yield* streamText('[{"key":"s2","text_ru":"USB","prompt":"side"}]')
    },
  }
  check('DeepSeek 不算能看图', await modelAcceptsImages(llm, route) === false)
  const output = await complete(ctxOf(llm), route, 'sys', 'user', 800, [photo])
  check('调用成功', output.includes('USB'))
  check('stream 只有文字 part', calls.length === 1 && calls[0].every(part => part.type === 'text'))
}

console.log('\n[3] 能看图但 transport 失败时去掉图重试')
{
  const calls = []
  const llm = {
    resolveModelInfo: async () => ({ inputModalities: ['text', 'image'] }),
    stream: async function* (opts) {
      calls.push(opts.messages[0].content)
      if (opts.messages[0].content.some(part => part.type === 'image')) {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'DeepSeek Messages transport failed' } } }
        return
      }
      yield* streamText('retry-ok')
    },
  }
  check('带图模型算能看图', await modelAcceptsImages(llm, route) === true)
  const output = await complete(ctxOf(llm), route, 'sys', 'user', 800, [photo])
  check('去掉图后重试成功', output === 'retry-ok')
  check('第一次带图、第二次纯文字', calls.length === 2 && calls[0].some(part => part.type === 'image') && calls[1].every(part => part.type === 'text'))
}

console.log('\n[4] 默认优先 DeepSeek Flash')
{
  const models = [
    { provider: 'deepseek-official', model: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
    { provider: 'deepseek-official', model: 'deepseek-flash', name: 'DeepSeek Flash' },
    { provider: 'deepseek-official', model: 'deepseek-v4-flash', name: 'DeepSeek-V4-Flash' },
  ]
  const picked = preferFlashRoute(models)
  check('优先 deepseek-flash', picked && picked.model === 'deepseek-flash')
  check('没有 flash 时用 v4-flash', preferFlashRoute(models.filter(item => item.model !== 'deepseek-flash'))?.model === 'deepseek-v4-flash')
  check('没有 DeepSeek Flash 时按名字猜', preferFlashRoute([{ provider: 'x', model: 'foo', name: 'Gemini Flash' }])?.model === 'foo')
}

console.log('\n[5] Flash 绕开 DSH 适配器直连看图')
{
  const posts = []
  const streams = []
  const llm = {
    resolveModelInfo: async () => ({ inputModalities: ['text'] }),
    stream: async function* (opts) {
      streams.push(opts.messages[0].content)
      yield* streamText('should-not-run')
    },
  }
  const flashRoute = { provider: 'deepseek-official', model: 'deepseek-flash' }
  check('Flash 算能看图', await modelAcceptsImages(llm, flashRoute) === true)
  check('识别 Flash 路由', isFlashRoute(flashRoute) && isFlashRoute({ model: 'deepseek-v4-flash' }))
  const output = await complete(ctxOf(llm, {
    credentials: { resolve: async () => ({ value: 'sk-test' }) },
    flashVisionPost: async (url, opts) => {
      posts.push({ url, body: opts.body, headers: opts.headers })
      return { status: 200, parsed: { choices: [{ message: { content: '[{"key":"s2","text_ru":"USB","prompt":"side"}]' } }] } }
    },
  }), flashRoute, 'sys', 'user', 800, [photo])
  check('直连返回规划 JSON', output.includes('USB'))
  check('不走 DSH stream', streams.length === 0)
  check('官方模型名是 deepseek-flash', posts[0]?.body?.model === 'deepseek-flash')
  check('参考图走 image_url', posts[0]?.body?.messages?.[1]?.content?.some(part => part.type === 'image_url' && String(part.image_url?.url || '').startsWith('data:image/jpeg;base64,')))
  check('带上 DeepSeek Key', posts[0]?.headers?.authorization === 'Bearer sk-test')
}

console.log('\n[6] Flash 看图失败则退回纯文字规划')
{
  const streams = []
  const llm = {
    resolveModelInfo: async () => ({ inputModalities: ['text'] }),
    stream: async function* (opts) {
      streams.push(opts.messages[0].content)
      yield* streamText('text-fallback')
    },
  }
  const output = await complete(ctxOf(llm, {
    credentials: { resolve: async () => ({ value: 'sk-test' }) },
    flashVisionPost: async () => ({ status: 400, parsed: { error: { message: 'invalid image' } } }),
  }), { provider: 'deepseek-official', model: 'deepseek-flash' }, 'sys', 'user', 800, [photo])
  check('失败后走文字规划', output === 'text-fallback')
  check('回退时不附图', streams.length === 1 && streams[0].every(part => part.type === 'text'))
}

console.log('\n[7] Flash 纯文字不报看不了图')
{
  const streams = []
  const posts = []
  const llm = {
    stream: async function* () {
      streams.push(true)
      yield* streamText('should-not-run')
    },
  }
  const output = await complete(ctxOf(llm, {
    credentials: { resolve: async () => ({ value: 'sk-test' }) },
    flashVisionPost: async (url, opts) => {
      posts.push(opts.body)
      return { status: 200, parsed: { choices: [{ message: { content: 'органайзер' } }] } }
    },
  }), { provider: 'deepseek-official', model: 'deepseek-flash' }, 'sys', '抽出种子词', 800)
  check('文字直连成功', output === 'органайзер')
  check('不走 DSH stream', streams.length === 0)
  check('不附图片', posts[0]?.messages?.[1]?.content?.every(part => part.type === 'text'))
  let failed
  try {
    await complete(ctxOf(llm, {
      credentials: { resolve: async () => ({ value: 'sk-test' }) },
      flashVisionPost: async () => ({ status: 500, parsed: { error: { message: 'upstream timeout' } } }),
    }), { provider: 'deepseek-official', model: 'deepseek-flash' }, 'sys', '抽出种子词', 800)
  } catch (error) {
    failed = error
  }
  check('文字失败不说看不了图', failed instanceof AiError && failed.message === 'upstream timeout')
}

if (failures) {
  console.log(`\n结果：${failures} 项失败 ❌`)
  process.exit(1)
}
console.log('\n结果：全部通过 ✅\n')
