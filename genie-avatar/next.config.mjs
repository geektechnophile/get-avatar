/** Static export: the whole app is files, so it runs from any web server and offline. */
export default { output: 'export', reactStrictMode: false, images: { unoptimized: true }, allowedDevOrigins: ['*.e2b.app'], devIndicators: false, turbopack: { root: import.meta.dirname } };
