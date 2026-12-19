const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

/**
 * Fallback Electron archive extractor for Node.js 24+, where electron's bundled
 * extract-zip@2.0.1 can drain the event loop and exit before finishing extraction.
 */
async function ensureElectron() {
  if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD) return;

  const rootDir = path.resolve(__dirname, '..');
  const electronDir = path.join(rootDir, 'node_modules', 'electron');
  const electronPkgPath = path.join(electronDir, 'package.json');
  if (!fs.existsSync(electronPkgPath)) return;

  const { version } = require(electronPkgPath);
  const platform = process.env.npm_config_platform || process.platform;
  const arch = process.env.npm_config_arch || process.arch;
  const platformPath =
    platform === 'win32'
      ? 'electron.exe'
      : platform === 'darwin' || platform === 'mas'
        ? 'Electron.app/Contents/MacOS/Electron'
        : 'electron';

  const distDir = process.env.ELECTRON_OVERRIDE_DIST_PATH || path.join(electronDir, 'dist');
  const binPath = path.join(distDir, platformPath);
  const pathTxt = path.join(electronDir, 'path.txt');
  const versionTxt = path.join(distDir, 'version');

  try {
    if (
      fs.existsSync(binPath) &&
      fs.existsSync(pathTxt) &&
      fs.existsSync(versionTxt) &&
      fs.readFileSync(pathTxt, 'utf-8').trim() === platformPath &&
      fs.readFileSync(versionTxt, 'utf-8').replace(/^v/, '').trim() === version
    ) {
      return;
    }
  } catch {
    // Re-extract below if version/path verification fails
  }

  const { downloadArtifact } = require(
    require.resolve('@electron/get', { paths: [electronDir, rootDir] })
  );
  const checksumsPath = path.join(electronDir, 'checksums.json');
  const zipPath = await downloadArtifact({
    version,
    artifactName: 'electron',
    checksums: fs.existsSync(checksumsPath) ? require(checksumsPath) : undefined,
    platform,
    arch,
  });

  fs.mkdirSync(distDir, { recursive: true });
  console.log(`[earthdive] Extracting Electron v${version} runtime...`);

  try {
    execFileSync('tar', ['-xf', zipPath, '-C', distDir], { stdio: 'inherit' });
  } catch (tarErr) {
    if (os.platform() === 'win32') {
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${distDir.replace(/'/g, "''")}' -Force`,
        ],
        { stdio: 'inherit' }
      );
    } else {
      throw tarErr;
    }
  }

  const dtsSrc = path.join(distDir, 'electron.d.ts');
  const dtsDst = path.join(electronDir, 'electron.d.ts');
  if (fs.existsSync(dtsSrc)) {
    try {
      fs.renameSync(dtsSrc, dtsDst);
    } catch {
      fs.copyFileSync(dtsSrc, dtsDst);
    }
  }

  fs.writeFileSync(pathTxt, platformPath);
}

ensureElectron().catch((err) => {
  console.error('[earthdive] Failed to verify Electron binary:', err);
  process.exit(1);
});
