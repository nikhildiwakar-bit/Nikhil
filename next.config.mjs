/**
 * Poori site static hai: `npm run build` ke baad `out/` folder kahin bhi host ho jata hai.
 * Site kisi folder ke andar ho (jaise GitHub Pages: naam.github.io/Nikhil/) to BASE_PATH=/Nikhil do.
 */
const basePath = process.env.BASE_PATH || '';
export default { output: 'export', reactStrictMode: false, basePath };
