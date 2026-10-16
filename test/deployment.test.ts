// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const root = process.cwd()
const json = (file: string) => JSON.parse(readFileSync(path.join(root, file), 'utf8'))

describe('Function TypeScript 配置', () => {
  test('根配置和 API 专用配置都显式启用 Node 类型', () => {
    expect(json('tsconfig.json').compilerOptions.types).toContain('node')
    expect(json('api/tsconfig.json').compilerOptions.types).toContain('node')
    expect(json('api/tsconfig.json').compilerOptions.rewriteRelativeImportExtensions).toBe(true)
    expect(json('api/tsconfig.json').extends).toBe('../tsconfig.node.json')
    expect(json('package.json').devDependencies['@types/node']).toBeTruthy()
  })

  test('以 Vercel 读取的根配置编译 API 时可识别 Buffer、process 和 Node 模块', () => {
    const configPath = path.join(root, 'tsconfig.json')
    const config = ts.readConfigFile(configPath, ts.sys.readFile)
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root)
    const filename = path.join(root, 'api/node-types-probe.ts').replaceAll('\\', '/')
    const source = `import type { IncomingMessage } from 'node:http'
      export const data: Buffer = Buffer.from(process.env.APP_ACCESS_KEY ?? '')
      export const now: bigint = process.hrtime.bigint()
      export type Request = IncomingMessage`
    const host = ts.createCompilerHost(parsed.options)
    const getSourceFile = host.getSourceFile.bind(host)
    host.getSourceFile = (file, version, onError, shouldCreateNewSourceFile) => file === filename
      ? ts.createSourceFile(file, source, version)
      : getSourceFile(file, version, onError, shouldCreateNewSourceFile)
    const program = ts.createProgram([filename], parsed.options, host)
    const diagnostics = ts.getPreEmitDiagnostics(program)
    expect(diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))).toEqual([])
  })
})

describe('Vercel Function 拓扑', () => {
  test('api 目录只保留一个可部署的 TypeScript 入口', () => {
    const sourceFiles = ts.sys.readDirectory(path.join(root, 'api'), ['.ts']).map((file) => path.relative(root, file).replaceAll('\\', '/')).sort()
    expect(sourceFiles).toEqual(['api/index.ts'])
    expect(sourceFiles.length).toBeLessThanOrEqual(12)
    expect(json('vercel.json').functions).toEqual({ 'api/index.ts': { maxDuration: 15 } })
  })

  test('API rewrite 优先于 SPA fallback，函数区域仍为新加坡', () => {
    const config = json('vercel.json')
    expect(config.rewrites[0]).toEqual({ source: '/api/:path*', destination: '/api/index' })
    expect(config.rewrites[1].destination).toBe('/index.html')
    expect(config.regions).toEqual(['sin1'])
  })

  test('周期补记每天一次，UTC 17 点对应北京时间次日凌晨 1 点，兼容 Hobby', () => {
    expect(json('vercel.json').crons).toEqual([
      { path: '/api/recurring/run', schedule: '0 17 * * *' },
    ])
  })

  test('本地开发与部署共用入口，业务和请求参数只由共享路由处理', () => {
    const dev = readFileSync(path.join(root, 'tools/dev-api.ts'), 'utf8')
    const entry = readFileSync(path.join(root, 'api/index.ts'), 'utf8')
    expect(dev).toContain("path.join(root, 'api/index.ts')")
    expect(dev).not.toContain('function resolveIn(')
    expect(entry).toContain("from '../server/router.ts'")
  })
})
