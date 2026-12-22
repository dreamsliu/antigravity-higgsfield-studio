import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'release-dist');
const STAGE_DIR = path.join(OUT_ROOT, 'higgsfield-studio');
const pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
const ZIP_PATH = path.join(OUT_ROOT, `higgsfield-studio-v${pkg.version}.zip`);

const require = createRequire(import.meta.url);
const esbuild = require(path.join(ROOT, 'node_modules', 'esbuild'));

await fs.rm(STAGE_DIR, { recursive: true, force: true });
await fs.rm(ZIP_PATH, { force: true });
await fs.mkdir(path.join(STAGE_DIR, 'server'), { recursive: true });
await fs.mkdir(path.join(STAGE_DIR, 'dist'), { recursive: true });
await fs.mkdir(path.join(STAGE_DIR, 'assets'), { recursive: true });
await fs.mkdir(path.join(STAGE_DIR, 'rules'), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(ROOT, 'server', 'index.mjs')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: path.join(STAGE_DIR, 'server', 'bundle.mjs'),
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  minify: true,
  logLevel: 'info',
});

await fs.copyFile(path.join(ROOT, 'dist', 'index.html'), path.join(STAGE_DIR, 'dist', 'index.html'));
await fs.copyFile(path.join(ROOT, 'assets', 'logo.png'), path.join(STAGE_DIR, 'assets', 'logo.png'));
await fs.copyFile(path.join(ROOT, 'rules', 'AGENTS.md'), path.join(STAGE_DIR, 'rules', 'AGENTS.md'));
await fs.copyFile(path.join(ROOT, 'plugin.json'), path.join(STAGE_DIR, 'plugin.json'));
await fs.copyFile(path.join(ROOT, 'README.md'), path.join(STAGE_DIR, 'README.md'));
await fs.copyFile(path.join(ROOT, 'README.zh-CN.md'), path.join(STAGE_DIR, 'README.zh-CN.md'));
await fs.copyFile(path.join(ROOT, 'LICENSE'), path.join(STAGE_DIR, 'LICENSE'));

const releaseMcpConfig = {
  mcpServers: {
    studio: {
      command: 'node',
      args: ['${PLUGIN_ROOT}/server/bundle.mjs', '--data-dir', '${PLUGIN_DATA}'],
    },
  },
};
await fs.writeFile(
  path.join(STAGE_DIR, 'mcp_config.json'),
  `${JSON.stringify(releaseMcpConfig, null, 2)}\n`,
  'utf8',
);

if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path '${STAGE_DIR.replace(/'/g, "''")}' -DestinationPath '${ZIP_PATH.replace(/'/g, "''")}' -Force`,
    ],
    { stdio: 'inherit' },
  );
} else {
  execFileSync('zip', ['-r', ZIP_PATH, 'higgsfield-studio'], { cwd: OUT_ROOT, stdio: 'inherit' });
}

const stat = await fs.stat(ZIP_PATH);
console.log(`RELEASE_READY ${ZIP_PATH} (${(stat.size / 1024).toFixed(1)} KB)`);
