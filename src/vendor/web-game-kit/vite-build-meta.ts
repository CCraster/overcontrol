// AUTO-GENERATED from shared web-game-kit (vite-build-meta.ts) — DO NOT EDIT DIRECTLY.
// Maintained in monorepo packages/web-game-kit/src/vite-build-meta.ts (sync via: make web-game-kit-sync)
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface BuildMetaPayload {
  version: string;
  commit: string;
  buildHash: string;
  updatedAt: string;
}

export interface BuildMetaSwPluginOptions {
  /** 应用根目录绝对路径。 */
  rootDir: string;
  /** 预先计算的初始构建元数据（与 define 注入同一份 buildHash）。 */
  initialMeta: BuildMetaPayload;
  /** 插件名称（默认 web-game-build-meta）。 */
  pluginName?: string;
  /** Service Worker 模板相对路径（默认 public/sw.js；传入 null 跳过 SW 注入）。 */
  swTemplateRelPath?: string | null;
  /** 参与构建指纹计算的额外根目录文件（默认 ['index.html', 'vite.config.ts', 'package-lock.json']）。 */
  extraFingerprintFiles?: readonly string[];
}

interface MinimalMiddlewareRes {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body: string): void;
}

interface MinimalDevServer {
  config?: { base?: string };
  middlewares: {
    use(route: string, handler: (req: unknown, res: MinimalMiddlewareRes) => void): void;
  };
}

interface MinimalBundleChunk {
  type: 'chunk';
  isEntry?: boolean;
  fileName: string;
  code: string;
}

interface MinimalBundleAsset {
  type: 'asset';
  fileName: string;
  source: string | Uint8Array;
}

type MinimalBundleItem = MinimalBundleChunk | MinimalBundleAsset;

export interface MinimalViteBuildMetaPlugin {
  name: string;
  configureServer(server: MinimalDevServer): void;
  writeBundle(options: { dir?: string }, bundle: Record<string, MinimalBundleItem>): void;
}

const DEFAULT_EXTRA_FILES: readonly string[] = ['index.html', 'vite.config.ts', 'package-lock.json'];
const REQUIRED_SW_PLACEHOLDERS: readonly string[] = [
  '__BUILD_HASH__',
  '__ENTRY_SCRIPT__',
  '__ENTRY_HTML_SHA256__',
  '/* BUILD_ASSET_DIGESTS */ {}',
  '/* BUILD_SHELL */',
];

