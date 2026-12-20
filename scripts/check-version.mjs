#!/usr/bin/env node
/**
 * 版本号一致性检查（CI / 打包前使用）
 *
 * 校验 package.json、src/shared/utils/appVersion.ts 的 APP_VERSION、
 * server.mjs 的 SERVER_VERSION 三处版本必须完全一致；
 * 若环境变量 TAG 有值（打标签发布时），还要求 TAG === "v" + version。
 *
 * 用法：
 *   node scripts/check-version.mjs            # 只校验三处版本
 *   TAG=v1.10.0 node scripts/check-version.mjs # 同时校验标签
 */
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

const version = JSON.parse(read('package.json')).version

function pick(rel, key) {
  const m = read(rel).match(new RegExp(`${key}\\s*=\\s*'([^']+)'`))
  return m ? m[1] : null
}

const appVersion = pick('src/shared/utils/appVersion.ts', 'APP_VERSION')
const serverVersion = pick('server.mjs', 'SERVER_VERSION')

const mismatch = []
if (appVersion !== version) mismatch.push(`appVersion.ts APP_VERSION=${appVersion ?? '未找到'}`)
if (serverVersion !== version) mismatch.push(`server.mjs SERVER_VERSION=${serverVersion ?? '未找到'}`)
if (mismatch.length) {
  console.error(`✗ 版本不一致：package.json=${version}，${mismatch.join('，')}`)
  process.exit(1)
}

const tag = (process.env.TAG || '').trim()
if (tag && tag !== `v${version}`) {
  console.error(`✗ 标签 ${tag} 与 package.json 版本 v${version} 不一致（请先改版本号，再打标签）`)
  process.exit(1)
}

console.log(`✓ 版本一致：v${version}${tag ? `（标签 ${tag}）` : ''}`)
