const fs = require('node:fs');
const path = require('node:path');
const products = require('./data/products.json');

// Publish only storefront assets. Keep the repository, local secrets and databases private.
const out = path.join(__dirname, '.worker-public');
const files = new Set(['index.html','script.js','styles.css','scene.js','manifest.json',
  'assets/astra.svg','assets/astra-icon.svg','assets/models/figures.glb']);
for (const product of products) {
  for (const image of [product.image,...(product.gallery || []).map(photo => photo.src)]) {
    if (/^\/assets\/products\/[\w-]+\.(jpg|png|webp)$/.test(image)) files.add(image.slice(1));
  }
}
for (const file of files) {
  const target = path.join(out,file);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.copyFileSync(path.join(__dirname,file),target);
}
console.log('Prepared',files.size,'public storefront files.');
