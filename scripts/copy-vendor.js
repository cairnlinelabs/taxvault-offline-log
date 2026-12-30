/**
 * Copies UMD browser bundles of jsPDF and jspdf-autotable into www/vendor/
 * so TaxVault generates PDFs 100% offline with zero CDN dependency.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const vendorDir = path.join(root, 'www', 'vendor');

const assets = [
  {
    src: path.join(root, 'node_modules', 'jspdf', 'dist', 'jspdf.umd.min.js'),
    dest: path.join(vendorDir, 'jspdf.umd.min.js'),
  },
  {
    src: path.join(root, 'node_modules', 'jspdf-autotable', 'dist', 'jspdf.plugin.autotable.min.js'),
    dest: path.join(vendorDir, 'jspdf.plugin.autotable.min.js'),
  },
];

fs.mkdirSync(vendorDir, { recursive: true });

for (const { src, dest } of assets) {
  if (!fs.existsSync(src)) {
    console.warn(`[copy-vendor] Missing ${src} — run npm install first.`);
    continue;
  }
  fs.copyFileSync(src, dest);
  console.log(`[copy-vendor] Copied ${path.basename(dest)}`);
}