function normalizeBasePath(base?: string): string {
  if (!base || base === './' || base === '.') return '/';
  const withLeading = base.startsWith('/') ? base : `/${base}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function readGitShortHash(cwd: string): string {
  try {
    return execSync('git rev-parse --short HEAD', { cwd, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'local';
  }
}

function walkLatestMtime(dir: string, relPrefix: string, acc: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      walkLatestMtime(full, rel, acc);
    } else if (entry.isFile()) {
      const st = statSync(full);
      acc.push(`${rel}:${st.size}:${Math.floor(st.mtimeMs)}`);
    }
  }
}

/** 计算当前应用的版本号、短提交哈希与确定性 10 位内容构建指纹。 */
export function computeBuildMeta(
  rootDir: string,
  extraFingerprintFiles: readonly string[] = DEFAULT_EXTRA_FILES,
): BuildMetaPayload {
  const pkgPath = resolve(rootDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: string };
  const version = pkg.version ?? '0.0.0';
  const commit = readGitShortHash(rootDir);
  const sigParts: string[] = [version, commit];
  walkLatestMtime(resolve(rootDir, 'src'), 'src', sigParts);
  walkLatestMtime(resolve(rootDir, 'public'), 'public', sigParts);
  for (const name of extraFingerprintFiles) {
    const filePath = resolve(rootDir, name);
    if (existsSync(filePath)) {
      const st = statSync(filePath);
      sigParts.push(`${name}:${st.size}:${Math.floor(st.mtimeMs)}`);
    }
  }
  sigParts.sort();
  const buildHash = createHash('sha1').update(sigParts.join('|')).digest('hex').slice(0, 10);
  return {
    version,
    commit,
    buildHash,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * 通用 Vite 构建插件：
 * - 开发态暴露实时计算的 /__build_meta.json；
 * - 生产构建落盘 __build_meta.json，并向 sw.js 注入构建指纹、入口脚本名、入口 HTML SHA-256 与资源摘要清单。
 */
export function createBuildMetaAndSwPlugin(options: BuildMetaSwPluginOptions): MinimalViteBuildMetaPlugin {
  const {
    rootDir,
    initialMeta,
    pluginName = 'web-game-build-meta',
    swTemplateRelPath = 'public/sw.js',
    extraFingerprintFiles = DEFAULT_EXTRA_FILES,
  } = options;

  return {
    name: pluginName,
    configureServer(server) {
      const serveBuildMeta = (_req: unknown, res: MinimalMiddlewareRes) => {
        const meta = computeBuildMeta(rootDir, extraFingerprintFiles);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.end(JSON.stringify(meta));
      };
      const baseRoute = `${normalizeBasePath(server.config?.base)}__build_meta.json`;
      server.middlewares.use(baseRoute, serveBuildMeta);
      if (baseRoute !== '/__build_meta.json') {
        server.middlewares.use('/__build_meta.json', serveBuildMeta);
      }
    },
    writeBundle(bundleOptions, bundle) {
      const outDir = bundleOptions.dir ? resolve(bundleOptions.dir) : resolve(rootDir, 'dist');
      const payload = { ...initialMeta, updatedAt: new Date().toISOString() };
      writeFileSync(join(outDir, '__build_meta.json'), JSON.stringify(payload, null, 2));

      if (swTemplateRelPath === null) return;
      const swPath = join(rootDir, swTemplateRelPath);
      if (!existsSync(swPath)) {
        throw new Error(`${pluginName}: 找不到 Service Worker 模板文件 ${swTemplateRelPath}（无 SW 请显式传入 swTemplateRelPath: null）`);
      }

      // 包含按需分包在内的全部 JS/CSS 资产，离线安装时按 SHA-256 逐一核验。
      const shell = Object.keys(bundle).filter((path) => /^assets\/.*\.(js|css)$/.test(path)).sort();
      const entryScript =
        Object.values(bundle).find((item): item is MinimalBundleChunk => item.type === 'chunk' && Boolean(item.isEntry))
          ?.fileName ?? '';
      if (!entryScript) {
        throw new Error(`${pluginName}: 无法从构建产物定位入口脚本`);
      }

      const readBundleBytes = (relPath: string): Buffer => {
        const item = bundle[relPath];
        if (item) {
          if (item.type === 'chunk') return Buffer.from(item.code, 'utf8');
          return typeof item.source === 'string' ? Buffer.from(item.source, 'utf8') : Buffer.from(item.source);
        }
        return readFileSync(join(outDir, relPath));
      };

      const entryHtmlSha256 = createHash('sha256').update(readBundleBytes('index.html')).digest('hex');
      const assetDigests: Record<string, string> = {};
      for (const relPath of shell) {
        assetDigests[relPath] = createHash('sha256').update(readBundleBytes(relPath)).digest('hex');
      }

      const swTemplate = readFileSync(swPath, 'utf8');
      const missingPlaceholders = REQUIRED_SW_PLACEHOLDERS.filter((token) => !swTemplate.includes(token));
      if (missingPlaceholders.length > 0) {
        throw new Error(`${pluginName}: Service Worker 模板缺少必需占位符：${missingPlaceholders.join(', ')}`);
      }

      const digestsJson = JSON.stringify(assetDigests);
      const shellLiteral = JSON.stringify(shell).slice(1, -1);
      const worker = swTemplate
        .replaceAll('__BUILD_HASH__', () => payload.buildHash)
        .replaceAll('__ENTRY_SCRIPT__', () => entryScript)
        .replaceAll('__ENTRY_HTML_SHA256__', () => entryHtmlSha256)
        .replaceAll('/* BUILD_ASSET_DIGESTS */ {}', () => digestsJson)
        .replaceAll('/* BUILD_SHELL */', () => shellLiteral);
      writeFileSync(join(outDir, 'sw.js'), worker);
    },
  };
}
