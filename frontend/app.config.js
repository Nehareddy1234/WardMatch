// The published web app lives in a sub-folder (GitHub Pages), so its links need that prefix.
// Set only by scripts/build-web.js; everything else uses app.json as it is.
module.exports = ({ config }) => process.env.WARDMATCH_WEB_BASE
  ? { ...config, experiments: { ...config.experiments, baseUrl: process.env.WARDMATCH_WEB_BASE } }
  : config;
