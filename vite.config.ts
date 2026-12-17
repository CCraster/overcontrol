import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

interface BuildMetaPayload {
  version: string;
  commit: string;
  buildHash: string;
  updatedAt: string;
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

function walkLatestMtime(dir: string, acc: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkLatestMtime(full, acc);
    } else if (entry.isFile()) {
      const st = statSync(full);
      acc.push(`${entry.name}:${Math.floor(st.mtimeMs)}`);
    }
  }
}

function computeBuildMeta(rootDir: string): BuildMetaPayload {
  const pkgPath = resolve(rootDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { version?: string };
  const version = pkg.version ?? '0.0.0';
  const commit = readGitShortHash(rootDir);
  const sigParts: string[] = [version, commit];
  walkLatestMtime(resolve(rootDir, 'src'), sigParts);
  walkLatestMtime(resolve(rootDir, 'public'), sigParts);
  for (const name of ['index.html', 'vite.config.ts', 'package-lock.json']) {
    sigParts.push(name + ':' + statSync(resolve(rootDir, name)).mtimeMs);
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

function overcontrolBuildMetaPlugin(rootDir: string, initialMeta: BuildMetaPayload): Plugin {
  return {
    name: 'overcontrol-build-meta',
    configureServer(server) {
      server.middlewares.use('/__build_meta.json', (_req, res) => {
        const meta = computeBuildMeta(rootDir);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.end(JSON.stringify(meta));
      });
    },
    writeBundle(options, bundle) {
      const outDir = options.dir ? resolve(options.dir) : resolve(rootDir, 'dist');
      const payload = { ...initialMeta, updatedAt: new Date().toISOString() };
      writeFileSync(join(outDir, '__build_meta.json'), JSON.stringify(payload, null, 2));
      // 直接读取本次输出，离线安装包含按需面板，运行时仍由 React.lazy 在打开时执行。
      const shell = Object.keys(bundle).filter(path => /^assets\/.*\.(js|css)$/.test(path)).sort();
      const entryScript =
        Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry)?.fileName ?? '';
      if (!entryScript) {
        throw new Error('overcontrol-build-meta: 无法从构建产物定位入口脚本');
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
      const worker = readFileSync(join(rootDir, 'public/sw.js'), 'utf8')
        .replace('__BUILD_HASH__', payload.buildHash)
        .replace('__ENTRY_SCRIPT__', entryScript)
        .replace('__ENTRY_HTML_SHA256__', entryHtmlSha256)
        .replace('/* BUILD_ASSET_DIGESTS */ {}', JSON.stringify(assetDigests))
        .replace('/* BUILD_SHELL */', JSON.stringify(shell).slice(1, -1));
      writeFileSync(join(outDir, 'sw.js'), worker);
    },
  };
}

const ROOT_DIR = __dirname;
const INITIAL_META = computeBuildMeta(ROOT_DIR);

export default defineConfig({
  plugins: [react(), overcontrolBuildMetaPlugin(ROOT_DIR, INITIAL_META)],
  resolve: {
    dedupe: ['three'],
  },
  define: {
    __OVERCONTROL_BUILD_HASH__: JSON.stringify(INITIAL_META.buildHash),
  },
  server: {
    host: '0.0.0.0',
    port: 5175,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    sourcemap: false,
    // Three.js 0.172 的独立渲染包约 548 kB，保留接近实际产物的体积告警线。
    chunkSizeWarningLimit: 560,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/src\/(engine|campaign|content|storage)\//.test(id)) return 'game-core';
          if (id.includes('/node_modules/three/')) return 'three-vendor';
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react-vendor';
        },
      },
    },
  },
});
