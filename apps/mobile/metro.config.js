const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const sharedRoot = path.resolve(projectRoot, "../../packages/shared");

const config = getDefaultConfig(projectRoot);

// Monorepo: let Metro see the shared package (consumed as source) without
// npm workspaces at the repo root.
config.watchFolders = [sharedRoot];
config.resolver.extraNodeModules = {
  "@infinite/shared": sharedRoot,
};

module.exports = config;
