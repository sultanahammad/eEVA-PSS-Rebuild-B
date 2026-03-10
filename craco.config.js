// craco.config.js
const webpack = require('webpack');
const path = require('path');

module.exports = {
  webpack: {
    configure: (webpackConfig) => {
      // 1) Allow bare ESM imports without fully-specified paths from node_modules
      webpackConfig.module.rules.push({
        test: /\.m?js$/,
        resolve: { fullySpecified: false },
      });

      // 2) Resolve: aliases + fallbacks (no Node core polyfills in the browser)
      webpackConfig.resolve = {
        ...(webpackConfig.resolve || {}),
        alias: {
          ...(webpackConfig.resolve?.alias || {}),
          // Block server-only/native deps
          pg: false,
          'pg-native': false,
          'webworker-threads': false,
          lapack: false,
          // Kill WordNet + storage layers from `natural` in the browser
          'wordnet-db': false,
          'natural/lib/natural/wordnet': false,
          'natural/lib/natural/wordnet/index': false,
          'natural/lib/natural/wordnet/wordnet': false,
          'natural/lib/natural/util/storage': false,
          'natural/lib/natural/util/storage/index': false,
          'natural/lib/natural/util/storage/StorageBackend': false,
          'natural/lib/natural/util/storage/Postgres': false,
          'natural/lib/natural/util/storage/Redis': false,
          // If any other server adapters sneak in, you can add them here too
          redis: false,
          '@redis/client': false,
          dotenv: false,
          // Optional: if you’re not using node-webrtc in client
          webrtc: false,
        },
        fallback: {
          ...(webpackConfig.resolve?.fallback || {}),
          // Do NOT polyfill these; we want errors to surface if accidentally used
          crypto: false,
          os: false,
          fs: false,
          net: false,
          tls: false,
          dns: false,
          path: false,
        },
      };

      // 3) Silence noisy source-map warnings from face-api.js only
      // Exclude face-api.js from CRA's pre 'source-map-loader' rule
      if (Array.isArray(webpackConfig.module.rules)) {
        for (const rule of webpackConfig.module.rules) {
          // CRA has an 'enforce: pre' rule using source-map-loader
          if (
            rule.enforce === 'pre' &&
            rule.use &&
            (Array.isArray(rule.use)
              ? rule.use.some(u => typeof u.loader === 'string' && u.loader.includes('source-map-loader'))
              : typeof rule.use.loader === 'string' && rule.use.loader.includes('source-map-loader'))
          ) {
            const excludeRE = /node_modules\/face-api\.js/;
            if (Array.isArray(rule.exclude)) {
              rule.exclude.push(excludeRE);
            } else if (rule.exclude) {
              rule.exclude = [rule.exclude, excludeRE];
            } else {
              rule.exclude = excludeRE;
            }
          }
        }
      }

      // Ignore specific source-map warnings for face-api.js
      webpackConfig.ignoreWarnings = [
        ...(webpackConfig.ignoreWarnings || []),
        (warn) =>
          typeof warn.message === 'string' &&
          warn.message.includes('Failed to parse source map') &&
          /node_modules\/face-api\.js/.test(warn.module?.resource || ''),
      ];

      // 4) Plugins: stub any lingering natural storage imports; ignore redis/dotenv
      webpackConfig.plugins = [
        ...(webpackConfig.plugins || []),
        // Replace Node-only modules with a no-op stub to avoid runtime calls (dotenv.config(), etc.)
        new webpack.NormalModuleReplacementPlugin(
          /natural\/lib\/natural\/util\/storage\/Postgres/,
          path.resolve(__dirname, 'src/shims/empty.js')
        ),
        new webpack.NormalModuleReplacementPlugin(
          /natural\/lib\/natural\/util\/storage\/Redis/,
          path.resolve(__dirname, 'src/shims/empty.js')
        ),
        new webpack.NormalModuleReplacementPlugin(
          /natural\/lib\/natural\/util\/storage\/index/,
          path.resolve(__dirname, 'src/shims/empty.js')
        ),
        new webpack.IgnorePlugin({ resourceRegExp: /^(redis|@redis\/client|dotenv)$/ }),
        // Provide process/Buffer in browser when some deps expect them
        new webpack.ProvidePlugin({
          process: 'process/browser',
          Buffer: ['buffer', 'Buffer'],
        }),
      ];

      return webpackConfig;
    },
  },
};