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
