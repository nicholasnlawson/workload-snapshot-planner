// Runs the network check (scripts/check-no-network.mjs) whenever the control
// is bundled, however the build was started (npm run build/start/rebuild,
// dotnet build, or pcf-scripts directly). A failed check stops the build.
// This file is pinned by its hash in that check.
require("node:child_process").execFileSync(
  process.execPath,
  [require("node:path").join(__dirname, "../../scripts/check-no-network.mjs")],
  { stdio: "inherit" },
);

// Extra webpack settings for the bundled PDF.js library (lib/pdf.min.js),
// which contains code paths for Node.js that are never used in the browser.
module.exports = {
  resolve: {
    fallback: {
      canvas: false,
      fs: false,
      http: false,
      https: false,
      url: false,
      zlib: false,
      "path2d-polyfill": false,
    },
  },
  module: {
    // The prebuilt library doesn't need parsing for imports
    noParse: /[\\/]lib[\\/]pdf(\.worker)?\.min\.js$/,
  },
};
