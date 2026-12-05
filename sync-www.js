const fs = require('fs');
const path = require('path');

function copyDir(src, dest) {
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
  fs.readdirSync(src).forEach(file => {
    const srcPath = path.join(src, file);
    const destPath = path.join(dest, file);
    if (fs.statSync(srcPath).isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  });
}

function syncWww() {
  if (!fs.existsSync('www')) fs.mkdirSync('www', { recursive: true });
  if (fs.existsSync('index.html')) fs.copyFileSync('index.html', path.join('www', 'index.html'));
  if (fs.existsSync('manifest.json')) fs.copyFileSync('manifest.json', path.join('www', 'manifest.json'));
  ['css', 'js', 'assets'].forEach(dir => {
    if (fs.existsSync(dir)) copyDir(dir, path.join('www', dir));
  });
  console.log('Web assets prepared in www/');
}

syncWww();

